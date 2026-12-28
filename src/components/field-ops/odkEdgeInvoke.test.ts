import { describe, expect, it, vi } from 'vitest';
import { invokeOdkSyncFunction } from './odkFieldTeamUtils';

const failure = (status: number, error: string) => ({
  data: null,
  error: { message: 'non-2xx', context: { status, json: async () => ({ error }) } },
});
const unreachable = { data: null, error: { message: 'Failed to send a request to the Edge Function' } };

describe('ODK edge function errors', () => {
  it('reports a missing ODK file instead of trying another function name', async () => {
    const invoke = vi.fn(async (fn: string) =>
      fn === 'swift-function' ? failure(404, 'Could not fetch attachment (404).') : unreachable);
    const result = await invokeOdkSyncFunction({ functions: { invoke } }, {});
    expect(result.errorMessage).toBe('Could not fetch attachment (404).');
    invoke.mockClear();
    await invokeOdkSyncFunction({ functions: { invoke } }, {});
    expect(invoke.mock.calls.map(c => c[0])).toEqual(['swift-function']);
  });
});
