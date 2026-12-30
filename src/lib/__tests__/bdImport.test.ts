import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildTemplate, readTemplate } from '../bd/template';
import { DEFAULT_BD_CONFIG } from '../bd/settings';

const context = { config: DEFAULT_BD_CONFIG, clients: ['UNICEF'], people: ['Sample Person'] };
/** Fill the template, save it and open it again, as a person would. */
async function roundTrip(fill: (book: ExcelJS.Workbook) => void) {
  const book = await buildTemplate(context);
  fill(book);
  const opened = new ExcelJS.Workbook();
  await opened.xlsx.load(await book.xlsx.writeBuffer() as ArrayBuffer);
  return readTemplate(opened, context);
}
const answer = (book: ExcelJS.Workbook, sheet: string, label: string, value: ExcelJS.CellValue) => {
  book.getWorksheet(sheet)!.eachRow(row => { if (row.getCell(1).value === label) row.getCell(2).value = value; });
};

describe('opportunity Excel template', () => {
  it('brings every step back into the form', async () => {
    const result = await roundTrip(book => {
      const one = (label: string, value: ExcelJS.CellValue) => answer(book, '1 Opportunity', label, value);
      one('Project name / opportunity', 'Midline survey');
      one('Client or target market', 'unicef');
      one('Category', 'rfp');
      one('Sectors', 'health; Education');
      one('Deadline date', new Date('2027-03-02T00:00:00Z'));
      one('Deadline time', '9:30');
      one('Deadline time zone', 'East Africa (UTC+3)');
      one('Estimated value', '12,500');
      answer(book, '2 About the project', 'About the project', 'A survey.');
      book.getWorksheet('3 Key experts')!.getRow(2).values = ['Sample Expert', 'Team Leader'];
      book.getWorksheet('3 Deliverables')!.getRow(2).values = ['Inception', 'Report', '2 weeks', 100];
      book.getWorksheet('4 Writing')!.getRow(2).values = ['Sample Person', 'Method', new Date('2027-02-20T00:00:00Z'), 'PACT'];
      for (let row = 2; row <= 5; row++) book.getWorksheet('4 Selection checks')!.getCell(`C${row}`).value = 'Yes';
      answer(book, '4 Options', 'New client', 'Yes');
    });
    expect(result.warnings).toEqual([]);
    expect(result.local).toBe('2027-03-02T09:30');
    expect(result.bid).toMatchObject({ title: 'Midline survey', client_name: 'UNICEF', category: 'RFP', deadline_offset: '+03:00', estimated_value: 12500, new_client: true });
    expect(result.bid.criteria?.every(c => c.answer === true)).toBe(true);
    expect(result.form).toMatchObject({
      sectors: ['Health', 'Education'], about: 'A survey.', experts: [{ name: 'Sample Expert', position: 'Team Leader' }],
      writing: [{ name: 'Sample Person', deadline: '2027-02-20' }], deliverables: [{ payment: '100' }],
    });
  });
  it('says what is wrong instead of guessing', async () => {
    const result = await roundTrip(book => {
      answer(book, '1 Opportunity', 'Category', 'Something');
      answer(book, '1 Opportunity', 'Deadline date', '2027-02-30');
    });
    expect(result.bid.category).toBeUndefined();
    expect(result.local).toBe('');
    expect(result.warnings.join(' ')).toMatch(/Category.*left empty/);
    expect(result.warnings.join(' ')).toMatch(/not a date/);
    expect(result.warnings.join(' ')).toMatch(/Project name is empty/);
  });
  it('refuses another workbook', () => {
    expect(() => readTemplate(new ExcelJS.Workbook(), context)).toThrow(/not the BD opportunity template/);
  });
});
