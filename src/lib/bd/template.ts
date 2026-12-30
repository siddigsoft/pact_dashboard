// The Excel template for a new opportunity: one sheet holds all four steps of the form.
import type { Cell, Font, Row as ExcelRow, Workbook } from 'exceljs';
import type { Bid, BidFormData, Criterion, Row } from './bids';
import { BD_ROLES, FIXED_REQUIRED, criteriaFor, type BdConfig } from './settings';

export const OFFSETS: [string, string][] = [['+02:00', 'Sudan / CAT (UTC+2)'], ['+03:00', 'East Africa (UTC+3)'], ['+00:00', 'UTC'], ['+01:00', 'UTC+1'], ['+04:00', 'UTC+4'], ['-05:00', 'US Eastern (UTC−5)']];
export const SUBMISSION_TYPES = ['Proposal', 'EOI'];
export const AFFILIATIONS = ['PACT', 'Consortium', 'Expert'];
const YES_NO = ['Yes', 'No'];
export const NAVY = 'FF0F2041';
export const INPUT = 'FFFFF8E1';

type ListKey = keyof BdConfig['lists'] | 'submission' | 'zones' | 'yesno' | 'affiliations' | 'clients' | 'people' | 'teams';
type Kind = 'text' | 'date' | 'time' | 'number' | 'long' | 'yesno';
interface Field { id: string; label: string; help?: string; list?: ListKey; strict?: boolean; kind?: Kind }

const OPPORTUNITY: Field[] = [
  { id: 'title', label: 'Project name / opportunity', help: 'Required to save' },
  { id: 'client_name', label: 'Client or target market', list: 'clients', help: 'Pick from the list or type a new name' },
  { id: 'client_type', label: 'Client type', list: 'client_types' },
  { id: 'sectors', label: 'Sectors', list: 'sectors', help: 'Pick one, or type several separated by ;' },
  { id: 'country', label: 'Country or area', list: 'countries' },
  { id: 'objective', label: 'Objective' },
  { id: 'submission_type', label: 'Submission type', list: 'submission', strict: true },
  { id: 'category', label: 'Category', list: 'categories', strict: true },
  { id: 'priority', label: 'Priority', list: 'priorities', strict: true },
  { id: 'assignment_type', label: 'Assignment type', list: 'assignment_types' },
  { id: 'duration', label: 'Expected duration', list: 'durations' },
  { id: 'language', label: 'Proposal language', list: 'languages' },
  { id: 'channel', label: 'Submission channel', list: 'channels' },
  { id: 'start_date', label: 'Start date', kind: 'date', help: 'Date, for example 2027-02-15' },
  { id: 'deadline_date', label: 'Deadline date', kind: 'date', help: 'Date, for example 2027-03-02' },
  { id: 'deadline_time', label: 'Deadline time', kind: 'time', help: '24-hour time, for example 17:00' },
  { id: 'zone', label: 'Deadline time zone', list: 'zones', strict: true },
  { id: 'estimated_value', label: 'Estimated value', kind: 'number', help: 'Optional, numbers only' },
  { id: 'currency', label: 'Currency', help: 'Three letters, for example USD' },
  { id: 'task_responsible', label: 'Task responsible', list: 'people' },
  { id: 'supporting_team', label: 'Supporting team', list: 'teams', help: 'Pick one, or type several separated by ;' },
  { id: 'referrals', label: 'Referred by', list: 'referrals', help: 'Pick one, or type several separated by ;' },
];
const ABOUT: Field[] = [
  { id: 'about', label: 'About the project', kind: 'long' },
  { id: 'purpose', label: 'Assignment purpose and objective', kind: 'long' },
  { id: 'rationale', label: 'Project rationale and objective', kind: 'long' },
  { id: 'sow', label: 'Project description (scope of work)', kind: 'long' },
];
const FLAGS: Field[] = [
  { id: 'new_client', label: 'New client', list: 'yesno', strict: true, kind: 'yesno' },
  { id: 'new_geography', label: 'New country or area for PACT', list: 'yesno', strict: true, kind: 'yesno' },
  { id: 'new_consortium', label: 'New consortium partner', list: 'yesno', strict: true, kind: 'yesno' },
  { id: 'above_threshold', label: 'Above budget threshold', list: 'yesno', strict: true, kind: 'yesno' },
  { id: 'require_two', label: 'Ask for two approvals anyway', list: 'yesno', strict: true, kind: 'yesno' },
  { id: 'require_two_reason', label: 'Reason for two approvals' },
  { id: 'weights_reason', label: 'Reason for changing the checks or weights' },
  { id: 'weekend_working', label: 'Weekend working (online) for this bid', list: 'yesno', strict: true, kind: 'yesno' },
];

