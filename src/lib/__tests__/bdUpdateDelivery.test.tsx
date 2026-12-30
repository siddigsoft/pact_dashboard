import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })) }));
vi.mock('@/components/bd/data', () => ({ db: { rpc }, notifyBd: vi.fn() }));
vi.mock('@/components/bd/KeyExperts', () => ({ KeyExperts: () => <div>experts editor</div> }));
import { UpdateDelivery } from '@/components/bd/UpdateDelivery';

const show = (status: string) => render(<UpdateDelivery data={{} as never} reload={async () => {}}
  bid={{ id: 'b', status, updated_at: 's', form: { deliverables: [{ task: 'Inception' }] } } as never} />);

describe('updating team and delivery after Go', () => {
  it('adds a deliverable during preparation and drops empty rows', async () => {
    show('preparation');
    fireEvent.click(screen.getByText('Update team and delivery'));
    expect(screen.getByText('experts editor')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Add row to Deliverables and phasing'));
    fireEvent.change(screen.getAllByLabelText('Deliverables and phasing: Deliverable')[1], { target: { value: 'Report' } });
    fireEvent.click(screen.getByLabelText('Add row to Supporting roles'));
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('bd_update_delivery', {
      p_id: 'b', p_expected: 's', p_form: { experts: [], support: [], partners: [], deliverables: [{ task: 'Inception' }, { deliverable: 'Report' }] },
    }));
  });
  it('offers only deliverables once the bid is won', () => {
    show('won');
    fireEvent.click(screen.getByText('Update deliverables'));
    expect(screen.queryByText('experts editor')).toBeNull();
    expect(screen.queryByText('Supporting roles')).toBeNull();
  });
});
