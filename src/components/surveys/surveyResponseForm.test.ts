import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSurveyResponsePdf, surveyResponseFormHtml } from './surveyResponseForm';
import type { QuestionnaireQuestion } from './surveyQuestionnaire';
import { ensureArabicFont } from '@/lib/jspdfArabic';

vi.mock('@/lib/jspdfArabic', async original => ({
  ...await original<typeof import('@/lib/jspdfArabic')>(),
  ensureArabicFont: vi.fn().mockResolvedValue(false),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const questions: QuestionnaireQuestion[] = [
  { id: 'sec', type: 'section_header', label: 'Enumerator Profile', order_index: 0 },
  { id: 'name', type: 'text', label: 'Full name', required: true, order_index: 1, settings: { variable_name: 'enum_name' } },
  { id: 'dept', type: 'radio', label: 'Department for ${enum_name}', order_index: 2, options: ['Programme', 'Finance', 'HR'] },
  { id: 'tasks', type: 'checkbox', label: 'Field duties', order_index: 3, options: ['Monitoring', 'Reporting', 'Logistics'] },
  { id: 'gps', type: 'gps', label: 'Site location', order_index: 4 },
  {
    id: 'likert',
    type: 'likert',
    label: 'Agreement scale',
    order_index: 5,
    settings: { likert_cols: ['Agree', 'Neutral', 'Disagree'], likert_rows: ['Tools are sufficient'] },
  },
  {
    id: 'grid',
    type: 'grid_table',
    label: 'Visited sites',
    order_index: 6,
    settings: { grid_columns: [{ id: 'c1', label: 'Site' }, { id: 'c2', label: 'Households' }] },
  },
  { id: 'skipped', type: 'text', label: 'Optional comment', order_index: 7 },
];

const response = {
  id: 'resp-1',
  respondent_name: 'Ahmed Hassan',
  respondent_email: 'ahmed@pact.org',
  submitted_at: '2026-12-14T10:30:00.000Z',
  review_status: 'approved',
  review_comment: 'Verified in field',
};

const answers = [
  { question_id: 'name', answer_text: 'Ahmed Hassan' },
  { question_id: 'dept', answer_text: 'Finance' },
  { question_id: 'tasks', answer_json: ['Monitoring', 'Reporting'] },
  { question_id: 'gps', answer_text: '15.500700,32.559900,382.5,4.2' },
  { question_id: 'likert', answer_json: { 'Tools are sufficient': 'Agree' } },
  { question_id: 'grid', answer_json: JSON.stringify([{ c1: 'Kassala North', c2: '140' }]) },
];

describe('single-record enumerator form print & PDF', () => {
  it('renders a complete filled HTML form with marked choices, tables, GPS and no coding syntax', () => {
    const html = surveyResponseFormHtml({ id: 's1', title: 'Field Assessment' }, questions, response, answers);
    expect(html).toContain('COMPLETED RESPONSE FORM');
    expect(html).toContain('Ahmed Hassan');
    expect(html).toContain('ahmed@pact.org');
    expect(html).toContain('Verified in field');
    expect(html).toContain('Department for Full name');
    expect(html).toContain('sq-choice-selected');
    expect(html).toContain('Lat: 15.500700');
    expect(html).toContain('Kassala North');
    expect(html).toContain('140');
    expect(html).toContain('Tools are sufficient');
    expect(html).toContain('No answer');
    expect(html).not.toContain('${enum_name}');
    expect(html).not.toContain('<script>');
  });

  it('generates a clean A4 PDF containing respondent details and filled answers', async () => {
    const doc = await buildSurveyResponsePdf({ id: 's1', title: 'Field Assessment' }, questions, response, answers);
    expect(doc.output()).toMatch(/^%PDF-/);
    const commands = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.flat().join('\n');
    ['Field Assessment', 'Ahmed Hassan', 'Finance', 'Monitoring', 'Kassala North', 'Page 1 /'].forEach(value => {
      expect(commands).toContain(value);
    });
    expect(commands).not.toContain('${enum_name}');
  });

  it('embeds Arabic font for bilingual filled responses and refuses broken Arabic export on font failure', async () => {
    await expect(
      buildSurveyResponsePdf({ id: 's1', title: 'استبيان الموظفين' }, [], response, []),
    ).rejects.toThrow('Arabic font');

    const actual = await vi.importActual<typeof import('@/lib/jspdfArabic')>('@/lib/jspdfArabic');
    const font = readFileSync('public/fonts/Amiri-Regular.ttf');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => font.buffer.slice(font.byteOffset, font.byteOffset + font.byteLength),
    }));
    vi.mocked(ensureArabicFont).mockImplementationOnce(actual.ensureArabicFont);

    const doc = await buildSurveyResponsePdf(
      { id: 's1', title: 'Staff Survey', title_ar: 'استبيان الموظفين' },
      [{ id: 'q1', type: 'text', label: 'Name', label_ar: 'الاسم', order_index: 0 }],
      { ...response, respondent_name: 'أحمد حسن' },
      [{ question_id: 'q1', answer_text: 'أحمد حسن' }],
    );
    expect(doc.getFontList()).toHaveProperty('Amiri');
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(10000);
  });
});
