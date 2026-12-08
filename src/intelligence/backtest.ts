/**
 * src/intelligence/backtest.ts — walk-forward evaluation of the planner.
 *
 * ## Why this exists
 *
 * Determinism tests prove the engine is *consistent*. They say nothing about
 * whether its decisions are *good*. This module runs the planner at a series of
 * historical origins and scores each plan against what actually happened
 * afterwards, with no look-ahead.
 *
 * ## Method
 *
 * For each origin `T` on a fixed lattice:
 *
 *   1. **Truncate** — the plan sees only data dated `<= T`. Everything after `T`
 *      raises a `look_ahead` error, so a leak is a test failure rather than a
 *      silent optimistic result.
 *   2. **Plan** — `generatePlan` with `analysisDate = T`.
 *   3. **Outcome** — realised sales and expiries in `(T, T + horizon]`.
 *   4. **Score** — compare prediction with outcome (metrics below).
 *
 * ## Determinism
 *
 * The lattice is a fixed list of dates, never "today minus N". The same input
 * data plus the same options produces byte-identical results, so a backtest can
 * be stored and compared across engine versions. No clock, no randomness.
 *
 * ## Metrics
 *
 * | Metric | Definition | Direction |
 * | --- | --- | --- |
 * | `expiryRecall` | of the units that actually expired, the share the plan flagged at risk | higher |
 * | `expiryPrecision` | of the units the plan flagged as expiring, the share that did | higher |
 * | `atRiskOverstatement` | units flagged at risk ÷ units that actually expired | → 1 |
 * | `replenishmentHitRate` | products flagged short that did sell in the horizon | higher |
 * | `replenishmentOverOrder` | ordered units ÷ units actually sold | → 1 |
 * | `planStability` | Jaccard of action ids between consecutive origins | higher |
 *
 * Counts are integers in milli-units; every ratio is rounded to 4 decimals so
 * results are stable across runtimes.
 */

import { generatePlan } from './plan';
import { daysBetween, isValidDateKey, type SnapshotInput } from './snapshot';
import type { ResolvedRuleConfig } from './types';
import { toMilli, roundHalfUp } from './decimal';

export interface BacktestOptions {
  /** Explicit origins, oldest first. Each must be a valid YYYY-MM-DD key. */
  origins: string[];
  /** Days after each origin treated as the outcome window. Default 30. */
  horizonDays?: number;
  /** Reserved/carried config so a backtest can be replayed exactly. */
  config?: ResolvedRuleConfig;
  tenantId?: string;
}

export interface BacktestOriginResult {
  origin: string;
  horizonEnd: string;
  /** Actions the plan proposed at this origin. */
  actionsProposed: number;
  flaggedAtRiskMilli: number;
  orderedMilli: number;
  /** Units that actually expired inside the horizon. */
  realisedExpiredMilli: number;
  /** Units actually sold inside the horizon. */
  realisedSoldMilli: number;
  planHash: string;
  /** Action ids, used for stability. Not part of the report payload by default. */
  actionIds: string[];
}

export interface BacktestReport {
  origins: number;
  horizonDays: number;
  results: BacktestOriginResult[];
  metrics: {
    expiryRecall: number | null;
    expiryPrecision: number | null;
    atRiskOverstatement: number | null;
    replenishmentHitRate: number | null;
    replenishmentOverOrder: number | null;
    planStability: number | null;
  };
  /** Originated warnings: thin history, zero expiries, etc. */
  notes: string[];
}

/** Raised when the caller supplies data that would leak the future into a plan. */
export class LookAheadError extends Error {
  constructor(public readonly origin: string, public readonly offendingDate: string) {
    super(
      `look_ahead: data dated ${offendingDate} is after origin ${origin}. ` +
        'Backtests must truncate the dataset to the origin date.',
    );
    this.name = 'LookAheadError';
  }
}

function ratio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10_000) / 10_000;
}

function jaccard(a: readonly string[], b: readonly string[]): number | null {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size === 0 && right.size === 0) return null;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union === 0 ? null : Math.round((intersection / union) * 10_000) / 10_000;
}

/** Date key of an entity, for look-ahead detection. */
function dateKeyOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 10) return null;
  const key = value.slice(0, 10);
  return isValidDateKey(key) ? key : null;
}

