import { supabase } from '@/integrations/supabase/client';
import { invokeOdkSyncFunction } from './odkFieldTeamUtils';

export interface CachedOdkAttachment {
  objectUrl: string;
  contentType: string;
  sizeBytes: number;
}

const attachmentBlobCache = new Map<string, CachedOdkAttachment>();
const inFlightFetches = new Map<string, Promise<CachedOdkAttachment | null>>();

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
    return { asset, errorMessage: asset ? null : 'Could not load ODK document.' };
  }

  let capturedError: string | null = null;
  const promise = (async () => {
    const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, {
      action: 'download_attachment',
      configSlug: params.configSlug,
      instanceId: params.instanceId,
      filename: params.filename,
    });
    if (errorMessage || !data?.base64) {
      capturedError = errorMessage || 'Ensure the latest odk-field-team-sync Edge Function is deployed.';
      return null;
    }
    const contentType = String(data.contentType || 'application/octet-stream');
    const cached = base64ToBlobUrl(String(data.base64), contentType);
    attachmentBlobCache.set(params.docId, cached);
    return cached;
  })().finally(() => {
    inFlightFetches.delete(params.docId);
  });

  inFlightFetches.set(params.docId, promise);
  const asset = await promise;
  return { asset, errorMessage: asset ? null : capturedError };
}

export function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
