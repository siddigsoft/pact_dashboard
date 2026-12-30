import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, PageOrientation } from 'docx';

type Sheet = { title: string; rows: Record<string, unknown>[] };

export function buildReport(heading: string, sheets: Sheet[]): Document {
  const cell = (text: string, bold = false) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold, size: 16 })] })] });
  return new Document({
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE } } },
      children: [
        new Paragraph({ text: heading, heading: HeadingLevel.TITLE }),
        ...sheets.flatMap(({ title, rows }) => [
          new Paragraph({ text: title, heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } }),
          rows.length ? new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({ tableHeader: true, children: Object.keys(rows[0]).map(k => cell(k, true)) }),
              ...rows.map(r => new TableRow({ children: Object.values(r).map(v => cell(String(v ?? ''))) })),
            ],
          }) : new Paragraph('Nothing to show.'),
        ]),
      ],
    }],
  });
}

export async function downloadReport(filename: string, heading: string, sheets: Sheet[]) {
  const url = URL.createObjectURL(await Packer.toBlob(buildReport(heading, sheets)));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
