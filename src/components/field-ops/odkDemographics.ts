// Gender and PACT experience: read from the ODK answers, summarised, and added to exports.
import type ExcelJS from 'exceljs';
import type jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Source { gender?: string | null; pactExperience?: string | null; raw_data?: Record<string, unknown> }

export const NOT_STATED = 'Not stated';
export const GENDERS = ['Male', 'Female', NOT_STATED] as const;

// Form question SECTION_F.F01, "Duration Worked with PACT", shortest first
const EXPERIENCE_CODES: [string, string][] = [
  ['0', 'New (no previous PACT work)'], ['9', 'Less than 1 month'], ['1', '1 - 3 months'], ['2', '3 - 6 months'],
  ['3', '6 - 9 months'], ['4', '9 - 12 months'], ['5', '1 - 2 years'], ['6', '2 - 3 years'], ['7', '3 - 4 years'], ['8', 'More than 4 years'],
];
export const EXPERIENCE_LEVELS = [...EXPERIENCE_CODES.map(([, label]) => label), NOT_STATED];
const EXPERIENCE = new Map(EXPERIENCE_CODES);
// Form question SECTION_B.B01
const GENDER_CODES: Record<string, string> = { '1': 'Male', '0': 'Female' };

function answer(raw: unknown, name: string): string | null {
  if (!raw || typeof raw !== 'object') return null;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === name || key.endsWith(`.${name}`)) {
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim();
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested = answer(value, name);
      if (nested) return nested;
    }
  }
  return null;
}

export function readGender(record: Source): string | null {
  const value = record.gender?.trim() || answer(record.raw_data, 'B01');
  return value ? GENDER_CODES[value] ?? value : null;
}

export function readExperience(record: Source): string | null {
  if (record.pactExperience) return record.pactExperience;
  const code = answer(record.raw_data, 'F01');
  return code ? EXPERIENCE.get(code) ?? null : null;
}

export const genderLabel = (record: Source) => {
  const value = readGender(record);
  return value === 'Male' || value === 'Female' ? value : NOT_STATED;
};
export const experienceLabel = (record: Source) => readExperience(record) ?? NOT_STATED;

export interface DemographicRow { experience: string; male: number; female: number; notStated: number; total: number }

/** People by experience and gender; only experience levels that have someone, then a total. */
export function demographics(records: Source[]) {
  const count = (experience: string, list: Source[]): DemographicRow => ({
    experience,
    male: list.filter(r => genderLabel(r) === 'Male').length,
    female: list.filter(r => genderLabel(r) === 'Female').length,
    notStated: list.filter(r => genderLabel(r) === NOT_STATED).length,
    total: list.length,
  });
  const rows = EXPERIENCE_LEVELS.map(level => count(level, records.filter(r => experienceLabel(r) === level))).filter(r => r.total);
  return { rows, total: count('Total', records) };
}

const HEAD = ['PACT experience', 'Male', 'Female', 'Gender not stated', 'Total'];
const tableRows = (records: Source[]) => {
  const { rows, total } = demographics(records);
  return [...rows, total].map(r => [r.experience, r.male, r.female, r.notStated, r.total]);
};

export function addDemographicsSheet(book: ExcelJS.Workbook, records: Source[]) {
  const sheet = book.addWorksheet('Gender & Experience');
  [34, 12, 12, 20, 12].forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
  const head = sheet.addRow(HEAD);
  head.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2041' } };
  });
  const rows = tableRows(records);
  rows.forEach((values, i) => {
    const row = sheet.addRow(values);
    if (i === rows.length - 1) row.font = { bold: true };
  });
}

/** Adds the gender by experience table under whatever is already in the PDF. */
export function addDemographicsTable(doc: jsPDF, records: Source[]) {
  const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
  let y = (last ?? 24) + 10;
  if (y > 150) { doc.addPage(); y = 16; }
  doc.setTextColor(15, 32, 65);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Gender and PACT experience', 14, y);
  autoTable(doc, {
    startY: y + 3, head: [HEAD], body: tableRows(records).map(r => r.map(String)),
    theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [15, 32, 65] },
  });
}
