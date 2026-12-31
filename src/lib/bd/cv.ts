import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, Packer, PageNumber, Paragraph, ShadingType, TabStopType,
  Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
} from 'docx';
import type { Row } from './bids';
import type { Expert, TenderEntry } from './experts';

export type CvStyle = 'world_bank' | 'un';
export interface CvPhoto { data: ArrayBuffer; type: 'jpg' | 'png'; width: number; height: number }

const NAVY = '0F2041';
const TEAL = '0F5E59';
const GREY = '667085';
const SHADE = 'EEF2F7';
const WIDTH = 9906; // A4 width less the margins, in twentieths of a point

const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const hair = { style: BorderStyle.SINGLE, size: 4, color: 'C9D1DD' };
const NO_BORDERS = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
const BORDERS = { top: hair, bottom: hair, left: hair, right: hair, insideHorizontal: hair, insideVertical: hair };

/** The lines of a typed field, without any bullet characters already in front. */
const lines = (value: unknown) => String(value ?? '').split('\n').map(l => l.replace(/^\s*[•\-–*]\s*/, '').trim()).filter(Boolean);
const para = (value: string, run: { bold?: boolean; italics?: boolean; color?: string; size?: number } = {}) =>
  new Paragraph({ children: [new TextRun({ text: value, ...run })], spacing: { after: 40 } });
/** One line reads as a sentence; several read as a list. */
const list = (value: unknown): Paragraph[] => {
  const all = lines(value);
  return all.length > 1 ? all.map(text => new Paragraph({ text, bullet: { level: 0 }, spacing: { after: 20 } })) : all.map(l => para(l));
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (value?: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(value ?? '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : value ?? '';
};
const period = (from?: string, to?: string) => (from || to ? `${month(from)} – ${to ? month(to) : 'Present'}` : '');

const cell = (width: number, children: Paragraph[], extra: { fill?: string; rowSpan?: number; columnSpan?: number } = {}) => new TableCell({
  width: { size: width, type: WidthType.DXA },
  children: children.length ? children : [para('')],
  margins: { top: 70, bottom: 70, left: 110, right: 110 },
  rowSpan: extra.rowSpan, columnSpan: extra.columnSpan,
  shading: extra.fill ? { fill: extra.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
});
const table = (widths: number[], rows: TableRow[], borders: typeof BORDERS | typeof NO_BORDERS = BORDERS) =>
  new Table({ width: { size: WIDTH, type: WidthType.DXA }, columnWidths: widths, borders, rows });

const section = (title: string) => new Paragraph({
  heading: HeadingLevel.HEADING_2, keepNext: true, keepLines: true,
  border: { bottom: { style: BorderStyle.SINGLE, size: 10, color: TEAL, space: 3 } },
  children: [new TextRun({ text: title, allCaps: true })],
});

/** Label and value pairs; empty values are left out. */
function facts(pairs: [string, unknown][]) {
  const rows = pairs.filter(([, v]) => String(v ?? '').trim()).map(([label, v]) => new TableRow({
    cantSplit: true,
    children: [cell(2900, [para(label, { bold: true, color: NAVY })], { fill: SHADE }), cell(WIDTH - 2900, lines(v).map(l => para(l)))],
  }));
  return rows.length ? table([2900, WIDTH - 2900], rows) : para('Not provided', { italics: true, color: GREY });
}

const headRow = (widths: number[], titles: string[]) => new TableRow({
  tableHeader: true, cantSplit: true,
  children: titles.map((t, i) => cell(widths[i], [para(t, { bold: true, color: 'FFFFFF' })], { fill: NAVY })),
});

function grid(widths: number[], titles: string[], rows: Paragraph[][][]) {
  if (!rows.length) return para('Not provided', { italics: true, color: GREY });
  return table(widths, [headRow(widths, titles), ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(widths[i], c)) }))]);
}

const optional = (title: string, value?: string | null) => (value?.trim() ? [section(title), ...list(value)] : []);

/** Title, name and contacts, with the photo on the right when there is one. */
function banner(kind: string, expert: Expert, subtitle: string | undefined, photo?: CvPhoto | null) {
  const contacts = [expert.email, expert.phone, expert.residence].filter(Boolean).join('   |   ');
  const words = [
    new Paragraph({ children: [new TextRun({ text: kind, bold: true, size: 18, color: TEAL, characterSpacing: 30 })], spacing: { after: 60 } }),
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(expert.full_name)] }),
    ...(subtitle ? [para(subtitle, { size: 24, color: TEAL })] : []),
    ...(contacts ? [para(contacts, { size: 18, color: GREY })] : []),
    ...(expert.linkedin ? [para(expert.linkedin, { size: 18, color: GREY })] : []),
  ];
  const picture = photo ? [new Paragraph({
    alignment: AlignmentType.RIGHT,
    children: [new ImageRun({ type: photo.type, data: photo.data, transformation: { width: photo.width, height: photo.height } })],
  })] : null;
  const widths = picture ? [WIDTH - 2000, 2000] : [WIDTH];
  const side = (width: number, children: Paragraph[]) => new TableCell({
    width: { size: width, type: WidthType.DXA }, children, verticalAlign: VerticalAlign.CENTER,
    borders: { top: none, left: none, right: none, bottom: { style: BorderStyle.SINGLE, size: 24, color: NAVY } },
    margins: { bottom: 160 },
  });
  return table(widths, [new TableRow({ cantSplit: true, children: [side(widths[0], words), ...(picture ? [side(2000, picture)] : [])] })], NO_BORDERS);
}

