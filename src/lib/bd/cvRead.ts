// Sends a CV to be read, and keeps only values that fit the expert form.
import { EXPERT_LISTS, type Expert } from './experts';
import type { Row } from './bids';

const MAX_PDF = 3 * 1024 * 1024;

/** The words of a Word (.docx) file, one paragraph or table row per line. */
export async function docxText(data: ArrayBuffer): Promise<string> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(data);
  const parts = Object.keys(zip.files).filter(f => /^word\/(header\d*|document|footer\d*)\.xml$/.test(f)).sort((a, b) => Number(b.includes('header')) - Number(a.includes('header')));
  const xml = (await Promise.all(parts.map(f => zip.files[f].async('string')))).join('');
  return xml.replace(/<w:tab\/>|<\/w:tc>/g, '\t').replace(/<\/w:p>|<w:br\/>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n\s*\n+/g, '\n').trim();
}

export async function cvPayload(file: File): Promise<{ pdf?: string; text?: string }> {
  if (/\.pdf$/i.test(file.name)) {
    if (file.size > MAX_PDF) throw new Error('The PDF is over 3 MB. Save a smaller copy, or use the Word file.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { pdf: btoa(binary) };
  }
  if (/\.docx$/i.test(file.name)) {
    const text = await docxText(await file.arrayBuffer()).catch(() => '');
    if (!text) throw new Error('No text was found in this Word file. Save it as PDF and try again.');
    return { text };
  }
  throw new Error('Choose a PDF or Word (.docx) file.');
}

const clean = (x: unknown): string =>
  (typeof x === 'string' || typeof x === 'number' ? String(x) : Array.isArray(x) ? x.map(clean).filter(Boolean).join('\n') : '').trim();

/** Only known fields with sensible values; anything else is dropped. */
export function toExpert(raw: unknown, sectors: string[]): { expert: Partial<Expert>; dob: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const expert: Record<string, unknown> = {};
  for (const key of ['full_name', 'email', 'phone', 'nationality', 'residence', 'profession', 'summary', 'specialisations', 'qualifications',
    'countries', 'memberships', 'linkedin', 'training', 'computer_skills', 'publications', 'referees']) {
    const value = clean(r[key]);
    if (value) expert[key] = value;
  }
  const years = Number(clean(r.years_experience) || NaN);
  if (Number.isInteger(years) && years >= 0 && years <= 80) expert.years_experience = years;
  const found = (Array.isArray(r.sectors) ? r.sectors : []).map(clean);
  const matched = sectors.filter(s => found.some(f => f.toLowerCase() === s.toLowerCase()));
  if (matched.length) expert.sectors = matched.slice(0, 1);
  for (const list of EXPERT_LISTS) {
    const rows = (Array.isArray(r[list.key]) ? r[list.key] as Record<string, unknown>[] : []).map(item => {
      const row: Row = {};
      for (const [key, , type] of list.columns) {
        let value = clean(item?.[key]);
        if (type === 'month') value = /^\d{4}-(0[1-9]|1[0-2])/.exec(value)?.[0] ?? '';
        if (value) row[key] = value;
      }
      return row;
    }).filter(row => Object.keys(row).length);
    if (rows.length) expert[list.key] = rows;
  }
  const date = clean(r.dob);
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date) ? date : '';
  return { expert: expert as Partial<Expert>, dob };
}
