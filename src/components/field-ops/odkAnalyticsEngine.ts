import type { CoverageGapAnalysis, OdkHubConfig, ResolvedPersonnelRecord } from './odkFieldTeamUtils';

export type DateRangePreset = 'all' | 'today' | '7d' | '30d';
export type SubmissionTypeFilter = 'all' | 'new' | 'update';

export interface RecordReadiness {
  hasIdPhoto: boolean;
  hasActiveBank: boolean;
  hasDeclarations: boolean;
  hasSignature: boolean;
  hasGps: boolean;
  scorePct: number;
  isReady: boolean;
  missingItems: string[];
  nationalId: string | null;
  submissionType: 'new' | 'update' | 'unknown';
  trainingCerts: string[];
  languages: string[];
}

export interface DataQualityIssue {
  id: string;
  title: string;
  severity: 'high' | 'medium' | 'info';
  description: string;
  count: number;
  records: ResolvedPersonnelRecord[];
}

export interface AoLeaderboardRow {
  hubId: string;
  hubName: string;
  color: string;
  active: number;
  target: number;
  shortfall: number;
  coveragePct: number;
  readyCount: number;
  readyPct: number;
  topGapState: string | null;
  topGapCount: number;
}

export interface BurnUpPoint {
  date: string;
  daily: number;
  cumulative: number;
  target: number;
}

export interface OdkFormInsights {
  surgeAndAccess: {
    multiLocalityPersonnel: number;
    crossStatePersonnel: number;
    surgeLocalitiesCount: number;
    roadConditions: Array<{ name: string; count: number }>;
    accessBarriers: Array<{ name: string; count: number }>;
  };
  financeAndContracts: {
    contractTypes: Array<{ name: string; count: number }>;
    wfpIdCount: number;
    wfpIdPct: number;
    activeContractCount: number;
    activeContractPct: number;
    banks: Array<{ name: string; count: number }>;
    mobileMoneyProviders: Array<{ name: string; count: number }>;
    proxyAccounts: ResolvedPersonnelRecord[];
  };
  riskAndDeclarations: {
    coiFlagged: ResolvedPersonnelRecord[];
    vettingFlagged: ResolvedPersonnelRecord[];
    declarations: Array<{ id: string; label: string; count: number; pct: number }>;
  };
  reachabilityAndAudit: {
    whatsappCount: number;
    whatsappPct: number;
    emailCount: number;
    emailPct: number;
    emergencyContactCount: number;
    emergencyContactPct: number;
    avgCompletionMinutes: number | null;
    speederRecords: ResolvedPersonnelRecord[];
    sharedDeviceGroups: Array<{ deviceId: string; count: number; records: ResolvedPersonnelRecord[] }>;
  };
}

export interface OdkBiAnalytics {
  velocity: {
    submittedToday: number;
    submittedLast7d: number;
    submittedLast30d: number;
    dailyAvg7d: number;
    projectedDaysToTarget: number | null;
  };
  readiness: {
    readyCount: number;
    readyPct: number;
    avgScorePct: number;
    byRecordId: Map<string, RecordReadiness>;
    funnel: Array<{ stage: string; count: number; pct: number; color: string }>;
  };
  aoLeaderboard: AoLeaderboardRow[];
  burnUpSeries: BurnUpPoint[];
  rankedStateGaps: Array<{
    stateId: string;
    stateName: string;
    hubId: string;
    hubName: string;
    color: string;
    active: number;
    target: number;
    shortfall: number;
    coveragePct: number;
    criticalGaps: number;
  }>;
  trainingCerts: Array<{ name: string; count: number }>;
  languages: Array<{ name: string; count: number }>;
  submissionTypes: { newCount: number; updateCount: number; unknownCount: number };
  dataQuality: {
    healthScorePct: number;
    totalFlags: number;
    issues: DataQualityIssue[];
  };
  formInsights: OdkFormInsights;
}

