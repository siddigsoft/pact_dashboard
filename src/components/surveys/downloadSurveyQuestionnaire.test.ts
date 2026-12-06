import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSurveyQuestionnairePdf } from './downloadSurveyQuestionnaire';
import { buildQuestionnaireBlocks } from './surveyQuestionnaire';
import { ensureArabicFont } from '@/lib/jspdfArabic';
import { readFileSync } from 'node:fs';
vi.mock('@/lib/jspdfArabic', async original => ({
  ...await original<typeof import('@/lib/jspdfArabic')>(),
  ensureArabicFont: vi.fn().mockResolvedValue(false),
}));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('full questionnaire PDF', () => {
  it('packs ordinary questions onto one page without printing code or technical rules', async () => {
    const doc = await buildSurveyQuestionnairePdf({ id: 's', title: 'Compact form' }, buildQuestionnaireBlocks([
      { id: 'name', type: 'text', label: 'Full name', order_index: 0, settings: { variable_name: 'staff_name' } },
      { id: 'choices', type: 'checkbox', label: 'Activities for ${staff_name}', required: true, order_index: 1,
        options: Array.from({ length: 40 }, (_, i) => `Activity ${i}`),
        settings: { relevant: '${staff_name} != null', pattern: '^[A-Z]+$', constraint: '. > 2',
          conditional_options: [{ option: 'Activity 0', depends_on: 'name', depends_value: 'X' }] } },
      { id: 'total', type: 'calculate', label: 'Total', order_index: 2, settings: { formula: '${a} + ${b}' } },
    ]));
    expect(doc.getNumberOfPages()).toBe(1);
    const commands = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.flat().join('\n');
    ['Activities for Full name', 'Activity 39', 'Total'].forEach(value => expect(commands).toContain(value));
    ['${', 'Relevance expression', 'Option available when', 'Guidance:', 'CHECKBOX', 'CALCULATE', 'saved items', '^[A-Z]'].forEach(value => expect(commands).not.toContain(value));
  });
  it('generates multiple real PDF pages and retains the final option and question', async () => {
    const blocks = buildQuestionnaireBlocks([
      { id: 'choices', type: 'checkbox', label: 'Select activities', order_index: 0, options: Array.from({ length: 100 }, (_, i) => `Activity ${i}`) },
      { id: 'last', type: 'textarea', label: 'Final question must be retained', order_index: 1 },
    ]);
    const doc = await buildSurveyQuestionnairePdf({ id: 's', title: 'Survey', form_version: 2 }, blocks);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(doc.output()).toMatch(/^%PDF-/);
    const commands = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.flat().join('\n');
    expect(commands).toContain('Activity 99');
    expect(commands).toContain('Final question must be retained');
    expect(commands).toContain(`Page ${doc.getNumberOfPages()} / ${doc.getNumberOfPages()}`);
  });
  it('refuses a corrupted Arabic export if its font cannot be loaded', async () => {
    await expect(buildSurveyQuestionnairePdf({ id: 's', title: 'استبيان' }, [])).rejects.toThrow('Arabic font');
  });
  it('keeps wide grid columns, dropdown choices and matrix statements in the PDF', async () => {
    const doc = await buildSurveyQuestionnairePdf({ id: 's', title: 'Tables' }, buildQuestionnaireBlocks([
      { id: 'g', type: 'grid_table', label: 'Grid', order_index: 0, settings: {
        grid_columns: Array.from({ length: 12 }, (_, i) => ({ label: `GridColumn${i}`, type: 'dropdown', options: ['A', `LastChoice${i}`] })),
      } },
      { id: 'l', type: 'likert', label: 'Matrix', order_index: 1, settings: { likert_cols: ['Agree', 'Disagree'], likert_rows: ['FirstStatement', 'LastStatement'] } },
    ]));
    const commands = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.flat().join('\n');
    ['GridColumn11', 'LastChoice11', 'LastStatement'].forEach(value => expect(commands).toContain(value));
  });
  it('can retry a failed font download and embeds real Arabic glyphs', async () => {
    const actual = await vi.importActual<typeof import('@/lib/jspdfArabic')>('@/lib/jspdfArabic');
    const font = readFileSync('public/fonts/Amiri-Regular.ttf');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('Temporary network failure'))
      .mockResolvedValue({ ok: true, arrayBuffer: async () => font.buffer.slice(font.byteOffset, font.byteOffset + font.byteLength) }));
    vi.mocked(ensureArabicFont).mockImplementationOnce(actual.ensureArabicFont);
    await expect(buildSurveyQuestionnairePdf({ id: 's', title: 'استبيان' }, [])).rejects.toThrow('Arabic font');
    vi.mocked(ensureArabicFont).mockImplementationOnce(actual.ensureArabicFont);
    const doc = await buildSurveyQuestionnairePdf({ id: 's', title: 'Staff Survey', title_ar: 'استبيان الموظفين' }, buildQuestionnaireBlocks([
      { id: 'q', type: 'radio', label: 'Department', label_ar: 'القسم', order_index: 0, options: ['Finance'], options_ar: ['المالية'] },
    ]));
    expect(doc.getFontList()).toHaveProperty('Amiri');
    expect(doc.output('arraybuffer').byteLength).toBeGreaterThan(10000);
  });
});
