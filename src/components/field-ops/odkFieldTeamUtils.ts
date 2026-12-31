import { addDemographicsSheet, addDemographicsTable, experienceLabel, readExperience, readGender } from './odkDemographics';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  hubs,
  normalizeHubId,
  sudanStates,
  type SudanState,
} from '@/data/sudanStates';

export interface OdkHubConfig {
  id: string;
  name: string;
  color: string;
  states: string[];
}

export const DEFAULT_ODK_HUB_COLORS: Record<string, string> = {
  'country-office': '#2563eb',
  'kassala-hub': '#0d9488',
  'kosti-hub': '#d97706',
  'forchana-hub': '#9333ea',
  'dongola-hub': '#e11d48',
};

export function getEffectiveOdkHubs(config: OdkSyncConfig | null | undefined): OdkHubConfig[] {
  const raw = config?.hub_config;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((h, idx) => ({
      id: String(h.id || `hub-${idx + 1}`),
      name: String(h.name || `Hub ${idx + 1}`),
      color: String(h.color || '#2563eb'),
      states: Array.isArray(h.states) ? h.states.map(String) : [],
    }));
  }
  return hubs.map(h => ({
    id: h.id,
    name: h.name,
    color: DEFAULT_ODK_HUB_COLORS[h.id] ?? '#2563eb',
    states: [...h.states],
  }));
}

export interface OdkSyncConfig {
  id: string;
  slug: string;
  display_name: string;
  base_url: string;
  project_id: number;
  form_id: string;
  entity_list_name: string | null;
  sync_entities: boolean;
  sync_submissions: boolean;
  auto_sync_enabled: boolean;
  auto_sync_interval_minutes: number;
  field_mapping: Record<string, string>;
  discovered_fields: string[];
  hub_config?: OdkHubConfig[];
  state_targets?: Record<string, number>;
  last_sync_at: string | null;
  last_sync_status: 'success' | 'partial' | 'error' | null;
  last_sync_message: string | null;
  last_entity_count: number;
  last_submission_count: number;
}

export interface OdkPersonnelRecord {
  id: string;
  source: 'entity' | 'submission';
  external_id: string;
  full_name: string | null;
  hub_raw: string | null;
  state_raw: string | null;
  locality_raw: string | null;
  hub_id: string | null;
  state_id: string | null;
  locality_id: string | null;
  role: string | null;
  gender: string | null;
  pactExperience?: string | null;
  phone: string | null;
  email: string | null;
  employment_status: string | null;
  review_state?: string | null;
  submitter_name?: string | null;
  timestamp: string | null;
  raw_data: Record<string, unknown>;
}

export interface OdkTargetRecord {
  id?: string;
  config_id: string;
  hub_id: string;
  state_id: string;
  locality_id: string;
  target_total: number;
  target_supervisors: number;
  target_coordinators: number;
  target_enumerators: number;
  notes?: string | null;
}