function flattenRaw(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (obj: Record<string, unknown>, prefix = '') => {
    for (const [k, v] of Object.entries(obj || {})) {
      if (k === '__system' || k.startsWith('@odata')) continue;
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        // Keep GeoJSON Point intact under its own key too
        if (Array.isArray((v as Record<string, unknown>).coordinates)) {
          out[key] = v;
          out[k] = v;
        } else {
          walk(v as Record<string, unknown>, key);
        }
      } else {
        out[key] = v;
        if (!(k in out)) out[k] = v;
      }
    }
  };
  if (raw && typeof raw === 'object') walk(raw);
  return out;
}

function pickStr(flat: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const exact = flat[k];
    if (typeof exact === 'string' && exact.trim()) return exact.trim();
    const lower = k.toLowerCase();
    for (const [fk, fv] of Object.entries(flat)) {
      const leaf = fk.split('.').pop()?.toLowerCase() ?? fk.toLowerCase();
      if (leaf === lower && typeof fv === 'string' && fv.trim()) return fv.trim();
    }
  }
  return null;
}

const CERT_LABELS: Record<string, string> = {
  wfp_elearning: 'WFP e-Learning',
  wfp_master_tools_2024: 'WFP Master Tools 2024',
  wfp_master_tools_2025: 'WFP Master Tools 2025',
  wfp_master_tools_2026: 'WFP Master Tools 2026',
  psea: 'PSEA Training',
  first_aid: 'First Aid / Safety',
};

function formatTokenLabel(token: string): string {
  const key = token.trim().toLowerCase();
  if (CERT_LABELS[key]) return CERT_LABELS[key];
  return token
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim();
}

export function evaluateRecordReadiness(rec: ResolvedPersonnelRecord): RecordReadiness {
  const flat = flattenRaw(rec.raw_data);

  const k00 = pickStr(flat, ['K00', 'id_photo', 'national_id_front']);
  const k01 = pickStr(flat, ['K01', 'national_id_back']);
  const hasIdPhoto = Boolean(k00 || k01);

  const bankActiveRaw = pickStr(flat, ['L00_account_active', 'bank_active'])?.toLowerCase();
  const bankAccNum = pickStr(flat, ['L01', 'bank_account']);
  const hasActiveBank = bankActiveRaw === 'yes' || bankActiveRaw === '1' || bankActiveRaw === 'true' || (bankActiveRaw !== 'no' && Boolean(bankAccNum));

  const declKeys = ['N03_decl_psea', 'N04_decl_data_protection', 'N05_decl_integrity', 'N06_decl_security_conduct', 'N07a_decl_accuracy', 'N07b_decl_verify'];
  const declValues = declKeys.map(k => pickStr(flat, [k])).filter(Boolean);
  const hasDeclarations = declValues.length > 0 && declValues.every(v => v!.toUpperCase() === 'OK' || v!.toLowerCase() === 'yes' || v === '1');

  const sigFile = pickStr(flat, ['N09_hand_signature', 'N08_typed_signature', 'signature']);
  const hasSignature = Boolean(sigFile);

  const b09 = flat['B09'] ?? flat['SECTION_B.B09'];
  const hasGps = Boolean(
    (typeof b09 === 'string' && /^-?\d+\.\d+\s+-?\d+\.\d+/.test(b09.trim())) ||
    (b09 && typeof b09 === 'object' && Array.isArray((b09 as any).coordinates)),
  );

  const checks = [
    { ok: hasIdPhoto, label: 'ID Photo' },
    { ok: hasActiveBank, label: 'Active Bank Account' },
    { ok: hasDeclarations, label: 'PSEA & Declarations' },
    { ok: hasSignature, label: 'Signature' },
  ];
  const passed = checks.filter(c => c.ok).length;
  const scorePct = Math.round((passed / checks.length) * 100);
  const missingItems = checks.filter(c => !c.ok).map(c => c.label);

  const nationalId = pickStr(flat, ['B04', 'national_id', 'id_number']);
  const subTypeRaw = pickStr(flat, ['submission_type'])?.toLowerCase() ?? '';
  const submissionType: RecordReadiness['submissionType'] =
    subTypeRaw.includes('new') ? 'new' : subTypeRaw.includes('update') ? 'update' : 'unknown';

  const certsRaw = pickStr(flat, ['training_certs', 'certifications']) ?? '';
  const trainingCerts = certsRaw ? certsRaw.split(/\s+/).filter(Boolean).map(formatTokenLabel) : [];

  const langsRaw = pickStr(flat, ['C00_report_langs', 'languages', 'report_languages']) ?? '';
  const languages = langsRaw ? langsRaw.split(/\s+/).filter(Boolean).map(formatTokenLabel) : [];

  return {
    hasIdPhoto,
    hasActiveBank,
    hasDeclarations,
    hasSignature,
    hasGps,
    scorePct,
    isReady: passed === checks.length,
    missingItems,
    nationalId,
    submissionType,
    trainingCerts,
    languages,
  };
}

