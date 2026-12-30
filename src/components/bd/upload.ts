import { db } from './data';

/**
 * Uploads to the BD file store with progress. The app's shared client stops every request after
 * 20 seconds, which a large file on a slow connection cannot meet, so this sends it directly.
 */
export async function uploadFile(path: string, file: File, onProgress: (percent: number) => void): Promise<string | null> {
  const { data } = await db.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return 'Please sign in again.';
  const body = new FormData();
  body.append('cacheControl', '3600');
  body.append('', file);
  return new Promise(resolve => {
    const request = new XMLHttpRequest();
    request.open('POST', `${db.supabaseUrl}/storage/v1/object/bd-attachments/${path}`);
    request.setRequestHeader('authorization', `Bearer ${token}`);
    request.setRequestHeader('apikey', db.supabaseKey);
    request.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve(null);
      try { resolve(JSON.parse(request.responseText).message || `Error ${request.status}`); } catch { resolve(`Error ${request.status}`); }
    };
    request.onerror = () => resolve('The connection was lost. Try again.');
    request.send(body);
  });
}
