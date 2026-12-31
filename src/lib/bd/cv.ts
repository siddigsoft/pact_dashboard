import { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { Row } from './bids';
import type { Expert, TenderEntry } from './experts';

export type CvStyle = 'world_bank' | 'un';
export interface CvPhoto { data: ArrayBuffer; type: 'jpg' | 'png'; width: number; height: number }

const heading = (text: string) => new Paragraph({ text, heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } });
const line = (label: string, value: unknown) => new Paragraph({ children: [new TextRun({ text: `${label}: `, bold: true }), new TextRun(String(value ?? '') || '—')] });
const text = (value: string) => new Paragraph(value || '—');
function table(columns: [string, string][], rows: Row[]) {
  if (!rows.length) return text('');
  const cells = (values: string[], bold = false) => new TableRow({
    children: values.map(v => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: v, bold })] })] })),
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [cells(columns.map(c => c[1]), true), ...rows.map(r => cells(columns.map(c => r[c[0]] ?? '')))],
  });
}

/** `position` is the role on the tender; date of birth is only included when passed in. */
export function buildCv(expert: Expert, style: CvStyle, options: { position?: string; dob?: string | null; photo?: CvPhoto | null; tenders?: TenderEntry[] } = {}): Document {
  const jobs = [...expert.employment].sort((a, b) => (b.from ?? '').localeCompare(a.from ?? ''));
  const assignments = expert.assignments.length ? expert.assignments : (options.tenders ?? [])
    .filter(t => t.state === 'Won').map(t => ({ name: t.bid.title, client: t.bid.client_name ?? '', role: t.position || t.role, location: t.bid.country ?? '' }));
  const assignmentList = () => assignments.length ? assignments.map(a => new Paragraph({
    bullet: { level: 0 },
    text: [a.name, a.year, a.client, a.location, a.role && `Role: ${a.role}`, a.description].filter(Boolean).join(' · '),
  })) : [text('')];
  const languages = () => table([['language', 'Language'], ['speaking', 'Speaking'], ['reading', 'Reading'], ['writing', 'Writing']], expert.languages);
  const education = () => table([['year', 'Year'], ['degree', 'Degree or diploma'], ['institution', 'Institution']], expert.education);
  const employment = () => table([['from', 'From'], ['to', 'To'], ['employer', 'Employer'], ['position', 'Position'], ['country', 'Country'], ['duties', 'Main duties']], jobs);

  const { photo } = options;
  const picture = photo ? [new Paragraph({ children: [new ImageRun({ type: photo.type, data: photo.data, transformation: { width: photo.width, height: photo.height } })] })] : [];
  const paragraphs = (value: string) => value.split('\n').map(text);
  const optional = (title: string, value?: string | null) => (value?.trim() ? [heading(title), ...paragraphs(value)] : []);

  const children = style === 'world_bank' ? [
    new Paragraph({ text: 'CURRICULUM VITAE (CV)', heading: HeadingLevel.TITLE }),
    ...picture,
    line('Position title', options.position),
    line('Name of firm', expert.relationship === 'staff' ? 'PACT Consultancy' : expert.partner_firm),
    line('Name of expert', expert.full_name),
    ...(options.dob ? [line('Date of birth', options.dob)] : []),
    line('Nationality / country of residence', [expert.nationality, expert.residence].filter(Boolean).join(' / ')),
    ...optional('Executive summary', expert.summary),
    ...optional('Professional sector', expert.sectors?.join(', ')),
    heading('Education'), education(),
    ...optional('Training and certificates', expert.training),
    heading('Employment record'), employment(),
    heading('Membership in professional associations'), text(expert.memberships ?? ''),
    heading('Language skills'), languages(),
    heading('Key qualifications'), text([expert.qualifications, expert.specialisations].filter(Boolean).join('\n')),
    heading('Countries of work experience'), text(expert.countries ?? ''),
    heading('Work undertaken that best illustrates capability'), ...assignmentList(),
    ...optional('Computer and other skills', expert.computer_skills),
    ...optional('Publications', expert.publications),
    ...optional('References', expert.referees),
    heading("Expert's contact information"), line('E-mail', expert.email), line('Phone', expert.phone),
    ...(expert.linkedin ? [line('LinkedIn / portfolio', expert.linkedin)] : []),
    heading('Certification'),
    text('I, the undersigned, certify that to the best of my knowledge and belief, this CV correctly describes myself, my qualifications and my experience, and that I am available to undertake the assignment if it is awarded.'),
    new Paragraph({ text: 'Signature: ______________________     Date: ______________', spacing: { before: 360 } }),
  ] : [
    new Paragraph({ text: 'PERSONAL HISTORY', heading: HeadingLevel.TITLE }),
    ...picture,
    line('Full name', expert.full_name),
    ...(options.dob ? [line('Date of birth', options.dob)] : []),
    line('Nationality', expert.nationality), line('Country of residence', expert.residence),
    line('E-mail', expert.email), line('Telephone', expert.phone),
    ...(expert.linkedin ? [line('LinkedIn / portfolio', expert.linkedin)] : []),
    line('Position applied for', options.position), line('Profession', expert.profession), line('Professional sector', expert.sectors?.join(', ')), line('Years of experience', expert.years_experience),
    ...optional('Executive summary', expert.summary),
    heading('Knowledge of languages'), languages(),
    heading('Education'), education(),
    ...optional('Training and certificates', expert.training),
    heading('Employment record (most recent first)'), employment(),
    heading('Professional societies and activities'), text(expert.memberships ?? ''),
    heading('Skills and specialisations'), text([expert.specialisations, expert.qualifications].filter(Boolean).join('\n')),
    heading('Relevant assignments'), ...assignmentList(),
    ...optional('Computer and other skills', expert.computer_skills),
    ...optional('Publications', expert.publications),
    ...optional('References', expert.referees),
    heading('Certification'),
    text('I certify that the statements made by me in answer to the foregoing questions are true, complete and correct to the best of my knowledge and belief.'),
    new Paragraph({ text: 'Signature: ______________________     Date: ______________', spacing: { before: 360 } }),
  ];
  return new Document({ sections: [{ children }] });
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
