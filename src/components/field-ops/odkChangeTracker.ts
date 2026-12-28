import type { OdkSubmissionDocument, ResolvedPersonnelRecord } from './odkFieldTeamUtils';
import { formatOdkFieldName } from './odkFormFieldLabels';
import { findOdkQuestion, odkValueLabel } from './odkFormDictionary';
import {
  getUpdateSection,
  isHiddenKey,
  isSensitiveKey,
  normalizeUpdateValues,
  previousValueFromPin,
  unflatten,
} from './odkUpdateForms';

export type OdkChangeType = 'info_updated' | 'document_uploaded' | 'document_replaced';

export interface OdkChangeLogItem {
  id: string;
  recordSource: 'entity' | 'submission';
  recordKey: string;
  personKey: string;
  personName: string;
  fieldKey: string;
  fieldLabel: string;
  sectionLabel: string;
  changeType: OdkChangeType;
  oldValue: string | null;
  newValue: string | null;
  detectedAt: string;
  submissionInstanceId?: string;
}

export interface ServerOdkChangeLogRow {
  id: string;
  record_source: 'entity' | 'submission';
  record_key: string;
  person_name: string | null;
  field_key: string;
  field_label: string;
  change_type: OdkChangeType;
  old_value: string | null;
  new_value: string | null;
  detected_at: string;
}

export interface OdkSubmissionComparisonPair {
  personKey: string;
  personName: string;
  nationalId: string | null;
  oldSubmission: ResolvedPersonnelRecord;
  newSubmission: ResolvedPersonnelRecord;
  changes: OdkChangeLogItem[];
  totalSubmissions: number;
}

export type DocumentVersionStatus = 'single' | 'latest' | 'previous';

export interface DocumentVersionInfo {
  status: DocumentVersionStatus;
  versionNumber: number;
  totalVersions: number;
}

const IGNORED_FIELD_PATTERNS = [
  /^__/,
  /^meta\./i,
  /^instanceid$/i,
  /^instancename$/i,
  /^formhub\./i,
  /^start$/i,
  /^end$/i,
  /^today$/i,
  /^deviceid$/i,
  /^username$/i,
  /^phonenumber$/i,
  /^simserial$/i,
  /^subscriberid$/i,
  /\.instanceid$/i,
  /\.deprecatedid$/i,
  /note_/i,
  /^note$/i,
];

const MEDIA_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|pdf|doc|docx|xls|xlsx|csv)$/i;
const DOC_FIELD_RE = /(section_k\.|section_m\.m0[01]|section_n\.|photo|signature|id_front|id_back|passport|contract|cv|resume|attachment)/i;

function isIgnoredField(key: string): boolean {
  const k = key.trim();
  if (!k) return true;
  return IGNORED_FIELD_PATTERNS.some(re => re.test(k));
}

function isMediaOrDocumentField(key: string, valA: string | null, valB: string | null): boolean {
  if (DOC_FIELD_RE.test(key)) return true;
  if (valA && MEDIA_EXT_RE.test(valA)) return true;
  if (valB && MEDIA_EXT_RE.test(valB)) return true;
  return false;
}

function flattenRawData(obj: Record<string, unknown>, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (k === '__system' || k === '__id') continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (isIgnoredField(key)) continue;
    if (v == null || v === '') continue;
    if (typeof v === 'object' && !Array.isArray(v)) {
      flattenRawData(v as Record<string, unknown>, key, out);
    } else if (Array.isArray(v)) {
      const joined = v
        .map(item => (item && typeof item === 'object' ? JSON.stringify(item) : String(item ?? '')))
        .filter(Boolean)
        .join(', ')
        .trim();
      if (joined) out[key] = joined;
    } else {
      const str = String(v).trim();
      if (str) out[key] = str;
    }
  }
  return out;
}