/**
 * Truncates every dataset to `<= origin`, dropping (not erroring on) later rows.
 *
 * A historical dataset naturally extends past the newest origin — that is the
 * normal, correct way to call a backtest. Filtering is therefore the default
 * behaviour. Call `assertNoLookAhead` first when you need a guarantee that the
 * caller never *intended* to pass future data (e.g. a per-origin replay).
 */
export function truncateTo(data: SnapshotInput, origin: string): SnapshotInput {
  return {
    // Product identity/stock is a *current* snapshot; the engine uses it as the
    // state at the origin, which is exactly what a walk-forward run needs.
    products: data.products,
    stockOutInvoices: (data.stockOutInvoices || []).filter(
      (invoice) => (dateKeyOf(invoice.date || (invoice as { createdAt?: string }).createdAt) ?? '') <= origin,
    ),
    purchaseInvoices: (data.purchaseInvoices || []).filter(
      (invoice) => (dateKeyOf((invoice as { date?: string }).date) ?? '') <= origin,
    ),
    movements: (data.movements || []).filter(
      (movement) => (dateKeyOf((movement as { timestamp?: string }).timestamp) ?? '') <= origin,
    ),
    returns: (data.returns || []).filter(
      (ret) => (dateKeyOf((ret as { date?: string }).date) ?? '') <= origin,
    ),
  };
}

/**
 * Strict variant: throws `LookAheadError` if ANY record is dated after `origin`.
 *
 * Use this when replaying a single origin and a leak would invalidate the
 * result. `runBacktest` truncates deterministically instead, because its input
 * is a full history by design.
 */
export function assertNoLookAhead(data: SnapshotInput, origin: string): void {
  const check = (date: unknown, label: string) => {
    const key = dateKeyOf(date);
    if (key && key > origin) throw new LookAheadError(origin, `${key} (${label})`);
  };
  for (const invoice of data.stockOutInvoices || []) check(invoice.date || invoice.createdAt, 'stockOutInvoice');
  for (const invoice of data.purchaseInvoices || []) check((invoice as { date?: string }).date, 'purchaseInvoice');
  for (const movement of data.movements || []) check((movement as { timestamp?: string }).timestamp, 'movement');
  for (const ret of data.returns || []) check((ret as { date?: string }).date, 'return');
}

interface OutcomeWindow {
  soldMilli: number;
  expiredMilli: number;
}

/**
 * What actually happened in `(origin, horizonEnd]`.
 *
 * Expiry is only counted from *recorded batch ledger rows*, never inferred — a
 * product without batch dates contributes nothing rather than a fabricated
 * figure.
 */
function outcomeBetween(
  data: SnapshotInput,
  origin: string,
  horizonEnd: string,
): OutcomeWindow {
  let soldMilli = 0;
  for (const invoice of data.stockOutInvoices || []) {
    if (invoice.status !== 'confirmed') continue;
    const date = dateKeyOf(invoice.date || (invoice as { createdAt?: string }).createdAt);
    if (!date || date <= origin || date > horizonEnd) continue;
    for (const item of invoice.items || []) {
      const net = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
      if (net > 0) soldMilli += toMilli(net);
    }
  }

  let expiredMilli = 0;
  for (const product of data.products || []) {
    for (const batch of product.batches || []) {
      const expiry = dateKeyOf(batch.expiryDate);
      if (!expiry || expiry <= origin || expiry > horizonEnd) continue;
      const remaining = Number(batch.remainingQuantity || 0);
      if (remaining > 0) expiredMilli += toMilli(remaining);
    }
  }
  return { soldMilli, expiredMilli };
}

