// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DEFAULT_BD_CONFIG } from '../bd/settings';

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
const bid = {
  id: 'b1', bd_no: 1, status: 'smt_review', title: 'Sample bid', client_name: 'Client', category: 'RFP', priority: 'High',
  deadline: '2099-01-05T10:00:00Z', deadline_offset: '+02:00', form: {}, tasks: [], conditions: [], version: 1, score: 100, rag: 'green',
  approvals_needed: 1, criteria: [{ label: 'Core?', weight: 100, answer: true, note: '' }], updated_at: 'u', estimated_value: null,
};
const running = { ...bid, id: 'b2', bd_no: 2, status: 'preparation', title: 'Running bid' };
const tasks = [
  { id: 't1', bid_id: 'b2', name: 'Budget', owner: 'owner_finance', due: '2099-01-01', kind: 'work', done_at: null, position: 1 },
  { id: 't2', bid_id: 'b2', name: 'Kickoff', owner: 'bd_lead', due: '2098-12-01', kind: 'work', done_at: 'x', position: 0 },
];
const rpc = vi.fn(async (name: string) => ({
  data: name === 'bd_reminder_status' ? { enabled: false, scheduled: true, last_run_at: null, last_sent: null, last_error: null }
    : name === 'bd_donors' ? [{ id: 'p1', name: 'UNICEF' }]
    : name === 'bd_crm_info' ? { linked: null, confirmed_new: false, matches: [{ id: 'o1', title: 'Similar CRM item', stage: 'prospect', partner_name: 'Client' }] }
    : name === 'bd_my_pending' ? [{ bid_id: 'b1', slot: 'single' }] : name === 'bd_save_bid' ? 'b1' : name === 'bd_decide' ? 'preparation' : null,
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
        range: () => q, select: () => q, eq: () => q, order: () => q, limit: () => q,
        single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
        then: (r: any) => r({ data: table === 'bd_experts' ? [{ id: 'e1', full_name: 'Sample Expert', profession: 'Economist', years_experience: 8, relationship: 'external', languages: [], education: [], employment: [], assignments: [] }] : table === 'bd_tasks' ? tasks : table === 'bd_bids' ? (one ? bid : [bid, running]) : table === 'bd_settings' ? { config: DEFAULT_BD_CONFIG } : [], error: null }),
      };
      return q;
    },
  },
}));
vi.mock('@/context/AppContext', () => ({ useAppContext: () => ({ currentUser: { id: 'u1' } }) }));
vi.mock('@/hooks/use-bd-access', () => ({ useBdAccess: () => ({ data: { admin: false, edit: true, view: true, roles: ['bd_lead'] }, isLoading: false, error: null }) }));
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
    expect(await screen.findByRole('columnheader', { name: 'Challenges and next steps' })).toBeTruthy();
    a.unmount();
    show('/bd-pipeline?tab=selected');
    expect(await screen.findByText('1 of 2 tasks (50%)')).toBeTruthy();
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
  it('lets the lead tick a task and holds quality check until all are done', async () => {
    show('/bd-pipeline?bid=b2');
    expect(await screen.findByText('Finish the tasks to send to quality check')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Done: Budget'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_task_done', { p_task: 't1', p_done: true }));
  });
  it('lists experts and opens a record', async () => {
    show('/bd-pipeline?tab=experts');
    fireEvent.click(await screen.findByText('Sample Expert'));
    expect(await screen.findByText('Create a CV in Word')).toBeTruthy();
    expect(screen.getByText('Not on any bid yet.')).toBeTruthy();
  });
  it('adds an expert from the database to a bid', async () => {
    show('/bd-pipeline?bid=new');
    fireEvent.click(await screen.findByText('3. Team and delivery'));
    fireEvent.change(screen.getByLabelText('Add from experts database'), { target: { value: 'e1' } });
    expect(screen.getByLabelText('Key experts: Name')).toHaveProperty('value', 'Sample Expert');
  });
  it('asks to link a similar CRM opportunity or confirm it is new', async () => {
    Object.assign(bid, { status: 'draft' });
    show('/bd-pipeline?bid=b1');
    fireEvent.click(await screen.findByText('None of these, it is new'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_link_opportunity', { p_id: 'b1', p_opportunity: null, p_confirm_new: true }));
    Object.assign(bid, { status: 'smt_review' });
  });
  it('links the chosen donor to the bid', async () => {
    show('/bd-pipeline?bid=new');
    fireEvent.change(await screen.findByLabelText('Project name / opportunity'), { target: { value: 'With donor' } });
    fireEvent.change(screen.getByLabelText('Client or target market'), { target: { value: 'unicef' } });
    fireEvent.click(screen.getByText('4. Selection and plan'));
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_save_bid',
      expect.objectContaining({ p_bid: expect.objectContaining({ title: 'With donor', form: expect.objectContaining({ partner_id: 'p1' }) }) })));
  });
  it('shows each report view', async () => {
    show('/bd-pipeline?tab=reports');
    expect(await screen.findByText('Quality check (0)')).toBeTruthy();
    fireEvent.click(screen.getByText('Calendar'));
    expect(screen.getByText('Show task dates')).toBeTruthy();
    fireEvent.click(screen.getByText('Workload'));
    expect(screen.getByText('Workload by person')).toBeTruthy();
    fireEvent.click(screen.getByText('Charts'));
    expect(screen.getByText('Results by donor')).toBeTruthy();
  });
  it('lists the bids behind a dashboard number and hides a register column', async () => {
    const a = show('/bd-pipeline');
    fireEvent.click(await screen.findByText('Open pipeline'));
    expect(screen.getByText('Open pipeline: 2 bid(s)')).toBeTruthy();
    a.unmount();
    show('/bd-pipeline?tab=register');
    fireEvent.click(await screen.findByLabelText('Objective'));
    expect(screen.queryByRole('columnheader', { name: 'Objective' })).toBeNull();
  });
});

describe('new opportunity form', () => {
  it('saves chosen sectors and offers the Excel template', async () => {
    show('/bd-pipeline?bid=new');
    expect(await screen.findByText('Get Excel template')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Project name / opportunity'), { target: { value: 'Sector bid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Health' }));
    fireEvent.click(screen.getByText('4. Selection and plan'));
    expect(screen.getByText('Still needed before Go/No-Go')).toBeTruthy();
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_save_bid',
      expect.objectContaining({ p_bid: expect.objectContaining({ title: 'Sector bid', form: expect.objectContaining({ sectors: ['Health'] }) }) })));
  });
});
