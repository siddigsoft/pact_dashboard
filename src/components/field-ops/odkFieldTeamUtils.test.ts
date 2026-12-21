import { describe, expect, it } from 'vitest';
import {
  classifyGender,
  classifyRole,
  computeCoverageGaps,
  extractSubmissionDocuments,
  resolvePersonnelRecord,
  resolveSudanLocality,
  resolveSudanState,
  type OdkPersonnelRecord,
  type OdkTargetRecord,
} from './odkFieldTeamUtils';

const makeRec = (overrides: Partial<OdkPersonnelRecord> = {}): OdkPersonnelRecord => ({
  id: '1',
  source: 'entity',
  external_id: 'uuid-1',
  full_name: 'Omer Ali',
  hub_raw: null,
  state_raw: null,
  locality_raw: null,
  hub_id: null,
  state_id: null,
  locality_id: null,
  role: 'Data Collector',
  gender: 'Male',
  phone: '+249912345678',
  email: 'omer@pact.org',
  employment_status: 'Active',
  timestamp: '2026-12-20T10:00:00Z',
  raw_data: {},
  ...overrides,
});

describe('ODK Field Team geography normalization & gap analysis', () => {
  it('resolves Sudan states and localities from English, Arabic, and common spelling variants', () => {
    expect(resolveSudanState('Al Gezira')?.id).toBe('gezira');
    expect(resolveSudanState('Gazira')?.id).toBe('gezira');
    expect(resolveSudanState('الخرطوم')?.id).toBe('khartoum');
    expect(resolveSudanState('Port Sudan')?.id).toBe('red-sea');

    const portSudan = resolveSudanLocality('Port Sudan', resolveSudanState('Red Sea'));
    expect(portSudan?.state.id).toBe('red-sea');
    expect(portSudan?.locality.id).toBe('rs-port-sudan');

    const inferredFromLocOnly = resolveSudanLocality('بورتسودان');
    expect(inferredFromLocOnly?.state.id).toBe('red-sea');
    expect(inferredFromLocOnly?.locality.id).toBe('rs-port-sudan');
  });

  it('derives the PACT hub automatically from state when hub is omitted in ODK', () => {
    const resolved = resolvePersonnelRecord(makeRec({ state_raw: 'Kassala', locality_raw: 'Halfa Aj Jadeedah' }));
    expect(resolved.resolvedStateId).toBe('kassala');
    expect(resolved.resolvedLocalityId).toBe('ks-halfa-aj-jadeedah');
    expect(resolved.resolvedHubId).toBe('kassala-hub');
  });

  it('classifies roles and gender accurately across English and Arabic labels', () => {
    expect(classifyRole('Hub Supervisor')).toBe('supervisor');
    expect(classifyRole('Field Coordinator')).toBe('coordinator');
    expect(classifyRole('Enumerator')).toBe('enumerator');
    expect(classifyRole('جامع بيانات')).toBe('enumerator');
    expect(classifyGender('Female')).toBe('female');
    expect(classifyGender('ذكر')).toBe('male');
  });

  it('computes covered, understaffed, and critical zero-coverage gaps accurately', () => {
    const records: OdkPersonnelRecord[] = [
      makeRec({ id: '1', state_raw: 'Red Sea', locality_raw: 'Port Sudan', role: 'Supervisor', gender: 'Male' }),
      makeRec({ id: '2', state_raw: 'Red Sea', locality_raw: 'Port Sudan', role: 'Enumerator', gender: 'Female' }),
      makeRec({ id: '3', state_raw: 'Kassala', locality_raw: 'Madeinat Kassala', role: 'Coordinator', gender: 'Female' }),
      makeRec({ id: '4', state_raw: 'Unknown Region', locality_raw: 'Unknown Town' }),
    ];
    const targets: OdkTargetRecord[] = [
      { config_id: 'c1', hub_id: 'country-office', state_id: 'red-sea', locality_id: 'rs-port-sudan', target_total: 5, target_supervisors: 1, target_coordinators: 1, target_enumerators: 3 },
      { config_id: 'c1', hub_id: 'kassala-hub', state_id: 'kassala', locality_id: 'ks-madeinat-kassala', target_total: 1, target_supervisors: 0, target_coordinators: 1, target_enumerators: 0 },
    ];

    const analysis = computeCoverageGaps(records, targets);
    expect(analysis.totals.totalPersonnel).toBe(4);
    expect(analysis.unmatchedRecords).toHaveLength(1);

    const portSudan = analysis.localities.find(l => l.localityId === 'rs-port-sudan')!;
    expect(portSudan.actualTotal).toBe(2);
    expect(portSudan.targetTotal).toBe(5);
    expect(portSudan.shortfall).toBe(3);
    expect(portSudan.status).toBe('understaffed');
    expect(portSudan.coveragePct).toBe(40);

    const kassalaTown = analysis.localities.find(l => l.localityId === 'ks-madeinat-kassala')!;
    expect(kassalaTown.status).toBe('covered');
    expect(kassalaTown.shortfall).toBe(0);

    const sawakin = analysis.localities.find(l => l.localityId === 'rs-sawakin')!;
    expect(sawakin.actualTotal).toBe(0);
    expect(sawakin.status).toBe('critical_gap');
    expect(analysis.totals.criticalGapLocalities).toBe(analysis.totals.totalLocalities - 2);
  });

  it('respects custom ODK Hubs, state assignments, and state-level targets', () => {
    const records = [
      makeRec({ id: '1', state_raw: 'Red Sea', locality_raw: 'Port Sudan', role: 'Supervisor' }),
      makeRec({ id: '2', state_raw: 'Red Sea', locality_raw: 'Port Sudan', role: 'Enumerator' }),
    ];
    const customHubs = [
      { id: 'port-sudan-ops', name: 'Port Sudan Ops Hub', color: '#0d9488', states: ['red-sea', 'kassala'] },
    ];
    const analysis = computeCoverageGaps(records, [], {
      customHubs,
      stateTargets: { 'red-sea': 10, kassala: 4 },
    });

    expect(analysis.hubs).toHaveLength(1);
    expect(analysis.hubs[0].hubName).toBe('Port Sudan Ops Hub');
    expect(analysis.hubs[0].targetTotal).toBe(14);
    expect(analysis.hubs[0].shortfall).toBe(12);

    const redSea = analysis.states.find(s => s.stateId === 'red-sea')!;
    expect(redSea.actualTotal).toBe(2);
    expect(redSea.targetTotal).toBe(10);
    expect(redSea.shortfall).toBe(8);
    expect(redSea.status).toBe('understaffed');
  });

  it('extracts uploaded images, PDFs, and documents from nested ODK submission raw_data', () => {
    const rec = resolvePersonnelRecord(
      makeRec({
        id: 'sub-1',
        source: 'submission',
        external_id: 'uuid:abc-123',
        raw_data: {
          personal: { id_photo: '1700001_id.jpg', cv_file: 'resume_2027.pdf' },
          signed_contract: 'contract.docx',
          notes: 'plain text not a filename',
        },
      }),
    );
    const docs = extractSubmissionDocuments([rec]);
    expect(docs).toHaveLength(3);
    expect(docs.find(d => d.filename === '1700001_id.jpg')?.kind).toBe('image');
    expect(docs.find(d => d.filename === 'resume_2027.pdf')?.kind).toBe('pdf');
    expect(docs.find(d => d.filename === 'contract.docx')?.kind).toBe('document');
  });
});
