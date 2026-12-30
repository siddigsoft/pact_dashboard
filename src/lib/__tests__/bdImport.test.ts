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
const sheetOf = (book: ExcelJS.Workbook) => book.getWorksheet('New opportunity')!;
/** Row number of a heading or first-column label. */
const at = (book: ExcelJS.Workbook, label: string) => {
  let found = 0;
  sheetOf(book).eachRow((row, n) => { if (!found && String(row.getCell(1).value).replace(/ \*$/, '') === label) found = n; });
  if (!found) throw new Error(`No row ${label}`);
  return found;
};
const answer = (book: ExcelJS.Workbook, label: string, value: ExcelJS.CellValue) => { sheetOf(book).getCell(at(book, label), 2).value = value; };
/** First input row of a table: heading, then column names, then rows. */
const fill = (book: ExcelJS.Workbook, title: string, values: ExcelJS.CellValue[]) => {
  const row = sheetOf(book).getRow(at(book, title) + 2);
  values.forEach((v, i) => { row.getCell(i + 1).value = v; });
};

describe('opportunity Excel template', () => {
  it('brings every step back into the form', async () => {
    const result = await roundTrip(book => {
      const one = (label: string, value: ExcelJS.CellValue) => answer(book, label, value);
      one('Project name / opportunity', 'Midline survey');
      one('Client or target market', 'unicef');
      one('Category', 'rfp');
      one('Sectors', 'health; Education');
      one('Deadline date', new Date('2027-03-02T00:00:00Z'));
      one('Deadline time', '9:30');
      one('Deadline time zone', 'East Africa (UTC+3)');
      one('Estimated value', '12,500');
      answer(book, 'About the project', 'A survey.');
      fill(book, 'Step 3 · Key experts', ['Sample Expert', 'Team Leader']);
      fill(book, 'Step 3 · Deliverables', ['Inception', 'Report', '2 weeks', 100]);
      fill(book, 'Step 4 · Writing plan', ['Sample Person', 'Method', new Date('2027-02-20T00:00:00Z'), 'PACT']);
      const first = at(book, 'Step 4 · Selection checks') + 2;
      for (let row = first; row < first + 4; row++) sheetOf(book).getCell(row, 3).value = 'Yes';
      answer(book, 'New client', 'Yes');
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
      answer(book, 'Category', 'Something');
      answer(book, 'Deadline date', '2027-02-30');
    });
    expect(result.bid.category).toBeUndefined();
    expect(result.local).toBe('');
    expect(result.warnings.join(' ')).toMatch(/Category.*left empty/);
    expect(result.warnings.join(' ')).toMatch(/not a date/);
    expect(result.warnings.join(' ')).toMatch(/Project name is empty/);
  });
  it('is one sheet to fill, and keeps rows a person adds', async () => {
    const result = await roundTrip(book => {
      expect(book.worksheets.filter(w => w.state === 'visible').map(w => w.name)).toEqual(['New opportunity']);
      const next = at(book, 'Step 3 · Supporting roles') - 1;
      sheetOf(book).spliceRows(next, 0, ['Added Expert', 'Analyst']);
    });
    expect(result.form.experts).toEqual([{ name: 'Added Expert', position: 'Analyst' }]);
  });
  it('refuses another workbook', () => {
    expect(() => readTemplate(new ExcelJS.Workbook(), context)).toThrow(/not the BD opportunity template/);
  });
});
