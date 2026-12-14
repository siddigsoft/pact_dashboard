import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import {
  questionnaireDisplayText,
  type QuestionnaireBlock,
  type QuestionnaireSurvey,
  type QuestionnaireText,
} from './surveyQuestionnaire';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const PALETTE = {
  navy: 'FF1E3A5F',
  navySoft: 'FF2B4C7E',
  teal: 'FF0F766E',
  tealLight: 'FFE6F4F1',
  tealText: 'FF134E4A',
  amberLight: 'FFFEF9EC',
  amberBorder: 'FFEAD8B8',
  amberText: 'FF78350F',
  ink: 'FF1E293B',
  muted: 'FF64748B',
  eyebrow: 'FFCBD5E1',
  white: 'FFFFFFFF',
  surface: 'FFF8FAFC',
  introBg: 'FFF1F5F9',
  answerBg: 'FFFCFEFD',
  tableHeadBg: 'FFEDF4EF',
  border: 'FFD8E1DC',
  borderStrong: 'FFAAB8B0',
  required: 'FFB91C1C',
};

const thinBorder = (argb = PALETTE.border): Partial<ExcelJS.Borders> => ({
  top: { style: 'thin', color: { argb } },
  left: { style: 'thin', color: { argb } },
  bottom: { style: 'thin', color: { argb } },
  right: { style: 'thin', color: { argb } },
});

const solidFill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

function hasArabicText(value: unknown): boolean {
  return typeof value === 'string' && ARABIC_RE.test(value);
}

function estimateRowHeight(texts: { text: string; width: number; size?: number; isArabic?: boolean }[], minHeight = 19): number {
  let maxLines = 1;
  for (const entry of texts) {
    if (!entry.text) continue;
    const charsPerLine = Math.max(12, Math.floor(entry.width * (entry.isArabic ? 0.82 : 0.92)));
    const paragraphs = entry.text.split('\n');
    let lines = 0;
    for (const p of paragraphs) {
      lines += Math.max(1, Math.ceil(p.length / charsPerLine));
    }
    if (lines > maxLines) maxLines = lines;
  }
  const hasAr = texts.some(t => t.isArabic && t.text);
  const perLine = hasAr ? 17.5 : 15;
  return Math.max(minHeight, Math.min(260, maxLines * perLine + 6));
}

function surveyHasArabic(survey: QuestionnaireSurvey, blocks: QuestionnaireBlock[]): boolean {
  if (hasArabicText(survey.title) || hasArabicText(survey.title_ar) || hasArabicText(survey.description) || hasArabicText(survey.description_ar)) {
    return true;
  }
  for (const block of blocks) {
    const q = block.question;
    if (hasArabicText(q.label) || hasArabicText(q.label_ar) || hasArabicText(q.description) || hasArabicText(q.description_ar)) {
      return true;
    }
    for (const item of block.items) {
      if (item.kind === 'text' && hasArabicText(item.text)) return true;
      if (item.kind === 'choice' && (hasArabicText(item.label.en) || hasArabicText(item.label.ar))) return true;
      if (item.kind === 'table') {
        for (const h of item.headers) if (hasArabicText(h.en) || hasArabicText(h.ar)) return true;
        for (const row of item.rows) for (const cell of row) if (hasArabicText(cell.en) || hasArabicText(cell.ar)) return true;
      }
    }
  }
  return false;
}

/**
 * Builds a clean, formatted, printable blank questionnaire Excel workbook.
 * Mirrors the PDF/Print form presentation: every saved question and option is
 * included without technical rules, formulas, or raw variable placeholders.
 */
