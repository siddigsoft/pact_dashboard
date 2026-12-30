// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DEFAULT_BD_CONFIG } from '../bd/settings';

const bid = {
  id: 'b1', bd_no: 1, status: 'smt_review', title: 'Sample bid', client_name: 'Client', category: 'RFP', priority: 'High',
  deadline: '2099-01-05T10:00:00Z', deadline_offset: '+02:00', form: {}, tasks: [], conditions: [], version: 1, score: 100, rag: 'green',
  approvals_needed: 1, criteria: [{ label: 'Core?', weight: 100, answer: true, note: '' }], updated_at: 'u', estimated_value: null,
};
const rpc = vi.fn(async (name: string) => ({
  data: name === 'bd_my_pending' ? [{ bid_id: 'b1', slot: 'single' }] : name === 'bd_save_bid' ? 'b1' : name === 'bd_decide' ? 'preparation' : null,
  error: null,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...a: unknown[]) => (rpc as any)(...a),
    functions: { invoke: async () => ({}) },
    storage: { from: () => ({ list: async () => ({ data: [] }) }) },
    from: (table: string) => {
      let one = false;
      const q: any = {
        select: () => q, eq: () => q, order: () => q, limit: () => q,
        single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
        then: (r: any) => r({ data: table === 'bd_bids' ? (one ? bid : [bid]) : table === 'bd_settings' ? { config: DEFAULT_BD_CONFIG } : [], error: null }),
      };
      return q;
    },
  },
}));
vi.mock('@/context/AppContext', () => ({ useAppContext: () => ({ currentUser: { id: 'u1' } }) }));
vi.mock('@/hooks/use-bd-access', () => ({ useBdAccess: () => ({ data: { admin: false, edit: true, view: true, roles: [] }, isLoading: false, error: null }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/components/auth/ReportExportGate', () => ({ ReportExportGate: () => null }));
vi.mock('@/pages/BdPipelineSettings', () => ({ default: () => null }));

import BdPipeline from '@/pages/BdPipeline';

const show = (url: string) => render(<MemoryRouter initialEntries={[url]}><BdPipeline /></MemoryRouter>);

describe('BD Pipeline screens', () => {
  it('opens a waiting bid from the dashboard and records a Go', async () => {
    const view = show('/bd-pipeline');
    await screen.findByText('Needs your decision (1)');
    fireEvent.click(screen.getAllByText('BD 1 · Sample bid')[0]);
    fireEvent.click(await screen.findByText('Record decision'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_decide', expect.objectContaining({ p_id: 'b1', p_decision: 'go', p_version: 1 })));
    view.unmount();
  });
  it('shows the register and selected projects', async () => {
    const a = show('/bd-pipeline?tab=register');
    expect(await screen.findByText('Challenges and next steps')).toBeTruthy();
    a.unmount();
    show('/bd-pipeline?tab=selected');
    expect(await screen.findByText(/No selected projects yet/)).toBeTruthy();
  });
  it('saves a new opportunity through the four steps', async () => {
    show('/bd-pipeline?bid=new');
    fireEvent.change(await screen.findByLabelText('Project name / opportunity'), { target: { value: 'New one' } });
    fireEvent.change(screen.getByLabelText('Deadline date and time'), { target: { value: '2099-03-02T17:00' } });
    for (const step of ['2. About the project', '3. Team and delivery', '4. Selection and plan']) fireEvent.click(screen.getByText(step));
    expect(screen.getByLabelText('Due date: Submission')).toHaveProperty('value', '2099-02-27');
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_save_bid',
      expect.objectContaining({ p_bid: expect.objectContaining({ title: 'New one', deadline: '2099-03-02T17:00:00+02:00' }) })));
  });
});
