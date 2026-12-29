/**
 * odk-field-team-sync
 *
 * Secure server-side bridge between ODK Central (OData API) and PACT Supabase.
 * Supports:
 *   - action: "test"  — authenticates to ODK Central, verifies project/form,
 *                       auto-discovers form fields and linked Entity List(s).
 *   - action: "sync"  — pulls both the Linked Entity List (deduplicated roster)
 *                       and Form Submissions (live audit stream) via OData,
 *                       normalizes fields, upserts into Supabase, and logs the run.
 *
 * Required Supabase Edge Function Secrets (never exposed to the browser):
 *   ODK_CENTRAL_EMAIL     — Read-only ODK Central Web User email (Project Viewer)
 *   ODK_CENTRAL_PASSWORD  — Read-only ODK Central Web User password
 *   ODK_CRON_SECRET       — Optional shared secret for scheduled cron invocations
 */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};

interface FieldMapping {
  full_name?: string;
  hub?: string;
  state?: string;
  locality?: string;
  role?: string;
  gender?: string;
  phone?: string;
  email?: string;
  status?: string;
}

const FALLBACK_KEYS: Record<keyof FieldMapping, string[]> = {
  full_name: ['b00', 'full_name', 'fullname', 'name', 'staff_name', 'enumerator_name', 'personnel_name', 'label'],
  hub: ['hub', 'hub_name', 'pact_hub', 'assigned_hub', 'office_hub', 'region_hub'],
  state: ['b05_label', 'state_label', 'state_name', 'state', 'admin1', 'province', 'assigned_state', 'work_state'],
  locality: ['b06_label', 'locality_label', 'locality_name', 'locality', 'admin2', 'district', 'assigned_locality', 'work_locality'],
  role: ['role', 'position', 'job_title', 'designation', 'team_role', 'staff_role', 'title'],
  gender: ['gender', 'sex'],
  phone: ['d00_full', 'd00_wa_full', 'phone', 'phone_number', 'mobile', 'whatsapp', 'contact_number', 'tel'],
  email: ['email', 'email_address', 'work_email'],
  status: ['status', 'employment_status', 'active_status', 'availability', 'staff_status'],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function flattenRecord(obj: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (k === '__system' || k.startsWith('@odata')) continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenRecord(v as Record<string, unknown>, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function pickField(
  flat: Record<string, unknown>,
  mappedKey: string | undefined,
  fallbacks: string[],
): string | null {
  const entries = Object.entries(flat);
  if (mappedKey) {
    const exact = flat[mappedKey];
    if (exact != null && String(exact).trim() !== '') return String(exact).trim();
    const lowerMapped = mappedKey.toLowerCase();
    for (const [k, v] of entries) {
      if ((k.toLowerCase() === lowerMapped || k.toLowerCase().endsWith(`.${lowerMapped}`)) && v != null && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
  }
  for (const candidate of fallbacks) {
    for (const [k, v] of entries) {
      const leaf = k.split('.').pop()?.toLowerCase() ?? k.toLowerCase();
      if ((leaf === candidate || leaf.includes(candidate)) && v != null && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
  }
  return null;
}

async function createOdkSession(baseUrl: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`ODK Central login failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const data = await res.json();
  if (!data?.token) throw new Error('ODK Central returned no session token.');
  return data.token;
}

async function destroyOdkSession(baseUrl: string, token: string): Promise<void> {
  try {
    await fetch(`${baseUrl.replace(/\/$/, '')}/v1/sessions/${encodeURIComponent(token)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Best-effort cleanup
  }
}

async function odkGetJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`ODK request failed (${res.status}) for ${url}: ${msg.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

async function discoverEntityListName(baseUrl: string, projectId: number, formId: string, token: string): Promise<string | null> {
  const cleanBase = baseUrl.replace(/\/$/, '');
  try {
    const datasets = await odkGetJson<Array<{ name: string; sourceForms?: Array<{ xmlFormId?: string }> }>>(
      `${cleanBase}/v1/projects/${projectId}/datasets`,
      token,
    );
    if (Array.isArray(datasets) && datasets.length > 0) {
      const linked = datasets.find(d => d.sourceForms?.some(f => f.xmlFormId === formId));
      return linked?.name ?? (datasets.length === 1 ? datasets[0].name : null);
    }
  } catch {
    // Project may not expose datasets or may have none
  }
  return null;
}

// `complete` is true only when every record ODK counted was received; nothing is removed otherwise
async function fetchAllOdataPages(initialUrl: string, token: string, maxPages = 40): Promise<{ rows: Record<string, unknown>[]; complete: boolean }> {
  const rows: Record<string, unknown>[] = [];
  let total: number | null = null;
  let nextUrl: string | null = `${initialUrl}&$count=true`;
  for (let page = 0; page < maxPages && nextUrl; page++) {
    const payload: { value?: Record<string, unknown>[]; '@odata.nextLink'?: string; '@odata.count'?: number } =
      await odkGetJson(nextUrl, token);
    if (!Array.isArray(payload.value)) return { rows, complete: false };
    rows.push(...payload.value);
    if (total === null && typeof payload['@odata.count'] === 'number') total = payload['@odata.count'];
    nextUrl = payload['@odata.nextLink'] ?? null;
  }
  return { rows, complete: !nextUrl && total !== null && rows.length >= total };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const odkEmail = Deno.env.get('ODK_CENTRAL_EMAIL') ?? '';
  const odkPassword = Deno.env.get('ODK_CENTRAL_PASSWORD') ?? '';
  const cronSecret = Deno.env.get('ODK_CRON_SECRET') ?? '';

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: 'Supabase environment is not configured.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: {
    action?: 'sync' | 'test' | 'list_attachments' | 'download_attachment' | 'set_review_state';
    configSlug?: string;
    triggerType?: 'manual' | 'scheduled' | 'test';
    instanceId?: string;
    filename?: string;
    binary?: boolean;
    reviewState?: 'approved' | 'hasIssues' | 'rejected' | 'received';
  } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const action = body.action ?? 'sync';
  const configSlug = body.configSlug ?? 'field_team_2027';
  const isCron = Boolean(cronSecret && req.headers.get('x-cron-secret') === cronSecret);
  const isAttachmentAction = action === 'list_attachments' || action === 'download_attachment';

  // 'refresh' is open to the public dashboard: it only pulls from ODK when the
  // stored copy is older than 30s, and returns no data.
  const isRefresh = action === 'refresh';
  if (isRefresh) {
    const cutoff = new Date(Date.now() - 30_000).toISOString();
    // Atomic claim so simultaneous viewers trigger a single sync
    const { data: claimed, error: claimErr } = await adminClient
      .from('odk_sync_configs')
      .update({ last_sync_at: new Date().toISOString() })
      .eq('slug', 'field_team_2027')
      .eq('auto_sync_enabled', true)
      .or(`last_sync_at.is.null,last_sync_at.lt."${cutoff}"`)
      .select('id');
    if (claimErr || !claimed?.length || configSlug !== 'field_team_2027') {
      return jsonResponse({ ok: true, refresh: true, synced: false });
    }
  }

  let callerUserId: string | null = null;
  if (!isCron && !isRefresh) {
    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    if (!jwt) return jsonResponse({ error: 'Authentication required.' }, 401);
    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) return jsonResponse({ error: 'Invalid user session.' }, 401);
    callerUserId = userData.user.id;
  }

  // Enforce Admin / Super Admin access for ODK document & media attachment actions
  if (isAttachmentAction) {
    if (!callerUserId) {
      return jsonResponse({ error: 'Admin or Super Admin authentication is required to access ODK documents.' }, 401);
    }
    const [saRes, profRes, rolesRes] = await Promise.all([
      adminClient.from('super_admins').select('id').eq('user_id', callerUserId).eq('is_active', true).maybeSingle(),
      adminClient.from('profiles').select('role').eq('id', callerUserId).maybeSingle(),
      adminClient.from('user_roles').select('role').eq('user_id', callerUserId),
    ]);
    const normalizeRole = (r: unknown) => String(r ?? '').toLowerCase().replace(/[^a-z]/g, '');
    const roleSet = new Set<string>();
    if (profRes.data?.role) roleSet.add(normalizeRole(profRes.data.role));
    for (const row of rolesRes.data ?? []) {
      if ((row as any)?.role) roleSet.add(normalizeRole((row as any).role));
    }
    const isAllowedAdmin = Boolean(saRes.data?.id) || roleSet.has('superadmin') || roleSet.has('admin');
    if (!isAllowedAdmin) {
      return jsonResponse({ error: 'Access restricted: Admin or Super Admin role required to view ODK documents.' }, 403);
    }
  }

  const { data: config, error: cfgErr } = await adminClient
    .from('odk_sync_configs')
    .select('*')
    .eq('slug', configSlug)
    .single();

  if (cfgErr || !config) {
    return jsonResponse({ error: `ODK sync configuration "${configSlug}" not found. Run the SQL migration first.` }, 404);
  }

  if (!odkEmail || !odkPassword) {
    return jsonResponse({
      error: 'ODK Central credentials are not configured yet. Add ODK_CENTRAL_EMAIL and ODK_CENTRAL_PASSWORD to your Supabase Edge Function Secrets.',
      missingSecrets: ['ODK_CENTRAL_EMAIL', 'ODK_CENTRAL_PASSWORD'],
    }, 400);
  }

  const startedAt = Date.now();
  const baseUrl = String(config.base_url).replace(/\/$/, '');
  const projectId = Number(config.project_id);
  const formId = String(config.form_id);
  const fieldMapping = (config.field_mapping ?? {}) as FieldMapping;

  let token: string | null = null;

  // Two-way ODK Central submission review action (authenticated managers only)
  if (action === 'set_review_state') {
    const instanceId = String(body.instanceId ?? '').trim();
    const reviewState = body.reviewState;
    if (!instanceId) return jsonResponse({ error: 'instanceId is required.' }, 400);
    if (!reviewState || !['approved', 'hasIssues', 'rejected', 'received'].includes(reviewState)) {
      return jsonResponse({ error: 'Valid reviewState (approved | hasIssues | rejected | received) is required.' }, 400);
    }
    // Only managers may approve or reject (same roles as the dashboard)
    const [saRes, profRes, rolesRes] = await Promise.all([
      adminClient.from('super_admins').select('id').eq('user_id', callerUserId).eq('is_active', true).maybeSingle(),
      adminClient.from('profiles').select('role').eq('id', callerUserId).maybeSingle(),
      adminClient.from('user_roles').select('role').eq('user_id', callerUserId),
    ]);
    const managerRoles = ['superadmin', 'admin', 'ict', 'fom', 'fieldoperationmanager', 'fieldoperationmanagerfom', 'seniormanagement', 'countrydirector'];
    const isManager = Boolean(saRes.data?.id) || [profRes.data?.role, ...(rolesRes.data ?? []).map((r: any) => r.role)]
      .some(r => managerRoles.includes(String(r ?? '').toLowerCase().replace(/[^a-z]/g, '')));
    if (!isManager) return jsonResponse({ error: 'Only managers can approve or reject submissions.' }, 403);

    try {
      token = await createOdkSession(baseUrl, odkEmail, odkPassword);
      const patchUrl = `${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(instanceId)}`;
      const res = await fetch(patchUrl, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reviewState: reviewState === 'received' ? null : reviewState }),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        return jsonResponse({ error: `ODK Central rejected review update (${res.status}): ${msg.slice(0, 200)}` }, res.status);
      }
      await adminClient
        .from('odk_field_team_submissions')
        .update({ review_state: reviewState, synced_at: new Date().toISOString() })
        .eq('config_id', config.id)
        .eq('instance_id', instanceId);
      return jsonResponse({ ok: true, instanceId, reviewState });
    } catch (err) {
      return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    } finally {
      if (token) await destroyOdkSession(baseUrl, token);
    }
  }

  // Lightweight attachment proxy actions (no sync_run row needed)
  if (action === 'list_attachments' || action === 'download_attachment') {
    const instanceId = String(body.instanceId ?? '').trim();
    if (!instanceId) return jsonResponse({ error: 'instanceId is required.' }, 400);
    try {
      token = await createOdkSession(baseUrl, odkEmail, odkPassword);
      if (action === 'list_attachments') {
        const listUrl = `${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(instanceId)}/attachments`;
        const attachments = await odkGetJson<Array<{ name: string; exists: boolean }>>(listUrl, token);
        return jsonResponse({ ok: true, attachments: attachments.filter(a => a.exists) });
      }
      const filename = String(body.filename ?? '').trim();
      if (!filename) return jsonResponse({ error: 'filename is required.' }, 400);
      const fileUrl = `${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}/submissions/${encodeURIComponent(instanceId)}/attachments/${encodeURIComponent(filename)}`;
      const res = await fetch(fileUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        return jsonResponse({ error: `Could not fetch attachment (${res.status}).` }, res.status);
      }
      // Pass the file straight through: large photos exceed the function's limits as base64
      if (body.binary) {
        return new Response(res.body, {
          headers: { ...corsHeaders, 'Content-Type': 'application/octet-stream' },
        });
      }
      const contentType = res.headers.get('content-type') || 'application/octet-stream';
      const bytes = new Uint8Array(await res.arrayBuffer());
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);
      return jsonResponse({ ok: true, filename, contentType, base64, sizeBytes: bytes.length });
    } catch (err) {
      return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    } finally {
      if (token) await destroyOdkSession(baseUrl, token);
    }
  }

  const { data: runRow } = await adminClient
    .from('odk_sync_runs')
    .insert({
      config_id: config.id,
      trigger_type: isCron || isRefresh ? 'scheduled' : action === 'test' ? 'test' : (body.triggerType ?? 'manual'),
      triggered_by: callerUserId,
      status: 'running',
    })
    .select('id')
    .single();

  try {
    token = await createOdkSession(baseUrl, odkEmail, odkPassword);

    // Only fetch form fields on test or when not yet discovered (saves a full ODK round-trip on every sync)
    const existingFields = Array.isArray(config.discovered_fields) ? config.discovered_fields : [];
    const needFields = action === 'test' || existingFields.length === 0;
    const [fieldsRaw, discoveredEntityList] = await Promise.all([
      needFields
        ? odkGetJson<Array<{ path: string; name: string; type: string }>>(
            `${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}/fields?odata=true`,
            token,
          ).catch(() => [])
        : Promise.resolve([]),
      config.entity_list_name
        ? Promise.resolve(String(config.entity_list_name))
        : discoverEntityListName(baseUrl, projectId, formId, token),
    ]);

    const discoveredFields = fieldsRaw
      .filter(f => f.type !== 'structure' && f.type !== 'repeat')
      .map(f => f.path.replace(/^\//, '').replaceAll('/', '.'));

    const entityListName: string | null = discoveredEntityList || null;

    if (action === 'test') {
      await adminClient
        .from('odk_sync_configs')
        .update({
          entity_list_name: entityListName,
          discovered_fields: discoveredFields,
          updated_at: new Date().toISOString(),
        })
        .eq('id', config.id);

      if (runRow?.id) {
        await adminClient
          .from('odk_sync_runs')
          .update({
            status: 'success',
            duration_ms: Date.now() - startedAt,
            finished_at: new Date().toISOString(),
          })
          .eq('id', runRow.id);
      }

      return jsonResponse({
        ok: true,
        connected: true,
        entityListName,
        discoveredFields,
        message: `Connected to ${baseUrl} (Project ${projectId}, Form ${formId})${entityListName ? ` · Linked Entity List: ${entityListName}` : ''}`,
      });
    }

    let entitiesSynced = 0;
    let submissionsSynced = 0;
    let removed = 0;
    // Every record still in ODK was just saved with a newer synced_at; older ones were deleted in ODK
    const staleBefore = new Date(startedAt).toISOString();
    const warnings: string[] = [];
    let formNote = 'form wording up to date';

    // Run Entity List and Form Submissions sync in parallel for ~2x faster syncs
    await Promise.all([
      // Keep the form definition (question and answer wording) at most 10 minutes old
      (async () => {
        try {
          const { data: saved, error } = await adminClient
            .from('odk_form_definitions')
            .select('fetched_at')
            .eq('config_id', config.id)
            .maybeSingle();
          if (error) throw new Error(error.message);
          if (saved && Date.now() - Date.parse(saved.fetched_at) < 600_000) return;
          const res = await fetch(`${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}.xml`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) throw new Error(`ODK returned ${res.status} for the form definition`);
          const { error: saveErr } = await adminClient
            .from('odk_form_definitions')
            .upsert({ config_id: config.id, form_xml: await res.text(), fetched_at: new Date().toISOString() });
          if (saveErr) throw new Error(saveErr.message);
          formNote = 'form wording updated';
        } catch (e) {
          warnings.push(`Form wording warning: ${(e as Error).message}`);
        }
      })(),

      // 1. Sync Linked Entity List (deduplicated personnel roster)
      (async () => {
        if (!config.sync_entities || !entityListName) return;
        try {
          const entitiesUrl = `${baseUrl}/v1/projects/${projectId}/datasets/${encodeURIComponent(entityListName)}.svc/Entities?$top=500`;
          const [{ rows: rawEntities, complete }, prevEntitiesRes] = await Promise.all([
            fetchAllOdataPages(entitiesUrl, token!),
            adminClient
              .from('odk_field_team_entities')
              .select('entity_uuid, full_name, raw_data')
              .eq('config_id', config.id)
              .limit(5000),
          ]);
          const prevByUuid = new Map<string, { full_name: string | null; flat: Record<string, string> }>();
          for (const prevRow of (prevEntitiesRes.data ?? []) as Array<{ entity_uuid: string; full_name: string | null; raw_data: Record<string, unknown> }>) {
            prevByUuid.set(prevRow.entity_uuid, {
              full_name: prevRow.full_name,
              flat: flattenRecord(prevRow.raw_data ?? {}),
            });
          }

          const nowIso = new Date().toISOString();
          const ignoredKeysRe = /^(__|meta\.|instanceid$|instancename$|formhub\.|start$|end$|today$|deviceid$|note_)/i;
          const mediaExtRe = /\.(jpg|jpeg|png|webp|gif|heic|pdf|doc|docx|xls|xlsx|csv)$/i;
          const docKeyRe = /(section_k\.|section_m\.m0[01]|section_n\.|photo|signature|id_front|id_back|passport|contract)/i;
          const changeLogRows: Array<Record<string, unknown>> = [];

          const mappedEntities = rawEntities
            .map(row => {
              const sys = (row.__system ?? {}) as Record<string, unknown>;
              const flat = flattenRecord(row);
              const entityUuid = String(row.__id ?? sys.uuid ?? '');
              if (!entityUuid) return null;
              const resolvedFullName = pickField(flat, fieldMapping.full_name, FALLBACK_KEYS.full_name) ?? (row.label != null ? String(row.label) : null);

              // Compare against previously synced entity to log exact Old -> New field/document updates
              const prev = prevByUuid.get(entityUuid);
              if (prev) {
                for (const [k, newVal] of Object.entries(flat)) {
                  if (ignoredKeysRe.test(k) || /(^|_|\.)pin(_|$)|(^|\.)(label|submission_id)$/i.test(k) || !newVal) continue;
                  const oldVal = prev.flat[k] ?? null;
                  if (oldVal === newVal) continue;
                  const isDoc = docKeyRe.test(k) || mediaExtRe.test(newVal) || (oldVal ? mediaExtRe.test(oldVal) : false);
                  changeLogRows.push({
                    config_id: config.id,
                    record_source: 'entity',
                    record_key: entityUuid,
                    person_name: resolvedFullName ?? prev.full_name,
                    field_key: k,
                    field_label: k.split('.').pop() ?? k,
                    change_type: isDoc ? (oldVal ? 'document_replaced' : 'document_uploaded') : 'info_updated',
                    old_value: oldVal,
                    new_value: newVal,
                    detected_at: sys.updatedAt ? String(sys.updatedAt) : nowIso,
                  });
                }
              }

              return {
                config_id: config.id,
                entity_uuid: entityUuid,
                label: row.label != null ? String(row.label) : null,
                full_name: resolvedFullName,
                hub_raw: pickField(flat, fieldMapping.hub, FALLBACK_KEYS.hub),
                state_raw: pickField(flat, fieldMapping.state, FALLBACK_KEYS.state),
                locality_raw: pickField(flat, fieldMapping.locality, FALLBACK_KEYS.locality),
                role: pickField(flat, fieldMapping.role, FALLBACK_KEYS.role),
                gender: pickField(flat, fieldMapping.gender, FALLBACK_KEYS.gender),
                phone: pickField(flat, fieldMapping.phone, FALLBACK_KEYS.phone),
                email: pickField(flat, fieldMapping.email, FALLBACK_KEYS.email),
                employment_status: pickField(flat, fieldMapping.status, FALLBACK_KEYS.status) ?? 'Active',
                odk_created_at: sys.createdAt ? String(sys.createdAt) : null,
                odk_updated_at: sys.updatedAt ? String(sys.updatedAt) : (sys.createdAt ? String(sys.createdAt) : null),
                raw_data: row,
                synced_at: nowIso,
              };
            })
            .filter(Boolean);

          for (let i = 0; i < mappedEntities.length; i += 200) {
            const batch = mappedEntities.slice(i, i + 200);
            const { error: upErr } = await adminClient
              .from('odk_field_team_entities')
              .upsert(batch, { onConflict: 'config_id,entity_uuid' });
            if (upErr) throw upErr;
          }

          // Best-effort insert into odk_field_team_change_log (safe if migration not yet applied)
          if (changeLogRows.length > 0) {
            try {
              for (let i = 0; i < changeLogRows.length; i += 200) {
                await adminClient.from('odk_field_team_change_log').insert(changeLogRows.slice(i, i + 200));
              }
            } catch {
              // Table may not be migrated yet; never block sync
            }
          }

          entitiesSynced = mappedEntities.length;

          if (!complete) {
            warnings.push('Entity List warning: incomplete list from ODK, nothing was removed');
          } else {
            const { data: gone, error: delErr } = await adminClient
              .from('odk_field_team_entities')
              .delete()
              .eq('config_id', config.id)
              .lt('synced_at', staleBefore)
              .select('entity_uuid');
            if (delErr) throw delErr;
            removed += gone?.length ?? 0;
            const uuids = (gone ?? []).map((g: { entity_uuid: string }) => g.entity_uuid);
            for (let i = 0; i < uuids.length; i += 100) {
              await adminClient
                .from('odk_field_team_change_log')
                .delete()
                .eq('config_id', config.id)
                .eq('record_source', 'entity')
                .in('record_key', uuids.slice(i, i + 100));
            }
          }
        } catch (e) {
          warnings.push(`Entity List sync warning: ${(e as Error).message}`);
        }
      })(),

      // 2. Sync Form Submissions (live submission stream)
      (async () => {
        if (!config.sync_submissions) return;
        try {
          const subUrl = `${baseUrl}/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}.svc/Submissions?$top=500`;
          const { rows: rawSubs, complete } = await fetchAllOdataPages(subUrl, token!);
          const nowIso = new Date().toISOString();
          const mappedSubs = rawSubs
            .map(row => {
              const sys = (row.__system ?? {}) as Record<string, unknown>;
              const flat = flattenRecord(row);
              const instanceId = String(row.__id ?? '');
              if (!instanceId) return null;
              return {
                config_id: config.id,
                instance_id: instanceId,
                submitter_name: sys.submitterName != null ? String(sys.submitterName) : null,
                review_state: sys.reviewState != null ? String(sys.reviewState) : 'received',
                full_name: pickField(flat, fieldMapping.full_name, FALLBACK_KEYS.full_name),
                hub_raw: pickField(flat, fieldMapping.hub, FALLBACK_KEYS.hub),
                state_raw: pickField(flat, fieldMapping.state, FALLBACK_KEYS.state),
                locality_raw: pickField(flat, fieldMapping.locality, FALLBACK_KEYS.locality),
                role: pickField(flat, fieldMapping.role, FALLBACK_KEYS.role),
                gender: pickField(flat, fieldMapping.gender, FALLBACK_KEYS.gender),
                phone: pickField(flat, fieldMapping.phone, FALLBACK_KEYS.phone),
                email: pickField(flat, fieldMapping.email, FALLBACK_KEYS.email),
                employment_status: pickField(flat, fieldMapping.status, FALLBACK_KEYS.status) ?? 'Active',
                submitted_at: sys.submissionDate ? String(sys.submissionDate) : null,
                odk_updated_at: sys.updatedAt ? String(sys.updatedAt) : (sys.submissionDate ? String(sys.submissionDate) : null),
                raw_data: row,
                synced_at: nowIso,
              };
            })
            .filter(Boolean);

          for (let i = 0; i < mappedSubs.length; i += 200) {
            const batch = mappedSubs.slice(i, i + 200);
            const { error: upErr } = await adminClient
              .from('odk_field_team_submissions')
              .upsert(batch, { onConflict: 'config_id,instance_id' });
            if (upErr) throw upErr;
          }
          submissionsSynced = mappedSubs.length;

          if (!complete) {
            warnings.push('Submissions warning: incomplete list from ODK, nothing was removed');
          } else {
            const { data: gone, error: delErr } = await adminClient
              .from('odk_field_team_submissions')
              .delete()
              .eq('config_id', config.id)
              .lt('synced_at', staleBefore)
              .select('instance_id');
            if (delErr) throw delErr;
            removed += gone?.length ?? 0;
          }
        } catch (e) {
          warnings.push(`Submissions sync warning: ${(e as Error).message}`);
        }
      })(),
    ]);

    const durationMs = Date.now() - startedAt;
    const finalStatus = warnings.length > 0 ? 'partial' : 'success';
    const summaryMsg = warnings.length > 0
      ? warnings.join(' | ')
      : `Synced ${entitiesSynced} roster entities and ${submissionsSynced} submissions in ${(durationMs / 1000).toFixed(1)}s${removed ? ` · removed ${removed} deleted in ODK` : ''} · ${formNote}`;

    await adminClient
      .from('odk_sync_configs')
      .update({
        entity_list_name: entityListName,
        discovered_fields: discoveredFields.length > 0 ? discoveredFields : config.discovered_fields,
        last_sync_at: new Date().toISOString(),
        last_sync_status: finalStatus,
        last_sync_message: summaryMsg,
        last_entity_count: entitiesSynced,
        last_submission_count: submissionsSynced,
        updated_at: new Date().toISOString(),
      })
      .eq('id', config.id);

    if (runRow?.id) {
      await adminClient
        .from('odk_sync_runs')
        .update({
          status: finalStatus,
          entities_synced: entitiesSynced,
          submissions_synced: submissionsSynced,
          duration_ms: durationMs,
          error_message: warnings.length > 0 ? warnings.join(' | ') : null,
          finished_at: new Date().toISOString(),
        })
        .eq('id', runRow.id);
    }

    if (isRefresh) return jsonResponse({ ok: true, refresh: true, synced: true });

    return jsonResponse({
      ok: true,
      status: finalStatus,
      entitiesSynced,
      submissionsSynced,
      entityListName,
      discoveredFields,
      durationMs,
      message: summaryMsg,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const durationMs = Date.now() - startedAt;
    await adminClient
      .from('odk_sync_configs')
      .update({
        last_sync_at: new Date().toISOString(),
        last_sync_status: 'error',
        last_sync_message: errMsg.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq('id', config.id);

    if (runRow?.id) {
      await adminClient
        .from('odk_sync_runs')
        .update({
          status: 'error',
          duration_ms: durationMs,
          error_message: errMsg.slice(0, 500),
          finished_at: new Date().toISOString(),
        })
        .eq('id', runRow.id);
    }

    return jsonResponse({ ok: false, error: errMsg }, 500);
  } finally {
    if (token) await destroyOdkSession(baseUrl, token);
  }
});
