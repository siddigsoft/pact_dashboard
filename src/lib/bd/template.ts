// The Excel template for a new opportunity: one workbook holds all four steps of the form.
import type { Workbook, Worksheet } from 'exceljs';
import type { Bid, BidFormData, Criterion, Row } from './bids';
import { BD_ROLES, criteriaFor, type BdConfig } from './settings';

export const OFFSETS: [string, string][] = [['+02:00', 'Sudan / CAT (UTC+2)'], ['+03:00', 'East Africa (UTC+3)'], ['+00:00', 'UTC'], ['+01:00', 'UTC+1'], ['+04:00', 'UTC+4'], ['-05:00', 'US Eastern (UTC−5)']];
export const SUBMISSION_TYPES = ['Proposal', 'EOI'];
export const AFFILIATIONS = ['PACT', 'Consortium', 'Expert'];
const YES_NO = ['Yes', 'No'];
const NAVY = 'FF0F2041';
const INPUT = 'FFFFF8E1';

type ListKey = keyof BdConfig['lists'] | 'submission' | 'zones' | 'yesno' | 'affiliations' | 'clients' | 'people' | 'teams';
type Kind = 'text' | 'date' | 'time' | 'number' | 'long' | 'yesno';
interface Field { id: string; label: string; help?: string; list?: ListKey; strict?: boolean; kind?: Kind }

const OPPORTUNITY: Field[] = [
  { id: 'title', label: 'Project name / opportunity', help: 'Required' },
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

interface Column { key: string; label: string; list?: ListKey; width: number; date?: boolean }
type TableKey = 'experts' | 'support' | 'deliverables' | 'partners' | 'writing';
const PERSON: Column[] = [
  { key: 'name', label: 'Name', width: 28 }, { key: 'position', label: 'Position', list: 'positions', width: 28 }, { key: 'profession', label: 'Profession', width: 24 },
  { key: 'role', label: 'Role', list: 'positions', width: 24 }, { key: 'experience', label: 'Experience', width: 20 },
];
const TABLES: { key: TableKey; sheet: string; columns: Column[] }[] = [
  { key: 'experts', sheet: '3 Key experts', columns: PERSON },
  { key: 'support', sheet: '3 Supporting roles', columns: PERSON },
  { key: 'deliverables', sheet: '3 Deliverables', columns: [{ key: 'task', label: 'Phase or task', width: 32 }, { key: 'deliverable', label: 'Deliverable', width: 40 }, { key: 'duration', label: 'Duration', width: 18 }, { key: 'payment', label: 'Payment %', width: 12 }] },
  { key: 'partners', sheet: '3 Consortium partners', columns: [{ key: 'name', label: 'Name', width: 30 }, { key: 'competency', label: 'Core competency', width: 36 }, { key: 'country', label: 'Country', list: 'countries', width: 20 }, { key: 'contact', label: 'Contact', width: 30 }] },
  { key: 'writing', sheet: '4 Writing', columns: [{ key: 'name', label: 'Name', list: 'people', width: 28 }, { key: 'section', label: 'Section', width: 36 }, { key: 'deadline', label: 'Deadline', width: 16, date: true }, { key: 'affiliation', label: 'PACT / consortium / expert', list: 'affiliations', width: 26 }] },
];
const CHECK_COLUMNS = ['Check', 'Weight', 'Answer (Yes / No)', 'Short note or ToR page'];
const TABLE_ROWS = 25;

export interface TemplateContext { config: BdConfig; clients: string[]; people: string[] }

function listValues({ config, clients, people }: TemplateContext): Record<ListKey, string[]> {
  return {
    ...config.lists, submission: SUBMISSION_TYPES, zones: OFFSETS.map(z => z[1]), yesno: YES_NO, affiliations: AFFILIATIONS,
    clients, people, teams: Object.entries(BD_ROLES).filter(([k]) => k.startsWith('owner_') || k.startsWith('bd_')).map(([, v]) => v),
  };
}

function header(sheet: Worksheet, labels: string[]) {
  const row = sheet.addRow(labels);
  row.height = 22;
  row.eachCell(c => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { vertical: 'middle' };
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

const box = { style: 'thin' as const, color: { argb: 'FFD0D5DD' } };

export async function buildTemplate(context: TemplateContext): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const values = listValues(context);
  const keys = Object.keys(values) as ListKey[];

  const readme = book.addWorksheet('Read me');
  readme.getColumn(1).width = 100;
  header(readme, ['PACT BD Pipeline: new opportunity template']);
  for (const line of [
    'Fill the yellow cells. Numbers on the sheet names match the four steps of the form.',
    'Cells with an arrow have a list to pick from. Where a new value is allowed, you can type it.',
    'Then open BD Pipeline, press New opportunity, and choose Import from Excel.',
    'Check the filled form, then press Save. Nothing is saved by the import itself.',
    'Suggested task dates are worked out from the deadline after import.',
    'One file is one opportunity. Do not rename the sheets or the labels in the first column.',
  ]) readme.addRow([line]).getCell(1).alignment = { wrapText: true, vertical: 'top' };

  const pick = (key: ListKey, strict: boolean) => {
    if (!values[key].length) return undefined;
    const column = String.fromCharCode(65 + keys.indexOf(key));
    return {
      type: 'list' as const, allowBlank: true, formulae: [`Lists!$${column}$2:$${column}$${values[key].length + 1}`],
      showErrorMessage: strict, errorTitle: 'Choose from the list', error: 'Please pick one of the values in the list.',
    };
  };
  const input = (sheet: Worksheet, ref: string) => {
    const cell = sheet.getCell(ref);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT } };
    cell.border = { top: box, bottom: box, left: box, right: box };
    cell.alignment = { wrapText: true, vertical: 'top' };
    return cell;
  };
  const fieldSheet = (name: string, fields: Field[], prefill: Record<string, string> = {}) => {
    const sheet = book.addWorksheet(name);
    header(sheet, ['Field', 'Your answer', 'Help']);
    [42, name.startsWith('2') ? 100 : 48, 52].forEach((w, i) => { sheet.getColumn(i + 1).width = w; });
    fields.forEach(f => {
      const row = sheet.addRow([f.label, prefill[f.id] ?? null, f.help ?? '']);
      row.getCell(1).font = { bold: true };
      row.getCell(1).alignment = { vertical: 'top', wrapText: true };
      row.getCell(3).font = { italic: true, color: { argb: 'FF667085' } };
      const cell = input(sheet, `B${row.number}`);
      if (f.kind === 'long') row.height = 110;
      if (f.kind === 'date') cell.numFmt = 'yyyy-mm-dd';
      if (f.kind === 'time') cell.numFmt = '@';
      const list = f.list && pick(f.list, !!f.strict);
      if (list) cell.dataValidation = list;
    });
  };

  fieldSheet('1 Opportunity', OPPORTUNITY, { submission_type: 'Proposal', zone: OFFSETS[0][1], currency: context.config.approvals.currency });
  fieldSheet('2 About the project', ABOUT);

  const tableSheet = (name: string, columns: Column[]) => {
    const sheet = book.addWorksheet(name);
    header(sheet, columns.map(c => c.label));
    columns.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width; });
    for (let r = 2; r <= TABLE_ROWS + 1; r++) columns.forEach((c, i) => {
      const cell = input(sheet, `${String.fromCharCode(65 + i)}${r}`);
      if (c.date) cell.numFmt = 'yyyy-mm-dd';
      const list = c.list && pick(c.list, false);
      if (list) cell.dataValidation = list;
    });
  };
  for (const t of TABLES.slice(0, 4)) tableSheet(t.sheet, t.columns);

  const checks = book.addWorksheet('4 Selection checks');
  header(checks, CHECK_COLUMNS);
  [60, 10, 20, 50].forEach((w, i) => { checks.getColumn(i + 1).width = w; });
  const standard = context.config.scoring.criteria;
  for (let i = 0; i < standard.length + 4; i++) {
    const row = i + 2;
    if (standard[i]) checks.getRow(row).values = [standard[i].label, standard[i].weight];
    for (const col of ['A', 'B', 'C', 'D']) input(checks, `${col}${row}`);
    checks.getCell(`C${row}`).dataValidation = pick('yesno', true)!;
  }
  fieldSheet('4 Options', FLAGS);
  tableSheet(TABLES[4].sheet, TABLES[4].columns);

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
const text = (value: unknown) => {
  const v = raw(value);
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
};

