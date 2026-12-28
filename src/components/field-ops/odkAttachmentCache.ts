import { supabase } from '@/integrations/supabase/client';
import { invokeOdkSyncFunction } from './odkFieldTeamUtils';

export interface CachedOdkAttachment {
  objectUrl: string;
  contentType: string;
  sizeBytes: number;
}

const attachmentBlobCache = new Map<string, CachedOdkAttachment>();
const inFlightFetches = new Map<string, Promise<CachedOdkAttachment | null>>();
const lastErrors = new Map<string, string>();

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', pdf: 'application/pdf',
};
const TIMEOUT_MS = 60_000;

function blobToAsset(blob: Blob, filename: string): CachedOdkAttachment {
  const contentType = MIME_BY_EXT[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
  const typed = new Blob([blob], { type: contentType });
  return { objectUrl: URL.createObjectURL(typed), contentType, sizeBytes: typed.size };
}

function base64ToBlobUrl(base64: string, contentType: string): CachedOdkAttachment {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: contentType });
  return {
    objectUrl: URL.createObjectURL(blob),
    contentType,
    sizeBytes: len,
  };
}

export function getCachedOdkAttachment(docId: string): CachedOdkAttachment | null {
  return attachmentBlobCache.get(docId) ?? null;
}

export async function fetchOdkAttachmentCached(params: {
  docId: string;
  configSlug: string;
  instanceId: string;
  filename: string;
}): Promise<{ asset: CachedOdkAttachment | null; errorMessage: string | null }> {
  const existing = attachmentBlobCache.get(params.docId);
  if (existing) return { asset: existing, errorMessage: null };

  const inflight = inFlightFetches.get(params.docId);
  if (inflight) {
    const asset = await inflight;
    return { asset, errorMessage: asset ? null : lastErrors.get(params.docId) ?? 'Could not load ODK document.' };
  }

  const promise = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Never leave a download waiting forever
    const { data, errorMessage } = await Promise.race([
      invokeOdkSyncFunction(supabase as any, {
        action: 'download_attachment',
        configSlug: params.configSlug,
        instanceId: params.instanceId,
        filename: params.filename,
        binary: true,
      }),
      new Promise<{ data: null; errorMessage: string }>(resolve => {
        timer = setTimeout(() => resolve({ data: null, errorMessage: 'Timed out after 60 seconds.' }), TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));

    // A newer function sends the file itself; an older one sends base64
    const isFile = data instanceof Blob;
    if (errorMessage || (!isFile && !data?.base64)) {
      lastErrors.set(params.docId, errorMessage || 'ODK returned no file.');
      return null;
    }
    const cached = isFile
      ? blobToAsset(data, params.filename)
      : base64ToBlobUrl(String(data.base64), String(data.contentType || 'application/octet-stream'));
    attachmentBlobCache.set(params.docId, cached);
    lastErrors.delete(params.docId);
    return cached;
  })().finally(() => {
    inFlightFetches.delete(params.docId);
  });

  inFlightFetches.set(params.docId, promise);
  const asset = await promise;
  return { asset, errorMessage: asset ? null : lastErrors.get(params.docId) ?? null };
}

export function getOdkAttachmentError(docId: string): string | null {
  return lastErrors.get(docId) ?? null;
}

export function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
