import { describe, expect, it } from 'vitest';
import { computeCoverageGaps, resolvePersonnelRecord, type OdkPersonnelRecord } from './odkFieldTeamUtils';
import { computeBiAnalytics, evaluateRecordReadiness, filterRecordsByDateAndType, sliceCoverageAnalysis } from './odkAnalyticsEngine';
import { flattenOdkRecordForDisplay, formatOdkFieldName } from './odkFormFieldLabels';

const makeRec = (overrides: Partial<OdkPersonnelRecord> = {}): OdkPersonnelRecord => ({
  id: 'r1',
  source: 'submission',
  external_id: 'uuid:1',
  full_name: 'Ahmed Ali',
  hub_raw: null,
  state_raw: 'Al Gezira',
  locality_raw: 'Al Kamlin',
  hub_id: null,
  state_id: null,
  locality_id: null,
  role: 'Enumerator',
  gender: 'Male',
  phone: '+249916239239',
  email: null,
  employment_status: 'Active',
  timestamp: '2026-12-21T02:36:04.000Z',
  raw_data: {
    SECTION_B: {
      B04: '12345678901',
      B09: { type: 'Point', coordinates: [33.1, 15.0] },
      submission_type: 'New',
    },
    SECTION_C: { C00_report_langs: 'arabic english' },
    SECTION_F: { training_certs: 'wfp_elearning wfp_master_tools_2025' },
    SECTION_K: { K00: 'id_front.jpg' },
    SECTION_L: { L00_account_active: 'yes', L01: '1234567' },
    SECTION_N: {
      N03_decl_psea: 'OK',
      N04_decl_data_protection: 'OK',
      N09_hand_signature: 'sig.jpg',
    },
  },
  ...overrides,
});

