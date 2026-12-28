import JSZip from 'jszip';

export interface ZipEntry {
  folder: string;
  filename: string;
  /** Resolves to a blob/object URL, or null when the file could not be loaded. */
  load: () => Promise<string | null>;
}

/** Keeps Arabic and other letters; drops characters that are unsafe in file names. */
export const safeZipName = (value: string) => value.replace(/[^\p{L}\p{M}\p{N}.]+/gu, '_').replace(/^[_.]+|_+$/g, '') || 'file';

export function uniquePath(used: Set<string>, folder: string, filename: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = safeZipName(dot > 0 ? filename.slice(0, dot) : filename);
  const ext = dot > 0 ? filename.slice(dot).toLowerCase() : '';
  let path = `${safeZipName(folder)}/${stem}${ext}`;
  for (let n = 2; used.has(path.toLowerCase()); n++) path = `${safeZipName(folder)}/${stem}_${n}${ext}`;
  used.add(path.toLowerCase());
  return path;
}

export async function buildDocumentZip(entries: ZipEntry[], onProgress: (done: number) => void) {
  const zip = new JSZip();
  const used = new Set<string>();
  const failed: string[] = [];
  let cursor = 0;
  let done = 0;
  // Four at a time keeps ODK Central responsive
  await Promise.all(
    Array.from({ length: Math.min(4, entries.length) }, async () => {
      while (cursor < entries.length) {
        const entry = entries[cursor++];
        try {
          const url = await entry.load();
          if (!url) throw new Error('not loaded');
          zip.file(uniquePath(used, entry.folder, entry.filename), await (await fetch(url)).arrayBuffer());
        } catch {
          failed.push(`${entry.folder}: ${entry.filename}`);
        }
        onProgress(++done);
      }
    }),
  );
  return { zip, added: entries.length - failed.length, failed };
}
