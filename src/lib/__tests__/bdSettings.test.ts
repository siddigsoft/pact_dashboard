import { describe, expect, it } from 'vitest';
import { bdConfigErrors, bdPeopleWarnings, DEFAULT_BD_CONFIG, mergeBdConfig } from '../bd/settings';

describe('BD settings', () => {
  it('starts with the approved defaults', () => {
    expect(bdConfigErrors(DEFAULT_BD_CONFIG)).toEqual([]);
    expect(mergeBdConfig(null).calendar.weekend).toEqual([6, 0]);
    expect(mergeBdConfig({ approvals: { currency: 'SDG' } as never }).approvals).toMatchObject({ currency: 'SDG', response_hours: 48, budget_threshold: null });
  });
  it('blocks weights that do not total 100', () => {
    const c = mergeBdConfig({ scoring: { criteria: [{ label: 'x', weight: 90 }], green: 75, amber: 50 } });
    expect(bdConfigErrors(c)).toHaveLength(1);
  });
  it('warns when a person backs themselves up', () => {
    const w = bdPeopleWarnings([{ role: 'approver_single', user_id: 'a' }, { role: 'approver_single_backup', user_id: 'a' }]);
    expect(w).toContain('Single approver and backup are the same person.');
  });
});
