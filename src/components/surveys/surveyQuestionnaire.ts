import { questionnaireStyles } from './questionnaireStyles';

export interface QuestionnaireSurvey {
  id: string; title: string; title_ar?: string | null;
  description?: string | null; description_ar?: string | null;
  short_code?: string | null; form_version?: number;
}
export interface QuestionnaireQuestion {
  id: string; type: string; label: string; label_ar?: string | null;
  description?: string | null; description_ar?: string | null;
  required?: boolean; options?: string[] | null; options_ar?: string[] | null;
  order_index: number; group_id?: string | null; settings?: Record<string, unknown>;
}
export interface QuestionnaireText { en: string; ar?: string | null }
export type QuestionnaireItem =
  | { kind: 'text'; text: string }
  | { kind: 'choice'; label: QuestionnaireText; multiple: boolean; condition?: string }
  | { kind: 'answer'; hint: string; lines: number }
  | { kind: 'table'; headers: QuestionnaireText[]; rows: QuestionnaireText[][] };
export interface QuestionnaireBlock {
  question: QuestionnaireQuestion; depth: number; number?: number;
  conditions: string[]; items: QuestionnaireItem[];
}
export const structuralTypes = new Set(['section_header', 'begin_group', 'begin_repeat', 'note', 'calculate']);
const operators: Record<string, string> = {
  equals: 'equals', not_equals: 'does not equal', contains: 'contains',
  answered: 'is answered', not_answered: 'is not answered',
  greater_than: 'is greater than', less_than: 'is less than',
};
type Condition = { question_id?: string; operator?: string; value?: unknown };
const text = (value: unknown) => value == null ? '' : String(value);
export function describeCondition(condition: Condition, questions: QuestionnaireQuestion[]): string {
  const target = questions.find(q => q.id === condition.question_id || q.settings?.variable_name === condition.question_id);
  const label = target ? [target.label, target.label_ar].filter(Boolean).join(' / ') : condition.question_id || 'Referenced question';
  const op = condition.operator || 'equals';
  return `${label} ${operators[op] || op}${['answered', 'not_answered'].includes(op) ? '' : ` "${text(condition.value)}"`}`;
}
function conditionsFor(q: QuestionnaireQuestion, questions: QuestionnaireQuestion[]): string[] {
  const skip = q.settings?.skip_logic as (Condition & { condition_question_id?: string; logic?: string; conditions?: Condition[] }) | undefined;
  const result: string[] = [];
  if (skip?.conditions?.length) result.push(`Show when: ${skip.conditions.map(c => describeCondition(c, questions)).join(skip.logic === 'OR' ? ' OR ' : ' AND ')}`);
  else if (skip?.condition_question_id) result.push(`Show when: ${describeCondition({ ...skip, question_id: skip.condition_question_id }, questions)}`);
  if (q.settings?.relevant) result.push(`Relevance expression: ${text(q.settings.relevant)}`);
  return result;
}
function itemsFor(q: QuestionnaireQuestion, questions: QuestionnaireQuestion[]): QuestionnaireItem[] {
  const s = q.settings || {};
  const items: QuestionnaireItem[] = [];
  if (['radio', 'dropdown', 'checkbox', 'yesno', 'acknowledge'].includes(q.type)) {
    const options = q.options?.length ? q.options : q.type === 'yesno' ? ['Yes', 'No'] : q.type === 'acknowledge' ? ['I acknowledge'] : [];
    items.push({ kind: 'text', text: q.type === 'checkbox' ? 'Select all that apply.' : 'Select one option.' });
    Array.from({ length: Math.max(options.length, q.options_ar?.length || 0) }).forEach((_, i) => {
      const option = options[i] || '';
      const rules = (s.conditional_options as { option: string; depends_on: string; depends_value: string }[] | undefined) || [];
      const applicable = rules.filter(rule => rule.option === option);
      items.push({ kind: 'choice', label: { en: option, ar: q.options_ar?.[i] },
        multiple: ['checkbox', 'acknowledge'].includes(q.type),
        condition: applicable.map(rule => describeCondition({ question_id: rule.depends_on, value: rule.depends_value }, questions)).join(' AND ') || undefined });
    });
    if (!options.length && !q.options_ar?.length) items.push({ kind: 'text', text: 'No answer options have been configured.' });
  } else if (q.type === 'grid_table') {
    const columns = (s.grid_columns || []) as { label: string; label_ar?: string; type?: string; options?: string[] }[];
    items.push({ kind: 'table', headers: columns.map(c => ({ en: c.label, ar: c.label_ar })),
      rows: [columns.map(() => ({ en: '________________' }))] });
    columns.forEach(c => {
      items.push({ kind: 'text', text: `${c.label}${c.label_ar ? ` / ${c.label_ar}` : ''}: ${c.type || 'text'}${c.options?.length ? ` - ${c.options.join(' | ')}` : ''}` });
    });
    items.push({ kind: 'text', text: `Add rows as needed. Minimum rows: ${text(s.min_rows ?? 1)}; maximum rows: ${text(s.max_rows ?? 10)}.` });
  } else if (q.type === 'likert') {
    const columns = (s.likert_cols || []) as string[];
    items.push({ kind: 'table', headers: [{ en: 'Statement' }, ...columns.map(en => ({ en }))],
      rows: ((s.likert_rows || []) as string[]).map(en => [{ en }, ...columns.map(() => ({ en: '( )' }))]) });
  } else if (q.type === 'rating') {
    [1, 2, 3, 4, 5].forEach(n => items.push({ kind: 'choice', label: { en: String(n) }, multiple: false }));
  } else if (q.type === 'scale') {
    items.push({ kind: 'text', text: `Scale from ${text(s.min ?? 1)} to ${text(s.max ?? 10)}${s.step != null ? `; step ${text(s.step)}` : ''}.` });
    items.push({ kind: 'answer', hint: 'Scale value', lines: 1 });
  } else if (q.type === 'begin_repeat') {
    items.push({ kind: 'text', text: 'Repeat this group for each person or item. The blank group below is a reusable template; no responses are included.' });
  } else if (q.type === 'calculate') {
    items.push({ kind: 'text', text: `Calculated automatically: ${text(s.formula || 'No formula configured')}` });
  } else if (!structuralTypes.has(q.type)) {
    const hints: Record<string, string> = {
      date: 'Date (YYYY-MM-DD)', time: 'Time (HH:MM)', datetime: 'Date and time',
      gps: 'Location: latitude / longitude / accuracy', image: 'Attach photograph',
      file: 'Attach file', barcode: 'Barcode / QR value', signature: 'Signature',
      phone: 'Phone number', email: 'Email address', number: 'Numeric answer', integer: 'Whole number',
    };
    items.push({ kind: 'answer', hint: hints[q.type] || 'Your answer', lines: q.type === 'textarea' || q.type === 'signature' ? 3 : 1 });
  }
  const rules = ['min_length', 'max_length', 'min', 'max', 'pattern', 'constraint', 'constraint_message', 'repeat_count', 'min_repeats', 'max_repeats']
    .filter(key => s[key] != null && s[key] !== '').map(key => `${key.replaceAll('_', ' ')}: ${text(s[key])}`);
  if (rules.length) items.push({ kind: 'text', text: `Guidance: ${rules.join('; ')}` });
  return items;
}
export function buildQuestionnaireBlocks(questions: QuestionnaireQuestion[]): QuestionnaireBlock[] {
  const ordered = [...questions].sort((a, b) => a.order_index - b.order_index);
  const visited = new Set<string>();
  const result: QuestionnaireBlock[] = [];
  let number = 0;
  function visit(q: QuestionnaireQuestion, depth: number, inherited: string[]) {
    if (visited.has(q.id)) return;
    visited.add(q.id);
    const own = conditionsFor(q, questions);
    const conditions = [...inherited, ...own];
    result.push({ question: q, depth, conditions, number: structuralTypes.has(q.type) ? undefined : ++number, items: itemsFor(q, questions) });
    ordered.filter(child => child.group_id === q.id).forEach(child => visit(child, depth + 1, conditions));
  }
  ordered.filter(q => !q.group_id || !questions.some(parent => parent.id === q.group_id)).forEach(q => visit(q, 0, []));
  // Preserve every saved question even if historical data contains a cycle.
  ordered.forEach(q => visit(q, 0, []));
  return result;
}
export function escapeQuestionnaireHtml(value: unknown): string {
  return text(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}
const esc = escapeQuestionnaireHtml;
const bilingual = (value: QuestionnaireText, className = 'sq-label') => `<div class="${className}" dir="auto">${esc(value.en)}</div>${value.ar ? `<div class="${className} sq-ar" dir="rtl" lang="ar">${esc(value.ar)}</div>` : ''}`;
export function questionnaireHtml(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]): string {
  const itemHtml = (item: QuestionnaireItem) => {
    if (item.kind === 'text') return `<p class="sq-rule" dir="auto">${esc(item.text)}</p>`;
    if (item.kind === 'answer') return `<div class="sq-answer${item.lines > 1 ? ' sq-answer-long' : ''}"><span>${esc(item.hint)}</span>${'<div class="sq-answer-line"></div>'.repeat(item.lines)}</div>`;
    if (item.kind === 'choice') return `<div class="sq-choice"><span class="${item.multiple ? 'sq-checkbox' : 'sq-radio'}" aria-hidden="true"></span><div>${bilingual(item.label)}${item.condition ? `<p class="sq-condition" dir="auto">Option available when: ${esc(item.condition)}</p>` : ''}</div></div>`;
    // Wide matrices are split into readable panels rather than clipped in print.
    const panels: number[][] = [];
    if (item.headers.length <= 7) panels.push(item.headers.map((_, i) => i));
    else for (let start = 1; start < item.headers.length; start += 6) panels.push([0, ...item.headers.slice(start, start + 6).map((_, i) => start + i)]);
    return panels.map((columns, i) => `<table class="sq-table">${panels.length > 1 ? `<caption>Table - part ${i + 1} of ${panels.length}</caption>` : ''}<thead><tr>${columns.map(index => `<th>${bilingual(item.headers[index])}</th>`).join('')}</tr></thead><tbody>${item.rows.map(row => `<tr>${columns.map(index => `<td>${bilingual(row[index] || { en: '' })}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(survey.title)} - Questionnaire</title><style>${questionnaireStyles}</style></head><body><article class="sq-paper"><main class="sq-content">
    <header class="sq-cover sq-block"><p class="sq-eyebrow">PACT · FULL QUESTIONNAIRE</p>${bilingual({ en: survey.title, ar: survey.title_ar }, 'sq-title')}
    <p class="sq-meta">Version ${esc(survey.form_version ?? 1)} · ${blocks.length} saved items${survey.short_code ? ` · ${esc(survey.short_code)}` : ''}</p>
    ${survey.description ? `<p class="sq-intro" dir="auto">${esc(survey.description)}</p>` : ''}${survey.description_ar ? `<p class="sq-intro sq-ar" dir="rtl" lang="ar">${esc(survey.description_ar)}</p>` : ''}
    <p class="sq-rule">Blank questionnaire. All saved questions and configured choices are included, including conditional questions. * Required. No respondent answers are included.</p></header>
    ${blocks.map(block => `<section class="sq-block ${['section_header', 'begin_group', 'begin_repeat'].includes(block.question.type) ? 'sq-group' : block.question.type === 'note' ? 'sq-note' : 'sq-question'}" style="--sq-depth:${Math.min(block.depth, 6)}">
      <div class="sq-heading">${block.number ? `<span>Question ${block.number}</span>` : ''}<span>${esc(block.question.type.replaceAll('_', ' '))}</span>${block.question.required ? '<span class="sq-required">* Required</span>' : ''}</div>
      ${bilingual({ en: block.question.label, ar: block.question.label_ar })}
      ${block.question.description ? `<p class="sq-help" dir="auto">${esc(block.question.description)}</p>` : ''}${block.question.description_ar ? `<p class="sq-help sq-ar" dir="rtl" lang="ar">${esc(block.question.description_ar)}</p>` : ''}
      ${block.conditions.map(c => `<p class="sq-condition" dir="auto">${esc(c)}</p>`).join('')}
      <div class="sq-options">${block.items.map(itemHtml).join('')}</div></section>`).join('')}
    <footer class="sq-footer">PACT · Blank questionnaire · Version ${esc(survey.form_version ?? 1)} · End of questionnaire</footer>
    </main></article></body></html>`;
}
