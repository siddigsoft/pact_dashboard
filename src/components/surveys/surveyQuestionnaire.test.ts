import { describe, expect, it } from 'vitest';
import { buildQuestionnaireBlocks, questionnaireHtml, type QuestionnaireQuestion } from './surveyQuestionnaire';
const question = (id: string, props: Partial<QuestionnaireQuestion> = {}): QuestionnaireQuestion => ({
  id, label: `Question ${id}`, type: 'text', order_index: 0, settings: {}, ...props,
});
const survey = { id: 's', title: 'Complete questionnaire', title_ar: 'استبيان الموظفين', description: 'Full introduction\nSecond paragraph', form_version: 3 };
describe('complete blank survey questionnaire', () => {
  it('includes every saved choice, bilingual text, full instructions and required markers', () => {
    const blocks = buildQuestionnaireBlocks([question('a', { type: 'radio', required: true, description: 'Full question help', label_ar: 'السؤال', options: Array.from({ length: 60 }, (_, i) => `Option ${i}`), options_ar: ['الخيار الأول'] })]);
    const html = questionnaireHtml(survey, blocks);
    expect(blocks[0].items.filter(item => item.kind === 'choice')).toHaveLength(60);
    expect(html).toContain('Option 59'); expect(html).toContain('الخيار الأول');
    expect(html).toContain('dir="rtl" lang="ar"'); expect(html).toContain('* Required');
    expect(html).toContain('Full question help'); expect(html).toContain('Second paragraph');
  });
  it('preserves group order and inherited AND/OR conditions without hiding any question', () => {
    const blocks = buildQuestionnaireBlocks([
      question('child', { group_id: 'group', order_index: 0 }),
      question('trigger', { order_index: 0, label: 'Department' }),
      question('group', { type: 'begin_group', order_index: 1, settings: { skip_logic: { conditions: [{ question_id: 'trigger', operator: 'equals', value: 'HR' }, { question_id: 'trigger', operator: 'equals', value: 'Finance' }], logic: 'OR' } } }),
    ]);
    expect(blocks.map(b => b.question.id)).toEqual(['trigger', 'group', 'child']);
    expect(blocks[2].conditions[0]).toContain('Department equals "HR" OR Department equals "Finance"');
    expect(blocks[2].depth).toBe(1);
  });
  it('keeps historical orphaned/cyclic questions exactly once rather than silently dropping them', () => {
    const blocks = buildQuestionnaireBlocks([question('a', { group_id: 'b' }), question('b', { group_id: 'a' }), question('c', { group_id: 'missing' })]);
    expect(new Set(blocks.map(b => b.question.id)).size).toBe(3);
    expect(blocks).toHaveLength(3);
  });
  it('includes every matrix statement, grid column option and repeat child', () => {
    const blocks = buildQuestionnaireBlocks([
      question('repeat', { type: 'begin_repeat' }), question('inside', { group_id: 'repeat' }),
      question('grid', { type: 'grid_table', settings: { grid_columns: [{ label: 'Activity', type: 'dropdown', options: ['A', 'B', 'LAST OPTION'] }] } }),
      question('likert', { type: 'likert', settings: { likert_rows: ['First statement', 'Last statement'], likert_cols: Array.from({ length: 15 }, (_, i) => `Column ${i}`) } }),
    ]);
    const html = questionnaireHtml(survey, blocks);
    ['Repeat for each person or item.', 'Question inside', 'LAST OPTION', 'Last statement', 'Column 14', 'Table - part'].forEach(text => expect(html).toContain(text));
  });
  it('escapes untrusted content and replaces coding placeholders without executing anything', () => {
    const html = questionnaireHtml({ ...survey, title: '<script>alert(1)</script>' }, buildQuestionnaireBlocks([question('a', { label: '${name} <img src=x onerror=alert(2)>' })]));
    expect(html).not.toContain('<script>'); expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img'); expect(html).not.toContain('${name}');
  });
  it('retains conditional and calculated questions without printing technical expressions', () => {
    const blocks = buildQuestionnaireBlocks([
      question('trigger', { label: 'Name' }),
      question('conditional', { settings: { skip_logic: { condition_question_id: 'trigger', operator: 'answered' } } }),
      question('calc', { type: 'calculate', settings: { formula: '${a} + ${b}' } }),
      ...['text', 'textarea', 'integer', 'number', 'email', 'phone', 'date', 'time', 'datetime', 'gps', 'image', 'file', 'barcode', 'signature', 'acknowledge', 'yesno', 'rating', 'scale', 'note', 'section_header'].map(type => question(type, { type })),
    ]);
    expect(blocks[1].conditions).toEqual(['Show when: Name is answered']);
    expect(blocks[2].items).toContainEqual({ kind: 'answer', hint: '', lines: 1 });
    const html = questionnaireHtml(survey, blocks);
    expect(html).not.toContain('Show when:');
    expect(html).not.toContain('${a}');
    expect(html).not.toContain('Calculated automatically');
    expect(blocks.find(b => b.question.id === 'yesno')?.items.filter(i => i.kind === 'choice')).toHaveLength(2);
    expect(blocks.find(b => b.question.id === 'rating')?.items.filter(i => i.kind === 'choice')).toHaveLength(5);
    expect(blocks).toHaveLength(23);
  });
  it('resolves piping labels safely and keeps every option while hiding technical settings', () => {
    const html = questionnaireHtml(survey, buildQuestionnaireBlocks([
      question('name', { label: 'Full name', settings: { variable_name: 'name' } }),
      question('options', { type: 'radio', label: 'Details for ${name}', options: ['First', 'Last ${missing}'],
        settings: { relevant: '${name} != ""', constraint: 'regex(.)', pattern: '[A-Z]+',
          conditional_options: [{ option: 'First', depends_on: 'name', depends_value: 'A' }] } }),
      question('cycle', { label: '${cycle}' }),
    ]));
    expect(html).toContain('Details for Full name');
    expect(html).toContain('First'); expect(html).toContain('Last ________');
    ['${', 'Relevance expression:', 'Guidance:', 'Option available when:', 'regex(.)', '[A-Z]+', '>radio<'].forEach(value => expect(html).not.toContain(value));
  });
});
