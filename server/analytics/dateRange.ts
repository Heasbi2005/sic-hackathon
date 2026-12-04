import type { AnalyticsRangePreset, DateRangeWindow, PreviousRangeWindow } from './types';

export const DEFAULT_TIMEZONE = 'Africa/Cairo';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Converts a timestamp or date string into YYYY-MM-DD in the given IANA timezone.
 * Defaults to Africa/Cairo.
 */
export function toDayKey(value: string | Date | undefined | null, timeZone = DEFAULT_TIMEZONE): string {
  if (!value) return '';
  if (typeof value === 'string' && DAY_RE.test(value.trim())) {
    return value.trim();
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const tz = timeZone || DEFAULT_TIMEZONE;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    return ['year', 'month', 'day'].map(t => parts.find(p => p.type === t)?.value || '').join('-');
  } catch {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    return ['year', 'month', 'day'].map(t => parts.find(p => p.type === t)?.value || '').join('-');
  }
}

export function addDaysToKey(dayKey: string, deltaDays: number): string {
  const date = new Date(`${dayKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

export function diffDaysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export function resolveDateRanges(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  now?: Date;
  timeZone?: string;
}): { range: DateRangeWindow; previousRange: PreviousRangeWindow; today: string } {
  const tz = input.timeZone || DEFAULT_TIMEZONE;
  const today = toDayKey(input.now ?? new Date(), tz);
  const rawPreset = (input.preset || '30d').toLowerCase();
  const preset: AnalyticsRangePreset =
    rawPreset === '7d' || rawPreset === '30d' || rawPreset === '90d' || rawPreset === 'ytd' || rawPreset === 'custom'
      ? rawPreset
      : '30d';

  let from: string;
  let to: string = today;

  if (preset === '7d') {
    from = addDaysToKey(today, -6);
  } else if (preset === '30d') {
    from = addDaysToKey(today, -29);
  } else if (preset === '90d') {
    from = addDaysToKey(today, -89);
  } else if (preset === 'ytd') {
    from = `${today.slice(0, 4)}-01-01`;
  } else {
    const customFrom = isValidDayKey(input.from) ? input.from : addDaysToKey(today, -29);
    const customTo = isValidDayKey(input.to) ? input.to : today;
    if (customFrom <= customTo) {
      from = customFrom;
      to = customTo;
    } else {
      from = customTo;
      to = customFrom;
    }
  }

  const days = diffDaysInclusive(from, to);
  const prevTo = addDaysToKey(from, -1);
  const prevFrom = addDaysToKey(prevTo, -(days - 1));

  return {
    today,
    range: { preset, from, to, days },
    previousRange: { from: prevFrom, to: prevTo, days },
  };
}
