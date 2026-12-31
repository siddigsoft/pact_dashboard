// The Excel template for a new expert: one sheet, one person, the same sections as the form.
import type { Row as ExcelRow, Workbook } from 'exceljs';
import { AVAILABILITY, EXPERT_LISTS, RELATIONSHIPS, type Expert } from './experts';
import type { Row } from './bids';
import { INPUT, NAVY, box, dateValue, name, solid, text } from './template';

type Kind = 'date' | 'long' | 'number' | 'relationship' | 'sectors' | 'availability' | 'rate';
interface Field { id: keyof Expert | 'dob' | 'daily_rate' | 'rate_currency'; label: string; kind?: Kind; help?: string }

const SHEET = 'New expert';
const IDENTITY: Field[] = [
  { id: 'full_name', label: 'Full name', help: 'Required to save' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
  { id: 'nationality', label: 'Nationality' },
  { id: 'residence', label: 'Country of residence' },
  { id: 'dob', label: 'Date of birth', kind: 'date', help: 'Optional, restricted. For example 1985-04-23' },
  { id: 'relationship', label: 'Relationship', kind: 'relationship', help: 'Pick from the list' },
  { id: 'partner_firm', label: 'Partner firm' },
  { id: 'consent_on', label: 'Consent to store CV, given on', kind: 'date', help: 'Date, for example 2027-02-15' },
  { id: 'consent_note', label: 'How consent was given' },
  { id: 'linkedin', label: 'LinkedIn or portfolio link' },
];
const AVAILABLE: Field[] = [
  { id: 'availability', label: 'Availability', kind: 'availability', help: 'Pick from the list' },
  { id: 'available_from', label: 'Available from', kind: 'date', help: 'Only if available from a date' },
  { id: 'daily_rate', label: 'Daily rate', kind: 'rate', help: 'Numbers only. Restricted' },
  { id: 'rate_currency', label: 'Rate currency', help: 'Three letters, for example USD' },
];
const SKILLS: Field[] = [
  { id: 'summary', label: 'Executive summary', kind: 'long' },
  { id: 'profession', label: 'Profession' },
  { id: 'sectors', label: 'Professional sector', kind: 'sectors', help: 'Pick the field this profession belongs to' },
  { id: 'years_experience', label: 'Years of experience', kind: 'number', help: 'Whole number' },
  { id: 'specialisations', label: 'Specialisations', kind: 'long' },
  { id: 'qualifications', label: 'Key qualifications', kind: 'long' },
  { id: 'countries', label: 'Countries worked in', kind: 'long' },
  { id: 'memberships', label: 'Professional memberships', kind: 'long' },
  { id: 'training', label: 'Training and certificates', kind: 'long' },
  { id: 'computer_skills', label: 'Computer and other skills', kind: 'long' },
  { id: 'publications', label: 'Publications', kind: 'long' },
  { id: 'referees', label: 'References', kind: 'long' },
];
const FIELD_SECTIONS = [{ title: 'Identity and relationship', fields: IDENTITY }, { title: 'Skills', fields: SKILLS }, { title: 'Availability and rate', fields: AVAILABLE }];
const ROWS = { languages: 5, education: 5, employment: 10, assignments: 10 };
const WIDE = 6;

export async function buildExpertTemplate(required: string[] = [], sectors: string[] = []): Promise<Workbook> {
  const needed = new Set(['full_name', ...required]);
  const star = (id: string, label: string) => (needed.has(id) ? `${label} *` : label);
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(SHEET, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [32, 26, 26, 24, 20, 36].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
  const banner = (value: string, height: number, color: string, argb?: string, size?: number) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, WIDE);
    row.height = height;
    const cell = row.getCell(1);
    cell.font = { bold: !!size, size, color: { argb: color } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    if (argb) cell.fill = solid(argb);
  };
  const section = (title: string) => {
    sheet.addRow([]);
    banner(title, 24, 'FFFFFFFF', NAVY, 13);
  };
  const input = (row: ExcelRow, col: number) => {
    const cell = row.getCell(col);
    cell.fill = solid(INPUT);
    cell.border = { top: box, bottom: box, left: box, right: box };
    cell.alignment = { wrapText: true, vertical: 'top' };
    return cell;
  };

  banner('PACT BD Pipeline: new expert', 28, NAVY, undefined, 16);
  banner('One file is for one expert. Fill the yellow cells; fields marked * are required; leave empty what you do not know. Add the passport photo on the form in the app, not here. Then in BD Pipeline open Experts, press New expert, Import from Excel, check the form and press Save expert. Keep the headings and first-column labels as they are.', 34, 'FF667085');
  sheet.views = [{ state: 'frozen', ySplit: 2 }];

  for (const s of FIELD_SECTIONS) {
    section(s.title);
    for (const f of s.fields) {
      const row = sheet.addRow([star(f.id, f.label)]);
      row.getCell(1).font = { bold: true, color: { argb: needed.has(f.id) ? 'FFB42318' : 'FF000000' } };
      row.getCell(1).alignment = { vertical: 'top', wrapText: true };
      const cell = input(row, 2);
      if (f.kind === 'long') { sheet.mergeCells(row.number, 2, row.number, WIDE); row.height = 60; continue; }
      sheet.mergeCells(row.number, 2, row.number, 3);
      sheet.mergeCells(row.number, 4, row.number, WIDE);
      row.getCell(4).value = f.help ?? '';
      row.getCell(4).font = { italic: true, color: { argb: 'FF667085' } };
      // Kept as text so phone numbers keep their leading zeros and plus sign
      if (f.id === 'phone') cell.numFmt = '@';
      if (f.kind === 'date') cell.numFmt = 'yyyy-mm-dd';
      if (f.kind === 'sectors' && sectors.length) {
        const lists = book.getWorksheet('Lists') ?? book.addWorksheet('Lists', { state: 'hidden' });
        lists.getColumn(1).values = sectors;
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$A$1:$A$${sectors.length}`], showErrorMessage: false };
      }
      if (f.kind === 'availability') cell.dataValidation = { type: 'list', allowBlank: true, formulae: [`"${Object.values(AVAILABILITY).join(',')}"`], showErrorMessage: true };
      if (f.kind === 'relationship') {
        cell.value = RELATIONSHIPS.external;
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: [`"${Object.values(RELATIONSHIPS).join(',')}"`], showErrorMessage: true };
      }
    }
  }

  for (const t of EXPERT_LISTS) {
    section(star(t.key, t.title));
    const head = sheet.addRow(t.columns.map(([, label, type]) => (type === 'month' ? `${label.replace(/ \(.*/, '')} (yyyy-mm)` : label)));
    t.columns.forEach((_, i) => {
      const cell = head.getCell(i + 1);
      cell.font = { bold: true, color: { argb: NAVY } };
      cell.fill = solid('FFE4E9F2');
    });
    for (let r = 0; r < ROWS[t.key]; r++) {
      const row = sheet.addRow([]);
      t.columns.forEach(([, , type], i) => {
        const cell = input(row, i + 1);
        if (type === 'month') cell.numFmt = '@';
      });
    }
  }
  return book;
}

/** yyyy-mm; '' for empty or "present"; null when it cannot be read. */
function monthValue(value: unknown): string | null {
  const s = text(value);
  if (!s || /^(present|current|now)$/i.test(s)) return '';
  const m = /^(\d{4})-(\d{1,2})(-\d{1,2})?$/.exec(s);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2].padStart(2, '0')}` : null;
}

export function readExpertTemplate(book: Workbook, sectors: string[] = []): { expert: Partial<Expert>; dob: string; warnings: string[] } {
  const sheet = book.getWorksheet(SHEET);
  if (!sheet) throw new Error('This is not the expert template. Get a fresh template and fill that.');
  const warnings: string[] = [];
  const titles = new Map([...FIELD_SECTIONS, ...EXPERT_LISTS].map(s => [s.title.toLowerCase(), s.title]));
  const sections = new Map<string, ExcelRow[]>();
  let current: ExcelRow[] | undefined;
  sheet.eachRow(row => {
    const title = titles.get(name(row.getCell(1).value));
    if (title) sections.set(title, current = []);
    else current?.push(row);
  });

  const expert: Record<string, unknown> = {};
  let dob = '';
  for (const s of FIELD_SECTIONS) {
    const found = new Map((sections.get(s.title) ?? []).map(row => [name(row.getCell(1).value), row.getCell(2).value]));
    for (const f of s.fields) {
      const cell = found.get(f.label.toLowerCase());
      const value = text(cell);
      if (!value) continue;
      if (f.kind === 'date') {
        const date = dateValue(cell);
        if (date === null) warnings.push(`${f.label}: "${value}" is not a date like 2027-02-15.`);
        else if (f.id === 'dob') dob = date;
        else expert[f.id] = date;
      } else if (f.kind === 'number') {
        const n = Number(value);
        if (Number.isInteger(n) && n >= 0 && n <= 80) expert[f.id] = n;
        else warnings.push(`${f.label}: "${value}" is not a whole number from 0 to 80.`);
      } else if (f.kind === 'rate') {
        const n = Number(value.replace(/[,\s]/g, ''));
        if (Number.isFinite(n) && n >= 0) expert[f.id] = n;
        else warnings.push(`Daily rate: "${value}" is not a number.`);
      } else if (f.kind === 'availability') {
        const match = Object.entries(AVAILABILITY).find(([k, l]) => [k, l.toLowerCase()].includes(value.toLowerCase()));
        if (match) expert[f.id] = match[0]; else warnings.push(`Availability: "${value}" is not in the list.`);
      } else if (f.kind === 'sectors') {
        const match = sectors.find(s => s.toLowerCase() === value.toLowerCase());
        expert[f.id] = [match ?? value];
        if (!match) warnings.push(`Professional sector "${value}" is not in the list, kept as typed.`);
      } else if (f.kind === 'relationship') {
        const match = Object.entries(RELATIONSHIPS).find(([k, l]) => [k, l.toLowerCase()].includes(value.toLowerCase()));
        if (match) expert[f.id] = match[0]; else warnings.push(`Relationship: "${value}" is not in the list.`);
      } else expert[f.id] = value;
    }
  }

  for (const t of EXPERT_LISTS) {
    const [, ...body] = sections.get(t.title) ?? [];
    const rows: Row[] = [];
    for (const row of body) {
      const item: Row = {};
      t.columns.forEach(([key, label, type], i) => {
        const cell = row.getCell(i + 1).value;
        let value = text(cell);
        if (type === 'month' && value) {
          const month = monthValue(cell);
          if (month === null) warnings.push(`Row ${row.number}, ${label}: "${value}" is not a month like 2027-02.`);
          value = month ?? '';
        }
        if (value) item[key] = value;
      });
      if (Object.keys(item).length) rows.push(item);
    }
    if (rows.length) expert[t.key] = rows;
  }
  if (!expert.full_name) warnings.push('Full name is empty.');
  return { expert: expert as Partial<Expert>, dob, warnings };
}
