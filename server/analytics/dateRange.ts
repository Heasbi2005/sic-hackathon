import type {
  AnalyticsRangePreset,
  ComparisonMode,
  DateRangeWindow,
  PreviousRangeWindow,
  TimeBucketGranularity,
} from './types';

export const DEFAULT_TIMEZONE = 'Africa/Cairo';
export const MAX_CUSTOM_RANGE_DAYS = 730;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_PRESETS: ReadonlySet<AnalyticsRangePreset> = new Set([
  'today',
  'yesterday',
  '7d',
  '30d',
  '90d',
  'this_month',
  'prev_month',
  'qtd',
  'ytd',
  'custom',
]);

const VALID_COMPARISONS: ReadonlySet<ComparisonMode> = new Set([
  'previous_period',
  'previous_month',
  'previous_year',
  'none',
]);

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

export function shiftMonths(dayKey: string, deltaMonths: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const targetFirst = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), clampedDay)
  )
    .toISOString()
    .slice(0, 10);
}

export function diffDaysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export function resolveGranularity(days: number): TimeBucketGranularity {
  if (days <= 35) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

export interface TimeBucketDef {
  bucket: string;
  from: string;
  to: string;
}

/**
 * Generates ordered, non-overlapping buckets covering [from, to] inclusively.
 * Every day in [from, to] maps to exactly one bucket so series sums reconcile to KPI totals.
 */
export function buildTimeBuckets(
  from: string,
  to: string,
  granularity: TimeBucketGranularity
): { buckets: TimeBucketDef[]; bucketForDay: (dayKey: string) => string | null } {
  const buckets: TimeBucketDef[] = [];
  const dayToBucket = new Map<string, string>();

  if (granularity === 'day') {
    let cur = from;
    for (let i = 0; i <= MAX_CUSTOM_RANGE_DAYS && cur <= to; i++) {
      buckets.push({ bucket: cur, from: cur, to: cur });
      dayToBucket.set(cur, cur);
      cur = addDaysToKey(cur, 1);
    }
  } else if (granularity === 'week') {
    let cur = from;
    for (let i = 0; i <= MAX_CUSTOM_RANGE_DAYS && cur <= to; i++) {
      const d = new Date(`${cur}T12:00:00Z`);
      // Monday-based week start (0=Mon .. 6=Sun)
      const dow = (d.getUTCDay() + 6) % 7;
      const weekStart = addDaysToKey(cur, -dow);
      const effectiveStart = weekStart < from ? from : weekStart;
      let existing = buckets[buckets.length - 1];
      if (!existing || existing.bucket !== effectiveStart) {
        existing = { bucket: effectiveStart, from: cur, to: cur };
        buckets.push(existing);
      } else {
        existing.to = cur;
      }
      dayToBucket.set(cur, existing.bucket);
      cur = addDaysToKey(cur, 1);
    }
  } else {
    let cur = from;
    for (let i = 0; i <= MAX_CUSTOM_RANGE_DAYS && cur <= to; i++) {
      const ym = cur.slice(0, 7);
      let existing = buckets[buckets.length - 1];
      if (!existing || existing.bucket !== ym) {
        existing = { bucket: ym, from: cur, to: cur };
        buckets.push(existing);
      } else {
        existing.to = cur;
      }
      dayToBucket.set(cur, ym);
      cur = addDaysToKey(cur, 1);
    }
  }

  return {
    buckets,
    bucketForDay: (dayKey: string) => dayToBucket.get(dayKey) ?? null,
  };
}

export function resolveDateRanges(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  comparison?: string | null;
  now?: Date;
  timeZone?: string;
}): {
  range: DateRangeWindow;
  previousRange: PreviousRangeWindow;
  comparison: ComparisonMode;
  granularity: TimeBucketGranularity;
  today: string;
} {
  const tz = input.timeZone || DEFAULT_TIMEZONE;
  const today = toDayKey(input.now ?? new Date(), tz);
  const rawPreset = (input.preset || '30d').toLowerCase() as AnalyticsRangePreset;
  const preset: AnalyticsRangePreset = VALID_PRESETS.has(rawPreset) ? rawPreset : '30d';

  const rawComparison = (input.comparison || 'previous_period').toLowerCase() as ComparisonMode;
  const comparison: ComparisonMode = VALID_COMPARISONS.has(rawComparison)
    ? rawComparison
    : 'previous_period';

  const [yearNum, monthNum] = today.split('-').map(Number);

  let from: string;
  let to: string = today;

  if (preset === 'today') {
    from = today;
    to = today;
  } else if (preset === 'yesterday') {
    const yest = addDaysToKey(today, -1);
    from = yest;
    to = yest;
  } else if (preset === '7d') {
    from = addDaysToKey(today, -6);
  } else if (preset === '30d') {
    from = addDaysToKey(today, -29);
  } else if (preset === '90d') {
    from = addDaysToKey(today, -89);
  } else if (preset === 'this_month') {
    from = `${today.slice(0, 7)}-01`;
  } else if (preset === 'prev_month') {
    const prevFirst = new Date(Date.UTC(yearNum, monthNum - 2, 1));
    const prevLast = new Date(Date.UTC(yearNum, monthNum - 1, 0));
    from = prevFirst.toISOString().slice(0, 10);
    to = prevLast.toISOString().slice(0, 10);
  } else if (preset === 'qtd') {
    const qStartMonth = Math.floor((monthNum - 1) / 3) * 3 + 1;
    from = `${yearNum}-${String(qStartMonth).padStart(2, '0')}-01`;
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
    // Clamp custom range to safe maximum window
    const span = diffDaysInclusive(from, to);
    if (span > MAX_CUSTOM_RANGE_DAYS) {
      from = addDaysToKey(to, -(MAX_CUSTOM_RANGE_DAYS - 1));
    }
  }

  const days = diffDaysInclusive(from, to);

  let prevFrom: string;
  let prevTo: string;

  if (comparison === 'previous_month') {
    prevFrom = shiftMonths(from, -1);
    prevTo = shiftMonths(to, -1);
  } else if (comparison === 'previous_year') {
    prevFrom = shiftMonths(from, -12);
    prevTo = shiftMonths(to, -12);
  } else {
    prevTo = addDaysToKey(from, -1);
    prevFrom = addDaysToKey(prevTo, -(days - 1));
  }

  const prevDays = diffDaysInclusive(prevFrom, prevTo);

  return {
    today,
    comparison,
    granularity: resolveGranularity(days),
    range: { preset, from, to, days },
    previousRange: { from: prevFrom, to: prevTo, days: prevDays },
  };
}
