import { describe, expect, it } from 'vitest';
import { computeCoverageGaps, resolvePersonnelRecord, type OdkPersonnelRecord } from './odkFieldTeamUtils';
import { computeBiAnalytics, evaluateRecordReadiness, filterRecordsByDateAndType } from './odkAnalyticsEngine';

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
});