function dateValue(value: unknown): string | null {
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
  if (!book.getWorksheet('1 Opportunity')) throw new Error('This is not the BD opportunity template. Get a fresh template and fill that.');

  // Fields are found by their label, so added or moved rows do not matter
  const answers = (name: string) => {
    const found = new Map<string, unknown>();
    book.getWorksheet(name)?.eachRow(row => found.set(text(row.getCell(1).value).toLowerCase(), row.getCell(2).value));
    return (f: Field) => found.get(f.label.toLowerCase());
  };
  const match = (value: string, options: string[]) => options.find(o => o.toLowerCase() === value.toLowerCase());
  const bid: Record<string, unknown> = {};
  const form: Record<string, unknown> = {};
  let date = '', time = '';

  const opportunity = answers('1 Opportunity');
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

  const about = answers('2 About the project');
  for (const f of ABOUT) {
    const value = text(about(f));
    if (value) form[f.id] = value;
  }
  const options = answers('4 Options');
  for (const f of FLAGS) {
    const value = text(options(f));
    if (!value) continue;
    if (f.kind !== 'yesno') bid[f.id] = value;
    else if (match(value, YES_NO)) bid[f.id] = value.toLowerCase() === 'yes';
    else warnings.push(`${f.label}: answer Yes or No.`);
  }

  for (const t of TABLES) {
    const sheet = book.getWorksheet(t.sheet);
    if (!sheet) continue;
    const at = new Map<string, number>();
    sheet.getRow(1).eachCell((c, i) => at.set(text(c.value).toLowerCase(), i));
    const rows: Row[] = [];
    sheet.eachRow((row, n) => {
      if (n === 1) return;
      const item: Row = {};
      for (const c of t.columns) {
        const i = at.get(c.label.toLowerCase());
        if (!i) continue;
        const cell = row.getCell(i).value;
        let value = text(cell);
        if (c.date && value) {
          const parsed = dateValue(cell);
          if (parsed === null) warnings.push(`${t.sheet}, row ${n}: "${value}" is not a date like 2027-03-02.`);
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
  book.getWorksheet('4 Selection checks')?.eachRow((row, n) => {
    const label = text(row.getCell(1).value);
    if (n === 1 || !label) return;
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