export interface OdkSyncRun {
  id: string;
  trigger_type: 'manual' | 'scheduled' | 'test';
  status: 'running' | 'success' | 'partial' | 'error';
  entities_synced: number;
  submissions_synced: number;
  duration_ms: number | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export type CoverageStatus = 'covered' | 'understaffed' | 'critical_gap';

export interface ResolvedPersonnelRecord extends OdkPersonnelRecord {
  resolvedHubId: string | null;
  resolvedHubName: string;
  resolvedStateId: string | null;
  resolvedStateName: string;
  resolvedLocalityId: string | null;
  resolvedLocalityName: string;
  roleBucket: 'supervisor' | 'coordinator' | 'enumerator' | 'other';
  genderBucket: 'male' | 'female' | 'other';
}

export interface LocalityGapRow {
  hubId: string;
  hubName: string;
  stateId: string;
  stateName: string;
  stateNameAr?: string;
  localityId: string;
  localityName: string;
  localityNameAr?: string;
  actualTotal: number;
  targetTotal: number;
  shortfall: number;
  coveragePct: number;
  status: CoverageStatus;
  supervisors: number;
  coordinators: number;
  enumerators: number;
  otherRoles: number;
  maleCount: number;
  femaleCount: number;
  targetSupervisors: number;
  targetCoordinators: number;
  targetEnumerators: number;
  records: ResolvedPersonnelRecord[];
}

export interface StateGapRow {
  hubId: string;
  hubName: string;
  stateId: string;
  stateName: string;
  stateNameAr?: string;
  actualTotal: number;
  targetTotal: number;
  shortfall: number;
  coveragePct: number;
  status: CoverageStatus;
  coveredLocalities: number;
  understaffedLocalities: number;
  criticalGapLocalities: number;
  totalLocalities: number;
  supervisors: number;
  coordinators: number;
  enumerators: number;
  maleCount: number;
  femaleCount: number;
  localities: LocalityGapRow[];
}

export interface HubGapRow {
  hubId: string;
  hubName: string;
  actualTotal: number;
  targetTotal: number;
  shortfall: number;
  coveragePct: number;
  status: CoverageStatus;
  coveredLocalities: number;
  understaffedLocalities: number;
  criticalGapLocalities: number;
  totalLocalities: number;
  states: StateGapRow[];
}

export interface CoverageGapAnalysis {
  hubs: HubGapRow[];
  states: StateGapRow[];
  localities: LocalityGapRow[];
  resolvedRecords: ResolvedPersonnelRecord[];
  unmatchedRecords: ResolvedPersonnelRecord[];
  totals: {
    totalPersonnel: number;
    totalTarget: number;
    totalShortfall: number;
    overallCoveragePct: number;
    hubsWithTeam: number;
    totalHubs: number;
    statesWithTeam: number;
    totalStates: number;
    coveredLocalities: number;
    understaffedLocalities: number;
    criticalGapLocalities: number;
    totalLocalities: number;
    maleCount: number;
    femaleCount: number;
    supervisors: number;
    coordinators: number;
    enumerators: number;
  };
}

function cleanKey(raw: string | null | undefined): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/['’`\-_./]/g, ' ')
    .replace(/\b(state|locality|hub|al|el|aj)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STATE_ALIASES: Record<string, string> = {
  'khartoum': 'khartoum',
  'gezira': 'gezira',
  'gazira': 'gezira',
  'jazira': 'gezira',
  'jazirah': 'gezira',
  'red sea': 'red-sea',
  'port sudan': 'red-sea',
  'kassala': 'kassala',
  'gedaref': 'gedaref',
  'gadarif': 'gedaref',
  'qadarif': 'gedaref',
  'sennar': 'sennar',
  'sinnar': 'sennar',
  'blue nile': 'blue-nile',
  'white nile': 'white-nile',
  'river nile': 'river-nile',
  'nahr nil': 'river-nile',
  'northern': 'northern',
  'shamalia': 'northern',
  'north kordofan': 'north-kordofan',
  'south kordofan': 'south-kordofan',
  'west kordofan': 'west-kordofan',
  'north darfur': 'north-darfur',
  'south darfur': 'south-darfur',
  'west darfur': 'west-darfur',
  'central darfur': 'central-darfur',
  'east darfur': 'east-darfur',
};

export function resolveSudanState(raw: string | null | undefined): SudanState | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  // Direct id/code/name/Arabic match
  const exact = sudanStates.find(
    s =>
      s.id === lower ||
      s.code.toLowerCase() === lower ||
      s.name.toLowerCase() === lower ||
      s.nameAr === trimmed,
  );
  if (exact) return exact;

  const cleaned = cleanKey(trimmed);
  if (STATE_ALIASES[cleaned]) {
    return sudanStates.find(s => s.id === STATE_ALIASES[cleaned]) ?? null;
  }

  for (const s of sudanStates) {
    const sClean = cleanKey(s.name);
    if (sClean === cleaned || (cleaned.length >= 4 && (sClean.includes(cleaned) || cleaned.includes(sClean)))) {
      return s;
    }
  }
  return null;
}

export function resolveSudanLocality(
  rawLocality: string | null | undefined,
  stateHint?: SudanState | null,
): { state: SudanState; locality: SudanState['localities'][number] } | null {
  if (!rawLocality) return null;
  const trimmed = rawLocality.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const cleaned = cleanKey(trimmed);

  const statesToSearch = stateHint ? [stateHint, ...sudanStates.filter(s => s.id !== stateHint.id)] : sudanStates;

  // Pass 1: exact id, name, or Arabic name
  for (const st of statesToSearch) {
    const match = st.localities.find(
      l => l.id === lower || l.name.toLowerCase() === lower || l.nameAr === trimmed,
    );
    if (match) return { state: st, locality: match };
  }

  // Pass 2: normalized token match
  for (const st of statesToSearch) {
    const match = st.localities.find(l => {
      const lc = cleanKey(l.name);
      return lc === cleaned || (cleaned.length >= 4 && (lc.includes(cleaned) || cleaned.includes(lc)));
    });
    if (match) return { state: st, locality: match };
  }

  return null;
}

export function classifyRole(raw: string | null | undefined): 'supervisor' | 'coordinator' | 'enumerator' | 'other' {
  const s = (raw ?? '').toLowerCase();
  if (!s) return 'other';
  if (s.includes('supervis') || s.includes('team lead') || s.includes('leader') || s.includes('مشرف')) return 'supervisor';
  if (s.includes('coord') || s.includes('focal') || s.includes('منسق')) return 'coordinator';
  if (s.includes('enum') || s.includes('collector') || s.includes('monitor') || s.includes('interviewer') || s.includes('باحث') || s.includes('جامع')) return 'enumerator';
  return 'other';
}

export function classifyGender(raw: string | null | undefined): 'male' | 'female' | 'other' {
  const s = (raw ?? '').toLowerCase().trim();
  if (s === 'm' || s === 'male' || s === 'ذكر' || s.startsWith('male')) return 'male';
  if (s === 'f' || s === 'female' || s === 'أنثى' || s === 'انثى' || s.startsWith('female')) return 'female';
  return 'other';
}

function findRawLeaf(raw: Record<string, unknown> | undefined, leafNames: string[]): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const targets = new Set(leafNames.map(n => n.toLowerCase()));
  const stack: Record<string, unknown>[] = [raw];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const [k, v] of Object.entries(cur)) {
      if (k === '__system' || k.startsWith('@odata')) continue;
      if (targets.has(k.toLowerCase()) && typeof v === 'string' && v.trim()) {
        return v.trim();
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        stack.push(v as Record<string, unknown>);
      }
    }
  }
  return null;
}

