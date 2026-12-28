import { describe, expect, it } from 'vitest';
import { computeOdkChangeHistory } from './odkChangeTracker';
import { enrichUpdateSubmissions } from './odkUpdateForms';

const base = {
  source: 'submission', hub_id: null, state_id: null, locality_id: null, hub_raw: null,
  role: null, gender: null, phone: null, email: null, employment_status: null,
  resolvedHubId: '', resolvedHubName: '', resolvedStateId: '', resolvedStateName: '',
  resolvedLocalityId: '', resolvedLocalityName: '',
};
const created: any = {
  ...base, id: '1', external_id: 'a', full_name: 'Test Person', state_raw: 'Gezira', locality_raw: 'Kamlin',
  timestamp: '2026-12-21T00:00:00Z',
  raw_data: { meta: { entity: { label: '12345678901 - Test Person' } }, SECTION_B: { B00: 'Test Person' }, SECTION_L: { L00: '4' } },
};
const update: any = {
  ...base, id: '2', external_id: 'b', full_name: '12345678901 - ', state_raw: null, locality_raw: null,
  timestamp: '2026-12-23T00:00:00Z',
  raw_data: {
    meta: { entity: { label: '12345678901 - ' } },
    SECTION_ID_PIN: { B04: '12345678901', existing_entity_id: 'e1', submission_type: 'update', update_pin: '1234', prev_val_M02_ref_org: 'Old Org' },
    SECTION_L: { L00: '4', disp_L00: 'x', final_L00: '1' },
    SECTION_M: { M02_ref_org: 'New Org' },
  },
};
const entity: any = { ...base, source: 'entity', id: 'e', external_id: 'e1', full_name: 'Test Person', state_raw: 'Gezira', locality_raw: 'Kamlin', raw_data: {} };

describe('ODK update forms', () => {
  const subs = enrichUpdateSubmissions([update, created], [entity]) as any[];

  it('takes name and location from the person being updated', () => {
    expect(subs[0]).toMatchObject({ full_name: 'Test Person', state_raw: 'Gezira', locality_raw: 'Kamlin' });
  });

  it('pairs the update with the registration and lists only real changes', () => {
    const history = computeOdkChangeHistory(subs, [], true);
    expect(history.comparisonPairs).toHaveLength(1);
    expect(history.changes.map(c => [c.fieldKey, c.oldValue, c.newValue]).sort()).toEqual([
      ['SECTION_L.L00', 'Authorized Third-Party Recipient (Family / Proxy Account)', 'Bank of Khartoum (Bankak – BOK)'],
      ['SECTION_M.M02_ref_org', 'Old Org', 'New Org'],
    ]);
    expect(JSON.stringify(history)).not.toContain('update_pin');
  });

  it('keeps banking and contact changes off the public view', () => {
    const history = computeOdkChangeHistory(subs, [], false, false);
    expect(history.changes).toHaveLength(0);
    expect(history.comparisonPairs).toHaveLength(1);
  });
});