function signatures(people: [string, string][]) {
  const widths = [3302, 3302, 3302];
  return table(widths, [
    headRow(widths, ['Name', 'Signature', 'Date (day/month/year)']),
    ...people.map(([role, name]) => new TableRow({
      cantSplit: true, height: { value: 900, rule: 'atLeast' },
      children: [cell(widths[0], [para(name), para(role, { size: 16, color: GREY })]), cell(widths[1], []), cell(widths[2], [])],
    })),
  ]);
}

/** `position` is the role on the tender; date of birth is only included when passed in. */
export function buildCv(expert: Expert, style: CvStyle, options: { position?: string; dob?: string | null; photo?: CvPhoto | null; tenders?: TenderEntry[] } = {}): Document {
  const jobs = [...expert.employment].sort((a, b) => (b.from ?? '').localeCompare(a.from ?? ''));
  const assignments: Row[] = [...(expert.assignments.length ? expert.assignments : (options.tenders ?? [])
    .filter(t => t.state === 'Won').map(t => ({ name: t.bid.title, client: t.bid.client_name ?? '', role: t.position || t.role, location: t.bid.country ?? '' }) as Row))]
    .sort((a, b) => String(b.year ?? '').localeCompare(String(a.year ?? '')));
  const firm = expert.relationship === 'staff' ? 'PACT Consultancy' : expert.partner_firm;
  const sector = expert.sectors?.join(', ');

  const languages = () => grid([3306, 2200, 2200, 2200], ['Language', 'Speaking', 'Reading', 'Writing'],
    expert.languages.map(l => ['language', 'speaking', 'reading', 'writing'].map(k => [para(l[k] ?? '')])));
  const education = () => grid([1300, 4400, 4206], ['Year', 'Degree or diploma', 'Institution'],
    [...expert.education].sort((a, b) => String(b.year ?? '').localeCompare(String(a.year ?? '')))
      .map(e => [[para(e.year ?? '')], [para(e.degree ?? '', { bold: true })], [para(e.institution ?? '')]]));
  /** An assignment as a short block: its name, where and for whom, then what was done. */
  const assignment = (a: Row) => [
    para([a.name, a.year && `(${a.year})`].filter(Boolean).join(' '), { bold: true }),
    ...([a.client, a.location, a.role && `Role: ${a.role}`].some(Boolean) ? [para([a.client, a.location, a.role && `Role: ${a.role}`].filter(Boolean).join('  |  '), { color: GREY })] : []),
    ...list(a.description),
  ];
  const contacts = () => facts([['E-mail', expert.email], ['Telephone', expert.phone], ['LinkedIn / portfolio', expert.linkedin]]);

  const worldBank = () => [
    banner('CURRICULUM VITAE (CV)', expert, options.position || expert.profession || undefined, options.photo),
    section('Expert details'),
    facts([
      ['Position title and No.', options.position || '[To be completed for this tender]'], ['Name of firm', firm || '[Name of firm]'],
      ['Name of expert', expert.full_name], ['Date of birth', options.dob], ['Citizenship', expert.nationality], ['Country of residence', expert.residence],
      ['Profession', expert.profession], ['Professional sector', sector], ['Years of experience', expert.years_experience],
    ]),
    ...(expert.summary || expert.qualifications || expert.specialisations ? [
      section('Key qualifications'), ...list(expert.summary), ...list(expert.qualifications),
      ...(expert.specialisations ? [new Paragraph({ children: [new TextRun({ text: 'Areas of specialisation', bold: true, color: NAVY })], keepNext: true, spacing: { before: 100, after: 40 } }), ...list(expert.specialisations)] : []),
    ] : []),
    section('Education'), education(),
    ...optional('Training and certificates', expert.training),
    section('Employment record'),
    grid([1700, 2700, 1200, 4306], ['Period', 'Employer and position', 'Country', 'Summary of activities'],
      jobs.map(j => [[para(period(j.from, j.to))], [para(j.employer ?? '', { bold: true }), ...(j.position ? [para(j.position, { color: TEAL })] : [])], [para(j.country ?? '')], list(j.duties)])),
    ...optional('Membership in professional associations', expert.memberships),
    section('Language skills'), languages(),
    ...optional('Countries of work experience', expert.countries),
    section('Adequacy for the assignment'),
    assignments.length ? table([3000, WIDTH - 3000], [
      headRow([3000, WIDTH - 3000], ['Detailed tasks assigned on this assignment', 'Prior work that best illustrates capability to handle the tasks']),
      ...assignments.map((a, i) => new TableRow({
        cantSplit: true,
        children: [
          ...(i ? [] : [cell(3000, [para('[List the tasks from the Terms of Reference]', { italics: true, color: GREY })], { rowSpan: assignments.length })]),
          cell(WIDTH - 3000, assignment(a)),
        ],
      })),
    ]) : para('Not provided', { italics: true, color: GREY }),
    ...optional('Computer and other skills', expert.computer_skills),
    ...optional('Publications', expert.publications),
    ...optional('References', expert.referees),
    section("Expert's contact information"), contacts(),
    section('Certification'),
    para('I, the undersigned, certify that to the best of my knowledge and belief, this CV correctly describes myself, my qualifications and my experience, and that I am available to undertake the assignment if it is awarded. I understand that any misstatement described herein may lead to my disqualification or dismissal.'),
    para(''),
    signatures([['Expert', expert.full_name], ['Authorised representative of the firm', '']]),
  ];

  const unitedNations = () => [
    banner('PERSONAL HISTORY', expert, options.position || expert.profession || undefined, options.photo),
    section('Personal information'),
    facts([
      ['Full name', expert.full_name], ['Date of birth', options.dob], ['Nationality', expert.nationality], ['Country of residence', expert.residence],
      ['E-mail', expert.email], ['Telephone', expert.phone], ['LinkedIn / portfolio', expert.linkedin],
      ['Position applied for', options.position], ['Profession', expert.profession], ['Professional sector', sector], ['Years of experience', expert.years_experience],
    ]),
    ...optional('Profile summary', expert.summary),
    section('Knowledge of languages'), languages(),
    section('Education'), education(),
    ...optional('Training and certificates', expert.training),
    section('Employment record (most recent first)'),
    ...(jobs.length ? jobs.flatMap(j => [
      table([2900, WIDTH - 2900], [
        new TableRow({ cantSplit: true, children: [cell(WIDTH, [para([period(j.from, j.to), j.position].filter(Boolean).join('   |   '), { bold: true, color: 'FFFFFF' })], { fill: NAVY, columnSpan: 2 })] }),
        ...([['Employer', j.employer], ['Country', j.country], ['Description of duties', j.duties]] as [string, string | undefined][]).filter(([, v]) => v).map(([label, v]) => new TableRow({
          children: [cell(2900, [para(label, { bold: true, color: NAVY })], { fill: SHADE }), cell(WIDTH - 2900, list(v))],
        })),
      ]),
      para(''),
    ]) : [para('Not provided', { italics: true, color: GREY })]),
    ...(assignments.length ? [section('Relevant assignments'), grid([WIDTH], ['Assignment'], assignments.map(a => [assignment(a)]))] : []),
    ...optional('Key qualifications', expert.qualifications),
    ...optional('Areas of specialisation', expert.specialisations),
    ...optional('Computer and other skills', expert.computer_skills),
    ...optional('Countries of work experience', expert.countries),
    ...optional('Professional societies and activities', expert.memberships),
    ...optional('Publications', expert.publications),
    ...optional('References', expert.referees),
    section('Certification'),
    para('I certify that the statements made by me in answer to the foregoing questions are true, complete and correct to the best of my knowledge and belief. I understand that any misrepresentation or material omission may render me liable to termination or dismissal.'),
    para(''),
    signatures([['Applicant', expert.full_name]]),
  ];

  const footer = new Footer({
    children: [new Paragraph({
      tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }],
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'C9D1DD', space: 4 } },
      children: [
        new TextRun({ text: `${expert.full_name}  |  Curriculum vitae`, size: 16, color: GREY }),
        new TextRun({ children: ['\tPage ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: GREY }),
      ],
    })],
  });

  return new Document({
    creator: 'PACT', title: `Curriculum vitae: ${expert.full_name}`,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 20, color: '1D2939' } },
        title: { run: { font: 'Calibri', size: 44, bold: true, color: NAVY }, paragraph: { spacing: { after: 40 } } },
        heading2: { run: { font: 'Calibri', size: 22, bold: true, color: NAVY }, paragraph: { spacing: { before: 280, after: 140 } } },
      },
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } },
      footers: { default: footer },
      children: style === 'world_bank' ? worldBank() : unitedNations(),
    }],
  });
}

export async function downloadCv(expert: Expert, style: CvStyle, options: Parameters<typeof buildCv>[2]) {
  const blob = await Packer.toBlob(buildCv(expert, style, options));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CV_${expert.full_name.replace(/[^\p{L}\p{N}]+/gu, '_')}_${style === 'un' ? 'UN' : 'WorldBank'}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
