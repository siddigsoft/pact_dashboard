import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensureArabicFont, hasArabic, ARABIC_FONT_NAME } from '@/lib/jspdfArabic';
import type { QuestionnaireBlock, QuestionnaireSurvey, QuestionnaireText } from './surveyQuestionnaire';
import { questionnaireDisplayText } from './surveyQuestionnaire';

/** Text-based, searchable PDF; no long screenshot/canvas or clipped form images. */
export async function buildSurveyQuestionnairePdf(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const needsArabic = hasArabic(JSON.stringify({ survey, blocks }));
  if (needsArabic && !await ensureArabicFont(doc)) {
    throw new Error('The Arabic font could not be loaded. Please retry; the PDF was not downloaded to avoid missing Arabic text.');
  }
  doc.setProperties({ title: `${survey.title} - Questionnaire`, subject: 'Complete blank questionnaire', author: 'PACT' });
  let y = 21;
  let indent = 0;
  const bottom = 277;
  const drawTop = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(50, 71, 89);
    doc.text('PACT | QUESTIONNAIRE', 15, 12);
    doc.setDrawColor(195, 207, 215); doc.line(15, 16, 195, 16);
  };
  const space = (height: number) => {
    if (y + height > bottom) { doc.addPage(); drawTop(); y = 21; }
  };
  const paragraph = (value: string | null | undefined, size = 10, bold = false) => {
    if (!value) return;
    value = questionnaireDisplayText(value, blocks);
    const arabic = hasArabic(value);
    doc.setFont(arabic ? ARABIC_FONT_NAME : 'helvetica', arabic ? 'normal' : bold ? 'bold' : 'normal');
    doc.setFontSize(size); doc.setTextColor(30, 45, 58);
    const lines = doc.splitTextToSize(value, 180 - indent) as string[];
    const lineHeight = size * .3528 * (arabic ? 1.4 : 1.2);
    lines.forEach(line => {
      space(lineHeight);
      doc.text(line, arabic ? 195 : 15 + indent, y, { align: arabic ? 'right' : 'left' });
      y += lineHeight;
    });
    y += .6;
  };
  const pair = (value: QuestionnaireText, size = 10, bold = false) => {
    paragraph(value.en, size, bold); paragraph(value.ar, size + 1);
  };
  drawTop();
  pair({ en: survey.title, ar: survey.title_ar }, 14, true);
  pair({ en: survey.description || '', ar: survey.description_ar }, 9);
  paragraph('* Required', 8);
  for (const block of blocks) {
    const q = block.question;
    indent = Math.min(block.depth, 5) * 3;
    // Reserve only the heading and first answer, not a whole potentially huge
    // question. Long choice lists flow naturally instead of leaving page gaps.
    space(16);
    y += 2;
    pair({ en: `${block.number ? `${block.number}. ` : ''}${q.label}${q.required ? ' *' : ''}`, ar: q.label_ar }, 10, true);
    pair({ en: q.description || '', ar: q.description_ar }, 8.5);
    for (const item of block.items) {
      if (item.kind === 'text') paragraph(item.text, 8.5);
      else if (item.kind === 'choice') {
        space(6);
        doc.setDrawColor(85, 105, 120);
        if (item.multiple) doc.rect(15 + indent, y - 2.7, 3, 3);
        else doc.circle(16.5 + indent, y - 1.2, 1.5);
        indent += 6;
        pair(item.label, 9);
        indent -= 6;
      } else if (item.kind === 'answer') {
        space(4 + item.lines * 4);
        paragraph(item.hint, 8);
        for (let row = 0; row < item.lines; row++) {
          doc.setDrawColor(195, 207, 215); doc.line(15 + indent, y + 2, 195, y + 2); y += 4;
        }
        y += 1;
      } else if (item.headers.length) {
        space(12);
        const cellText = (value: QuestionnaireText) => [value.en, value.ar].filter(Boolean).map(v => questionnaireDisplayText(v, blocks)).join('\n');
        const tableArabic = hasArabic(JSON.stringify(item));
        autoTable(doc, {
          startY: y, margin: { top: 21, bottom: 22, left: 15 + indent, right: 15 },
          head: [item.headers.map(cellText)], body: item.rows.map(row => row.map(cellText)),
          theme: 'grid', styles: { font: tableArabic ? ARABIC_FONT_NAME : 'helvetica', fontStyle: 'normal', fontSize: 9, cellPadding: 1.5, overflow: 'linebreak', minCellWidth: 18 },
          headStyles: { fillColor: [44, 67, 81], fontStyle: 'normal' },
          horizontalPageBreak: true, horizontalPageBreakRepeat: 0,
          didParseCell: ({ cell }) => { if (hasArabic(cell.text.join(' '))) cell.styles.halign = 'right'; },
          didDrawPage: drawTop,
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2;
      }
    }
  }
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(95, 110, 120);
    doc.setDrawColor(195, 207, 215); doc.line(15, 283, 195, 283);
    doc.text('PACT | Questionnaire', 15, 289);
    doc.text(`Page ${page} / ${totalPages}`, 195, 289, { align: 'right' });
  }
  return doc;
}

export async function downloadSurveyQuestionnaire(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]) {
  const doc = await buildSurveyQuestionnairePdf(survey, blocks);
  const safeTitle = survey.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 120) || 'Survey';
  doc.save(`${safeTitle}_Questionnaire_v${survey.form_version ?? 1}.pdf`);
}
