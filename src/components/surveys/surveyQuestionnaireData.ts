import type { SupabaseClient } from '@supabase/supabase-js';
import type { QuestionnaireQuestion } from './surveyQuestionnaire';

/** Do not reuse the filtered builder list or rely on Supabase's default row cap. */
export async function loadQuestionnaireQuestions(client: SupabaseClient, surveyId: string, signal?: AbortSignal) {
  const rows: QuestionnaireQuestion[] = [];
  let total: number | null = null;
  for (;;) {
    let query = client.from('survey_questions').select('*', { count: 'exact' })
      .eq('survey_id', surveyId).order('order_index').order('id').range(rows.length, rows.length + 499);
    if (signal) query = query.abortSignal(signal);
    const { data, error, count } = await query;
    if (error) throw error;
    if (!data || (data.length === 0 && total !== null && rows.length < total)) throw new Error('The complete questionnaire could not be loaded. Please retry.');
    if (total !== null && count !== null && count !== total) throw new Error('The questionnaire changed while loading. Reopen the preview to reload it.');
    total = count ?? total;
    rows.push(...data);
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Question order changed while loading. Reopen the preview to reload it.');
    if (total !== null ? rows.length >= total : data.length === 0) return rows;
  }
}