export function extractNationalId(rawData?: Record<string, unknown> | null): string | null {
  const raw = (rawData ?? {}) as Record<string, unknown>;
  const secB = (raw.SECTION_B ?? {}) as Record<string, unknown>;
  const pin = (raw.SECTION_ID_PIN ?? {}) as Record<string, unknown>;
  const direct = pin.B04 ?? secB.B04 ?? secB.b04 ?? raw.B04 ?? raw.b04 ?? raw.national_id ?? null;
  if (direct != null && String(direct).trim().length >= 4) {
    return String(direct).trim();
  }
  const meta = (raw.meta ?? {}) as Record<string, unknown>;
  const entityMeta = (meta.entity ?? {}) as Record<string, unknown>;
  const label = typeof entityMeta.label === 'string' ? entityMeta.label.trim() : '';
  const dashIdx = label.indexOf(' - ');
  if (dashIdx >= 4) {
    const prefix = label.slice(0, dashIdx).trim();
    if (/^[0-9A-Za-z-]+$/.test(prefix)) return prefix;
  }
  return null;
}

/**
 * Stable cross-record person identity key so an Entity row and all of that
 * person's New + Update submissions link together cleanly even if they change
 * their name or phone number.
 */
export function buildPersonIdentityKey(record: {
  external_id?: string | null;
  full_name?: string | null;
  phone?: string | null;
  raw_data?: Record<string, unknown> | null;
}): string {
  const raw = (record.raw_data ?? {}) as Record<string, unknown>;
  const meta = (raw.meta ?? {}) as Record<string, unknown>;
  const entityMeta = (meta.entity ?? {}) as Record<string, unknown>;
  const entityId =
    (typeof entityMeta.id === 'string' && entityMeta.id.trim()) ||
    (typeof raw.entity_id === 'string' && raw.entity_id.trim()) ||
    '';
  if (entityId) return `entity:${entityId.toLowerCase()}`;

  const natId = extractNationalId(raw);
  if (natId) return `nid:${natId.toLowerCase()}`;

  const digits = (record.phone ?? '').replace(/\D/g, '');
  if (digits.length >= 8) return `phone:${digits.slice(-9)}`;

  const normName = (record.full_name ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (normName.length >= 3) return `name:${normName}`;

  return `id:${String(record.external_id ?? 'unknown').toLowerCase()}`;
}

/**
 * Computes field-level Old -> New diffs across chronologically ordered
 * submissions for each person, plus merges any persisted server change log rows.
 */
export function computeOdkChangeHistory(
  submissions: ResolvedPersonnelRecord[],
  serverLogs: ServerOdkChangeLogRow[] = [],
  includeDocuments = true,
  includeSensitive = true,
): {
  changes: OdkChangeLogItem[];
  changesByPersonKey: Map<string, OdkChangeLogItem[]>;
  comparisonPairs: OdkSubmissionComparisonPair[];
  updatedPersonCount: number;
  recent7dChangeCount: number;
  documentChangeCount: number;
} {
  const byPerson = new Map<string, ResolvedPersonnelRecord[]>();
  for (const sub of submissions) {
    const pKey = buildPersonIdentityKey(sub);
    const list = byPerson.get(pKey) ?? [];
    list.push(sub);
    byPerson.set(pKey, list);
  }

  const derived: OdkChangeLogItem[] = [];
  const comparisonPairs: OdkSubmissionComparisonPair[] = [];

  for (const [personKey, personSubs] of byPerson.entries()) {
    if (personSubs.length < 2) continue;
    // Sort oldest -> newest so each consecutive pair shows exact Old -> New progression
    const ordered = [...personSubs].sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return ta - tb;
    });

    const latestPairChanges: OdkChangeLogItem[] = [];
    // Running picture of the person, so partial Update forms compare correctly
    const state: Record<string, string> = flattenRawData(ordered[0].raw_data ?? {});
    let stateBeforeLatest = { ...state };
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1];
      const curr = ordered[i];
      const pin = getUpdateSection(curr.raw_data);
      const rawFlat = flattenRawData(curr.raw_data ?? {});
      const currFlat = pin ? normalizeUpdateValues(rawFlat) : rawFlat;
      if (i === ordered.length - 1) stateBeforeLatest = { ...state };

      for (const fieldKey of Object.keys(currFlat)) {
        const oldVal = state[fieldKey] ?? (pin ? previousValueFromPin(pin, fieldKey) : null);
        const newVal = currFlat[fieldKey] ?? null;
        if (isHiddenKey(fieldKey) || (!includeSensitive && isSensitiveKey(fieldKey))) continue;
        if (oldVal === newVal) continue;
        // Skip fields that were merely left blank on a partial update form
        if (newVal === null) continue;

        const isDoc = isMediaOrDocumentField(fieldKey, oldVal, newVal);
        if (isDoc && !includeDocuments) continue;

        const formatted = formatOdkFieldName(fieldKey);
        const changeType: OdkChangeType = isDoc
          ? oldVal
            ? 'document_replaced'
            : 'document_uploaded'
          : 'info_updated';

        const item: OdkChangeLogItem = {
          id: `subdiff:${curr.external_id}:${fieldKey}`,
          recordSource: 'submission',
          recordKey: curr.external_id,
          personKey,
          personName: curr.full_name ?? prev.full_name ?? 'Unnamed Staff',
          fieldKey,
          fieldLabel: formatted.fieldLabel,
          sectionLabel: formatted.sectionLabel,
          changeType,
          oldValue: oldVal,
          newValue: newVal,
          detectedAt: curr.timestamp ?? new Date().toISOString(),
          submissionInstanceId: curr.external_id,
        };
        derived.push(item);
        if (i === ordered.length - 1) latestPairChanges.push(item);
      }
      Object.assign(state, currFlat);
    }

    const oldSub = ordered[ordered.length - 2];
    const newSub = ordered[ordered.length - 1];
    const visible = (flat: Record<string, string>) =>
      unflatten(
        Object.fromEntries(
          Object.entries(flat).filter(([k]) => !isHiddenKey(k) && (includeSensitive || !isSensitiveKey(k))),
        ),
      );
    comparisonPairs.push({
      personKey,
      personName: newSub.full_name ?? oldSub.full_name ?? 'Unnamed Staff',
      nationalId: extractNationalId(newSub.raw_data) ?? extractNationalId(oldSub.raw_data),
      oldSubmission: { ...oldSub, raw_data: visible(stateBeforeLatest) },
      newSubmission: { ...newSub, raw_data: visible(state) },
      changes: latestPairChanges,
      totalSubmissions: ordered.length,
    });
  }

  comparisonPairs.sort((a, b) => {
    const ta = a.newSubmission.timestamp ? new Date(a.newSubmission.timestamp).getTime() : 0;
    const tb = b.newSubmission.timestamp ? new Date(b.newSubmission.timestamp).getTime() : 0;
    return tb - ta;
  });

  // Merge server-persisted change log rows (captures direct ODK entity edits too)
  const leafOf = (k: string) => k.split('.').pop() ?? k;
  const seenSig = new Set(derived.map(d => `${d.personName.toLowerCase()}::${leafOf(d.fieldKey)}::${d.newValue ?? ''}`));
  const keyByName = new Map(derived.map(d => [d.personName.toLowerCase(), d.personKey]));
  for (const row of serverLogs) {
    if ((row.change_type === 'document_uploaded' || row.change_type === 'document_replaced') && !includeDocuments) {
      continue;
    }
    if (isHiddenKey(row.field_key) || (!includeSensitive && isSensitiveKey(row.field_key))) continue;
    const sig = `${(row.person_name ?? '').toLowerCase()}::${leafOf(row.field_key)}::${row.new_value ?? ''}`;
    if (seenSig.has(sig)) continue;
    seenSig.add(sig);
    const formatted = formatOdkFieldName(row.field_key);
    const personName = row.person_name ?? 'Unnamed Staff';
    derived.push({
      id: `srv:${row.id}`,
      recordSource: row.record_source,
      recordKey: row.record_key,
      personKey:
        keyByName.get(personName.toLowerCase()) ??
        (personName !== 'Unnamed Staff' ? `name:${personName.toLowerCase().replace(/\s+/g, ' ').trim()}` : `id:${row.record_key}`),
      personName,
      fieldKey: row.field_key,
      fieldLabel: row.field_label || formatted.fieldLabel,
      sectionLabel: formatted.sectionLabel,
      changeType: row.change_type,
      oldValue: row.old_value,
      newValue: row.new_value,
      detectedAt: row.detected_at,
    });
  }

  // Show wording instead of codes (done last so comparisons use the raw codes)
  for (const item of derived) {
    item.fieldLabel = findOdkQuestion(item.fieldKey)?.label || item.fieldLabel;
    if (item.oldValue) item.oldValue = odkValueLabel(item.fieldKey, item.oldValue);
    if (item.newValue) item.newValue = odkValueLabel(item.fieldKey, item.newValue);
  }

  // Sort newest changes first
  derived.sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime());

  const changesByPersonKey = new Map<string, OdkChangeLogItem[]>();
  for (const item of derived) {
    const list = changesByPersonKey.get(item.personKey) ?? [];
    list.push(item);
    changesByPersonKey.set(item.personKey, list);
  }

  const cutoff7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent7dChangeCount = derived.filter(c => new Date(c.detectedAt).getTime() >= cutoff7d).length;
  const documentChangeCount = derived.filter(
    c => c.changeType === 'document_uploaded' || c.changeType === 'document_replaced',
  ).length;

  return {
    changes: derived,
    changesByPersonKey,
    comparisonPairs,
    updatedPersonCount: changesByPersonKey.size,
    recent7dChangeCount,
    documentChangeCount,
  };
}

