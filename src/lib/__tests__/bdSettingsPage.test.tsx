// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn(async () => ({ data: '2026-12-30T00:00:00Z', error: null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => (rpc as any)(...a),
    from: (table: string) => {
      const result = { data: table === 'profiles' ? [{ id: 'u1', full_name: 'Person One' }] : table === 'bd_settings' ? null : [], error: null };
      const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: () => q, then: (r: any) => r(result) };
      return q;
    },
  },
}));
vi.mock('@/hooks/use-authorization', () => ({ useAuthorization: () => ({ isSuperAdmin: () => true, hasAnyRole: () => true }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import BdPipelineSettings from '@/pages/BdPipelineSettings';

describe('BD settings page', () => {
  it('shows defaults and saves the chosen people', async () => {
    render(<BdPipelineSettings />);
    await screen.findByText('BD Pipeline settings');
    fireEvent.change(screen.getByLabelText('BD lead'), { target: { value: 'u1' } });
    fireEvent.click(screen.getByText('Save settings'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_save_settings',
      expect.objectContaining({ p_members: [{ role: 'bd_lead', user_id: 'u1' }], p_expected: null })));
  });
});
