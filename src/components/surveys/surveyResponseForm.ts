import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensureArabicFont, hasArabic, ARABIC_FONT_NAME } from '@/lib/jspdfArabic';
import { questionnaireStyles } from './questionnaireStyles';
import {
  buildQuestionnaireBlocks,
  escapeQuestionnaireHtml,
  questionnaireDisplayText,
  type QuestionnaireBlock,
  type QuestionnaireQuestion,
  type QuestionnaireSurvey,
  type QuestionnaireText,
} from './surveyQuestionnaire';

export interface SubmissionRecord {
  id: string;
  respondent_name?: string | null;
  respondent_email?: string | null;
  submitted_at: string;
  review_status?: string | null;
  review_comment?: string | null;
  form_version?: number | null;
}

export interface SubmissionAnswer {
  id?: string;
  question_id: string;
  answer_text?: string | null;
  answer_json?: unknown;
}

const esc = escapeQuestionnaireHtml;

function formatSubmittedDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatReviewStatus(status: string | null | undefined): string {
  if (!status || status === 'pending') return 'Pending';
  return status.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function parseJsonSafe(raw: unknown): unknown {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

export function extractSelectedValues(q: QuestionnaireQuestion, ans: SubmissionAnswer | undefined): string[] {
  if (!ans) return [];
  if (Array.isArray(ans.answer_json)) {
    return ans.answer_json.map(v => String(v).trim()).filter(Boolean);
  }
  if (typeof ans.answer_json === 'string' && ans.answer_json.trim()) {
    const parsed = parseJsonSafe(ans.answer_json);
    if (Array.isArray(parsed)) return parsed.map(v => String(v).trim()).filter(Boolean);
    return [ans.answer_json.trim()];
  }
  if (ans.answer_text && ans.answer_text.trim()) {
    if (q.type === 'checkbox') {
      return ans.answer_text.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [ans.answer_text.trim()];
  }
  return [];
}

function formatGpsText(raw: string): string {
  const gp = raw.split(',');
  const lat = parseFloat(gp[0]);
  const lng = parseFloat(gp[1]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return raw;
  const alt = gp.length >= 4 && gp[2] !== '' ? parseFloat(gp[2]) : null;
  const acc = gp.length >= 4 ? parseFloat(gp[3]) : (gp[2] ? parseFloat(gp[2]) : null);
  const parts = [`Lat: ${lat.toFixed(6)}°`, `Lng: ${lng.toFixed(6)}°`];
  if (alt !== null && !Number.isNaN(alt)) parts.push(`Alt: ${alt.toFixed(1)} m`);
  if (acc !== null && !Number.isNaN(acc)) parts.push(`Accuracy: ±${acc.toFixed(1)} m`);
  return parts.join('  ·  ');
}

function formatFileMeta(raw: unknown): string {
  const meta = parseJsonSafe(raw) as { name?: string; size?: number } | null;
  if (meta?.name) {
    const sizeStr = typeof meta.size === 'number' ? ` (${(meta.size / 1024).toFixed(1)} KB)` : '';
    return `${meta.name}${sizeStr}`;
  }
  return 'File attached';
}

function plainAnswerText(q: QuestionnaireQuestion, ans: SubmissionAnswer | undefined): string {
  if (!ans) return '';
  if (q.type === 'gps' && ans.answer_text) return formatGpsText(ans.answer_text);
  if (q.type === 'file' && ans.answer_json) return formatFileMeta(ans.answer_json);
  if (q.type === 'image' && ans.answer_json) return 'Photograph attached';
  if (q.type === 'signature' && ans.answer_json) return 'Signature recorded';
  if (ans.answer_text != null && String(ans.answer_text).trim() !== '') return String(ans.answer_text).trim();
  if (Array.isArray(ans.answer_json)) return ans.answer_json.map(String).join(', ');
  if (ans.answer_json != null && typeof ans.answer_json !== 'object') return String(ans.answer_json);
  return '';
}

const filledExtraStyles = `
.sq-record-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 8px 14px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--sq-line);
  border-radius: 4px;
  background: #f7faf8;
}
.sq-record-meta-item { min-width: 0; }
.sq-record-meta-label {
  display: block;
  color: var(--sq-muted);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: .08em;
  text-transform: uppercase;
}
.sq-record-meta-value {
  display: block;
  margin-top: 2px;
  color: var(--sq-ink);
  font-size: 12px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.sq-choice.sq-choice-selected {
  padding: 3px 6px;
  margin: 0 -6px;
  border-radius: 3px;
  background: #e8f4f0;
  font-weight: 600;
}
.sq-choice-selected .sq-radio {
  border-color: var(--sq-teal);
  background: var(--sq-teal);
  box-shadow: inset 0 0 0 3px #fffefa;
}
.sq-choice-selected .sq-checkbox {
  border-color: var(--sq-teal);
  background: var(--sq-teal);
  color: #fffefa;
  font-size: 11px;
  line-height: 13px;
  text-align: center;
  font-weight: 700;
}
.sq-filled-value {
  margin-top: 6px;
  padding: 6px 9px;
  border: 1px solid #c9d8d1;
  border-radius: 3px;
  background: #f9fcfa;
  color: var(--sq-ink);
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.sq-empty-value {
  margin-top: 5px;
  color: #9aa8a3;
  font-size: 12px;
  font-style: italic;
}
.sq-media-img {
  display: block;
  max-width: 260px;
  max-height: 170px;
  margin-top: 6px;
  border: 1px solid var(--sq-line);
  border-radius: 4px;
  object-fit: contain;
  background: #ffffff;
}
.sq-likert-mark {
  display: inline-block;
  font-weight: 700;
  color: var(--sq-teal);
}
`;

export function surveyResponseFormHtml(
  survey: QuestionnaireSurvey,
  questions: QuestionnaireQuestion[],
  response: SubmissionRecord,
  answers: SubmissionAnswer[],
): string {
  const blocks = buildQuestionnaireBlocks(questions);
  const answerMap = new Map(answers.map(a => [a.question_id, a]));
  const display = (value: string | null | undefined) => questionnaireDisplayText(value, blocks);
  const cleanPair = (value: QuestionnaireText): QuestionnaireText => ({
    en: display(value.en),
    ar: value.ar ? display(value.ar) : undefined,
  });
  const bilingual = (value: QuestionnaireText, className = 'sq-label') =>
    `<div class="${className}" dir="auto">${esc(value.en)}</div>${value.ar ? `<div class="${className} sq-ar" dir="rtl" lang="ar">${esc(value.ar)}</div>` : ''}`;

  const displayName = response.respondent_name || response.respondent_email || 'Anonymous';
  const submittedStr = formatSubmittedDate(response.submitted_at);
  const reviewStr = formatReviewStatus(response.review_status);

  const renderBlockContent = (block: QuestionnaireBlock): string => {
    const q = block.question;
    const ans = answerMap.get(q.id);
    if (['section_header', 'begin_group', 'begin_repeat', 'note'].includes(q.type)) return '';

    // Choice questions
    if (['radio', 'dropdown', 'checkbox', 'yesno', 'acknowledge', 'rating'].includes(q.type)) {
      const selected = extractSelectedValues(q, ans);
      const selectedSet = new Set(selected.map(s => s.toLowerCase()));
      const choiceItems = block.items.filter(i => i.kind === 'choice');
      const matched = new Set<string>();
      const rows = choiceItems.map(item => {
        if (item.kind !== 'choice') return '';
        const pair = cleanPair(item.label);
        const isSelected =
          (pair.en && selectedSet.has(pair.en.toLowerCase())) ||
          (pair.ar && selectedSet.has(pair.ar.toLowerCase()));
        if (isSelected) {
          if (pair.en) matched.add(pair.en.toLowerCase());
          if (pair.ar) matched.add(pair.ar.toLowerCase());
        }
        return `<div class="sq-choice${isSelected ? ' sq-choice-selected' : ''}"><span class="${item.multiple ? 'sq-checkbox' : 'sq-radio'}" aria-hidden="true">${isSelected && item.multiple ? '✓' : ''}</span><div>${bilingual(pair)}</div></div>`;
      });
      const extras = selected.filter(v => !matched.has(v.toLowerCase()));
      if (extras.length) {
        rows.push(`<div class="sq-filled-value" dir="auto">${esc(extras.join(', '))}</div>`);
      }
      if (!selected.length) {
        rows.push(`<div class="sq-empty-value">No answer</div>`);
      }
      return `<div class="sq-options">${rows.join('')}</div>`;
    }

    // Likert matrix
    if (q.type === 'likert') {
      const cols = ((q.settings?.likert_cols as string[] | undefined) || []).map(display);
      const configRows = ((q.settings?.likert_rows as string[] | undefined) || []).map(display);
      const val = (parseJsonSafe(ans?.answer_json) as Record<string, string> | null) || {};
      const rowLabels = configRows.length ? configRows : Object.keys(val);
      if (!rowLabels.length || !cols.length) {
        return `<div class="sq-empty-value">No answer</div>`;
      }
      return `<div class="sq-table-wrap"><table class="sq-table"><thead><tr><th>Statement</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rowLabels.map(stmt => {
        const chosen = val[stmt] ?? '';
        return `<tr><td>${esc(stmt)}</td>${cols.map(c => `<td style="text-align:center">${chosen === c ? '<span class="sq-likert-mark">●</span>' : '○'}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div>`;
    }

    // Grid table
    if (q.type === 'grid_table') {
      type GridCol = { id?: string; label: string; label_ar?: string };
      const cols = (q.settings?.grid_columns as GridCol[] | undefined) || [];
      const rows = parseJsonSafe(ans?.answer_json) as Array<Record<string, string>> | null;
      if (!rows || !rows.length || !cols.length) {
        return `<div class="sq-empty-value">No answer</div>`;
      }
      return `<div class="sq-table-wrap"><table class="sq-table"><thead><tr><th style="width:28px">#</th>${cols.map(c => `<th>${bilingual(cleanPair({ en: c.label, ar: c.label_ar }))}</th>`).join('')}</tr></thead><tbody>${rows.map((row, ri) => `<tr><td>${ri + 1}</td>${cols.map(c => `<td>${esc(row[c.id ?? c.label] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }

    // Image or signature
    if ((q.type === 'image' || q.type === 'signature') && ans?.answer_json) {
      const src = String(ans.answer_json);
      if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(src) || /^https?:\/\//i.test(src)) {
        return `<img class="sq-media-img" src="${esc(src)}" alt="${esc(display(q.label))}" />`;
      }
      return `<div class="sq-filled-value">${q.type === 'signature' ? 'Signature recorded' : 'Photograph attached'}</div>`;
    }

    const textVal = plainAnswerText(q, ans);
    if (!textVal) return `<div class="sq-empty-value">No answer</div>`;
    return `<div class="sq-filled-value" dir="auto">${esc(textVal)}</div>`;
  };

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(display(survey.title))} - ${esc(displayName)}</title><style>${questionnaireStyles}${filledExtraStyles}</style></head><body><article class="sq-paper"><main class="sq-content">
    <header class="sq-cover sq-block">
      <p class="sq-eyebrow">PACT · COMPLETED RESPONSE FORM</p>
      ${bilingual(cleanPair({ en: survey.title, ar: survey.title_ar }), 'sq-title')}
      <div class="sq-record-meta">
        <div class="sq-record-meta-item"><span class="sq-record-meta-label">Enumerator / Respondent</span><span class="sq-record-meta-value" dir="auto">${esc(displayName)}</span></div>
        ${response.respondent_email ? `<div class="sq-record-meta-item"><span class="sq-record-meta-label">Email</span><span class="sq-record-meta-value">${esc(response.respondent_email)}</span></div>` : ''}
        <div class="sq-record-meta-item"><span class="sq-record-meta-label">Submitted</span><span class="sq-record-meta-value">${esc(submittedStr)}</span></div>
        <div class="sq-record-meta-item"><span class="sq-record-meta-label">Review Status</span><span class="sq-record-meta-value">${esc(reviewStr)}</span></div>
      </div>
      ${response.review_comment ? `<p class="sq-help" dir="auto">Review note: ${esc(response.review_comment)}</p>` : ''}
    </header>
    ${blocks.map(block => {
      const q = block.question;
      const cls = ['section_header', 'begin_group', 'begin_repeat'].includes(q.type)
        ? 'sq-group'
        : q.type === 'note'
          ? 'sq-note'
          : 'sq-question';
      return `<section class="sq-block ${cls}" style="--sq-depth:${Math.min(block.depth, 6)}">
        <div class="sq-heading">${block.number ? `<span>Question ${block.number}</span>` : ''}${q.required ? '<span class="sq-required">* Required</span>' : ''}</div>
        ${bilingual(cleanPair({ en: q.label, ar: q.label_ar }))}
        ${q.description ? `<p class="sq-help" dir="auto">${esc(display(q.description))}</p>` : ''}
        ${q.description_ar ? `<p class="sq-help sq-ar" dir="rtl" lang="ar">${esc(display(q.description_ar))}</p>` : ''}
        ${renderBlockContent(block)}
      </section>`;
    }).join('')}
    <footer class="sq-footer"><span>PACT · Completed Response Form</span><span>${esc(displayName)} · ${esc(submittedStr)}</span></footer>
  </main></article></body></html>`;
}

export async function buildSurveyResponsePdf(
  survey: QuestionnaireSurvey,
  questions: QuestionnaireQuestion[],
  response: SubmissionRecord,
  answers: SubmissionAnswer[],
): Promise<jsPDF> {
  const blocks = buildQuestionnaireBlocks(questions);
  const answerMap = new Map(answers.map(a => [a.question_id, a]));
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const needsArabic = hasArabic(JSON.stringify({ survey, blocks, response, answers }));
  if (needsArabic && !(await ensureArabicFont(doc))) {
    throw new Error('The Arabic font could not be loaded. Please retry; the PDF was not downloaded to avoid missing Arabic text.');
  }

  const displayName = response.respondent_name || response.respondent_email || 'Anonymous';
  const submittedStr = formatSubmittedDate(response.submitted_at);
  const reviewStr = formatReviewStatus(response.review_status);

  doc.setProperties({
    title: `${survey.title} - ${displayName}`,
    subject: 'Completed survey response form',
    author: 'PACT',
  });

  let y = 21;
  let indent = 0;
  const bottom = 277;

  const drawTop = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(50, 71, 89);
    doc.text('PACT | COMPLETED RESPONSE FORM', 15, 12);
    doc.setDrawColor(195, 207, 215);
    doc.line(15, 16, 195, 16);
  };

  const space = (height: number) => {
    if (y + height > bottom) {
      doc.addPage();
      drawTop();
      y = 21;
    }
  };

  const paragraph = (
    value: string | null | undefined,
    size = 9.5,
    bold = false,
    color: [number, number, number] = [30, 45, 58],
  ) => {
    if (!value) return;
    const text = questionnaireDisplayText(value, blocks);
    if (!text) return;
    const arabic = hasArabic(text);
    doc.setFont(arabic ? ARABIC_FONT_NAME : 'helvetica', arabic ? 'normal' : bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text, 180 - indent) as string[];
    const lineHeight = size * 0.3528 * (arabic ? 1.4 : 1.2);
    for (const line of lines) {
      space(lineHeight);
      doc.text(line, arabic ? 195 : 15 + indent, y, { align: arabic ? 'right' : 'left' });
      y += lineHeight;
    }
    y += 0.6;
  };

  const pair = (value: QuestionnaireText, size = 9.5, bold = false, color?: [number, number, number]) => {
    paragraph(value.en, size, bold, color);
    paragraph(value.ar, size + 0.8, false, color);
  };

  drawTop();
  pair({ en: survey.title, ar: survey.title_ar }, 14, true);

  // Respondent summary box
  const metaLines = [
    `Enumerator / Respondent: ${displayName}${response.respondent_email && response.respondent_name ? ` (${response.respondent_email})` : ''}`,
    `Submitted: ${submittedStr}   |   Review Status: ${reviewStr}`,
    ...(response.review_comment ? [`Review Note: ${response.review_comment}`] : []),
  ];
  const boxTop = y;
  y += 3;
  indent = 3;
  for (const line of metaLines) paragraph(line, 8.5, false, [45, 65, 80]);
  indent = 0;
  doc.setDrawColor(195, 207, 215);
  doc.rect(15, boxTop, 180, y - boxTop + 1);
  y += 4;

  for (const block of blocks) {
    const q = block.question;
    const ans = answerMap.get(q.id);
    indent = Math.min(block.depth, 5) * 3;
    space(14);
    y += 1.5;

    if (['section_header', 'begin_group', 'begin_repeat'].includes(q.type)) {
      doc.setFillColor(232, 242, 238);
      doc.rect(15 + indent, y - 3.5, 180 - indent, 6.5, 'F');
      pair({ en: q.label, ar: q.label_ar }, 10, true, [19, 78, 74]);
      pair({ en: q.description || '', ar: q.description_ar }, 8.5, false, [90, 108, 104]);
      continue;
    }

    if (q.type === 'note') {
      pair({ en: q.label, ar: q.label_ar }, 9, false, [120, 53, 15]);
      continue;
    }

    pair(
      { en: `${block.number ? `${block.number}. ` : ''}${q.label}${q.required ? ' *' : ''}`, ar: q.label_ar },
      10,
      true,
    );
    pair({ en: q.description || '', ar: q.description_ar }, 8.5, false, [95, 110, 120]);

    if (['radio', 'dropdown', 'checkbox', 'yesno', 'acknowledge', 'rating'].includes(q.type)) {
      const selected = extractSelectedValues(q, ans);
      const selectedSet = new Set(selected.map(s => s.toLowerCase()));
      const choiceItems = block.items.filter(i => i.kind === 'choice');
      const matched = new Set<string>();
      for (const item of choiceItems) {
        if (item.kind !== 'choice') continue;
        const enText = questionnaireDisplayText(item.label.en, blocks);
        const arText = item.label.ar ? questionnaireDisplayText(item.label.ar, blocks) : '';
        const isSelected =
          (enText && selectedSet.has(enText.toLowerCase())) ||
          (arText && selectedSet.has(arText.toLowerCase()));
        if (isSelected) {
          if (enText) matched.add(enText.toLowerCase());
          if (arText) matched.add(arText.toLowerCase());
        }
        space(6);
        doc.setDrawColor(isSelected ? 15 : 110, isSelected ? 118 : 125, isSelected ? 110 : 135);
        if (item.multiple) {
          if (isSelected) {
            doc.setFillColor(15, 118, 110);
            doc.rect(15 + indent, y - 2.7, 3, 3, 'FD');
          } else {
            doc.rect(15 + indent, y - 2.7, 3, 3);
          }
        } else {
          if (isSelected) {
            doc.setFillColor(15, 118, 110);
            doc.circle(16.5 + indent, y - 1.2, 1.5, 'FD');
          } else {
            doc.circle(16.5 + indent, y - 1.2, 1.5);
          }
        }
        indent += 6;
        pair(item.label, 9, isSelected, isSelected ? [15, 85, 80] : [75, 90, 100]);
        indent -= 6;
      }
      const extras = selected.filter(v => !matched.has(v.toLowerCase()));
      if (extras.length) paragraph(extras.join(', '), 9.5, true, [15, 85, 80]);
      if (!selected.length) paragraph('No answer', 8.5, false, [150, 160, 165]);
    } else if (q.type === 'likert') {
      const cols = ((q.settings?.likert_cols as string[] | undefined) || []).map(c => questionnaireDisplayText(c, blocks));
      const configRows = ((q.settings?.likert_rows as string[] | undefined) || []).map(r => questionnaireDisplayText(r, blocks));
      const val = (parseJsonSafe(ans?.answer_json) as Record<string, string> | null) || {};
      const rowLabels = configRows.length ? configRows : Object.keys(val);
      if (rowLabels.length && cols.length) {
        space(14);
        const tableArabic = hasArabic(JSON.stringify({ cols, rowLabels, val }));
        autoTable(doc, {
          startY: y,
          margin: { top: 21, bottom: 22, left: 15 + indent, right: 15 },
          head: [['Statement', ...cols]],
          body: rowLabels.map(stmt => [stmt, ...cols.map(c => (val[stmt] === c ? 'X' : ''))]),
          theme: 'grid',
          styles: {
            font: tableArabic ? ARABIC_FONT_NAME : 'helvetica',
            fontStyle: 'normal',
            fontSize: 8.5,
            cellPadding: 1.5,
            overflow: 'linebreak',
            minCellWidth: 16,
          },
          headStyles: { fillColor: [30, 58, 95], fontStyle: 'normal' },
          horizontalPageBreak: true,
          horizontalPageBreakRepeat: 0,
          didParseCell: ({ cell, column }) => {
            if (column.index > 0) cell.styles.halign = 'center';
            else if (hasArabic(cell.text.join(' '))) cell.styles.halign = 'right';
          },
          didDrawPage: drawTop,
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2;
      } else {
        paragraph('No answer', 8.5, false, [150, 160, 165]);
      }
    } else if (q.type === 'grid_table') {
      type GridCol = { id?: string; label: string; label_ar?: string };
      const cols = (q.settings?.grid_columns as GridCol[] | undefined) || [];
      const rows = parseJsonSafe(ans?.answer_json) as Array<Record<string, string>> | null;
      if (rows?.length && cols.length) {
        space(14);
        const headers = ['#', ...cols.map(c => [c.label, c.label_ar].filter(Boolean).map(v => questionnaireDisplayText(v, blocks)).join('\n'))];
        const body = rows.map((row, ri) => [String(ri + 1), ...cols.map(c => String(row[c.id ?? c.label] ?? '—'))]);
        const tableArabic = hasArabic(JSON.stringify({ headers, body }));
        autoTable(doc, {
          startY: y,
          margin: { top: 21, bottom: 22, left: 15 + indent, right: 15 },
          head: [headers],
          body,
          theme: 'grid',
          styles: {
            font: tableArabic ? ARABIC_FONT_NAME : 'helvetica',
            fontStyle: 'normal',
            fontSize: 8.5,
            cellPadding: 1.5,
            overflow: 'linebreak',
            minCellWidth: 14,
          },
          headStyles: { fillColor: [30, 58, 95], fontStyle: 'normal' },
          horizontalPageBreak: true,
          horizontalPageBreakRepeat: 0,
          didParseCell: ({ cell }) => {
            if (hasArabic(cell.text.join(' '))) cell.styles.halign = 'right';
          },
          didDrawPage: drawTop,
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2;
      } else {
        paragraph('No answer', 8.5, false, [150, 160, 165]);
      }
    } else if ((q.type === 'image' || q.type === 'signature') && ans?.answer_json) {
      const src = String(ans.answer_json);
      const match = src.match(/^data:image\/(png|jpeg|jpg);base64,/i);
      if (match) {
        try {
          const imgH = q.type === 'signature' ? 18 : 34;
          const imgW = q.type === 'signature' ? 50 : 52;
          space(imgH + 3);
          doc.addImage(src, match[1].toUpperCase() === 'PNG' ? 'PNG' : 'JPEG', 15 + indent, y, imgW, imgH);
          y += imgH + 3;
        } catch {
          paragraph(q.type === 'signature' ? 'Signature recorded' : 'Photograph attached', 9, false, [15, 85, 80]);
        }
      } else {
        paragraph(q.type === 'signature' ? 'Signature recorded' : 'Photograph attached', 9, false, [15, 85, 80]);
      }
    } else {
      const textVal = plainAnswerText(q, ans);
      if (textVal) {
        indent += 3;
        paragraph(textVal, 9.5, false, [15, 85, 80]);
        indent -= 3;
      } else {
        paragraph('No answer', 8.5, false, [150, 160, 165]);
      }
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(95, 110, 120);
    doc.setDrawColor(195, 207, 215);
    doc.line(15, 283, 195, 283);
    doc.text(`PACT | Response Form | ${displayName.slice(0, 48)}`, 15, 289);
    doc.text(`Page ${page} / ${totalPages}`, 195, 289, { align: 'right' });
  }

  return doc;
}

export async function downloadSurveyResponsePdf(
  survey: QuestionnaireSurvey,
  questions: QuestionnaireQuestion[],
  response: SubmissionRecord,
  answers: SubmissionAnswer[],
): Promise<void> {
  const doc = await buildSurveyResponsePdf(survey, questions, response, answers);
  const sanitize = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, '_').slice(0, 60);
  const who = sanitize(response.respondent_name || response.respondent_email || 'Respondent') || 'Respondent';
  const title = sanitize(survey.title) || 'Survey';
  doc.save(`${title}_${who}_Form.pdf`);
}