interface Column { key: string; label: string; list?: ListKey; date?: boolean }
type TableKey = 'experts' | 'support' | 'deliverables' | 'partners' | 'writing';
const PERSON: Column[] = [
  { key: 'name', label: 'Name' }, { key: 'position', label: 'Position', list: 'positions' }, { key: 'profession', label: 'Profession' },
  { key: 'role', label: 'Role', list: 'positions' }, { key: 'experience', label: 'Experience' },
];
const CHECK_COLUMNS = ['Check', 'Weight', 'Answer (Yes / No)', 'Short note or ToR page'];

const SHEET = 'New opportunity';
// Section headings in the first column; the import finds everything by these
const TITLES = {
  opportunity: 'Step 1 · Opportunity', about: 'Step 2 · About the project',
  experts: 'Step 3 · Key experts', support: 'Step 3 · Supporting roles', deliverables: 'Step 3 · Deliverables', partners: 'Step 3 · Consortium partners',
  checks: 'Step 4 · Selection checks', options: 'Step 4 · Approval options', writing: 'Step 4 · Writing plan',
};
const TABLES: { key: TableKey; rows: number; columns: Column[] }[] = [
  { key: 'experts', rows: 8, columns: PERSON },
  { key: 'support', rows: 6, columns: PERSON },
  { key: 'deliverables', rows: 8, columns: [{ key: 'task', label: 'Phase or task' }, { key: 'deliverable', label: 'Deliverable' }, { key: 'duration', label: 'Duration' }, { key: 'payment', label: 'Payment %' }] },
  { key: 'partners', rows: 5, columns: [{ key: 'name', label: 'Name' }, { key: 'competency', label: 'Core competency' }, { key: 'country', label: 'Country', list: 'countries' }, { key: 'contact', label: 'Contact' }] },
  { key: 'writing', rows: 8, columns: [{ key: 'name', label: 'Name', list: 'people' }, { key: 'section', label: 'Section' }, { key: 'deadline', label: 'Deadline', date: true }, { key: 'affiliation', label: 'PACT / consortium / expert', list: 'affiliations' }] },
];

/** Saves a workbook to the user's Downloads folder. */
export async function downloadBook(book: Workbook, file: string) {
  const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: file });
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers start the download after the click returns
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export interface TemplateContext { config: BdConfig; clients: string[]; people: string[] }

function listValues({ config, clients, people }: TemplateContext): Record<ListKey, string[]> {
  return {
    ...config.lists, submission: SUBMISSION_TYPES, zones: OFFSETS.map(z => z[1]), yesno: YES_NO, affiliations: AFFILIATIONS,
    clients, people, teams: Object.entries(BD_ROLES).filter(([k]) => k.startsWith('owner_') || k.startsWith('bd_')).map(([, v]) => v),
  };
}

export const box = { style: 'thin' as const, color: { argb: 'FFD0D5DD' } };
export const solid = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });

export async function buildTemplate(context: TemplateContext): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const values = listValues(context);
  const keys = Object.keys(values) as ListKey[];
  const sheet = book.addWorksheet(SHEET, { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [42, 30, 28, 30, 24].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });

  const pick = (key: ListKey, strict: boolean) => {
    if (!values[key].length) return undefined;
    const column = String.fromCharCode(65 + keys.indexOf(key));
    return {
      type: 'list' as const, allowBlank: true, formulae: [`Lists!$${column}$2:$${column}$${values[key].length + 1}`],
      showErrorMessage: strict, errorTitle: 'Choose from the list', error: 'Please pick one of the values in the list.',
    };
  };
  const input = (cell: Cell) => {
    cell.fill = solid(INPUT);
    cell.border = { top: box, bottom: box, left: box, right: box };
    cell.alignment = { wrapText: true, vertical: 'top' };
    return cell;
  };
  // Deadline date and time are one required item in the app
  const needed = new Set([...FIXED_REQUIRED, ...context.config.required]);
  needed.add('deadline_date');
  needed.add('deadline_time');
  needed.add('zone');
  const star = (id: string, label: string) => (needed.has(id) ? `${label} *` : label);
  const red = (cell: Cell) => { if (String(cell.value).endsWith(' *')) cell.font = { ...cell.font, color: { argb: 'FFB42318' } }; };
  const banner = (value: string, height: number, font: Partial<Font>, argb?: string) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, 5);
    row.height = height;
    const cell = row.getCell(1);
    cell.font = font;
    cell.alignment = { vertical: 'middle', wrapText: true };
    if (argb) cell.fill = solid(argb);
  };
  const section = (title: string) => {
    sheet.addRow([]);
    banner(title, 24, { bold: true, size: 13, color: { argb: 'FFFFFFFF' } }, NAVY);
  };
  const columnHeads = (labels: string[]) => {
    const row = sheet.addRow(labels);
    labels.forEach((_, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { bold: true, color: { argb: NAVY } };
      cell.fill = solid('FFE4E9F2');
    });
  };
  const fields = (list: Field[], prefill: Record<string, string> = {}) => {
    for (const f of list) {
      const row = sheet.addRow([star(f.id, f.label), prefill[f.id] ?? null]);
      const n = row.number;
      row.getCell(1).font = { bold: true };
      red(row.getCell(1));
      row.getCell(1).alignment = { vertical: 'top', wrapText: true };
      if (f.kind === 'long') { sheet.mergeCells(n, 2, n, 5); row.height = 90; }
      else {
        sheet.mergeCells(n, 2, n, 3);
        sheet.mergeCells(n, 4, n, 5);
        const help = row.getCell(4);
        help.value = f.help ?? '';
        help.font = { italic: true, color: { argb: 'FF667085' } };
      }
      const cell = input(row.getCell(2));
      if (f.kind === 'date') cell.numFmt = 'yyyy-mm-dd';
      if (f.kind === 'time') cell.numFmt = '@';
      const options = f.list && pick(f.list, !!f.strict);
      if (options) cell.dataValidation = options;
    }
  };
  const table = (key: TableKey) => {
    const t = TABLES.find(x => x.key === key)!;
    section(star(key, TITLES[key]));
    columnHeads(t.columns.map(c => c.label));
    for (let r = 0; r < t.rows; r++) {
      const row = sheet.addRow([]);
      t.columns.forEach((c, i) => {
        const cell = input(row.getCell(i + 1));
        if (c.date) cell.numFmt = 'yyyy-mm-dd';
        const options = c.list && pick(c.list, false);
        if (options) cell.dataValidation = options;
      });
    }
  };

  banner('PACT BD Pipeline: new opportunity', 28, { bold: true, size: 16, color: { argb: NAVY } });
  banner('Fill the yellow cells from top to bottom; fields marked * are required; leave empty what you do not know. Then in BD Pipeline press New opportunity, Import from Excel, check the form and press Save. Keep the headings and first-column labels as they are.', 34, { italic: true, color: { argb: 'FF667085' } });
  sheet.views = [{ state: 'frozen', ySplit: 2 }];

  section(TITLES.opportunity);
  fields(OPPORTUNITY, { submission_type: 'Proposal', zone: OFFSETS[0][1], currency: context.config.approvals.currency });
  section(TITLES.about);
  fields(ABOUT);
  table('experts');
  table('support');
  table('deliverables');
  table('partners');

  section(`${TITLES.checks} *`);
  columnHeads(CHECK_COLUMNS);
  const standard = context.config.scoring.criteria;
  for (let i = 0; i < standard.length + 3; i++) {
    const row = sheet.addRow(standard[i] ? [standard[i].label, standard[i].weight] : []);
    sheet.mergeCells(row.number, 4, row.number, 5);
    for (let col = 1; col <= 4; col++) input(row.getCell(col));
    row.getCell(3).dataValidation = pick('yesno', true)!;
  }
  section(TITLES.options);
  fields(FLAGS);
  table('writing');

  const lists = book.addWorksheet('Lists', { state: 'hidden' });
  keys.forEach((key, i) => { lists.getColumn(i + 1).values = [key, ...values[key]]; });
  return book;
}

