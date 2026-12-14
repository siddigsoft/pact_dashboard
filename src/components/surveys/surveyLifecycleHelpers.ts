/**
 * Normalizes a stored ISO date, date-only string, or datetime-local string
 * into the `YYYY-MM-DDTHH:mm` format required by `<input type="datetime-local">`.
 * Without this, date-only values like `2026-06-16` render as blank in browsers
 * while still expiring the public fill form.
 */
export function toDatetimeLocalValue(raw: unknown): string {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return `${str}T23:59`;
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

/**
 * Returns whether a stored `expires_at` setting is a valid timestamp in the past.
 */
export function isSurveyDeadlineExpired(expiresAt: unknown, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const parsed = new Date(String(expiresAt));
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() <= nowMs;
}

/**
 * Builds the `surveys` update payload for a status change.
 * When activating a survey whose saved `expires_at` deadline is already in the
 * past, clears `expires_at` so the newly active form immediately accepts responses.
 */
export function buildSurveyStatusUpdate(
  status: string,
  currentSettings: Record<string, unknown> | null | undefined,
  now = new Date(),
): { patch: Record<string, unknown>; clearedExpiredDeadline: boolean } {
  const patch: Record<string, unknown> = {
    status,
    updated_at: now.toISOString(),
  };
  let clearedExpiredDeadline = false;
  if (status === 'active' && isSurveyDeadlineExpired(currentSettings?.expires_at, now.getTime())) {
    patch.settings = { ...(currentSettings ?? {}), expires_at: null };
    clearedExpiredDeadline = true;
  }
  return { patch, clearedExpiredDeadline };
}
