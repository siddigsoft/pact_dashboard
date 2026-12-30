import { describe, expect, it } from 'vitest';
import { nextStages, stageAfterProjectCreated } from '../crmStages';

describe('CRM stage rules', () => {
  it('never moves a Won or Lost opportunity', () => {
    expect(nextStages('won')).toEqual([]);
    expect(nextStages('lost')).toEqual([]);
    for (const type of ['proposal', 'tpm']) {
      const { onlyFrom } = stageAfterProjectCreated(type);
      expect(onlyFrom).not.toContain('won');
      expect(onlyFrom).not.toContain('lost');
    }
  });
  it('offers Won or Lost from Negotiation and uses real stage names', () => {
    expect(nextStages('negotiation')).toEqual(['won', 'lost']);
    expect(stageAfterProjectCreated('tpm').stage).toBe('negotiation');
  });
});