export function filterRecordsByDateAndType<T extends { timestamp: string | null; raw_data: Record<string, unknown> }>(
  records: T[],
  dateRange: DateRangePreset,
  submissionType: SubmissionTypeFilter,
  nowMs = Date.now(),
): T[] {
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const cutoffMs =
    dateRange === 'today'
      ? startOfToday.getTime()
      : dateRange === '7d'
        ? nowMs - 7 * 86_400_000
        : dateRange === '30d'
          ? nowMs - 30 * 86_400_000
          : null;

  return records.filter(rec => {
    if (cutoffMs !== null) {
      if (!rec.timestamp) return false;
      const ts = new Date(rec.timestamp).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) return false;
    }
    if (submissionType !== 'all') {
      const flat = flattenRaw(rec.raw_data);
      const st = (pickStr(flat, ['submission_type']) ?? '').toLowerCase();
      if (submissionType === 'new' && !st.includes('new')) return false;
      if (submissionType === 'update' && !st.includes('update')) return false;
    }
    return true;
  });
}

export function computeBiAnalytics(
  analysis: CoverageGapAnalysis,
  submissions: ResolvedPersonnelRecord[],
  customHubs: OdkHubConfig[],
  nowMs = Date.now(),
): OdkBiAnalytics {
  const records = analysis.resolvedRecords;
  const total = records.length;
  const hubColorMap = new Map(customHubs.map(h => [h.id, h.color]));

  // 1. Evaluate readiness per record
  const byRecordId = new Map<string, RecordReadiness>();
  let readyCount = 0;
  let scoreSum = 0;
  let idCount = 0;
  let bankCount = 0;
  let declCount = 0;
  let sigCount = 0;
  let newCount = 0;
  let updateCount = 0;
  let unknownCount = 0;

  const certCounts = new Map<string, number>();
  const langCounts = new Map<string, number>();
  const byNationalId = new Map<string, ResolvedPersonnelRecord[]>();
  const byPhone = new Map<string, ResolvedPersonnelRecord[]>();
  const missingGpsRecs: ResolvedPersonnelRecord[] = [];
  const inactiveBankRecs: ResolvedPersonnelRecord[] = [];
  const missingIdRecs: ResolvedPersonnelRecord[] = [];

  for (const rec of records) {
    const r = evaluateRecordReadiness(rec);
    byRecordId.set(rec.id, r);
    scoreSum += r.scorePct;
    if (r.isReady) readyCount++;
    if (r.hasIdPhoto) idCount++;
    else missingIdRecs.push(rec);
    if (r.hasActiveBank) bankCount++;
    else inactiveBankRecs.push(rec);
    if (r.hasDeclarations) declCount++;
    if (r.hasSignature) sigCount++;
    if (!r.hasGps) missingGpsRecs.push(rec);

    if (r.submissionType === 'new') newCount++;
    else if (r.submissionType === 'update') updateCount++;
    else unknownCount++;

    for (const c of r.trainingCerts) certCounts.set(c, (certCounts.get(c) ?? 0) + 1);
    for (const l of r.languages) langCounts.set(l, (langCounts.get(l) ?? 0) + 1);

    if (r.nationalId) {
      const normId = r.nationalId.replace(/\s+/g, '');
      const list = byNationalId.get(normId) ?? [];
      list.push(rec);
      byNationalId.set(normId, list);
    }
    if (rec.phone) {
      const normPhone = rec.phone.replace(/[^\d]/g, '').slice(-9);
      if (normPhone.length >= 7) {
        const list = byPhone.get(normPhone) ?? [];
        list.push(rec);
        byPhone.set(normPhone, list);
      }
    }
  }

  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  // 2. Velocity & Cumulative Burn-Up
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const d7Ms = nowMs - 7 * 86_400_000;
  const d30Ms = nowMs - 30 * 86_400_000;

  const stream = submissions.length > 0 ? submissions : records;
  const streamTotal = stream.length;
  const streamPct = (n: number) => (streamTotal > 0 ? Math.round((n / streamTotal) * 100) : 0);

  // 2b. Deep PFT_2025_12_09 Form Insights (Sections A, B, D, L, M, N + Metadata)
  const cleanLabel = (raw: string) =>
    raw
      .replace(/[_-]+/g, ' ')
      .trim()
      .replace(/\b\w/g, ch => ch.toUpperCase());

  const incMap = (map: Map<string, number>, raw: string | null) => {
    if (!raw) return;
    const t = raw.trim();
    if (!t || ['none', 'no', 'n/a', 'na', 'null', 'other_none'].includes(t.toLowerCase())) return;
    const label = cleanLabel(t);
    map.set(label, (map.get(label) ?? 0) + 1);
  };

  const toSortedList = (map: Map<string, number>) =>
    [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

  let multiLocalityPersonnel = 0;
  let crossStatePersonnel = 0;
  const surgeLocalitiesSet = new Set<string>();
  const roadCounts = new Map<string, number>();
  const barrierCounts = new Map<string, number>();

  const contractCounts = new Map<string, number>();
  let wfpIdCount = 0;
  let activeContractCount = 0;
  const bankCounts = new Map<string, number>();
  const mobileMoneyCounts = new Map<string, number>();
  const proxyAccounts: ResolvedPersonnelRecord[] = [];

  const coiFlagged: ResolvedPersonnelRecord[] = [];
  const vettingFlagged: ResolvedPersonnelRecord[] = [];
  const declSpecs = [
    { id: 'psea', label: 'PSEA Policy', keys: ['N03_decl_psea', 'N03'] },
    { id: 'data_protection', label: 'Data Protection & Privacy', keys: ['N04_decl_data_protection', 'N04'] },
    { id: 'integrity', label: 'Integrity & Anti-Fraud', keys: ['N05_decl_integrity', 'N05'] },
    { id: 'security', label: 'Security & Conduct', keys: ['N06_decl_security_conduct', 'N06'] },
    { id: 'accuracy', label: 'Information Accuracy', keys: ['N07a_decl_accuracy', 'N07a'] },
    { id: 'verify', label: 'Verification Consent', keys: ['N07b_decl_verify', 'N07b'] },
    { id: 'client_share', label: 'Client / Donor Sharing', keys: ['N07d_decl_client_share', 'N07d'] },
  ];
  const declConfirmed = new Map<string, number>(declSpecs.map(d => [d.id, 0]));

  let whatsappCount = 0;
  let emailCount = 0;
  let emergencyContactCount = 0;
  let durationSumMin = 0;
  let durationCount = 0;
  const speederRecords: ResolvedPersonnelRecord[] = [];
  const byDeviceId = new Map<string, ResolvedPersonnelRecord[]>();

  for (const rec of stream) {
    const flat = flattenRaw(rec.raw_data);

    // Surge coverage & access barriers (Section B)
    const otherLocs = [
      pickStr(flat, ['B11_other_localities']),
      pickStr(flat, ['all_other_state_localities']),
      pickStr(flat, ['B11_nearest_locality']),
    ].filter(Boolean) as string[];
    let hasSurge = false;
    for (const chunk of otherLocs) {
      for (const token of chunk.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)) {
        if (!['none', 'no', 'na', 'n/a', '0'].includes(token.toLowerCase())) {
          surgeLocalitiesSet.add(token.toLowerCase());
          hasSurge = true;
        }
      }
    }
    if (hasSurge) multiLocalityPersonnel++;

    const otherStatesRaw = pickStr(flat, ['other_states_count']);
    if (otherStatesRaw && Number(otherStatesRaw) > 0) crossStatePersonnel++;

    incMap(roadCounts, pickStr(flat, ['B10_road']));
    const barriersRaw = pickStr(flat, ['B10_barriers']);
    if (barriersRaw) {
      for (const b of barriersRaw.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)) {
        incMap(barrierCounts, b);
      }
    }

    // Finance, Banking & Contracts (Sections A, L, M)
    incMap(contractCounts, pickStr(flat, ['A00_contract_type']));
    if (pickStr(flat, ['A00_wfp_id'])) wfpIdCount++;
    const hasContractVal = (pickStr(flat, ['M01_has_contract']) ?? '').toLowerCase();
    if (['yes', 'true', '1', 'ok'].includes(hasContractVal)) activeContractCount++;

    incMap(bankCounts, pickStr(flat, ['L01']));
    incMap(mobileMoneyCounts, pickStr(flat, ['L06_provider']));
    if (pickStr(flat, ['L07_proxy_name', 'L07_proxy_bank', 'L07_proxy_id'])) {
      proxyAccounts.push(rec);
    }

    // Compliance, Vetting & COI (Section N)
    const coiVal = (pickStr(flat, ['N02_coi_has']) ?? '').toLowerCase();
    if (['yes', 'true', '1'].includes(coiVal)) coiFlagged.push(rec);
    const vetVal = (pickStr(flat, ['N01_vetting_history']) ?? '').toLowerCase();
    if (['yes', 'true', '1'].includes(vetVal)) vettingFlagged.push(rec);

    for (const ds of declSpecs) {
      const val = (pickStr(flat, ds.keys) ?? '').toLowerCase();
      if (['ok', 'yes', 'true', '1', 'agree', 'agreed', 'confirmed'].includes(val)) {
        declConfirmed.set(ds.id, (declConfirmed.get(ds.id) ?? 0) + 1);
      }
    }

    // Reachability & Audit (Section D + start/end/deviceid)
    const waSame = (pickStr(flat, ['D00_wa_same']) ?? '').toLowerCase();
    if (['yes', 'true', '1'].includes(waSame) || pickStr(flat, ['D00_wa_full', 'D00_wa'])) {
      whatsappCount++;
    }
    const hasEmailVal = (pickStr(flat, ['D02_has_email']) ?? '').toLowerCase();
    if (['yes', 'true', '1'].includes(hasEmailVal) || pickStr(flat, ['D02']) || rec.email) {
      emailCount++;
    }
    if (pickStr(flat, ['D04', 'D05_full', 'D05'])) {
      emergencyContactCount++;
    }

    const startStr = pickStr(flat, ['start']);
    const endStr = pickStr(flat, ['end']);
    if (startStr && endStr) {
      const diffMin = (new Date(endStr).getTime() - new Date(startStr).getTime()) / 60_000;
      if (Number.isFinite(diffMin) && diffMin > 0.05 && diffMin <= 240) {
        durationSumMin += diffMin;
        durationCount++;
        if (diffMin < 2) speederRecords.push(rec);
      }
    }

    const devId = pickStr(flat, ['deviceid']);
    if (devId) {
      const list = byDeviceId.get(devId) ?? [];
      list.push(rec);
      byDeviceId.set(devId, list);
    }
  }

  const sharedDeviceGroups = [...byDeviceId.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([deviceId, list]) => ({ deviceId, count: list.length, records: list }))
    .sort((a, b) => b.count - a.count);

  const formInsights: OdkFormInsights = {
    surgeAndAccess: {
      multiLocalityPersonnel,
      crossStatePersonnel,
      surgeLocalitiesCount: surgeLocalitiesSet.size,
      roadConditions: toSortedList(roadCounts),
      accessBarriers: toSortedList(barrierCounts),
    },
    financeAndContracts: {
      contractTypes: toSortedList(contractCounts),
      wfpIdCount,
      wfpIdPct: streamPct(wfpIdCount),
      activeContractCount,
      activeContractPct: streamPct(activeContractCount),
      banks: toSortedList(bankCounts),
      mobileMoneyProviders: toSortedList(mobileMoneyCounts),
      proxyAccounts,
    },
    riskAndDeclarations: {
      coiFlagged,
      vettingFlagged,
      declarations: declSpecs.map(ds => {
        const count = declConfirmed.get(ds.id) ?? 0;
        return { id: ds.id, label: ds.label, count, pct: streamPct(count) };
      }),
    },
    reachabilityAndAudit: {
      whatsappCount,
      whatsappPct: streamPct(whatsappCount),
      emailCount,
      emailPct: streamPct(emailCount),
      emergencyContactCount,
      emergencyContactPct: streamPct(emergencyContactCount),
      avgCompletionMinutes: durationCount > 0 ? Number((durationSumMin / durationCount).toFixed(1)) : null,
      speederRecords,
      sharedDeviceGroups,
    },
  };

  let submittedToday = 0;
  let submittedLast7d = 0;
  let submittedLast30d = 0;
  const byDay = new Map<string, number>();

  for (const s of stream) {
    if (!s.timestamp) continue;
    const ms = new Date(s.timestamp).getTime();
    if (!Number.isFinite(ms)) continue;
    if (ms >= todayMs) submittedToday++;
    if (ms >= d7Ms) submittedLast7d++;
    if (ms >= d30Ms) submittedLast30d++;
    const day = s.timestamp.slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }

  const dailyAvg7d = Number((submittedLast7d / 7).toFixed(1));
  const remainingTarget = Math.max(0, analysis.totals.totalTarget - analysis.totals.totalPersonnel);
  const projectedDaysToTarget =
    remainingTarget > 0 && dailyAvg7d > 0 ? Math.ceil(remainingTarget / dailyAvg7d) : null;

  let running = 0;
  const burnUpSeries: BurnUpPoint[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([date, daily]) => {
      running += daily;
      return { date, daily, cumulative: running, target: analysis.totals.totalTarget };
    });

  // 3. AO Leaderboard
  const aoLeaderboard: AoLeaderboardRow[] = analysis.hubs.map(h => {
    const hubRecs = records.filter(r => r.resolvedHubId === h.hubId);
    const hubReady = hubRecs.filter(r => byRecordId.get(r.id)?.isReady).length;
    const worstState = [...h.states].sort((a, b) => (b.shortfall - a.shortfall) || (b.criticalGapLocalities - a.criticalGapLocalities))[0];
    return {
      hubId: h.hubId,
      hubName: h.hubName,
      color: hubColorMap.get(h.hubId) ?? '#2563eb',
      active: h.actualTotal,
      target: h.targetTotal,
      shortfall: h.shortfall,
      coveragePct: h.coveragePct,
      readyCount: hubReady,
      readyPct: hubRecs.length > 0 ? Math.round((hubReady / hubRecs.length) * 100) : 0,
      topGapState: worstState?.stateName ?? null,
      topGapCount: worstState ? (worstState.shortfall > 0 ? worstState.shortfall : worstState.criticalGapLocalities) : 0,
    };
  });

  // 4. Ranked State Priority Gaps
  const rankedStateGaps = [...analysis.states]
    .map(st => ({
      stateId: st.stateId,
      stateName: st.stateName,
      hubId: st.hubId,
      hubName: st.hubName,
      color: hubColorMap.get(st.hubId) ?? '#2563eb',
      active: st.actualTotal,
      target: st.targetTotal,
      shortfall: st.shortfall,
      coveragePct: st.coveragePct,
      criticalGaps: st.criticalGapLocalities,
    }))
    .sort((a, b) => (b.shortfall - a.shortfall) || (a.coveragePct - b.coveragePct) || (b.criticalGaps - a.criticalGaps));

  // 5. Data Quality Issues
  const dupIdRecs = [...byNationalId.values()].filter(g => g.length > 1).flat();
  const dupPhoneRecs = [...byPhone.values()].filter(g => g.length > 1).flat();

  const issues: DataQualityIssue[] = [
    {
      id: 'dup-national-id',
      title: 'Duplicate National IDs (B04)',
      severity: 'high',
      description: 'Multiple records share the same National ID number.',
      count: dupIdRecs.length,
      records: dupIdRecs,
    },
    {
      id: 'dup-phone',
      title: 'Duplicate Phone Numbers',
      severity: 'high',
      description: 'Multiple records share the same mobile number.',
      count: dupPhoneRecs.length,
      records: dupPhoneRecs,
    },
    {
      id: 'inactive-bank',
      title: 'Missing / Inactive Bank Account',
      severity: 'medium',
      description: 'Personnel without an active bank account cannot be paid smoothly.',
      count: inactiveBankRecs.length,
      records: inactiveBankRecs,
    },
    {
      id: 'missing-id-photo',
      title: 'Missing ID Photo Attachment',
      severity: 'medium',
      description: 'No ID image found in K00 or K01.',
      count: missingIdRecs.length,
      records: missingIdRecs,
    },
    {
      id: 'missing-gps',
      title: 'Missing GPS Coordinates (B09)',
      severity: 'info',
      description: 'Submission has no exact geopoint and falls back to state center.',
      count: missingGpsRecs.length,
      records: missingGpsRecs,
    },
    {
      id: 'coi-or-vetting',
      title: 'COI or Vetting History Disclosed',
      severity: 'high',
      description: 'Personnel reported a Conflict of Interest (N02) or Vetting History (N01) requiring HR/Compliance review.',
      count: coiFlagged.length + vettingFlagged.length,
      records: [...new Map([...coiFlagged, ...vettingFlagged].map(r => [r.id, r])).values()],
    },
    {
      id: 'proxy-bank',
      title: 'Proxy / Third-Party Bank Account',
      severity: 'medium',
      description: 'Payment routed to a proxy account (Section L07) — requires Finance verification.',
      count: proxyAccounts.length,
      records: proxyAccounts,
    },
    {
      id: 'speeder-submission',
      title: 'Rushed Submission (< 2 min)',
      severity: 'info',
      description: 'Form completed in under 2 minutes (end − start); verify data accuracy.',
      count: speederRecords.length,
      records: speederRecords,
    },
  ];

  const totalFlags = issues.reduce((s, i) => s + i.count, 0);
  const flaggedUnique = new Set(issues.flatMap(i => i.records.map(r => r.id))).size;
  const healthScorePct = total > 0 ? Math.max(0, Math.round(((total - flaggedUnique) / total) * 100)) : 100;

  return {
    velocity: { submittedToday, submittedLast7d, submittedLast30d, dailyAvg7d, projectedDaysToTarget },
    readiness: {
      readyCount,
      readyPct: pct(readyCount),
      avgScorePct: total > 0 ? Math.round(scoreSum / total) : 0,
      byRecordId,
      funnel: [
        { stage: 'Total Synced', count: total, pct: total > 0 ? 100 : 0, color: '#0F2041' },
        { stage: 'ID Uploaded', count: idCount, pct: pct(idCount), color: '#2563eb' },
        { stage: 'Active Bank Account', count: bankCount, pct: pct(bankCount), color: '#0d9488' },
        { stage: 'PSEA & Declarations', count: declCount, pct: pct(declCount), color: '#7c3aed' },
        { stage: 'Signed & Ready to Deploy', count: readyCount, pct: pct(readyCount), color: '#059669' },
      ],
    },
    aoLeaderboard,
    burnUpSeries,
    rankedStateGaps,
    trainingCerts: [...certCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    languages: [...langCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    submissionTypes: { newCount, updateCount, unknownCount },
    dataQuality: { healthScorePct, totalFlags, issues },
    formInsights,
  };
}

/**
 * Slices a full CoverageGapAnalysis down to a selected Area Office (hubFilter)
 * and/or State (stateFilter) with freshly recomputed totals for Power BI-style
 * cross-filtering across KPI cards, charts, readiness funnel, and data quality.
 */
export function sliceCoverageAnalysis(
  analysis: CoverageGapAnalysis,
  hubFilter: string,
  stateFilter: string,
): CoverageGapAnalysis {
  if (hubFilter === '__all__' && stateFilter === '__all__') {
    return analysis;
  }

  const hubs = analysis.hubs
    .filter(h => hubFilter === '__all__' || h.hubId === hubFilter)
    .map(h => {
      const states = h.states.filter(st => stateFilter === '__all__' || st.stateId === stateFilter);
      const actualTotal = states.reduce((s, st) => s + st.actualTotal, 0);
      const targetTotal = states.reduce((s, st) => s + st.targetTotal, 0);
      const shortfall = states.reduce((s, st) => s + st.shortfall, 0);
      const coveredLocalities = states.reduce((s, st) => s + st.coveredLocalities, 0);
      const understaffedLocalities = states.reduce((s, st) => s + st.understaffedLocalities, 0);
      const criticalGapLocalities = states.reduce((s, st) => s + st.criticalGapLocalities, 0);
      const totalLocalities = states.reduce((s, st) => s + st.totalLocalities, 0);
      const coveragePct =
        targetTotal > 0
          ? Math.min(100, Math.round((actualTotal / targetTotal) * 100))
          : totalLocalities > 0
            ? Math.round(((coveredLocalities + understaffedLocalities) / totalLocalities) * 100)
            : 0;
      const status =
        actualTotal === 0
          ? ('critical_gap' as const)
          : criticalGapLocalities > 0 || understaffedLocalities > 0
            ? ('understaffed' as const)
            : ('covered' as const);
      return {
        ...h,
        states,
        actualTotal,
        targetTotal,
        shortfall,
        coveragePct,
        status,
        coveredLocalities,
        understaffedLocalities,
        criticalGapLocalities,
        totalLocalities,
      };
    })
    .filter(h => h.states.length > 0);

  const states = hubs.flatMap(h => h.states);
  const localities = states.flatMap(st => st.localities);
  const resolvedRecords = analysis.resolvedRecords.filter(r => {
    if (hubFilter !== '__all__' && r.resolvedHubId !== hubFilter) return false;
    if (stateFilter !== '__all__' && r.resolvedStateId !== stateFilter) return false;
    return true;
  });

  const totalPersonnel = resolvedRecords.length;
  const totalTarget = states.reduce((s, st) => s + st.targetTotal, 0);
  const totalShortfall = states.reduce((s, st) => s + st.shortfall, 0);
  const coveredLocalities = localities.filter(l => l.status === 'covered').length;
  const understaffedLocalities = localities.filter(l => l.status === 'understaffed').length;
  const criticalGapLocalities = localities.filter(l => l.status === 'critical_gap').length;
  const overallCoveragePct =
    totalTarget > 0
      ? Math.min(100, Math.round((totalPersonnel / totalTarget) * 100))
      : localities.length > 0
        ? Math.round(((coveredLocalities + understaffedLocalities) / localities.length) * 100)
        : 0;

  let supervisors = 0;
  let coordinators = 0;
  let enumerators = 0;
  for (const r of resolvedRecords) {
    const role = (r.role ?? '').toLowerCase();
    if (role.includes('supervisor') || role.includes('team lead') || role.includes('lead')) supervisors += 1;
    else if (role.includes('coordinator') || role.includes('focal')) coordinators += 1;
    else if (role.includes('enumerator') || role.includes('collector') || role.includes('monitor') || role.includes('tpm')) enumerators += 1;
  }

  return {
    hubs,
    states,
    localities,
    resolvedRecords,
    unmatchedRecords: analysis.unmatchedRecords,
    totals: {
      totalPersonnel,
      totalTarget,
      totalShortfall,
      overallCoveragePct,
      hubsWithTeam: hubs.filter(h => h.actualTotal > 0).length,
      totalHubs: hubs.length,
      statesWithTeam: states.filter(st => st.actualTotal > 0).length,
      totalStates: states.length,
      coveredLocalities,
      understaffedLocalities,
      criticalGapLocalities,
      totalLocalities: localities.length,
      supervisors,
      coordinators,
      enumerators,
    },
  };
}