export function resolvePersonnelRecord(record: OdkPersonnelRecord): ResolvedPersonnelRecord {
  const rawStateCandidate =
    (!record.state_raw || /^\d+$/.test(record.state_raw.trim()))
      ? (findRawLeaf(record.raw_data, ['B05_label', 'state_label', 'state_name']) ?? record.state_raw)
      : record.state_raw;
  const rawLocalityCandidate =
    (!record.locality_raw || /^\d+$/.test(record.locality_raw.trim()))
      ? (findRawLeaf(record.raw_data, ['B06_label', 'locality_label', 'locality_name']) ?? record.locality_raw)
      : record.locality_raw;
  const fullName =
    findRawLeaf(record.raw_data, ['B00', 'full_name', 'staff_name']) ?? record.full_name;
  const phone =
    record.phone ?? findRawLeaf(record.raw_data, ['D00_full', 'D00_wa_full', 'D00']);

  const stateFromRaw = resolveSudanState(record.state_id || rawStateCandidate);
  const locMatch = resolveSudanLocality(record.locality_id || rawLocalityCandidate, stateFromRaw);
  const resolvedState = stateFromRaw ?? locMatch?.state ?? null;
  const resolvedLocality = locMatch?.locality ?? null;

  let resolvedHubId = normalizeHubId(record.hub_id || record.hub_raw);
  if (!resolvedHubId && resolvedState) {
    const hubByState = hubs.find(h => h.states.includes(resolvedState.id));
    resolvedHubId = hubByState?.id ?? null;
  }
  const resolvedHub = resolvedHubId ? hubs.find(h => h.id === resolvedHubId) : null;

  return {
    ...record,
    full_name: fullName,
    phone,
    state_raw: rawStateCandidate,
    locality_raw: rawLocalityCandidate,
    resolvedHubId: resolvedHub?.id ?? null,
    resolvedHubName: resolvedHub?.name ?? record.hub_raw ?? 'Unassigned Hub',
    resolvedStateId: resolvedState?.id ?? null,
    resolvedStateName: resolvedState?.name ?? rawStateCandidate ?? 'Unassigned State',
    resolvedLocalityId: resolvedLocality?.id ?? null,
    resolvedLocalityName: resolvedLocality?.name ?? rawLocalityCandidate ?? 'Unassigned Locality',
    roleBucket: classifyRole(record.role),
    gender: readGender(record),
    pactExperience: readExperience(record),
    genderBucket: classifyGender(readGender(record)),
  };
}