/** What a cell shows, whatever Excel stored in it. */
function raw(value: unknown): string | number | Date {
  if (value === null || value === undefined) return '';
  if (value instanceof Date || typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const v = value as { richText?: { text: string }[]; text?: unknown; result?: unknown };
  if (v.richText) return v.richText.map(r => r.text).join('');
  if (v.text !== undefined) return raw(v.text);
  return raw(v.result);
}
/** A heading or label as typed, without the required mark. */
export const name = (value: unknown) => text(value).replace(/\s*\*$/, '').toLowerCase();
export const text = (value: unknown) => {
  const v = raw(value);
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
};

export function dateValue(value: unknown): string | null {
  const s = text(value);
  if (!s) return '';
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}
function timeValue(value: unknown): string | null {
  const v = raw(value);
  if (v instanceof Date) return v.toISOString().slice(11, 16);
  if (typeof v === 'number' && v >= 0 && v < 1) return new Date(Math.round(v * 1440) * 60000).toISOString().slice(11, 16);
  const s = String(v).trim();
  if (!s) return '';
  const m = /^(\d{1,2}):(\d\d)$/.exec(s);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

export interface Imported {
  bid: Partial<Bid>; form: Partial<BidFormData>;
  /** Deadline in the donor's time zone, yyyy-mm-ddThh:mm; empty when not given. */
  local: string;
  warnings: string[];
}

export function readTemplate(book: Workbook, context: TemplateContext): Imported {
  const values = listValues(context);
  const warnings: string[] = [];
  const sheet = book.getWorksheet(SHEET);
  if (!sheet) throw new Error('This is not the BD opportunity template. Get a fresh template and fill that.');

  // Rows are grouped under the section headings, so added rows do not matter
  const titles = new Map(Object.values(TITLES).map(t => [t.toLowerCase(), t]));
  const sections = new Map<string, ExcelRow[]>();
  let current: ExcelRow[] | undefined;
  sheet.eachRow(row => {
    const title = titles.get(name(row.getCell(1).value));
    if (title) sections.set(title, current = []);
    else current?.push(row);
  });
  const answers = (title: string) => {
    const found = new Map<string, unknown>();
    for (const row of sections.get(title) ?? []) found.set(name(row.getCell(1).value), row.getCell(2).value);
    return (f: Field) => found.get(f.label.toLowerCase());
  };
  const match = (value: string, options: string[]) => options.find(o => o.toLowerCase() === value.toLowerCase());
  const bid: Record<string, unknown> = {};
  const form: Record<string, unknown> = {};
  let date = '', time = '';

  const opportunity = answers(TITLES.opportunity);
  for (const f of OPPORTUNITY) {
    const value = text(opportunity(f));
    if (!value) continue;
    if (f.kind === 'date' || f.kind === 'time') {
      const parsed = f.kind === 'date' ? dateValue(opportunity(f)) : timeValue(opportunity(f));
      if (parsed === null) warnings.push(`${f.label}: "${value}" is not ${f.kind === 'date' ? 'a date like 2027-03-02' : 'a time like 17:00'}.`);
      else if (f.id === 'deadline_date') date = parsed;
      else if (f.id === 'deadline_time') time = parsed;
      else bid[f.id] = parsed;
    } else if (f.id === 'estimated_value') {
      const n = Number(value.replace(/[,\s]/g, ''));
      if (Number.isFinite(n) && n >= 0) bid[f.id] = n; else warnings.push(`Estimated value: "${value}" is not a number.`);
    } else if (f.id === 'zone') {
      const zone = OFFSETS.find(([o, l]) => o === value || l.toLowerCase() === value.toLowerCase());
      if (zone) bid.deadline_offset = zone[0]; else warnings.push(`Time zone "${value}" is not in the list.`);
    } else if (f.id === 'sectors' || f.id === 'referrals') {
      const options = values[f.id as 'sectors' | 'referrals'];
      const parts = value.split(';').map(p => p.trim()).filter(Boolean);
      form[f.id] = parts.map(p => match(p, options) ?? p);
      const unknown = parts.filter(p => !match(p, options));
      if (unknown.length) warnings.push(`${f.label}: ${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} not in the list; kept as typed.`);
    } else {
      let answer = f.list ? match(value, values[f.list]) ?? value : value;
      if (f.strict && f.list && !match(value, values[f.list])) { warnings.push(`${f.label}: "${value}" is not in the list, so it was left empty.`); continue; }
      if (f.id === 'currency') answer = value.toUpperCase().slice(0, 3);
      if (['client_type', 'assignment_type', 'duration', 'language', 'channel'].includes(f.id)) form[f.id] = answer;
      else bid[f.id] = answer;
    }
  }

  const about = answers(TITLES.about);
  for (const f of ABOUT) {
    const value = text(about(f));
    if (value) form[f.id] = value;
  }
  const options = answers(TITLES.options);
  for (const f of FLAGS) {
    const value = text(options(f));
    if (!value) continue;
    if (f.kind !== 'yesno') bid[f.id] = value;
    else if (match(value, YES_NO)) bid[f.id] = value.toLowerCase() === 'yes';
    else warnings.push(`${f.label}: answer Yes or No.`);
  }

  for (const t of TABLES) {
    const [head, ...body] = sections.get(TITLES[t.key]) ?? [];
    if (!head) continue;
    const at = new Map<string, number>();
    head.eachCell((c, i) => at.set(text(c.value).toLowerCase(), i));
    const rows: Row[] = [];
    body.forEach(row => {
      const item: Row = {};
      for (const c of t.columns) {
        const i = at.get(c.label.toLowerCase());
        if (!i) continue;
        const cell = row.getCell(i).value;
        let value = text(cell);
        if (c.date && value) {
          const parsed = dateValue(cell);
          if (parsed === null) warnings.push(`Row ${row.number}: "${value}" is not a date like 2027-03-02.`);
          value = parsed ?? '';
        }
        if (value) item[c.key] = value;
      }
      if (Object.keys(item).length) rows.push(item);
    });
    if (rows.length) form[t.key] = rows;
  }
  const paid = ((form.deliverables as Row[] | undefined) ?? []).reduce((s, r) => s + (parseFloat(r.payment ?? '') || 0), 0);
  if (paid && Math.round(paid) !== 100) warnings.push(`Deliverable payments add up to ${paid}%, not 100%.`);

  const criteria: Criterion[] = [];
  (sections.get(TITLES.checks) ?? []).slice(1).forEach(row => {
    const label = text(row.getCell(1).value);
    if (!label) return;
    const answer = text(row.getCell(3).value).toLowerCase();
    if (answer && answer !== 'yes' && answer !== 'no') warnings.push(`Check "${label}": answer Yes or No.`);
    criteria.push({ label, weight: Number(text(row.getCell(2).value)) || 0, answer: answer === 'yes' ? true : answer === 'no' ? false : null, note: text(row.getCell(4).value) });
  });
  if (criteria.length) {
    const shape = (list: { label: string; weight: number }[]) => JSON.stringify(list.map(c => [c.label, c.weight]));
    const own = criteriaFor(context.config, bid.category as string | undefined);
    // Untouched checks follow the category's own list
    bid.criteria = shape(criteria) === shape(context.config.scoring.criteria) && criteria.every(c => c.answer === null && !c.note)
      ? own.map(c => ({ ...c, answer: null, note: '' })) : criteria;
    const total = (bid.criteria as Criterion[]).reduce((s, c) => s + c.weight, 0);
    if (total !== 100) warnings.push(`Check weights add up to ${total}, not 100.`);
  }

  if (!bid.title) warnings.push('Project name is empty.');
  if (time && !date) warnings.push('A deadline time was given without a date.');
  if (date && !time) warnings.push('No deadline time was given, so 17:00 was used. Check it.');
  return { bid: bid as Partial<Bid>, form: form as Partial<BidFormData>, local: date ? `${date}T${time || '17:00'}` : '', warnings };
}
