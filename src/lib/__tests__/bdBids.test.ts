import { describe, expect, it } from 'vitest';
import { approvalsNeeded, daysLeft, deadlineLocal, scoreBid, suggestTasks } from '../bd/bids';
import { DEFAULT_BD_CONFIG as cfg } from '../bd/settings';

const checks = (answers: boolean[]) => cfg.scoring.criteria.map((c, i) => ({ ...c, answer: answers[i], note: '' }));

describe('BD bid rules', () => {
  it('scores and routes like the database', () => {
    expect(scoreBid(checks([true, true, true, true]), cfg.scoring)).toEqual({ score: 100, rag: 'green' });
    expect(scoreBid(checks([true, false, false, true]), cfg.scoring)).toEqual({ score: 40, rag: 'red' });
    expect(approvalsNeeded({ criteria: checks([true, true, true, false]) }, cfg)).toBe(1);
    expect(approvalsNeeded({ criteria: checks([true, true, true, true]), new_client: true }, cfg)).toBe(2);
  });
  it('keeps the donor time zone', () => {
    expect(deadlineLocal('2027-01-05T14:00:00Z', '+03:00')).toBe('2027-01-05T17:00');
    expect(daysLeft({ deadline: '2027-01-05T14:00:00Z', deadline_offset: '+03:00' }, '2026-12-30')).toBe(6);
  });
  it('spreads a short bid and avoids Saturday and Sunday', () => {
    const tasks = suggestTasks('2027-01-05', '2026-12-30', cfg, false);
    expect(tasks).toHaveLength(8);
    for (const t of tasks) {
      expect(t.due >= '2026-12-30' && t.due <= '2027-01-03').toBe(true);
      expect([0, 6]).not.toContain(new Date(`${t.due}T00:00:00Z`).getUTCDay());
    }
  });
  it('uses the day schedule when there is time', () => {
    expect(suggestTasks('2027-01-29', '2026-12-30', cfg, false)[0].due).toBe('2027-01-15'); // T-12 is a Sunday
  });
});