export function computeCoverageGaps(
  records: OdkPersonnelRecord[],
  targets: OdkTargetRecord[],
  options?: { customHubs?: OdkHubConfig[]; stateTargets?: Record<string, number> },
): CoverageGapAnalysis {
  const activeHubs: OdkHubConfig[] =
    options?.customHubs && options.customHubs.length > 0
      ? options.customHubs
      : getEffectiveOdkHubs(null);
  const stateTargets = options?.stateTargets ?? {};

  // Build state -> custom hub lookup so reassigning a state updates everything
  const stateToHub = new Map<string, OdkHubConfig>();
  for (const h of activeHubs) {
    for (const sId of h.states) stateToHub.set(sId, h);
  }

  const resolvedRecords = records.map(r => {
    const base = resolvePersonnelRecord(r);
    if (base.resolvedStateId && stateToHub.has(base.resolvedStateId)) {
      const customHub = stateToHub.get(base.resolvedStateId)!;
      return { ...base, resolvedHubId: customHub.id, resolvedHubName: customHub.name };
    }
    return base;
  });

  const targetMap = new Map<string, OdkTargetRecord>();
  for (const t of targets) {
    targetMap.set(`${t.state_id}::${t.locality_id}`, t);
  }

  const byLocality = new Map<string, ResolvedPersonnelRecord[]>();
  const byStateOnly = new Map<string, ResolvedPersonnelRecord[]>();
  const unmatchedRecords: ResolvedPersonnelRecord[] = [];

  for (const rec of resolvedRecords) {
    if (rec.resolvedStateId && rec.resolvedLocalityId) {
      const key = `${rec.resolvedStateId}::${rec.resolvedLocalityId}`;
      const list = byLocality.get(key) ?? [];
      list.push(rec);
      byLocality.set(key, list);
    } else if (rec.resolvedStateId) {
      const list = byStateOnly.get(rec.resolvedStateId) ?? [];
      list.push(rec);
      byStateOnly.set(rec.resolvedStateId, list);
    } else {
      unmatchedRecords.push(rec);
    }
  }

  const allLocalities: LocalityGapRow[] = [];
  const allStates: StateGapRow[] = [];
  const hubRows: HubGapRow[] = [];

  for (const hub of activeHubs) {
    const hubStates: StateGapRow[] = [];

    for (const stateId of hub.states) {
      const st = sudanStates.find(s => s.id === stateId);
      if (!st) continue;

      const stateLocalities: LocalityGapRow[] = [];
      for (const loc of st.localities) {
        const key = `${st.id}::${loc.id}`;
        const locRecs = byLocality.get(key) ?? [];
        const t = targetMap.get(key);
        const actualTotal = locRecs.length;
        const targetTotal = t?.target_total ?? 0;
        const shortfall = Math.max(0, targetTotal - actualTotal);
        const status: CoverageStatus =
          actualTotal === 0
            ? 'critical_gap'
            : targetTotal > 0 && actualTotal < targetTotal
              ? 'understaffed'
              : 'covered';
        const coveragePct =
          targetTotal > 0
            ? Math.min(100, Math.round((actualTotal / targetTotal) * 100))
            : actualTotal > 0
              ? 100
              : 0;

        const row: LocalityGapRow = {
          hubId: hub.id,
          hubName: hub.name,
          stateId: st.id,
          stateName: st.name,
          stateNameAr: st.nameAr,
          localityId: loc.id,
          localityName: loc.name,
          localityNameAr: loc.nameAr,
          actualTotal,
          targetTotal,
          shortfall,
          coveragePct,
          status,
          supervisors: locRecs.filter(r => r.roleBucket === 'supervisor').length,
          coordinators: locRecs.filter(r => r.roleBucket === 'coordinator').length,
          enumerators: locRecs.filter(r => r.roleBucket === 'enumerator').length,
          otherRoles: locRecs.filter(r => r.roleBucket === 'other').length,
          maleCount: locRecs.filter(r => r.genderBucket === 'male').length,
          femaleCount: locRecs.filter(r => r.genderBucket === 'female').length,
          targetSupervisors: t?.target_supervisors ?? 0,
          targetCoordinators: t?.target_coordinators ?? 0,
          targetEnumerators: t?.target_enumerators ?? 0,
          records: locRecs,
        };
        stateLocalities.push(row);
        allLocalities.push(row);
      }

      const stateExtraRecs = byStateOnly.get(st.id) ?? [];
      const stActual = stateLocalities.reduce((s, l) => s + l.actualTotal, 0) + stateExtraRecs.length;
      const locTargetSum = stateLocalities.reduce((s, l) => s + l.targetTotal, 0);
      const stateTargetOverride = Math.max(0, Number(stateTargets[st.id] ?? 0) || 0);
      const stTarget = stateTargetOverride > 0 ? Math.max(stateTargetOverride, locTargetSum) : locTargetSum;
      const stShortfall =
        stateTargetOverride > 0
          ? Math.max(0, stTarget - stActual)
          : stateLocalities.reduce((s, l) => s + l.shortfall, 0);
      const coveredLocs = stateLocalities.filter(l => l.status === 'covered').length;
      const understaffedLocs = stateLocalities.filter(l => l.status === 'understaffed').length;
      const criticalLocs = stateLocalities.filter(l => l.status === 'critical_gap').length;
      const stStatus: CoverageStatus =
        stActual === 0
          ? 'critical_gap'
          : stateTargetOverride > 0
            ? stActual >= stTarget
              ? 'covered'
              : 'understaffed'
            : criticalLocs > 0 || understaffedLocs > 0
              ? 'understaffed'
              : 'covered';
      const stPct =
        stTarget > 0
          ? Math.min(100, Math.round((stActual / stTarget) * 100))
          : stateLocalities.length > 0
            ? Math.round(((coveredLocs + understaffedLocs) / stateLocalities.length) * 100)
            : 0;

      const stateRow: StateGapRow = {
        hubId: hub.id,
        hubName: hub.name,
        stateId: st.id,
        stateName: st.name,
        stateNameAr: st.nameAr,
        actualTotal: stActual,
        targetTotal: stTarget,
        shortfall: stShortfall,
        coveragePct: stPct,
        status: stStatus,
        coveredLocalities: coveredLocs,
        understaffedLocalities: understaffedLocs,
        criticalGapLocalities: criticalLocs,
        totalLocalities: stateLocalities.length,
        supervisors: stateLocalities.reduce((s, l) => s + l.supervisors, 0) + stateExtraRecs.filter(r => r.roleBucket === 'supervisor').length,
        coordinators: stateLocalities.reduce((s, l) => s + l.coordinators, 0) + stateExtraRecs.filter(r => r.roleBucket === 'coordinator').length,
        enumerators: stateLocalities.reduce((s, l) => s + l.enumerators, 0) + stateExtraRecs.filter(r => r.roleBucket === 'enumerator').length,
        maleCount: stateLocalities.reduce((s, l) => s + l.maleCount, 0) + stateExtraRecs.filter(r => r.genderBucket === 'male').length,
        femaleCount: stateLocalities.reduce((s, l) => s + l.femaleCount, 0) + stateExtraRecs.filter(r => r.genderBucket === 'female').length,
        localities: stateLocalities,
      };
      hubStates.push(stateRow);
      allStates.push(stateRow);
    }

    const hActual = hubStates.reduce((s, st) => s + st.actualTotal, 0);
    const hTarget = hubStates.reduce((s, st) => s + st.targetTotal, 0);
    const hShortfall = hubStates.reduce((s, st) => s + st.shortfall, 0);
    const hCovered = hubStates.reduce((s, st) => s + st.coveredLocalities, 0);
    const hUnder = hubStates.reduce((s, st) => s + st.understaffedLocalities, 0);
    const hCrit = hubStates.reduce((s, st) => s + st.criticalGapLocalities, 0);
    const hTotalLocs = hubStates.reduce((s, st) => s + st.totalLocalities, 0);
    const hStatus: CoverageStatus =
      hActual === 0
        ? 'critical_gap'
        : hCrit > 0 || hUnder > 0
          ? 'understaffed'
          : 'covered';
    const hPct =
      hTarget > 0
        ? Math.min(100, Math.round((hActual / hTarget) * 100))
        : hTotalLocs > 0
          ? Math.round(((hCovered + hUnder) / hTotalLocs) * 100)
          : 0;

    hubRows.push({
      hubId: hub.id,
      hubName: hub.name,
      actualTotal: hActual,
      targetTotal: hTarget,
      shortfall: hShortfall,
      coveragePct: hPct,
      status: hStatus,
      coveredLocalities: hCovered,
      understaffedLocalities: hUnder,
      criticalGapLocalities: hCrit,
      totalLocalities: hTotalLocs,
      states: hubStates,
    });
  }

  const totalPersonnel = resolvedRecords.length;
  const totalTarget = allStates.reduce((s, st) => s + st.targetTotal, 0);
  const totalShortfall = allStates.reduce((s, st) => s + st.shortfall, 0);
  const coveredLocalities = allLocalities.filter(l => l.status === 'covered').length;
  const understaffedLocalities = allLocalities.filter(l => l.status === 'understaffed').length;
  const criticalGapLocalities = allLocalities.filter(l => l.status === 'critical_gap').length;
  const overallCoveragePct =
    totalTarget > 0
      ? Math.min(100, Math.round((totalPersonnel / totalTarget) * 100))
      : allLocalities.length > 0
        ? Math.round(((coveredLocalities + understaffedLocalities) / allLocalities.length) * 100)
        : 0;

  return {
    hubs: hubRows,
    states: allStates,
    localities: allLocalities,
    resolvedRecords,
    unmatchedRecords,
    totals: {
      totalPersonnel,
      totalTarget,
      totalShortfall,
      overallCoveragePct,
      hubsWithTeam: hubRows.filter(h => h.actualTotal > 0).length,
      totalHubs: hubRows.length,
      statesWithTeam: allStates.filter(s => s.actualTotal > 0).length,
      totalStates: allStates.length,
      coveredLocalities,
      understaffedLocalities,
      criticalGapLocalities,
      totalLocalities: allLocalities.length,
      maleCount: resolvedRecords.filter(r => r.genderBucket === 'male').length,
      femaleCount: resolvedRecords.filter(r => r.genderBucket === 'female').length,
      supervisors: resolvedRecords.filter(r => r.roleBucket === 'supervisor').length,
      coordinators: resolvedRecords.filter(r => r.roleBucket === 'coordinator').length,
      enumerators: resolvedRecords.filter(r => r.roleBucket === 'enumerator').length,
    },
  };
}

