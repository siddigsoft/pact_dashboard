import { describe, expect, it } from 'vitest';
import { Packer } from 'docx';
import JSZip from 'jszip';
import { buildCv } from '../bd/cv';
import { cvStatus, duplicatesOf, filterExperts, overlapping, tenderHistory, type Expert } from '../bd/experts';

const expert = (patch: Partial<Expert> = {}): Expert => ({
  id: 'e1', full_name: 'Amal Osman', relationship: 'staff', languages: [{ language: 'Arabic' }], education: [], employment: [], assignments: [], ...patch,
});
const bid = (id: string, status: string, extra: object = {}) => ({
  id, bd_no: 1, status, title: `Bid ${id}`, client_name: 'UNDP', form: { experts: [{ expert_id: 'e1', position: 'Team Leader' }] }, ...extra,
}) as any;
const blank = { text: '', country: '', language: '', minYears: '', tender: '', relationship: '' };

describe('experts', () => {
  it('keeps proposed separate from submitted and spots overlapping bids', () => {
    const history = tenderHistory('e1', [bid('a', 'draft'), bid('b', 'submitted', { client_submitted_at: 'x' }), bid('c', 'lost'), bid('d', 'no_go')]);
    expect(history.map(h => h.state)).toEqual(['Proposed', 'Submitted', 'Lost', 'Not submitted']);
    expect(overlapping(history)).toBe(true);
    expect(overlapping(history.slice(1))).toBe(false);
  });
  it('warns about duplicates and old CVs', () => {
    const all = [expert({ email: 'a@x.org', phone: '+249 912 345 678' })];
    for (const c of [{ full_name: 'osman  AMAL' }, { email: 'A@X.org ' }, { phone: '0912345678' }]) expect(duplicatesOf(c, all)).toHaveLength(1);
    expect(duplicatesOf({ full_name: 'Badr' }, all)).toEqual([]);
    const file = [{ id: 'f', expert_id: 'e1', kind: 'cv' as const, path: 'p', name: 'cv', uploaded_at: '2025-01-01T00:00:00Z' }];
    const now = Date.parse('2026-12-30T00:00:00Z');
    expect(cvStatus(expert(), file, now)).toBe('old');
    expect(cvStatus(expert(), [], now)).toBe('none');
    expect(cvStatus(expert({ employment: [{ employer: 'x' }], updated_at: '2026-12-01T00:00:00Z' }), file, now)).toBe('current');
  });
  it('filters by language, experience and past tender', () => {
    const all = [expert({ years_experience: 12 })];
    expect(filterExperts(all, [bid('a', 'won')], { ...blank, language: 'arab', minYears: '10', tender: 'undp' })).toHaveLength(1);
    expect(filterExperts(all, [], { ...blank, tender: 'undp' })).toHaveLength(0);
    expect(filterExperts(all, [], { ...blank, minYears: '20' })).toHaveLength(0);
  });
  it('writes both CV styles, with date of birth only when asked', async () => {
    const read = async (style: 'world_bank' | 'un', dob?: string) => {
      const buffer = await Packer.toBuffer(buildCv(expert({ employment: [{ from: '2020-01', employer: 'Sample Org' }] }), style, { position: 'Team Leader', dob }));
      return (await JSZip.loadAsync(buffer)).file('word/document.xml')!.async('string');
    };
    const wb = await read('world_bank');
    for (const part of ['CURRICULUM VITAE', 'Team Leader', 'Sample Org', 'Certification', 'Arabic']) expect(wb).toContain(part);
    expect(wb).not.toContain('Date of birth');
    const un = await read('un', '1980-02-01');
    expect(un).toContain('PERSONAL HISTORY');
    expect(un).toContain('1980-02-01');
  });
});
