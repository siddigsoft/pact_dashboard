import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildSurveyQuestionnaireWorkbook } from './downloadSurveyQuestionnaireExcel';
import { buildQuestionnaireBlocks } from './surveyQuestionnaire';

function allCellStrings(ws: ExcelJS.Worksheet): string[] {
  const values: string[] = [];
  ws.eachRow(row => {
    row.eachCell(cell => {
      if (cell.value != null) values.push(String(cell.value));
    });
  });
  return values;
}

describe('formatted survey questionnaire Excel export', () => {
  it('builds a styled A4 workbook with navy cover, teal headers, borders and no coding artifacts', async () => {
    const blocks = buildQuestionnaireBlocks([
      { id: 'sec', type: 'section_header', label: 'Staff Profile', order_index: 0 },
      { id: 'name', type: 'text', label: 'Full name', required: true, order_index: 1, settings: { variable_name: 'staff_name' } },
      {
        id: 'choices',
        type: 'checkbox',
        label: 'Activities for ${staff_name}',
        required: true,
        order_index: 2,
        options: Array.from({ length: 60 }, (_, i) => `Activity ${i}`),
        settings: {
          relevant: '${staff_name} != null',
          pattern: '^[A-Z]+$',
          constraint: '. > 2',
          conditional_options: [{ option: 'Activity 0', depends_on: 'name', depends_value: 'X' }],
        },
      },
      { id: 'calc', type: 'calculate', label: 'Total score', order_index: 3, settings: { formula: '${a} + ${b}' } },
      { id: 'note', type: 'note', label: 'Thank you for completing this form.', order_index: 4 },
    ]);

    const wb = await buildSurveyQuestionnaireWorkbook(
      { id: 's', title: 'Compact Excel Form', description: 'Please complete every section.', form_version: 2 },
      blocks,
    );

    const ws = wb.getWorksheet('Questionnaire');
    expect(ws).toBeDefined();
    expect(ws!.columns).toHaveLength(3); // English-only -> 3 columns
    expect(ws!.views[0]?.showGridLines).toBe(false);
    expect(ws!.pageSetup.paperSize).toBe(9);
    expect(ws!.pageSetup.fitToWidth).toBe(1);

    // Styled cover banner (navy fill, white bold title)
    const titleCell = ws!.getCell('A2');
    expect(titleCell.value).toBe('Compact Excel Form');
    expect(titleCell.font?.bold).toBe(true);
    expect((titleCell.fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FF1E3A5F');

    const text = allCellStrings(ws!).join('\n');
    expect(text).toContain('Staff Profile');
    expect(text).toContain('Full name *');
    expect(text).toContain('Activities for Full name *');
    expect(text).toContain('Activity 59');
    expect(text).toContain('Total score');
    expect(text).toContain('Thank you for completing this form.');

    for (const forbidden of ['${', 'Relevance expression', 'Option available when', 'Guidance:', 'CHECKBOX', 'CALCULATE', '^[A-Z]']) {
      expect(text).not.toContain(forbidden);
    }

    // Round-trip writeBuffer produces a valid XLSX (ZIP signature PK)
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(buf.byteLength).toBeGreaterThan(5000);
  });

  it('uses a 4-column bilingual layout with RTL Arabic alignment when Arabic text is present', async () => {
    const blocks = buildQuestionnaireBlocks([
      {
        id: 'dept',
        type: 'radio',
        label: 'Department',
        label_ar: 'القسم',
        required: true,
        order_index: 0,
        options: ['Finance', 'Operations'],
        options_ar: ['المالية', 'العمليات'],
      },
    ]);

    const wb = await buildSurveyQuestionnaireWorkbook(
      { id: 's', title: 'Staff Survey', title_ar: 'استبيان الموظفين', description_ar: 'مقدمة الاستبيان' },
      blocks,
    );
    const ws = wb.getWorksheet('Questionnaire')!;
    expect(ws.columns).toHaveLength(4);

    const text = allCellStrings(ws).join('\n');
    ['استبيان الموظفين', 'مقدمة الاستبيان', 'القسم *', 'المالية', 'العمليات'].forEach(value => expect(text).toContain(value));

    let foundRtlArabicCell = false;
    ws.eachRow(row => {
      const arCell = row.getCell(3);
      if (arCell.value === 'المالية' && arCell.alignment?.readingOrder === 'rtl' && arCell.alignment?.horizontal === 'right') {
        foundRtlArabicCell = true;
      }
    });
    expect(foundRtlArabicCell).toBe(true);
  });

  it('includes wide grid columns, dropdown choices, Likert statements and repeat templates', async () => {
    const blocks = buildQuestionnaireBlocks([
      { id: 'rep', type: 'begin_repeat', label: 'Household members', order_index: 0 },
      { id: 'member', type: 'text', label: 'Member name', group_id: 'rep', order_index: 1 },
      {
        id: 'grid',
        type: 'grid_table',
        label: 'Activity table',
        order_index: 2,
        settings: {
          grid_columns: Array.from({ length: 12 }, (_, i) => ({
            label: `GridColumn${i}`,
            type: 'dropdown',
            options: ['A', `LastChoice${i}`],
          })),
        },
      },
      {
        id: 'likert',
        type: 'likert',
        label: 'Agreement matrix',
        order_index: 3,
        settings: {
          likert_cols: ['Strongly Agree', 'Neutral', 'Strongly Disagree'],
          likert_rows: ['FirstStatement', 'LastStatement'],
        },
      },
    ]);

    const wb = await buildSurveyQuestionnaireWorkbook({ id: 's', title: 'Tables Survey' }, blocks);
    const text = allCellStrings(wb.getWorksheet('Questionnaire')!).join('\n');
    ['Household members', 'Repeat for each person or item.', 'Member name', 'GridColumn11', 'LastChoice11', 'FirstStatement', 'LastStatement', 'Strongly Agree'].forEach(value => {
      expect(text).toContain(value);
    });
  });
});
