// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
import { useBdOnly } from '@/hooks/use-bd-only';

const ask = (id?: string) => {
  const client = new QueryClient();
  return renderHook(() => useBdOnly(id), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children) });
};

describe('BD Pipeline only access', () => {
  beforeEach(() => { localStorage.clear(); rpc.mockReset(); });

  it('limits a listed person and keeps the limit when the check fails', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    const first = ask('u1');
    await waitFor(() => expect(first.result.current).toBe(true));
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const second = ask('u1');
    await waitFor(() => expect(second.result.current).toBe(true));
  });

  it('limits nobody before the SQL file is run or when signed out', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'function not found' } });
    const { result } = ask('u2');
    await waitFor(() => expect(result.current).toBe(false));
    expect(ask(undefined).result.current).toBe(false);
  });
});
