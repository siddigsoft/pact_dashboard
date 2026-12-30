import { describe, expect, it } from 'vitest';
import { Packer } from 'docx';
import { involves, resultsBy, stageDurations, workload } from '../bd/reports';
import { buildReport } from '../bd/word';

const bid = (id: string, status: string, extra: object = {}) => ({ id, status, priority: 'High', form: {}, ...extra }) as any;
const members = [{ role: 'owner_finance', user_id: 'u1' }] as any;
const task = (bid_id: string, due: string, done_at: string | null = null) => ({ bid_id, due, done_at, owner: 'owner_finance', kind: 'work' }) as any;

describe('BD reports', () => {
  it('counts open and overdue tasks, writing sections and priority clashes', () => {
    const bids = [bid('a', 'preparation'), bid('b', 'draft', { priority: 'Low', form: { writing: [{ name: 'person one', section: 'Method' }] } }), bid('c', 'won')];
    const [row] = workload(bids, [task('a', '2027-01-01'), task('a', '2027-02-01'), task('a', '2027-01-01', 'x'), task('c', '2027-01-01')], members, { u1: 'Person One' }, '2027-01-10');
    expect(row).toMatchObject({ name: 'Person One', open: 2, overdue: 1, clash: true });
    expect(row.writing).toHaveLength(1);
    expect(involves(bids[0], 'u1', [task('a', 'd')], members, [], {})).toBe(true);
    expect(involves(bids[2], 'u1', [], members, [], {})).toBe(false);
  });
  it('averages the days in each step and groups results', () => {
    const b = bid('a', 'won', { created_at: '2027-01-01T00:00:00Z', decided_at: '2027-01-05T00:00:00Z', client_name: 'UNDP' });
    const d = stageDurations([b], [{ bid_id: 'a', at: '2027-01-03T00:00:00Z', action: 'Submitted for Go/No-Go' }]);
    expect(d.slice(0, 2).map(x => x.Days)).toEqual([2, 2]);
    expect(d[2].bids).toBe(0);
    expect(resultsBy([b, bid('b', 'no_go', { client_name: 'UNDP' })], 'client_name')).toEqual([{ name: 'UNDP', Won: 1, Lost: 0, Open: 0, 'Not pursued': 1 }]);
  });
  it('builds a Word report', async () => {
    expect((await Packer.toBuffer(buildReport('Report', [{ title: 'Bids', rows: [{ A: 1 }] }, { title: 'Empty', rows: [] }]))).length).toBeGreaterThan(1000);
  });
});