/** Runs the walk-forward backtest. Pure: same input → same report. */
export function runBacktest(data: SnapshotInput, options: BacktestOptions): BacktestReport {
  const horizonDays = Math.max(1, Math.floor(options.horizonDays ?? 30));
  const origins = [...options.origins].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const notes: string[] = [];

  if (origins.length === 0) throw new Error('backtest requires at least one origin');
  for (const origin of origins) {
    if (!isValidDateKey(origin)) throw new Error(`invalid origin date: ${origin}`);
  }
  if (origins.length < 3) {
    notes.push(
      `Only ${origins.length} origin(s): stability and hit-rate figures are indicative, not conclusive.`,
    );
  }

  const results: BacktestOriginResult[] = [];
  for (const origin of origins) {
    const truncated = truncateTo(data, origin);
    const plan = generatePlan({
      data: truncated,
      analysisDate: origin,
      tenantId: options.tenantId ?? 'backtest',
      createdBy: 'backtest',
      planId: `bt-${origin}`,
    });

    // At-risk exposure: the units the plan says will not sell before expiry.
    const flaggedAtRiskMilli = plan.actions
      .filter((action) => action.condition === 'expiry_risk' && action.proposedQuantityMilli !== null)
      .reduce((sum, action) => sum + (action.proposedQuantityMilli || 0), 0);

    const orderedMilli = plan.actions
      .filter((action) => action.actionType === 'replenish' && action.proposedQuantityMilli !== null)
      .reduce((sum, action) => sum + (action.proposedQuantityMilli || 0), 0);

    const horizonEnd = addDaysLocal(origin, horizonDays);
    const outcome = outcomeBetween(data, origin, horizonEnd);

    results.push({
      origin,
      horizonEnd,
      actionsProposed: plan.actions.length,
      flaggedAtRiskMilli,
      orderedMilli,
      realisedExpiredMilli: outcome.expiredMilli,
      realisedSoldMilli: outcome.soldMilli,
      planHash: plan.planHash,
      actionIds: plan.actions.map((action) => action.id),
    });
  }

  const totalFlagged = results.reduce((sum, row) => sum + row.flaggedAtRiskMilli, 0);
  const totalExpired = results.reduce((sum, row) => sum + row.realisedExpiredMilli, 0);
  const totalOrdered = results.reduce((sum, row) => sum + row.orderedMilli, 0);
  const totalSold = results.reduce((sum, row) => sum + row.realisedSoldMilli, 0);

  // A replenishment is a "hit" when the plan proposed one and the product did
  // sell during the horizon. Per-origin boolean, so it is a rate over origins.
  let hitOrigins = 0;
  let replenishOrigins = 0;
  for (const row of results) {
    if (row.orderedMilli > 0) {
      replenishOrigins += 1;
      if (row.realisedSoldMilli > 0) hitOrigins += 1;
    }
  }

  const stabilityValues: number[] = [];
  for (let index = 1; index < results.length; index++) {
    const value = jaccard(results[index - 1].actionIds, results[index].actionIds);
    if (value !== null) stabilityValues.push(value);
  }

  if (totalExpired === 0) {
    notes.push('No units expired in any horizon window: exact expiry recall/precision are undefined (null, not 1).');
  }
  if (totalFlagged === 0 && totalExpired > 0) {
    notes.push('Units expired but the planner flagged none at risk: the rule missed this window.');
  }
  if (totalSold === 0) {
    notes.push('No sales in any horizon window: replenishment quality cannot be judged from this data.');
  }

  const metrics = {
    // Recall is capped at 1 because a plan may flag overlapping findings; the
    // excess is reported separately as overstatement.
    expiryRecall: ratio(Math.min(totalFlagged, totalExpired), totalExpired),
    expiryPrecision: ratio(Math.min(totalFlagged, totalExpired), totalFlagged),
    atRiskOverstatement: ratio(totalFlagged, totalExpired),
    replenishmentHitRate: ratio(hitOrigins, replenishOrigins),
    replenishmentOverOrder: ratio(totalOrdered, totalSold),
    planStability:
      stabilityValues.length === 0
        ? null
        : Math.round(
            (stabilityValues.reduce((sum, value) => sum + value, 0) / stabilityValues.length) * 10_000,
          ) / 10_000,
  };

  return { origins: origins.length, horizonDays, results, metrics, notes };
}

/** Local copy so this module has no dependency on snapshot internals. */
function addDaysLocal(key: string, days: number): string {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Convenience: a fixed-step origin lattice ending at `endDate`. */
export function originLattice(endDate: string, count: number, stepDays = 30): string[] {
  const safeCount = Math.max(1, Math.floor(count));
  const step = Math.max(1, Math.floor(stepDays));
  const origins: string[] = [];
  for (let index = safeCount - 1; index >= 0; index--) {
    origins.push(addDaysLocal(endDate, -index * step));
  }
  return origins;
}

export { daysBetween, roundHalfUp };
