// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const saved = vi.fn(async () => ({ data: 'now', error: null }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => (name === 'bd_save_settings' ? (saved as any)(args) : Promise.resolve({ data: null, error: null })),
    from: (table: string) => {
      const q: any = {
        select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: () => q,
        then: (done: any) => done({
          data: table === 'bd_settings' ? null : table === 'bd_role_members' ? [{ role: 'owner_finance', user_id: 'u2' }]
            : table === 'profiles' ? [{ id: 'u2', full_name: 'Gone Person', status: 'inactive' }] : [], error: null,
        }),
      };
      return q;
    },
  },
}));
vi.mock('@/hooks/use-authorization', () => ({ useAuthorization: () => ({ isSuperAdmin: () => true, hasAnyRole: () => true }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import BdPipelineSettings from '@/pages/BdPipelineSettings';

describe('BD settings screen', () => {
  it('warns about a disabled account and saves a task list for one category only', async () => {
    render(<BdPipelineSettings />);
    expect(await screen.findByText(/Gone Person has a disabled or removed account/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tasks for category'), { target: { value: 'EOI' } });
    fireEvent.click(screen.getAllByLabelText('Remove task')[0]);
    fireEvent.click(screen.getByText('Save settings'));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    const config = (saved.mock.calls[0] as any)[0].p_config;
    expect(config.templates.EOI.schedule).toHaveLength(config.schedule.length - 1);
    expect(config.templates.EOI.criteria).toBeUndefined();
  });
});
