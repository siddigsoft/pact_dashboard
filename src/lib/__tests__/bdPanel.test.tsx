import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Panel } from '@/components/bd/ui';

describe('a collapsible section', () => {
  it('hides and shows its content without losing it', () => {
    render(<Panel title="Files" collapsible><input aria-label="Note" /></Panel>);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Files' }));
    expect(screen.getByLabelText('Note').parentElement?.className).toContain('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Expand Files' }));
    expect((screen.getByLabelText('Note') as HTMLInputElement).value).toBe('keep me');
  });
});