describe('ODK BI Analytics Engine', () => {
  it('scores full deployment readiness, WFP certs, and languages from PFT_2025_12_09 fields', () => {
    const rec = resolvePersonnelRecord(makeRec());
    const readiness = evaluateRecordReadiness(rec);
    expect(readiness.isReady).toBe(true);
    expect(readiness.scorePct).toBe(100);
    expect(readiness.hasGps).toBe(true);
    expect(readiness.submissionType).toBe('new');
    expect(readiness.trainingCerts).toEqual(['WFP e-Learning', 'WFP Master Tools 2025']);
    expect(readiness.languages).toEqual(['Arabic', 'English']);
  });

  it('detects duplicate National IDs, inactive bank accounts, and forecasts pace to target', () => {
    const now = new Date('2026-12-21T12:00:00.000Z').getTime();
    const rec1 = makeRec({ id: 'r1', timestamp: '2026-12-21T08:00:00.000Z' });
    const rec2 = makeRec({
      id: 'r2',
      phone: '+249911111111',
      timestamp: '2026-12-20T08:00:00.000Z',
      raw_data: {
        SECTION_B: { B04: '12345678901', submission_type: 'Update' },
        SECTION_L: { L00_account_active: 'no' },
      },
    });
    const customHubs = [{ id: 'khartoum-ao', name: 'Khartoum AO', color: '#2563eb', states: ['gezira'] }];
    const analysis = computeCoverageGaps([rec1, rec2], [], { customHubs, stateTargets: { gezira: 10 } });
    const bi = computeBiAnalytics(analysis, analysis.resolvedRecords, customHubs, now);

    expect(bi.velocity.submittedToday).toBe(1);
    expect(bi.velocity.submittedLast7d).toBe(2);
    expect(bi.velocity.projectedDaysToTarget).toBeGreaterThan(0);
    expect(bi.readiness.readyCount).toBe(1);
    expect(bi.readiness.readyPct).toBe(50);

    const dupIds = bi.dataQuality.issues.find(i => i.id === 'dup-national-id')!;
    expect(dupIds.count).toBe(2);
    const inactiveBank = bi.dataQuality.issues.find(i => i.id === 'inactive-bank')!;
    expect(inactiveBank.count).toBe(1);
  });

  it('filters records by date preset and New vs Update submission type', () => {
    const now = new Date('2026-12-21T12:00:00.000Z').getTime();
    const recentNew = makeRec({ id: '1', timestamp: '2026-12-21T09:00:00.000Z' });
    const oldUpdate = makeRec({
      id: '2',
      timestamp: '2026-11-01T09:00:00.000Z',
      raw_data: { SECTION_B: { submission_type: 'Update' } },
    });
    expect(filterRecordsByDateAndType([recentNew, oldUpdate], 'today', 'all', now)).toHaveLength(1);
    expect(filterRecordsByDateAndType([recentNew, oldUpdate], 'all', 'update', now)).toHaveLength(1);
    expect(filterRecordsByDateAndType([recentNew, oldUpdate], '7d', 'update', now)).toHaveLength(0);
  });

  it('slices coverage analysis and BI metrics cleanly when cross-filtering by Area Office or State', () => {
    const recKhartoum = makeRec({ id: 'k1', state_raw: 'Al Gezira', locality_raw: 'Al Kamlin' });
    const recKassala = makeRec({ id: 'ks1', state_raw: 'Kassala', locality_raw: 'Kassala' });
    const customHubs = [
      { id: 'khartoum-ao', name: 'Khartoum AO', color: '#2563eb', states: ['gezira', 'khartoum'] },
      { id: 'kassala-ao', name: 'Kassala AO', color: '#059669', states: ['kassala'] },
    ];
    const full = computeCoverageGaps([recKhartoum, recKassala], [], {
      customHubs,
      stateTargets: { gezira: 10, kassala: 5 },
    });

    const slicedAo = sliceCoverageAnalysis(full, 'kassala-ao', '__all__');
    expect(slicedAo.totals.totalPersonnel).toBe(1);
    expect(slicedAo.totals.totalTarget).toBe(5);
    expect(slicedAo.totals.totalShortfall).toBe(4);
    expect(slicedAo.totals.totalHubs).toBe(1);
    expect(slicedAo.totals.totalStates).toBe(1);
    expect(slicedAo.states[0].stateId).toBe('kassala');

    const scopedBi = computeBiAnalytics(slicedAo, slicedAo.resolvedRecords, customHubs);
    expect(scopedBi.rankedStateGaps).toHaveLength(1);
    expect(scopedBi.rankedStateGaps[0].stateId).toBe('kassala');
    expect(scopedBi.readiness.readyCount).toBe(1);
  });

  it('maps raw ODK field codes to human-readable form labels and grouped sections', () => {
    expect(formatOdkFieldName('SECTION_K.K00').fieldLabel).toBe('National ID / Passport (Front)');
    expect(formatOdkFieldName('SECTION_K.K01').fieldLabel).toBe('National ID / Passport (Back)');
    expect(formatOdkFieldName('SECTION_M.M00').fieldLabel).toBe('Passport / Profile Photo');
    expect(formatOdkFieldName('SECTION_N.N09_hand_signature').fieldLabel).toBe('Handwritten Signature');

    const sections = flattenOdkRecordForDisplay({
      SECTION_B: { B00: 'Ahmed Ali', B05_label: 'Al Gezira' },
      SECTION_N: { N03: 'OK', N09_hand_signature: 'sig.jpg' },
    });
    expect(sections.map(s => s.sectionTitle)).toEqual(['Personal & Location Details', 'Declarations & Signature']);
    expect(sections[0].entries[0]).toEqual({ label: 'Full Name', value: 'Ahmed Ali' });
    expect(sections[1].entries[0]).toEqual({ label: 'PSEA Policy Declaration', value: 'Confirmed' });
  });

  it('computes PFT_2025_12_09 formInsights for surge mobility, banking/proxy, COI/vetting, and speed/device audit', () => {
    const sub1 = makeRec({
      id: 's1',
      raw_data: {
        start: '2026-12-21T08:00:00.000Z',
        end: '2026-12-21T08:01:00.000Z', // 1 min -> rushed speeder
        deviceid: 'dev-shared-1',
        SECTION_A: { A00_contract_type: 'Enumerator', A00_wfp_id: 'WFP-101' },
        SECTION_B: { B10_road: 'paved', B10_barriers: 'flooding checkpoint', B11_other_localities: 'Medani Hasahisa', other_states_count: '1' },
        SECTION_D: { D00_wa_same: 'yes', D02_has_email: 'yes', D04: 'Brother' },
        SECTION_L: { L00_account_active: 'yes', L01: 'Bank of Khartoum', L07_proxy_name: 'Uncle Ali' },
        SECTION_M: { M01_has_contract: 'yes' },
        SECTION_N: { N01_vetting_history: 'no', N02_coi_has: 'yes', N03_decl_psea: 'OK', N04_decl_data_protection: 'OK' },
      },
    });
    const sub2 = makeRec({
      id: 's2',
      raw_data: {
        start: '2026-12-21T09:00:00.000Z',
        end: '2026-12-21T09:10:00.000Z', // 10 min
        deviceid: 'dev-shared-1',
        SECTION_A: { A00_contract_type: 'Supervisor' },
        SECTION_N: { N01_vetting_history: 'yes', N02_coi_has: 'no', N03_decl_psea: 'OK' },
      },
    });
    const customHubs = [{ id: 'khartoum-ao', name: 'Khartoum AO', color: '#2563eb', states: ['gezira'] }];
    const analysis = computeCoverageGaps([sub1, sub2], [], { customHubs });
    const bi = computeBiAnalytics(analysis, analysis.resolvedRecords, customHubs);

    expect(bi.formInsights.surgeAndAccess.multiLocalityPersonnel).toBe(1);
    expect(bi.formInsights.surgeAndAccess.crossStatePersonnel).toBe(1);
    expect(bi.formInsights.surgeAndAccess.surgeLocalitiesCount).toBe(2);
    expect(bi.formInsights.financeAndContracts.wfpIdCount).toBe(1);
    expect(bi.formInsights.financeAndContracts.activeContractCount).toBe(1);
    expect(bi.formInsights.financeAndContracts.proxyAccounts).toHaveLength(1);
    expect(bi.formInsights.riskAndDeclarations.coiFlagged).toHaveLength(1);
    expect(bi.formInsights.riskAndDeclarations.vettingFlagged).toHaveLength(1);
    expect(bi.formInsights.reachabilityAndAudit.whatsappCount).toBe(1);
    expect(bi.formInsights.reachabilityAndAudit.speederRecords).toHaveLength(1);
    expect(bi.formInsights.reachabilityAndAudit.sharedDeviceGroups).toHaveLength(1);
    expect(bi.formInsights.reachabilityAndAudit.avgCompletionMinutes).toBe(5.5);
  });
});
