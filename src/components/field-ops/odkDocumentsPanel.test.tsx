import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const saved: { name: string; blob: Blob }[] = [];
vi.mock('file-saver', () => ({ saveAs: (blob: Blob, name: string) => saved.push({ blob, name }) }));
vi.mock('./odkAttachmentCache', () => ({
  fetchOdkAttachmentCached: async ({ filename }: { filename: string }) =>
    filename === 'bad.jpg'
      ? { asset: null, errorMessage: 'no' }
      : { asset: { objectUrl: 'data:text/plain,hello', contentType: 'image/jpeg', sizeBytes: 5 }, errorMessage: null },
  getCachedOdkAttachment: () => null,
  getOdkAttachmentError: () => null,
  formatAttachmentBytes: () => '',
}));
const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

import { OdkDocumentsPanel } from './OdkDocumentsPanel';
import { uniquePath } from './odkDocumentZip';

const rec = (id: string, name: string, nid: string, raw: any): any => ({
  external_id: id, full_name: name, timestamp: `2026-12-2${id}`,
  resolvedHubName: 'H', resolvedStateName: 'S', resolvedLocalityName: 'L',
  raw_data: { SECTION_B: { B04: nid }, ...raw },
});

describe('ODK documents by person', () => {
  it('keeps Arabic names and never overwrites a file in the ZIP', () => {
    const used = new Set<string>();
    expect(uniquePath(used, 'ياسين صلاح_123', 'CV.PDF')).toBe('ياسين_صلاح_123/CV.pdf');
    expect(uniquePath(used, 'ياسين صلاح_123', 'CV.pdf')).toBe('ياسين_صلاح_123/CV_2.pdf');
  });

  it('groups by National ID and downloads one person in a single click', async () => {
    render(<OdkDocumentsPanel configSlug="x" submissions={[
      rec('1', 'Person One', '11111111111', { SECTION_K: { K00: 'front.jpg', K01: 'bad.jpg' } }),
      rec('2', 'Person One', '11111111111', { SECTION_M: { M00: 'cv.pdf' }, SECTION_ID_PIN: { prev_photo_filename: 'old.jpg' } }),
      rec('3', 'Person Two', '22222222222', { SECTION_K: { K00: 'f2.jpg' } }),
    ]} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Person Two', 'Person One']);
    expect(screen.getByText('Download all (4)')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Download all' })[1]);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('Person_One_11111111111.zip');
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: '1 of 3 file(s) could not be downloaded' }));
  });
});