/**
 * Finds all change log items matching a given Entity or Submission record
 * (matches by person identity key, normalized full name, or record key).
 */
export function getChangesForRecord(
  record: ResolvedPersonnelRecord,
  changes: OdkChangeLogItem[],
  changesByPersonKey: Map<string, OdkChangeLogItem[]>,
): OdkChangeLogItem[] {
  const pKey = buildPersonIdentityKey(record);
  const direct = changesByPersonKey.get(pKey);
  if (direct && direct.length > 0) return direct;

  const normName = (record.full_name ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return changes.filter(c => {
    if (c.recordKey === record.external_id) return true;
    if (normName && c.personName.toLowerCase().replace(/\s+/g, ' ').trim() === normName) return true;
    return false;
  });
}

/**
 * Tags every extracted submission document as 'single', 'latest' (replacement of an earlier file),
 * or 'previous' (superseded by a newer submission for the same person + field).
 */
export function computeDocumentVersions(docs: OdkSubmissionDocument[]): Map<string, DocumentVersionInfo> {
  const groups = new Map<string, OdkSubmissionDocument[]>();
  for (const doc of docs) {
    const pKey = buildPersonIdentityKey(doc.record);
    const groupKey = `${pKey}::${doc.fieldName.toLowerCase()}`;
    const list = groups.get(groupKey) ?? [];
    list.push(doc);
    groups.set(groupKey, list);
  }

  const result = new Map<string, DocumentVersionInfo>();
  for (const list of groups.values()) {
    if (list.length === 1) {
      result.set(list[0].id, { status: 'single', versionNumber: 1, totalVersions: 1 });
      continue;
    }
    const ordered = [...list].sort((a, b) => {
      const ta = a.record.timestamp ? new Date(a.record.timestamp).getTime() : 0;
      const tb = b.record.timestamp ? new Date(b.record.timestamp).getTime() : 0;
      return ta - tb;
    });
    ordered.forEach((doc, idx) => {
      result.set(doc.id, {
        status: idx === ordered.length - 1 ? 'latest' : 'previous',
        versionNumber: idx + 1,
        totalVersions: ordered.length,
      });
    });
  }
  return result;
}
