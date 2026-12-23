import { describe, expect, it } from 'vitest';
import {
  computeDocumentVersions,
  computeOdkChangeHistory,
  getChangesForRecord,
} from './odkChangeTracker';
import type { OdkSubmissionDocument, ResolvedPersonnelRecord } from './odkFieldTeamUtils';

function makeSubmission(overrides: Partial<ResolvedPersonnelRecord>): ResolvedPersonnelRecord {
  return {
    id: 'rec-1',
    source: 'submission',
    external_id: 'uuid:sub-1',
    full_name: 'Amira Hassan',
    hub_raw: 'Khartoum AO',
    state_raw: 'Khartoum',
    locality_raw: 'Bahri',
    hub_id: 'khartoum-hub',
    state_id: 'khartoum',
    locality_id: 'bahri',
    role: 'Enumerator',
    gender: 'Female',
    phone: '+249912345678',
    email: 'amira@example.org',
    employment_status: 'Active',
    timestamp: '2026-12-20T09:00:00Z',
    raw_data: {
      SECTION_B: { B00: 'Amira Hassan', B06_label: 'Bahri' },
      SECTION_D: { D00_full: '+249912345678' },
      SECTION_K: { K00: 'id_front_v1.jpg' },
    },
    resolvedHubId: 'khartoum-hub',
    resolvedHubName: 'Khartoum AO',
    resolvedStateId: 'khartoum',
    resolvedStateName: 'Khartoum',
    resolvedLocalityId: 'bahri',
    resolvedLocalityName: 'Bahri',
    ...overrides,
  };
}

describe('odkChangeTracker', () => {
  it('detects Old -> New info changes and document replacements between submissions', () => {
    const sub1 = makeSubmission({
      id: 's1',
      external_id: 'uuid:sub-1',
      timestamp: '2026-12-20T09:00:00Z',
    });
    const sub2 = makeSubmission({
      id: 's2',
      external_id: 'uuid:sub-2',
      timestamp: '2026-12-22T14:00:00Z',
      locality_raw: 'Khartoum',
      resolvedLocalityId: 'khartoum',
      resolvedLocalityName: 'Khartoum',
      raw_data: {
        SECTION_B: { B00: 'Amira Hassan', B06_label: 'Khartoum' },
        SECTION_D: { D00_full: '+249998887777' },
        SECTION_K: { K00: 'id_front_v2.jpg', K01: 'id_back_v1.jpg' },
      },
    });

    const history = computeOdkChangeHistory([sub2, sub1], [], true);
    expect(history.updatedPersonCount).toBe(1);
    expect(history.documentChangeCount).toBe(2);

    const locChange = history.changes.find(c => c.fieldKey === 'SECTION_B.B06_label');
    expect(locChange?.changeType).toBe('info_updated');
    expect(locChange?.oldValue).toBe('Bahri');
    expect(locChange?.newValue).toBe('Khartoum');

    const idFrontChange = history.changes.find(c => c.fieldKey === 'SECTION_K.K00');
    expect(idFrontChange?.changeType).toBe('document_replaced');
    expect(idFrontChange?.oldValue).toBe('id_front_v1.jpg');
    expect(idFrontChange?.newValue).toBe('id_front_v2.jpg');

    const idBackChange = history.changes.find(c => c.fieldKey === 'SECTION_K.K01');
    expect(idBackChange?.changeType).toBe('document_uploaded');
    expect(idBackChange?.oldValue).toBeNull();
    expect(idBackChange?.newValue).toBe('id_back_v1.jpg');

    const matched = getChangesForRecord(sub2, history.changes, history.changesByPersonKey);
    expect(matched.length).toBe(history.changes.length);
  });

  it('hides document changes when includeDocuments is false (public / non-admin)', () => {
    const sub1 = makeSubmission({ id: 's1', external_id: 'uuid:sub-1', timestamp: '2026-12-20T09:00:00Z' });
    const sub2 = makeSubmission({
      id: 's2',
      external_id: 'uuid:sub-2',
      timestamp: '2026-12-22T14:00:00Z',
      raw_data: {
        SECTION_B: { B00: 'Amira Hassan', B06_label: 'Khartoum' },
        SECTION_K: { K00: 'id_front_v2.jpg' },
      },
    });
    const history = computeOdkChangeHistory([sub1, sub2], [], false);
    expect(history.documentChangeCount).toBe(0);
    expect(history.changes.some(c => c.fieldKey === 'SECTION_K.K00')).toBe(false);
    expect(history.changes.some(c => c.fieldKey === 'SECTION_B.B06_label')).toBe(true);
  });

  it('tags document versions as latest vs previous per person and field', () => {
    const sub1 = makeSubmission({ id: 's1', external_id: 'uuid:sub-1', timestamp: '2026-12-20T09:00:00Z' });
    const sub2 = makeSubmission({ id: 's2', external_id: 'uuid:sub-2', timestamp: '2026-12-22T14:00:00Z' });
    const docs: OdkSubmissionDocument[] = [
      { id: 'd1', instanceId: 'uuid:sub-1', fieldName: 'SECTION_K.K00', filename: 'id_v1.jpg', kind: 'image', record: sub1 },
      { id: 'd2', instanceId: 'uuid:sub-2', fieldName: 'SECTION_K.K00', filename: 'id_v2.jpg', kind: 'image', record: sub2 },
      { id: 'd3', instanceId: 'uuid:sub-2', fieldName: 'SECTION_K.K01', filename: 'back_v1.jpg', kind: 'image', record: sub2 },
    ];
    const versions = computeDocumentVersions(docs);
    expect(versions.get('d1')).toEqual({ status: 'previous', versionNumber: 1, totalVersions: 2 });
    expect(versions.get('d2')).toEqual({ status: 'latest', versionNumber: 2, totalVersions: 2 });
    expect(versions.get('d3')).toEqual({ status: 'single', versionNumber: 1, totalVersions: 1 });
  });

  it('links Old and Updated submissions by National ID even when both name and phone change', () => {
    const sub1 = makeSubmission({
      id: 'n1',
      external_id: 'uuid:old-1',
      full_name: 'TEST TEST TEST',
      phone: '+249911111111',
      timestamp: '2026-12-21T02:36:04Z',
      raw_data: {
        meta: { entity: { label: '12345678901 - TEST TEST TEST' } },
        SECTION_B: { B00: 'TEST TEST TEST', B04: '12345678901' },
        SECTION_D: { D00_full: '+249911111111' },
      },
    });
    const sub2 = makeSubmission({
      id: 'n2',
      external_id: 'uuid:new-2',
      full_name: 'TEST TEST TEST TEST',
      phone: '+249922222222',
      timestamp: '2026-12-23T01:45:54Z',
      raw_data: {
        meta: { entity: { label: '12345678901 - TEST TEST TEST TEST' } },
        SECTION_B: { B00: 'TEST TEST TEST TEST', B04: '12345678901' },
        SECTION_D: { D00_full: '+249922222222' },
      },
    });

    const history = computeOdkChangeHistory([sub1, sub2], [], true);
    expect(history.updatedPersonCount).toBe(1);
    expect(history.comparisonPairs).toHaveLength(1);
    expect(history.comparisonPairs[0].nationalId).toBe('12345678901');
    const nameDiff = history.changes.find(c => c.fieldKey === 'SECTION_B.B00');
    expect(nameDiff?.oldValue).toBe('TEST TEST TEST');
    expect(nameDiff?.newValue).toBe('TEST TEST TEST TEST');
  });
});