export async function exportOdkGapReportExcel(
  analysis: CoverageGapAnalysis,
  formTitle = 'PACT Field Team Personnel Coverage & Gap Report',
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PACT Command Center';
  wb.created = new Date();

  const navy = 'FF1E3A5F';
  const teal = 'FF0F766E';
  const borderColor = 'FFCBD5E1';
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: borderColor } },
    left: { style: 'thin', color: { argb: borderColor } },
    bottom: { style: 'thin', color: { argb: borderColor } },
    right: { style: 'thin', color: { argb: borderColor } },
  };

  // Sheet 1: Hub & State Summary
  const summaryWs = wb.addWorksheet('Hub & State Summary', { views: [{ showGridLines: false }] });
  summaryWs.columns = [
    { width: 26 },
    { width: 22 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 14 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
  ];
  const sTitle = summaryWs.addRow([formTitle]);
  summaryWs.mergeCells(1, 1, 1, 9);
  sTitle.height = 26;
  sTitle.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } };
  sTitle.getCell(1).font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  sTitle.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

  const sMeta = summaryWs.addRow([
    `Generated: ${new Date().toLocaleString()}   |   Total Personnel: ${analysis.totals.totalPersonnel}   |   Target: ${analysis.totals.totalTarget}   |   Critical Gap Localities (0 Staff): ${analysis.totals.criticalGapLocalities}`,
  ]);
  summaryWs.mergeCells(2, 1, 2, 9);
  sMeta.height = 19;
  sMeta.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D5282' } };
  sMeta.getCell(1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FFFFFFFF' } };
  sMeta.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

  const sHead = summaryWs.addRow([
    'Hub',
    'State',
    'Active Team',
    'Target',
    'Shortfall',
    'Coverage %',
    'Covered Locs',
    'Understaffed Locs',
    'Critical Gaps (0)',
  ]);
  sHead.height = 22;
  sHead.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: teal } };
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = thinBorder;
  });

  for (const st of analysis.states) {
    const row = summaryWs.addRow([
      st.hubName,
      st.stateName,
      st.actualTotal,
      st.targetTotal,
      st.shortfall,
      `${st.coveragePct}%`,
      st.coveredLocalities,
      st.understaffedLocalities,
      st.criticalGapLocalities,
    ]);
    row.eachCell((c, idx) => {
      c.border = thinBorder;
      c.font = { name: 'Calibri', size: 10 };
      c.alignment = { vertical: 'middle', horizontal: idx <= 2 ? 'left' : 'center' };
      if (idx === 9 && st.criticalGapLocalities > 0) {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
      }
    });
  }

  // Bold TOTAL / OVERALL summary row
  const totRow = summaryWs.addRow([
    'TOTAL / OVERALL',
    `${analysis.states.length} States`,
    analysis.totals.totalPersonnel,
    analysis.totals.totalTarget,
    analysis.totals.totalShortfall,
    `${analysis.totals.overallCoveragePct}%`,
    analysis.totals.coveredLocalities,
    analysis.totals.understaffedLocalities,
    analysis.totals.criticalGapLocalities,
  ]);
  totRow.height = 22;
  totRow.eachCell((c, idx) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: navy } };
    c.alignment = { vertical: 'middle', horizontal: idx <= 2 ? 'left' : 'center' };
    c.border = thinBorder;
  });

  // Sheet 2: Locality Gap Matrix (all 189 localities)
  const locWs = wb.addWorksheet('Locality Gap Matrix', { views: [{ showGridLines: false }] });
  locWs.columns = [
    { width: 22 },
    { width: 18 },
    { width: 24 },
    { width: 16 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 10 },
    { width: 10 },
  ];
  const lHead = locWs.addRow([
    'Hub',
    'State',
    'Locality',
    'Status',
    'Active Team',
    'Target',
    'Shortfall',
    'Coverage %',
    'Supervisors',
    'Coordinators',
    'Enumerators',
    'Male',
    'Female',
  ]);
  lHead.height = 22;
  lHead.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: teal } };
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
    c.border = thinBorder;
  });

  for (const l of analysis.localities) {
    const statusLabel =
      l.status === 'critical_gap' ? 'Critical Gap (0)' : l.status === 'understaffed' ? 'Understaffed' : 'Covered';
    const row = locWs.addRow([
      l.hubName,
      l.stateName,
      l.localityName,
      statusLabel,
      l.actualTotal,
      l.targetTotal,
      l.shortfall,
      `${l.coveragePct}%`,
      l.supervisors,
      l.coordinators,
      l.enumerators,
      l.maleCount,
      l.femaleCount,
    ]);
    row.eachCell((c, idx) => {
      c.border = thinBorder;
      c.font = { name: 'Calibri', size: 9.5 };
      c.alignment = { vertical: 'middle', horizontal: idx <= 3 ? 'left' : 'center' };
      if (idx === 4) {
        const bg =
          l.status === 'critical_gap' ? 'FFFEE2E2' : l.status === 'understaffed' ? 'FFFEF3C7' : 'FFDCFCE7';
        const fg =
          l.status === 'critical_gap' ? 'FFB91C1C' : l.status === 'understaffed' ? 'FFB45309' : 'FF15803D';
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: fg } };
      }
    });
  }

  // Sheet 3: Synced Personnel Roster
  const rosterWs = wb.addWorksheet('Personnel Roster', { views: [{ showGridLines: false }] });
  rosterWs.columns = [
    { width: 26 },
    { width: 20 },
    { width: 18 },
    { width: 22 },
    { width: 18 },
    { width: 11 },
    { width: 18 },
    { width: 24 },
    { width: 14 },
    { width: 28 },
  ];
  const rHead = rosterWs.addRow([
    'Full Name',
    'Hub',
    'State',
    'Locality',
    'Role',
    'Gender',
    'Phone',
    'Email',
    'Status',
    'PACT Experience',
  ]);
  rHead.height = 22;
  rHead.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } };
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.border = thinBorder;
  });

  for (const r of analysis.resolvedRecords) {
    const row = rosterWs.addRow([
      r.full_name ?? '—',
      r.resolvedHubName,
      r.resolvedStateName,
      r.resolvedLocalityName,
      r.role ?? '—',
      r.gender ?? '—',
      r.phone ?? '—',
      r.email ?? '—',
      r.employment_status ?? 'Active',
      experienceLabel(r),
    ]);
    row.eachCell(c => {
      c.border = thinBorder;
      c.font = { name: 'Calibri', size: 9.5 };
    });
  }

  addDemographicsSheet(wb, analysis.resolvedRecords);

  const buffer = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `PACT_ODK_Field_Team_Gap_Report_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

export function exportOdkGapReportPdf(
  analysis: CoverageGapAnalysis,
  title = 'PACT Field Team Coverage & Gap Report (ODK Live)',
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(30, 58, 95);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Generated ${new Date().toLocaleString()}   |   Personnel: ${analysis.totals.totalPersonnel}   |   Target: ${analysis.totals.totalTarget}   |   Covered Localities: ${analysis.totals.coveredLocalities}/${analysis.totals.totalLocalities}   |   Critical Gaps (0 Staff): ${analysis.totals.criticalGapLocalities}`,
    14,
    17.5,
  );

  autoTable(doc, {
    startY: 28,
    head: [['Hub', 'State', 'Active Team', 'Target', 'Shortfall', 'Coverage %', 'Covered Locs', 'Understaffed', 'Critical Gaps (0)']],
    body: analysis.states.map(st => [
      st.hubName,
      st.stateName,
      String(st.actualTotal),
      String(st.targetTotal),
      String(st.shortfall),
      `${st.coveragePct}%`,
      String(st.coveredLocalities),
      String(st.understaffedLocalities),
      String(st.criticalGapLocalities),
    ]),
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 118, 110] },
  });

  const gapLocalities = analysis.localities.filter(l => l.status !== 'covered');
  if (gapLocalities.length > 0) {
    doc.addPage();
    doc.setTextColor(30, 58, 95);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`Priority Gap Localities (${gapLocalities.length})`, 14, 14);
    autoTable(doc, {
      startY: 19,
      head: [['Hub', 'State', 'Locality', 'Status', 'Active Team', 'Target', 'Shortfall']],
      body: gapLocalities.map(l => [
        l.hubName,
        l.stateName,
        l.localityName,
        l.status === 'critical_gap' ? 'Critical Gap (0)' : 'Understaffed',
        String(l.actualTotal),
        String(l.targetTotal),
        String(l.shortfall),
      ]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 1.8 },
      headStyles: { fillColor: [185, 28, 28] },
    });
  }

  addDemographicsTable(doc, analysis.resolvedRecords);
  doc.save(`PACT_ODK_Field_Team_Gap_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ---------------------------------------------------------------------------
// Edge Function Invoker (supports canonical odk-field-team-sync + fallback)
// ---------------------------------------------------------------------------

async function extractEdgeFunctionError(error: any): Promise<string> {
  try {
    if (error?.context && typeof error.context.json === 'function') {
      const payload = await error.context.json();
      if (payload?.error) return String(payload.error);
      if (payload?.message) return String(payload.message);
    }
  } catch {
    // Ignore parse errors and fall back to error.message
  }
  return String(error?.message || 'Edge Function request failed.');
}

const PREFERRED_EDGE_FN_KEY = 'pact_odk_preferred_edge_fn';
let preferredOdkEdgeFn: string | null = (() => {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(PREFERRED_EDGE_FN_KEY) : null;
  } catch {
    return null;
  }
})();

export async function invokeOdkSyncFunction(
  supabaseClient: { functions: { invoke: (fn: string, opts: { body: Record<string, unknown> }) => Promise<{ data: any; error: any }> } },
  body: Record<string, unknown>,
): Promise<{ data: any; errorMessage: string | null }> {
  const defaultCandidates = ['odk-field-team-sync', 'swift-function'];
  const candidates = preferredOdkEdgeFn
    ? [preferredOdkEdgeFn, ...defaultCandidates.filter(c => c !== preferredOdkEdgeFn)]
    : defaultCandidates;
  let lastError = 'Edge Function request failed.';

  for (let i = 0; i < candidates.length; i++) {
    const fnName = candidates[i];
    const { data, error } = await supabaseClient.functions.invoke(fnName, { body });
    if (!error) {
      preferredOdkEdgeFn = fnName;
      try {
        if (typeof window !== 'undefined') window.localStorage.setItem(PREFERRED_EDGE_FN_KEY, fnName);
      } catch {
        // Ignore storage quota / privacy mode errors
      }
      if (data?.error) return { data, errorMessage: String(data.error) };
      return { data, errorMessage: null };
    }
    const msg = await extractEdgeFunctionError(error);
    // A 404 from our own function (e.g. a file missing in ODK) is a real answer, not a missing function
    const isMissingFn =
      msg.includes('Failed to send a request to the Edge Function') ||
      msg.includes('NOT_FOUND') ||
      msg.includes('Requested function was not found');
    // Don't let a fallback name that doesn't exist hide the first function's error
    if (i === 0 || !isMissingFn) lastError = msg;
    if (!isMissingFn) {
      preferredOdkEdgeFn = fnName; // it exists: try it first next time
      break;
    }
  }
  return { data: null, errorMessage: lastError };
}

// ---------------------------------------------------------------------------
// ODK Form Uploaded Documents & Media Extractor
// ---------------------------------------------------------------------------

export interface OdkSubmissionDocument {
  id: string;
  instanceId: string;
  record: ResolvedPersonnelRecord;
  fieldName: string;
  filename: string;
  kind: 'image' | 'pdf' | 'document';
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const PDF_EXT_RE = /\.pdf$/i;
const DOC_EXT_RE = /\.(pdf|jpe?g|png|webp|gif|bmp|docx?|xlsx?|pptx?|csv|txt|zip)$/i;

export function classifyDocKind(filename: string): 'image' | 'pdf' | 'document' {
  if (IMAGE_EXT_RE.test(filename)) return 'image';
  if (PDF_EXT_RE.test(filename)) return 'pdf';
  return 'document';
}

export function extractSubmissionDocuments(records: ResolvedPersonnelRecord[]): OdkSubmissionDocument[] {
  const docs: OdkSubmissionDocument[] = [];
  const seen = new Set<string>();

  for (const rec of records) {
    const instanceId = rec.external_id;
    const walk = (obj: unknown, prefix: string) => {
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (k === '__system' || k === 'meta' || k === 'audit' || k.startsWith('@odata')) continue;
        // The Update form's ID section only echoes earlier filenames; nothing is uploaded there
        if (k === 'SECTION_ID_PIN') continue;
        const path = prefix ? `${prefix}.${k}` : k;
        if (typeof v === 'string') {
          const val = v.trim();
          if (val.toLowerCase() === 'audit.csv') continue;
          if (val.length > 3 && val.length < 240 && !val.includes(' ') && DOC_EXT_RE.test(val)) {
            const dedupeKey = `${instanceId}::${val}`;
            if (!seen.has(dedupeKey)) {
              seen.add(dedupeKey);
              docs.push({
                id: dedupeKey,
                instanceId,
                record: rec,
                fieldName: path,
                filename: val,
                kind: classifyDocKind(val),
              });
            }
          }
        } else if (v && typeof v === 'object') {
          walk(v, path);
        }
      }
    };
    walk(rec.raw_data ?? {}, '');
  }

  return docs;
}