export async function buildSurveyQuestionnaireWorkbook(
  survey: QuestionnaireSurvey,
  blocks: QuestionnaireBlock[],
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PACT';
  wb.created = new Date();
  wb.title = `${survey.title} - Questionnaire`;
  wb.subject = 'Complete blank questionnaire';

  const bilingual = surveyHasArabic(survey, blocks);
  const ws = wb.addWorksheet('Questionnaire', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.55, bottom: 0.6, header: 0.25, footer: 0.25 },
    },
    headerFooter: {
      oddFooter: '&LPACT · Questionnaire&RPage &P of &N',
    },
  });

  const colCount = bilingual ? 4 : 3;
  const enCol = 2;
  const arCol = bilingual ? 3 : -1;
  const ansCol = bilingual ? 4 : 3;

  ws.columns = bilingual
    ? [
        { key: 'num', width: 7 },
        { key: 'en', width: 46 },
        { key: 'ar', width: 44 },
        { key: 'answer', width: 24 },
      ]
    : [
        { key: 'num', width: 7 },
        { key: 'en', width: 66 },
        { key: 'answer', width: 28 },
      ];

  const enWidth = bilingual ? 46 : 66;
  const arWidth = 44;
  const fullWidth = bilingual ? 116 : 96;

  const clean = (value: string | null | undefined) => questionnaireDisplayText(value, blocks).trim();
  const cleanPair = (value: QuestionnaireText): { en: string; ar: string } => ({
    en: clean(value.en),
    ar: clean(value.ar),
  });

  const addMergedBanner = (
    text: string,
    opts: {
      fill: string;
      color: string;
      size: number;
      bold?: boolean;
      italic?: boolean;
      align?: 'left' | 'right' | 'center';
      rtl?: boolean;
      bottomBorder?: { style: ExcelJS.BorderStyle; color: { argb: string } };
      minHeight?: number;
    },
  ) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, colCount);
    const cell = row.getCell(1);
    cell.fill = solidFill(opts.fill);
    cell.font = {
      name: 'Calibri',
      size: opts.size,
      bold: !!opts.bold,
      italic: !!opts.italic,
      color: { argb: opts.color },
    };
    cell.alignment = {
      horizontal: opts.align || 'left',
      vertical: 'middle',
      wrapText: true,
      readingOrder: opts.rtl ? 'rtl' : 'ltr',
    };
    if (opts.bottomBorder) {
      for (let c = 1; c <= colCount; c++) {
        row.getCell(c).border = { bottom: opts.bottomBorder };
      }
    }
    row.height = estimateRowHeight(
      [{ text, width: fullWidth, size: opts.size, isArabic: !!opts.rtl }],
      opts.minHeight ?? 20,
    );
    return row;
  };

  // ── Cover / Title Block ────────────────────────────────────────────────────
  addMergedBanner('PACT  ·  QUESTIONNAIRE', {
    fill: PALETTE.navy,
    color: PALETTE.eyebrow,
    size: 8.5,
    bold: true,
    minHeight: 18,
  });

  const titleEn = clean(survey.title) || 'Questionnaire';
  const titleAr = clean(survey.title_ar);
  addMergedBanner(titleEn, {
    fill: PALETTE.navy,
    color: PALETTE.white,
    size: 15,
    bold: true,
    minHeight: 28,
  });

  if (titleAr) {
    addMergedBanner(titleAr, {
      fill: PALETTE.navy,
      color: PALETTE.white,
      size: 14,
      bold: true,
      align: 'right',
      rtl: true,
      minHeight: 26,
    });
  }

  const descEn = clean(survey.description);
  const descAr = clean(survey.description_ar);
  if (descEn) {
    addMergedBanner(descEn, {
      fill: PALETTE.introBg,
      color: PALETTE.ink,
      size: 10,
      minHeight: 20,
    });
  }
  if (descAr) {
    addMergedBanner(descAr, {
      fill: PALETTE.introBg,
      color: PALETTE.ink,
      size: 10.5,
      align: 'right',
      rtl: true,
      minHeight: 22,
    });
  }

  addMergedBanner('* Required', {
    fill: PALETTE.surface,
    color: PALETTE.required,
    size: 8.5,
    italic: true,
    bottomBorder: { style: 'medium', color: { argb: PALETTE.teal } },
    minHeight: 17,
  });

  // ── Column Header Bar ──────────────────────────────────────────────────────
  const headerValues = bilingual
    ? ['#', 'Question / Options', 'السؤال / الخيارات', 'Answer']
    : ['#', 'Question / Options', 'Answer'];
  const headerRow = ws.addRow(headerValues);
  headerRow.height = 20;
  headerRow.eachCell((cell, colNumber) => {
    cell.fill = solidFill(PALETTE.teal);
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: PALETTE.white } };
    cell.alignment = {
      horizontal: colNumber === 1 ? 'center' : colNumber === arCol ? 'right' : 'left',
      vertical: 'middle',
      readingOrder: colNumber === arCol ? 'rtl' : 'ltr',
    };
    cell.border = thinBorder(PALETTE.teal);
  });

  // ── Form Blocks ────────────────────────────────────────────────────────────
  for (const block of blocks) {
    const q = block.question;
    const indent = Math.min(block.depth, 4);
    const labelEn = clean(q.label);
    const labelAr = clean(q.label_ar);
    const helpEn = clean(q.description);
    const helpAr = clean(q.description_ar);
    const isGroup = ['section_header', 'begin_group', 'begin_repeat'].includes(q.type);
    const isNote = q.type === 'note';

    if (isGroup) {
      const rowValues = bilingual ? ['', labelEn, labelAr, ''] : ['', labelEn, ''];
      const row = ws.addRow(rowValues);
      if (!bilingual) ws.mergeCells(row.number, 2, row.number, colCount);
      else ws.mergeCells(row.number, 3, row.number, colCount);
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        cell.fill = solidFill(PALETTE.tealLight);
        cell.border = {
          top: { style: 'thin', color: { argb: PALETTE.teal } },
          bottom: { style: 'thin', color: { argb: PALETTE.border } },
          left: c === 1 ? { style: 'medium', color: { argb: PALETTE.teal } } : undefined,
          right: c === colCount ? { style: 'thin', color: { argb: PALETTE.border } } : undefined,
        };
      }
      const cEn = row.getCell(enCol);
      cEn.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.tealText } };
      cEn.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
      if (bilingual) {
        const cAr = row.getCell(arCol);
        cAr.font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: PALETTE.tealText } };
        cAr.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
      }
      row.height = estimateRowHeight(
        [
          { text: labelEn, width: enWidth },
          ...(bilingual ? [{ text: labelAr, width: arWidth + 20, isArabic: true }] : []),
        ],
        22,
      );
    } else if (isNote) {
      const rowValues = bilingual ? ['', labelEn, labelAr, ''] : ['', labelEn, ''];
      const row = ws.addRow(rowValues);
      if (!bilingual) ws.mergeCells(row.number, 2, row.number, colCount);
      else ws.mergeCells(row.number, 3, row.number, colCount);
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        cell.fill = solidFill(PALETTE.amberLight);
        cell.border = thinBorder(PALETTE.amberBorder);
      }
      const cEn = row.getCell(enCol);
      cEn.font = { name: 'Calibri', size: 10, italic: true, color: { argb: PALETTE.amberText } };
      cEn.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
      if (bilingual) {
        const cAr = row.getCell(arCol);
        cAr.font = { name: 'Calibri', size: 10.5, italic: true, color: { argb: PALETTE.amberText } };
        cAr.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
      }
      row.height = estimateRowHeight(
        [
          { text: labelEn, width: enWidth },
          ...(bilingual ? [{ text: labelAr, width: arWidth + 20, isArabic: true }] : []),
        ],
        20,
      );
    } else {
      // Standard numbered question header row
      const hasInlineAnswer = block.items.length === 1 && block.items[0].kind === 'answer';
      const inlineAnswer = hasInlineAnswer && block.items[0].kind === 'answer' ? block.items[0] : null;
      const questionTitleEn = `${labelEn}${q.required ? ' *' : ''}`;
      const questionTitleAr = labelAr ? `${labelAr}${q.required ? ' *' : ''}` : '';
      const numLabel = block.number != null ? `${block.number}` : '';
      const rowValues = bilingual
        ? [numLabel, questionTitleEn, questionTitleAr, inlineAnswer ? clean(inlineAnswer.hint) : '']
        : [numLabel, questionTitleEn, inlineAnswer ? clean(inlineAnswer.hint) : ''];
      const row = ws.addRow(rowValues);

      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        cell.fill = solidFill(c === ansCol && inlineAnswer ? PALETTE.answerBg : PALETTE.surface);
        cell.border = {
          top: { style: 'thin', color: { argb: PALETTE.border } },
          left: { style: 'thin', color: { argb: PALETTE.border } },
          right: { style: 'thin', color: { argb: PALETTE.border } },
          bottom: {
            style: 'thin',
            color: { argb: c === ansCol && inlineAnswer ? PALETTE.borderStrong : PALETTE.border },
          },
        };
      }
      const cNum = row.getCell(1);
      cNum.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.teal } };
      cNum.alignment = { horizontal: 'center', vertical: 'top' };

      const cEn = row.getCell(enCol);
      cEn.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: PALETTE.ink } };
      cEn.alignment = { horizontal: 'left', vertical: 'top', wrapText: true, indent };

      if (bilingual) {
        const cAr = row.getCell(arCol);
        cAr.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.ink } };
        cAr.alignment = { horizontal: 'right', vertical: 'top', wrapText: true, readingOrder: 'rtl' };
      }

      const cAns = row.getCell(ansCol);
      cAns.font = { name: 'Calibri', size: 9, italic: true, color: { argb: PALETTE.muted } };
      cAns.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };

      const baseHeight = inlineAnswer && inlineAnswer.lines > 1 ? 36 : 21;
      row.height = estimateRowHeight(
        [
          { text: questionTitleEn, width: enWidth },
          ...(bilingual ? [{ text: questionTitleAr, width: arWidth, isArabic: true }] : []),
        ],
        baseHeight,
      );

      // Help / description row right under question
      if (helpEn || helpAr) {
        const helpValues = bilingual ? ['', helpEn, helpAr, ''] : ['', helpEn, ''];
        const helpRow = ws.addRow(helpValues);
        for (let c = 1; c <= colCount; c++) {
          helpRow.getCell(c).fill = solidFill(PALETTE.white);
          helpRow.getCell(c).border = {
            left: { style: 'thin', color: { argb: PALETTE.border } },
            right: { style: 'thin', color: { argb: PALETTE.border } },
            bottom: { style: 'thin', color: { argb: PALETTE.border } },
          };
        }
        const hEn = helpRow.getCell(enCol);
        hEn.font = { name: 'Calibri', size: 9, italic: true, color: { argb: PALETTE.muted } };
        hEn.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
        if (bilingual) {
          const hAr = helpRow.getCell(arCol);
          hAr.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: PALETTE.muted } };
          hAr.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
        }
        helpRow.height = estimateRowHeight(
          [
            { text: helpEn, width: enWidth },
            ...(bilingual ? [{ text: helpAr, width: arWidth, isArabic: true }] : []),
          ],
          17,
        );
      }

      if (inlineAnswer) continue;
    }

    // Group/note help text if present
    if ((isGroup || isNote) && (helpEn || helpAr)) {
      const helpValues = bilingual ? ['', helpEn, helpAr, ''] : ['', helpEn, ''];
      const helpRow = ws.addRow(helpValues);
      if (!bilingual) ws.mergeCells(helpRow.number, 2, helpRow.number, colCount);
      else ws.mergeCells(helpRow.number, 3, helpRow.number, colCount);
      for (let c = 1; c <= colCount; c++) {
        helpRow.getCell(c).fill = solidFill(isNote ? PALETTE.amberLight : PALETTE.white);
        helpRow.getCell(c).border = thinBorder(isNote ? PALETTE.amberBorder : PALETTE.border);
      }
      helpRow.getCell(enCol).font = { name: 'Calibri', size: 9, italic: true, color: { argb: PALETTE.muted } };
      helpRow.getCell(enCol).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
      if (bilingual) {
        helpRow.getCell(arCol).font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: PALETTE.muted } };
        helpRow.getCell(arCol).alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
      }
      helpRow.height = estimateRowHeight(
        [
          { text: helpEn, width: enWidth },
          ...(bilingual ? [{ text: helpAr, width: arWidth + 20, isArabic: true }] : []),
        ],
        17,
      );
    }

    // ── Block Items (choices, answers, tables, notes) ────────────────────────
    for (const item of block.items) {
      if (item.kind === 'text') {
        const textValue = clean(item.text);
        if (!textValue) continue;
        const rowValues = bilingual ? ['', textValue, '', ''] : ['', textValue, ''];
        const row = ws.addRow(rowValues);
        ws.mergeCells(row.number, 2, row.number, colCount);
        for (let c = 1; c <= colCount; c++) {
          row.getCell(c).fill = solidFill(PALETTE.white);
          row.getCell(c).border = {
            left: { style: 'thin', color: { argb: PALETTE.border } },
            right: { style: 'thin', color: { argb: PALETTE.border } },
            bottom: { style: 'thin', color: { argb: PALETTE.border } },
          };
        }
        const cell = row.getCell(enCol);
        cell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: PALETTE.muted } };
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
        row.height = estimateRowHeight([{ text: textValue, width: fullWidth - 10 }], 16);
      } else if (item.kind === 'choice') {
        const pair = cleanPair(item.label);
        const marker = item.multiple ? '☐' : '○';
        const rowValues = bilingual ? [marker, pair.en, pair.ar, ''] : [marker, pair.en, ''];
        const row = ws.addRow(rowValues);
        for (let c = 1; c <= colCount; c++) {
          const cell = row.getCell(c);
          cell.fill = solidFill(c === ansCol ? PALETTE.answerBg : PALETTE.white);
          cell.border = thinBorder(PALETTE.border);
        }
        const cMark = row.getCell(1);
        cMark.font = { name: 'Calibri', size: 11, color: { argb: PALETTE.muted } };
        cMark.alignment = { horizontal: 'center', vertical: 'middle' };

        const cEn = row.getCell(enCol);
        cEn.font = { name: 'Calibri', size: 10, color: { argb: PALETTE.ink } };
        cEn.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: indent + 1 };

        if (bilingual) {
          const cAr = row.getCell(arCol);
          cAr.font = { name: 'Calibri', size: 10.5, color: { argb: PALETTE.ink } };
          cAr.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
        }

        const cAns = row.getCell(ansCol);
        cAns.alignment = { horizontal: 'center', vertical: 'middle' };

        row.height = estimateRowHeight(
          [
            { text: pair.en, width: enWidth - 2 },
            ...(bilingual ? [{ text: pair.ar, width: arWidth, isArabic: true }] : []),
          ],
          18,
        );
      } else if (item.kind === 'answer') {
        const hintText = clean(item.hint);
        const rowValues = bilingual ? ['', hintText, '', ''] : ['', hintText, ''];
        const row = ws.addRow(rowValues);
        for (let c = 1; c <= colCount; c++) {
          const cell = row.getCell(c);
          cell.fill = solidFill(c === ansCol ? PALETTE.answerBg : PALETTE.white);
          cell.border = thinBorder(c === ansCol ? PALETTE.borderStrong : PALETTE.border);
        }
        const cEn = row.getCell(enCol);
        cEn.font = { name: 'Calibri', size: 9, italic: true, color: { argb: PALETTE.muted } };
        cEn.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
        row.height = item.lines > 1 ? 36 : 20;
      } else if (item.kind === 'table' && item.headers.length) {
        const headerTexts = item.headers.map(h => {
          const p = cleanPair(h);
          return [p.en, p.ar].filter(Boolean).join(' / ');
        });
        const isLikert = q.type === 'likert' && headerTexts.length > 1;

        if (isLikert) {
          const scaleLabels = headerTexts.slice(1);
          const scaleSummary = scaleLabels.map(s => `○ ${s}`).join('   ');
          const subHead = bilingual
            ? ['', headerTexts[0] || 'Statement', '', scaleLabels.join('  |  ')]
            : ['', headerTexts[0] || 'Statement', scaleLabels.join('  |  ')];
          const headRow = ws.addRow(subHead);
          for (let c = 1; c <= colCount; c++) {
            headRow.getCell(c).fill = solidFill(PALETTE.tableHeadBg);
            headRow.getCell(c).font = { name: 'Calibri', size: 9, bold: true, color: { argb: PALETTE.tealText } };
            headRow.getCell(c).border = thinBorder(PALETTE.border);
            headRow.getCell(c).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
          }
          headRow.height = estimateRowHeight(
            [{ text: scaleLabels.join('  |  '), width: 24 }],
            19,
          );

          for (const tableRow of item.rows) {
            const stmt = cleanPair(tableRow[0] || { en: '' });
            const rValues = bilingual ? ['•', stmt.en, stmt.ar, scaleSummary] : ['•', stmt.en, scaleSummary];
            const row = ws.addRow(rValues);
            for (let c = 1; c <= colCount; c++) {
              row.getCell(c).fill = solidFill(c === ansCol ? PALETTE.answerBg : PALETTE.white);
              row.getCell(c).border = thinBorder(PALETTE.border);
            }
            row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell(1).font = { name: 'Calibri', size: 9, color: { argb: PALETTE.muted } };
            row.getCell(enCol).font = { name: 'Calibri', size: 9.5, color: { argb: PALETTE.ink } };
            row.getCell(enCol).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
            if (bilingual) {
              row.getCell(arCol).font = { name: 'Calibri', size: 10, color: { argb: PALETTE.ink } };
              row.getCell(arCol).alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
            }
            row.getCell(ansCol).font = { name: 'Calibri', size: 8.5, color: { argb: PALETTE.ink } };
            row.getCell(ansCol).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
            row.height = estimateRowHeight(
              [
                { text: stmt.en, width: enWidth },
                { text: scaleSummary, width: bilingual ? 24 : 28 },
                ...(bilingual ? [{ text: stmt.ar, width: arWidth, isArabic: true }] : []),
              ],
              20,
            );
          }
        } else {
          // Grid table: list every column cleanly as structured template rows
          const colsLabel = headerTexts.join('  |  ');
          const subHead = bilingual
            ? ['', `Columns: ${colsLabel}`, '', '']
            : ['', `Columns: ${colsLabel}`, ''];
          const headRow = ws.addRow(subHead);
          ws.mergeCells(headRow.number, 2, headRow.number, colCount);
          for (let c = 1; c <= colCount; c++) {
            headRow.getCell(c).fill = solidFill(PALETTE.tableHeadBg);
            headRow.getCell(c).font = { name: 'Calibri', size: 9, bold: true, color: { argb: PALETTE.tealText } };
            headRow.getCell(c).border = thinBorder(PALETTE.border);
            headRow.getCell(c).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent };
          }
          headRow.height = estimateRowHeight([{ text: `Columns: ${colsLabel}`, width: fullWidth - 10 }], 20);

          for (const h of item.headers) {
            const p = cleanPair(h);
            const rValues = bilingual ? ['–', p.en, p.ar, ''] : ['–', p.en, ''];
            const row = ws.addRow(rValues);
            for (let c = 1; c <= colCount; c++) {
              row.getCell(c).fill = solidFill(c === ansCol ? PALETTE.answerBg : PALETTE.white);
              row.getCell(c).border = thinBorder(c === ansCol ? PALETTE.borderStrong : PALETTE.border);
            }
            row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
            row.getCell(1).font = { name: 'Calibri', size: 9.5, color: { argb: PALETTE.muted } };
            row.getCell(enCol).font = { name: 'Calibri', size: 9.5, color: { argb: PALETTE.ink } };
            row.getCell(enCol).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: indent + 1 };
            if (bilingual) {
              row.getCell(arCol).font = { name: 'Calibri', size: 10, color: { argb: PALETTE.ink } };
              row.getCell(arCol).alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
            }
            row.height = estimateRowHeight(
              [
                { text: p.en, width: enWidth - 2 },
                ...(bilingual ? [{ text: p.ar, width: arWidth, isArabic: true }] : []),
              ],
              19,
            );
          }
        }
      }
    }
  }

  // ── Footer Row ─────────────────────────────────────────────────────────────
  addMergedBanner('PACT  ·  Questionnaire', {
    fill: PALETTE.surface,
    color: PALETTE.muted,
    size: 8.5,
    italic: true,
    minHeight: 18,
  });

  return wb;
}

export async function downloadSurveyQuestionnaireExcel(
  survey: QuestionnaireSurvey,
  blocks: QuestionnaireBlock[],
): Promise<void> {
  const wb = await buildSurveyQuestionnaireWorkbook(survey, blocks);
  const buffer = await wb.xlsx.writeBuffer();
  const safeTitle = survey.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 120) || 'Survey';
  saveAs(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${safeTitle}_Questionnaire_v${survey.form_version ?? 1}.xlsx`,
  );
}
