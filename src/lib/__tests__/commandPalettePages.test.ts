import { describe, expect, it } from 'vitest';
import { SEARCH_PAGES } from '@/components/CommandPalette';
import { PAGE_DEFS } from '@/lib/access-registry';
import { PAGE_ACCESS_REDIRECTS } from '@/lib/pageAccessRedirects';

describe('page search', () => {
  it('finds every registered page', () => {
    const urls = new Set(SEARCH_PAGES.map(p => p.url));
    const missing = PAGE_DEFS.filter(p => !urls.has(p.path) && !urls.has(PAGE_ACCESS_REDIRECTS.find(r => r.fromPath === p.path)?.toPath ?? ''));
    expect(missing.map(p => p.path)).toEqual([]);
    expect(urls.has('/bd-pipeline')).toBe(true);
    expect(urls.has('/odk-dashboard')).toBe(true);
  });
});
