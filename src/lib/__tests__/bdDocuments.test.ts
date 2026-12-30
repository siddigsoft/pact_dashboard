import { describe, expect, it } from 'vitest';
import { checklistFor, readStoredName, storageName } from '../bd/documents';

describe('bid documents', () => {
  it('picks the list for the kind of submission', () => {
    expect(checklistFor('ITB').title).toBe(checklistFor('Tender').title);
    expect(checklistFor('EOI').docs.some(d => d.key === 'eoi-letter')).toBe(true);
    expect(checklistFor('', 'EOI').title).toBe('Expression of interest');
    expect(checklistFor(null, 'Proposal').docs.some(d => d.key === 'technical')).toBe(true);
  });
  it('remembers which document a file is, and still reads older names', () => {
    expect(readStoredName(storageName('My ToR (v2).pdf', 'eoi-letter'))).toMatchObject({ key: 'eoi-letter', name: 'My_ToR_v2.pdf' });
    expect(readStoredName('1798__old-file.xlsx')).toEqual({ at: 1798, key: null, name: 'old-file.xlsx' });
  });
});
