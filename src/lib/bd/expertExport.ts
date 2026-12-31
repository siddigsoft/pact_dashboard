// The Experts list as a PACT-branded Excel file.
import type { Workbook, Worksheet } from 'exceljs';
import { box, downloadBook, solid, NAVY } from './template';

type ExportRow = Record<string, string | number>;

const WIDTHS: Record<string, number> = {
  'No.': 6, Name: 28, Profession: 22, 'Professional sector': 22, Specialisations: 34, 'Years of experience': 12, Relationship: 14,
  'Partner firm': 18, Availability: 17, 'LinkedIn or portfolio': 28, 'Daily rate': 12, Currency: 10, Rating: 8, Nationality: 14,
  'Countries worked in': 24, Languages: 20, Email: 28, Phone: 18, Tenders: 40,
};
const CENTRED = ['No.', 'Years of experience', 'Currency', 'Rating'];

/** Title, a line about the list, a navy heading row and banded rows. */
function addSheet(book: Workbook, name: string, title: string, about: string, headers: string[], rows: (string | number)[][]): Worksheet {
  const sheet = book.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 4, xSplit: headers.length > 2 ? 2 : 0 }],
    // All columns on one A3 page across, however many rows
    pageSetup: { orientation: 'landscape', paperSize: 8 as Worksheet['pageSetup']['paperSize'], fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4', margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
  sheet.headerFooter.oddFooter = '&LPACT Consultancy&RPage &P of &N';
  headers.forEach((h, i) => { sheet.getColumn(i + 1).width = WIDTHS[h] ?? 16; });
  const banner = (text: string, height: number, size: number, argb: string) => {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, Math.max(headers.length, 2));
    row.height = height;
    const cell = row.getCell(1);
    cell.font = { bold: size > 12, size, color: { argb: 'FFFFFFFF' } };
    cell.fill = solid(argb);
    cell.alignment = { vertical: 'middle', indent: 1 };
  };
  banner(title, 30, 16, NAVY);
  banner(about, 20, 10, 'FF0F5E59');
  sheet.addRow([]).height = 6;
  const head = sheet.addRow(headers);
  head.height = 30;
  headers.forEach((_, i) => {
    const cell = head.getCell(i + 1);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = solid(NAVY);
    cell.border = { top: box, bottom: box, left: box, right: box };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  rows.forEach((values, r) => {
    const row = sheet.addRow(values);
    headers.forEach((h, i) => {
      const cell = row.getCell(i + 1);
      cell.border = { top: box, bottom: box, left: box, right: box };
      cell.alignment = { vertical: 'top', wrapText: true, horizontal: CENTRED.includes(h) ? 'center' : undefined };
      if (h === 'Daily rate') cell.numFmt = '#,##0';
      if (h === 'Name') cell.font = { bold: true, color: { argb: NAVY } };
      if (r % 2) cell.fill = solid('FFF2F5F9');
    });
  });
  if (rows.length) sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: headers.length } };
  return sheet;
}

/** `restricted` marks the file as confidential because it holds rates and ratings. */
export async function buildExpertList(data: ExportRow[], restricted: boolean): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'PACT';
  const about = [`${data.length} expert${data.length === 1 ? '' : 's'}`, `Exported ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    ...(restricted ? ['Confidential: includes daily rates and internal ratings'] : [])].join('   |   ');
  const headers = ['No.', ...Object.keys(data[0] ?? {})];
  addSheet(book, 'Experts', 'PACT Consultancy · Key Experts', about, headers,
    data.map((row, i) => headers.map(h => (h === 'No.' ? i + 1 : h === 'Tenders' ? String(row[h]).split('; ').join('\n') : row[h]))));
  const sectors = new Map<string, number>();
  for (const row of data) {
    const sector = String(row['Professional sector'] || 'Not set');
    sectors.set(sector, (sectors.get(sector) ?? 0) + 1);
  }
  const summary = addSheet(book, 'By sector', 'Experts by professional sector', about, ['Professional sector', 'Experts'], [...sectors].sort((a, b) => b[1] - a[1]));
  summary.getColumn(1).width = 60;
  summary.getColumn(2).width = 30;
  summary.pageSetup.paperSize = 9;
  return book;
}

export async function exportExperts(data: ExportRow[], restricted: boolean) {
  if (!data.length) return;
  await downloadBook(await buildExpertList(data, restricted), `PACT_experts_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
