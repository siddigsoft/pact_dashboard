import { describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('./odkFieldTeamUtils', () => ({ invokeOdkSyncFunction: (...a: unknown[]) => invoke(...a) }));
import { fetchOdkAttachmentCached, getOdkAttachmentError } from './odkAttachmentCache';

const params = (docId: string) => ({ docId, configSlug: 'x', instanceId: 'i', filename: 'a.jpg' });

describe('ODK attachment downloads', () => {
  it('accepts a file sent directly and reports why one failed', async () => {
    URL.createObjectURL = () => 'blob:x';
    invoke.mockResolvedValueOnce({ data: new Blob(['abc']), errorMessage: null });
    expect((await fetchOdkAttachmentCached(params('ok'))).asset).toMatchObject({ contentType: 'image/jpeg', sizeBytes: 3 });

    invoke.mockResolvedValueOnce({ data: null, errorMessage: 'Could not fetch attachment (404).' });
    expect((await fetchOdkAttachmentCached(params('bad'))).asset).toBeNull();
    expect(getOdkAttachmentError('bad')).toContain('404');
  });
});
