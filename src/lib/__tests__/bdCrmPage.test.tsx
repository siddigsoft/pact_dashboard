// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const opps = [
  { id: 'o1', title: 'Free item', stage: 'prospect', created_at: '2026-01-01' },
  { id: 'o2', title: 'Linked item', stage: 'proposal', created_at: '2026-01-01' },
];
const rpc = vi.fn(async (name: string) => ({
  data: name === 'bd_crm_links' ? [{ opportunity_id: 'o2', bid_id: 'b7', bd_no: 7, status: 'preparation' }] : 'new-bid', error: null,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => (rpc as any)(...a),
    from: (table: string) => {
      const q: any = { select: () => q, order: () => q, eq: () => q, then: (r: any) => r({ data: table === 'crm_opportunities' ? opps : [], error: null }) };
      return q;
    },
  },
}));
vi.mock('@/hooks/use-bd-access', () => ({ useBdAccess: () => ({ data: { edit: true, view: true, admin: false, roles: [] } }) }));
vi.mock('@/hooks/use-authorization', () => ({ useAuthorization: () => ({ checkPermission: () => true }) }));
vi.mock('@/context/AppContext', () => ({ useAppContext: () => ({ currentUser: { id: 'u1' } }) }));
vi.mock('@/context/project/ProjectContext', () => ({ useProjectContext: () => ({ projects: [], addProject: vi.fn() }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }));
vi.mock('@/context/settings/SettingsContext', () => ({ useSettings: () => ({}) }));
vi.mock('@/hooks/use-filter-visibility', () => ({ useFilterVisibility: () => ({ isFilterVisible: () => true }) }));

import CRMOpportunities from '@/pages/CRMOpportunities';

describe('CRM opportunities with BD links', () => {
  it('offers Start proposal only when unlinked and locks the linked stage', async () => {
    render(<MemoryRouter><CRMOpportunities /></MemoryRouter>);
    expect(await screen.findByText('BD 7: stage set by BD Pipeline')).toBeTruthy();
    expect(screen.getAllByText('Start proposal')).toHaveLength(1);
    expect(screen.getAllByText(/Move to/)).toHaveLength(1);
    fireEvent.click(screen.getByText('Start proposal'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_start_from_opportunity', { p_opportunity: 'o1' }));
  });
});
