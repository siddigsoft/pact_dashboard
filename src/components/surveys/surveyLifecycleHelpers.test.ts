import { describe, expect, it } from 'vitest';
import {
  buildSurveyStatusUpdate,
  isSurveyDeadlineExpired,
  toDatetimeLocalValue,
} from './surveyLifecycleHelpers';

describe('survey lifecycle deadline helpers', () => {
  it('normalizes date-only and ISO strings into valid datetime-local input values', () => {
    expect(toDatetimeLocalValue('2026-06-16')).toBe('2026-06-16T23:59');
    expect(toDatetimeLocalValue('2026-12-24T12:18')).toBe('2026-12-24T12:18');
    expect(toDatetimeLocalValue('')).toBe('');
    expect(toDatetimeLocalValue(null)).toBe('');
    expect(toDatetimeLocalValue('not-a-date')).toBe('');
    expect(toDatetimeLocalValue('2026-06-16T14:30:00.000Z')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it('clears a past expires_at deadline when activating a survey', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const { patch, clearedExpiredDeadline } = buildSurveyStatusUpdate(
      'active',
      { expires_at: '2026-06-16', allow_multiple: true },
      now,
    );
    expect(clearedExpiredDeadline).toBe(true);
    expect(patch.status).toBe('active');
    expect((patch.settings as Record<string, unknown>).expires_at).toBeNull();
    expect((patch.settings as Record<string, unknown>).allow_multiple).toBe(true);
  });

  it('preserves a future expires_at deadline when activating a survey', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const { patch, clearedExpiredDeadline } = buildSurveyStatusUpdate(
      'active',
      { expires_at: '2026-12-24T12:18' },
      now,
    );
    expect(clearedExpiredDeadline).toBe(false);
    expect(patch.settings).toBeUndefined();
  });

  it('detects expired vs valid/future deadlines safely', () => {
    const now = new Date('2026-12-14T12:00:00.000Z').getTime();
    expect(isSurveyDeadlineExpired('2026-06-16', now)).toBe(true);
    expect(isSurveyDeadlineExpired('2026-12-24T12:18', now)).toBe(false);
    expect(isSurveyDeadlineExpired(null, now)).toBe(false);
    expect(isSurveyDeadlineExpired('invalid', now)).toBe(false);
  });
});
