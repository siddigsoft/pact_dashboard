import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildExpertTemplate, readExpertTemplate } from '../bd/expertTemplate';
import { missingExpertFields } from '../bd/settings';
import { availabilityLabel, webLink } from '../bd/experts';

async function roundTrip(fill: (sheet: ExcelJS.Worksheet, at: (label: string) => number) => void) {
  const book = await buildExpertTemplate();
  const sheet = book.getWorksheet('New expert')!;
  fill(sheet, label => {
    let found = 0;
    sheet.eachRow((row, n) => { if (!found && String(row.getCell(1).value).replace(/ \*$/, '') === label) found = n; });
    if (!found) throw new Error(`No row ${label}`);
    return found;
  });
  const opened = new ExcelJS.Workbook();
  await opened.xlsx.load(await book.xlsx.writeBuffer() as ArrayBuffer);
  return readExpertTemplate(opened);
}

describe('expert Excel template', () => {
  it('brings every section back into the form', async () => {
    const result = await roundTrip((sheet, at) => {
      const one = (label: string, value: ExcelJS.CellValue) => { sheet.getCell(at(label), 2).value = value; };
      const table = (title: string, values: ExcelJS.CellValue[]) => values.forEach((v, i) => { sheet.getCell(at(title) + 2, i + 1).value = v; });
      one('Full name', 'Sample Expert');
      one('Phone', '+249 0912');
      one('Date of birth', new Date('1985-04-23T00:00:00Z'));
      one('Relationship', 'PACT staff');
      one('Years of experience', 12);
      one('Availability', 'Available from a date');
      one('Available from', '2027-03-01');
      one('Daily rate', '1,200');
      one('Rate currency', 'USD');
      one('Key qualifications', 'Evaluation');
      table('Languages', ['Arabic', 'Fluent', 'Fluent', 'Good']);
      table('Education', ['MSc', 'Sample University', 2010]);
      table('Employment record', ['2019-3', 'present', 'Sample Org', 'Lead', 'Sudan', 'Surveys']);
      table('Relevant assignments', ['Baseline', 2022, 'Client', 'Sudan', 'Lead', 'Design']);
    });
    expect(result.warnings).toEqual([]);
    expect(result.dob).toBe('1985-04-23');
    expect(result.expert).toMatchObject({
      full_name: 'Sample Expert', phone: '+249 0912', relationship: 'staff', years_experience: 12, qualifications: 'Evaluation', availability: 'from', available_from: '2027-03-01', daily_rate: 1200, rate_currency: 'USD',
      languages: [{ language: 'Arabic', speaking: 'Fluent', reading: 'Fluent', writing: 'Good' }],
      education: [{ degree: 'MSc', institution: 'Sample University', year: '2010' }],
      employment: [{ from: '2019-03', employer: 'Sample Org', position: 'Lead', country: 'Sudan', duties: 'Surveys' }],
      assignments: [{ name: 'Baseline', year: '2022' }],
    });
  });

  it('says what it could not read and rejects other files', async () => {
    const result = await roundTrip((sheet, at) => { sheet.getCell(at('Years of experience'), 2).value = 'many'; });
    expect(result.warnings).toHaveLength(2);
    expect(() => readExpertTemplate(new ExcelJS.Workbook())).toThrow('not the expert template');
  });
});

describe('required expert fields', () => {
  it('lists only the ticked fields that are empty', () => {
    const required = ['photo', 'summary', 'education', 'years_experience'];
    expect(missingExpertFields({ photo: false, summary: ' ', education: [{}], years_experience: 0 }, required))
      .toEqual(['Passport photo', 'Executive summary', 'Education']);
  });

  it('marks them in the template and still reads it back', async () => {
    const book = await buildExpertTemplate(['summary', 'education']);
    const sheet = book.getWorksheet('New expert')!;
    let summary = 0;
    sheet.eachRow((row, n) => { if (row.getCell(1).value === 'Executive summary *') summary = n; });
    sheet.getCell(summary, 2).value = 'Short profile';
    expect(readExpertTemplate(book).expert.summary).toBe('Short profile');
  });
});

describe('availability and links', () => {
  it('treats a date that has arrived as available now and never links to script', () => {
    expect(availabilityLabel({ availability: 'from', available_from: '2027-01-01' }, '2027-02-01')).toBe('Available now');
    expect(availabilityLabel({ availability: 'from', available_from: '2027-03-01' }, '2027-02-01')).toBe('From 2027-03-01');
    expect(availabilityLabel({})).toBe('');
    expect(webLink('javascript:alert(1)')).toBe('https://javascript:alert(1)');
    expect(webLink('HTTPS://example.com')).toBe('HTTPS://example.com');
  });
});
