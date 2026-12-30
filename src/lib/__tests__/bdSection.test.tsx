import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { rpc, notify } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })), notify: vi.fn() }));
vi.mock('@/components/bd/data', () => ({
  notifyBd: notify,
  db: { rpc, from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ error: null, data: [
    { id: 1, kind: 'file', version: 1, path: 'p1', file_name: 'method_v1.docx', note: 'first', actor: 'w', created_at: '2027-01-01T10:00:00Z' },
    { id: 2, kind: 'file', version: 2, path: 'p2', file_name: 'method_v2.docx', note: null, actor: 'w', created_at: '2027-01-02T10:00:00Z' },
  ] }) }) }) }) },
}));
import { SectionWork } from '@/components/bd/SectionWork';

const bid = { id: 'b', status: 'preparation', title: 'T' } as never;
const show = (stage: string | null, userId: string, reviewer: boolean) => render(
  <SectionWork bid={bid} task={{ id: 't', name: 'Writing: Method', stage, done_at: null } as never} userId={userId}
    canWork reviewer={reviewer} leads={['lead']} writers={['w']} names={{ w: 'Writer One' }} reload={async () => {}} />);

describe('a writing section', () => {
  it('lets the writer see versions and send the latest for review', async () => {
    show('in_progress', 'w', false);
    expect(await screen.findByText('method_v2.docx')).toBeTruthy();
    expect(screen.getByText('(latest)').parentElement?.textContent).toContain('method_v2.docx');
    expect(screen.queryByText('Approve: mark done')).toBeNull();
    fireEvent.click(screen.getByText('Send for review'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(['lead'], bid, 'BD section ready for review', expect.any(String)));
    expect(rpc).toHaveBeenCalledWith('bd_section_action', expect.objectContaining({ p_action: 'submit' }));
  });
  it('asks the BD lead for a reason before sending back', async () => {
    show('review', 'lead', true);
    const back = (await screen.findByText('Request changes')).closest('button')!;
    expect(back.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note on Writing: Method'), { target: { value: 'Add sampling' } });
    fireEvent.click(back);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_section_action', expect.objectContaining({ p_action: 'changes', p_note: 'Add sampling' })));
  });
});
