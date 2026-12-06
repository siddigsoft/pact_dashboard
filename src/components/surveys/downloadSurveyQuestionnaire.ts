import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensureArabicFont, hasArabic, ARABIC_FONT_NAME } from '@/lib/jspdfArabic';
import type { QuestionnaireBlock, QuestionnaireSurvey, QuestionnaireText } from './surveyQuestionnaire';

/** Text-based, searchable PDF; no long screenshot/canvas or clipped form images. */
export async function buildSurveyQuestionnairePdf(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const needsArabic = hasArabic(JSON.stringify({ survey, blocks }));
  if (needsArabic && !await ensureArabicFont(doc)) {
    throw new Error('The Arabic font could not be loaded. Please retry; the PDF was not downloaded to avoid missing Arabic text.');
  }
  doc.setProperties({ title: `${survey.title} - Questionnaire`, subject: 'Complete blank questionnaire', author: 'PACT' });
  let y = 25;
  let indent = 0;
  const bottom = 277;
  const drawTop = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(50, 71, 89);
    doc.text(`PACT | FULL QUESTIONNAIRE | VERSION ${survey.form_version ?? 1}`, 15, 12);
    doc.setDrawColor(195, 207, 215); doc.line(15, 16, 195, 16);
  };
  const space = (height: number) => {
    if (y + height > bottom) { doc.addPage(); drawTop(); y = 25; }
  };
  const paragraph = (value: string | null | undefined, size = 10, bold = false) => {
    if (!value) return;
    const arabic = hasArabic(value);
    doc.setFont(arabic ? ARABIC_FONT_NAME : 'helvetica', arabic ? 'normal' : bold ? 'bold' : 'normal');
    doc.setFontSize(size); doc.setTextColor(30, 45, 58);
    const lines = doc.splitTextToSize(value, 180 - indent) as string[];
    const lineHeight = size * .3528 * (arabic ? 1.65 : 1.45);
    lines.forEach(line => {
      space(lineHeight);
      doc.text(line, arabic ? 195 : 15 + indent, y, { align: arabic ? 'right' : 'left' });
      y += lineHeight;
    });
    y += 1.5;
  };
  const pair = (value: QuestionnaireText, size = 10, bold = false) => {
    paragraph(value.en, size, bold); paragraph(value.ar, size + 1);
  };
  drawTop();
  pair({ en: survey.title, ar: survey.title_ar }, 17, true);
  paragraph(`Version ${survey.form_version ?? 1}${survey.short_code ? ` | ${survey.short_code}` : ''} | ${blocks.length} saved items`, 9);
  pair({ en: survey.description || '', ar: survey.description_ar });
  paragraph('Blank questionnaire. All saved questions and configured options are included, including conditional questions. * Required. No respondent answers are included.', 9);
  for (const block of blocks) {
    const q = block.question;
    indent = Math.min(block.depth, 5) * 3;
    // Keep ordinary questions together when possible. Long questions still flow
    // line-by-line and table-by-table rather than being cut at the page edge.
    space(Math.min(230, 18 + block.items.length * 9 + Math.ceil((q.label.length + (q.description?.length || 0)) / 80) * 6));
    y += 3;
    paragraph(`${block.number ? `QUESTION ${block.number} | ` : ''}${q.type.replaceAll('_', ' ').toUpperCase()}${q.required ? ' | * REQUIRED' : ''}`, 8, true);
    pair({ en: q.label, ar: q.label_ar }, 11, true);
    pair({ en: q.description || '', ar: q.description_ar }, 9);
    block.conditions.forEach(condition => paragraph(condition, 9));
    for (const item of block.items) {
      if (item.kind === 'text') paragraph(item.text, 9);
      else if (item.kind === 'choice') {
        space(12);
        doc.setDrawColor(85, 105, 120);
        if (item.multiple) doc.rect(15 + indent, y - 2.7, 3, 3);
        else doc.circle(16.5 + indent, y - 1.2, 1.5);
        indent += 6;
        pair(item.label);
        if (item.condition) paragraph(`Option available when: ${item.condition}`, 8);
        indent -= 6;
      } else if (item.kind === 'answer') {
        space(10 + item.lines * 8);
        paragraph(item.hint, 8);
        for (let row = 0; row < item.lines; row++) {
          doc.setDrawColor(195, 207, 215); doc.line(15 + indent, y + 5, 195, y + 5); y += 8;
        }
        y += 2;
      } else if (item.headers.length) {
        space(20);
        const cellText = (value: QuestionnaireText) => [value.en, value.ar].filter(Boolean).join('\n');
        const tableArabic = hasArabic(JSON.stringify(item));
        autoTable(doc, {
          startY: y, margin: { top: 23, bottom: 22, left: 15 + indent, right: 15 },
          head: [item.headers.map(cellText)], body: item.rows.map(row => row.map(cellText)),
          theme: 'grid', styles: { font: tableArabic ? ARABIC_FONT_NAME : 'helvetica', fontStyle: 'normal', fontSize: 9, cellPadding: 2.5, overflow: 'linebreak', minCellWidth: 18 },
          headStyles: { fillColor: [44, 67, 81], fontStyle: 'normal' },
          horizontalPageBreak: true, horizontalPageBreakRepeat: 0,
          didParseCell: ({ cell }) => { if (hasArabic(cell.text.join(' '))) cell.styles.halign = 'right'; },
          didDrawPage: drawTop,
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
      }
    }
  }
  indent = 0; space(15); y += 5;
  paragraph('End of questionnaire - PACT', 9, true);
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(95, 110, 120);
    doc.setDrawColor(195, 207, 215); doc.line(15, 283, 195, 283);
    doc.text('PACT | Blank questionnaire | No respondent data', 15, 289);
    doc.text(`Page ${page} / ${totalPages}`, 195, 289, { align: 'right' });
  }
  return doc;
}

export async function downloadSurveyQuestionnaire(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]) {
  const doc = await buildSurveyQuestionnairePdf(survey, blocks);
  const safeTitle = survey.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 120) || 'Survey';
  doc.save(`${safeTitle}_Questionnaire_v${survey.form_version ?? 1}.pdf`);
}
