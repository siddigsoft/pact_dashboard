import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadQuestionnaireQuestions } from './surveyQuestionnaireData';
function clientFor(pages: { data: { id: string }[] | null; error: Error | null; count: number | null }[]) {
  const result = vi.fn();
  const chain: any = { select: () => chain, eq: () => chain, order: () => chain,
    range: result, abortSignal: () => chain };
  pages.forEach(page => result.mockResolvedValueOnce(page));
  return { client: { from: () => chain } as unknown as SupabaseClient, ranges: result };
}
describe('complete question loading', () => {
  it('loads beyond the default database cap without gaps even with a lower server page cap', async () => {
    const { client, ranges } = clientFor(Array.from({ length: 4 }, (_, page) => ({
      data: Array.from({ length: 300 }, (_, i) => ({ id: `${page * 300 + i}` })), count: 1200, error: null,
    })));
    expect(await loadQuestionnaireQuestions(client, 'survey')).toHaveLength(1200);
    expect(ranges).toHaveBeenNthCalledWith(2, 300, 799);
    expect(ranges).toHaveBeenNthCalledWith(4, 900, 1399);
  });
  it('rejects missing pages, changed counts and duplicate rows', async () => {
    for (const second of [
      { data: [], error: null, count: 2 },
      { data: [{ id: 'b' }], error: null, count: 3 },
      { data: [{ id: 'a' }], error: null, count: 2 },
    ]) {
      const { client } = clientFor([{ data: [{ id: 'a' }], count: 2, error: null }, second]);
      await expect(loadQuestionnaireQuestions(client, 's')).rejects.toThrow();
    }
  });
  it('surfaces permission/network failures instead of exporting a partial form', async () => {
    const { client } = clientFor([{ data: null, count: null, error: new Error('Not permitted') }]);
    await expect(loadQuestionnaireQuestions(client, 's')).rejects.toThrow('Not permitted');
  });
});
