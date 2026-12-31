import { describe, expect, it } from 'vitest';
import { Document, Packer, Paragraph } from 'docx';
import { cvPayload, docxText, toExpert } from '../bd/cvRead';

describe('reading a CV', () => {
  it('takes the words out of a Word file', async () => {
    const doc = new Document({ sections: [{ children: [new Paragraph('Sample Expert'), new Paragraph('Health & evaluation')] }] });
    const data = await Packer.toBuffer(doc);
    expect(await docxText(data as unknown as ArrayBuffer)).toBe('Sample Expert\nHealth & evaluation');
  });

  it('refuses other file types', async () => {
    await expect(cvPayload({ name: 'cv.doc' } as File)).rejects.toThrow('PDF or Word');
  });

  it('keeps only values that fit the form', () => {
    const { expert, dob } = toExpert({
      full_name: ' Sample Expert ', years_experience: 'many', relationship: 'staff', dob: '1985-02-30', sectors: ['health', 'Mining'],
      training: ['First', 'Second'], employment: [{ from: '2019-03-01', to: 'Present', employer: 'Org', salary: 1 }, {}],
    }, ['Health', 'Education']);
    expect(expert).toEqual({ full_name: 'Sample Expert', sectors: ['Health'], training: 'First\nSecond', employment: [{ from: '2019-03', employer: 'Org' }] });
    expect(dob).toBe('');
    expect(toExpert(null, []).expert).toEqual({});
  });
});
