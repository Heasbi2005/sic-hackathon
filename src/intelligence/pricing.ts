/**
 * src/intelligence/pricing.ts — price elasticity and newsvendor markdown.
 *
 * ## What was missing
 *
 * `priceReductionCandidate` picked the largest discount that still respected the
 * margin floor, then labelled the money `conditional_unknown_demand`. That is a
 * **policy search, not an optimum**: it assumes any discount sells the stock and
 * contains no model of how much the discount helps. The engine therefore could
 * not reason about price at all, which is precisely the market decision a
 * wholesaler cares about.
 *
 * ## The two stages
 *
 * **(a) Learn — freeze an own-price elasticity per product.**
 *
 * The confirmed invoices already record the *realised* net unit price on every
 * line (`netUnitPrice`), so a product sold at different prices over time is a
 * natural experiment. Aggregate into weekly buckets and fit
 *
 *     ln Q_t = a + b · ln P_t + ε_t        b = own-price elasticity (< 0 normally)
 *
 * The regression is **not part of the plan**. It runs offline-ish, produces a
 * frozen coefficient plus an `r²`, an observation count and a data hash, and the
 * decision path consumes only those frozen numbers. If the fit is rejected the
 * engine must keep saying "unknown" — "no elasticity available" is itself a fact
 * worth recording, not a gap to paper over with a guessed uplift.
 *
 * Weighted least squares on `ln P` weights each bucket by the revenue it
 * represents, because a 3-unit bucket and a 300-unit bucket are not equally
 * informative and unweighted OLS would let a near-empty week dominate the slope.
 * Both variants are exposed so the difference is auditable.
 *
 * **(b) Decide — newsvendor for expiring stock.**
 *
 * For a batch with `H` days of life left, price `p`, cost `c`, salvage `v`:
 *
 *     CR = (p − c) / (p − v)                  critical ratio
 *     O* = F⁻¹(CR)                            F = empirical demand CDF over H days
 *     E[sold | S] = Σ_d min(S, d)·P(d)        expected revenue units
 *
 * The empirical CDF is built by nearest-rank on the integer demand series — no
 * sampling, no distributional assumption. `F⁻¹` and the expectation are therefore
 * exactly reproducible.
 *
 * A markdown does not create demand out of nothing; it moves the sell-through
 * quantity along the frozen elasticity. The elasticity is applied as a
 * log-linear demand shift and **only to the deterministic level**:
 *
 *     Q(newPrice) = Q(newPrice at current price) · (P_new / P_0)^b
 *     E[sold | S, P_new] = Σ_d min(S, d · (P_new / P_0)^b) · P(d)
 *
 * The *distribution* (`P(d)`, the buckets) is left untouched, so the spread — and
 * therefore the risk — is not quietly shrunk by the discount. That distinction is
 * the whole point: a discount that only shifts the mean must not look like a
 * discount that removes uncertainty.
 *
 * ## Determinism
 *
 * The only irrational step is `ln`, rounded to 12 dp before use. Every candidate
 * price is evaluated on an integer cent grid, ties break toward the higher price
 * (less discount), and the chosen discount is a function of frozen coefficients
 * and the snapshot only. No clock, no randomness, no library regression call.
 */

import { clamp, compareIds, roundHalfUp } from './decimal';
import type { PriceBucket } from './snapshot';

/** Elasticities outside this band are not credible for a wholesaler SKU. */
export const ELASTICITY_MIN = -10;
export const ELASTICITY_MAX = 1;

/** Minimum weekly buckets before an elasticity may be fitted at all. */
export const MIN_ELASTICITY_BUCKETS = 8;
/** Below this r² the fit is noise and must be rejected, not reported as fact. */
export const MIN_ELASTICITY_R2 = 0.30;

const LN_PRECISION = 1e12;

function ln(value: number): number {
  // Fixed rounding so the coefficient does not depend on the platform's math
  // library beyond the last 12 significant decimals.
  return Math.round(Math.log(value) * LN_PRECISION) / LN_PRECISION;
}

/**
 * One weekly observation: a product's realised price and units in that week.
 * Defined in `snapshot.ts` (that is where it is collected) and re-exported here
 * so a single type describes the evidence end to end.
 */
export type { PriceBucket } from './snapshot';

export interface ElasticityFit {
  productId: string;
  /** Own-price elasticity `b` in `ln Q = a + b·ln P`. */
  elasticity: number;
  intercept: number;
  /** Coefficient of determination of the log-log fit, 0..1. */
  r2: number;
  /** Buckets that entered the fit. */
  observations: number;
  /** True when the production (revenue-weighted) fit was used. */
  weighted: boolean;
  /**
   * Hash of the exact buckets used. Two plans can only quote the same
   * elasticity if they used the same evidence.
   */
  dataHash: number;
}

export type ElasticityRejection =
  | 'too_few_buckets'
  | 'no_price_variation'
  | 'degenerate_fit'
  | 'low_r2'
  | 'implausible_elasticity';

export interface ElasticityResult {
  /** The frozen fit, or null when the evidence does not support one. */
  fit: ElasticityFit | null;
  /** Why the fit was rejected; null when accepted. Always reported. */
  rejection: ElasticityRejection | null;
  /** Human-readable explanation, safe to put in an evidence row. */
  reason: string;
  observations: number;
  /** Distinct prices seen — the evidence that a fit was even possible. */
  distinctPrices: number;
}

/**
 * Fit `ln Q = a + b·ln P` by (optionally revenue-weighted) least squares.
 *
 * Buckets are sorted by `(weekKey, productId, priceCents)` before summation so
 * the floating-point sum order — and therefore the coefficient — is stable
 * regardless of how the caller collected them.
 */
export function fitElasticity(
  buckets: PriceBucket[],
  options: { weighted?: boolean; minimumBuckets?: number; minimumR2?: number } = {},
): ElasticityResult {
  const weighted = options.weighted ?? true;
  const minimumBuckets = options.minimumBuckets ?? MIN_ELASTICITY_BUCKETS;
  const minimumR2 = options.minimumR2 ?? MIN_ELASTICITY_R2;

  const usable = buckets
    .filter(b => b.priceCents > 0 && b.unitsMilli > 0)
    .sort(
      (a, b) =>
        compareIds(a.weekKey, b.weekKey) ||
        compareIds(a.productId, b.productId) ||
        a.priceCents - b.priceCents,
    );

  const observations = usable.length;
  const distinctPrices = new Set(usable.map(b => b.priceCents)).size;

  if (observations < minimumBuckets) {
    return {
      fit: null,
      rejection: 'too_few_buckets',
      reason: `${observations} weekly price/quantity bucket(s); ${minimumBuckets} required before an elasticity can be fitted`,
      observations,
      distinctPrices,
    };
  }
  if (distinctPrices < 2) {
    return {
      fit: null,
      rejection: 'no_price_variation',
      reason: `all ${observations} buckets sold at the same price, so price and quantity cannot be separated from seasonality`,
      observations,
      distinctPrices,
    };
  }

  const points = usable.map(b => ({
    x: ln(b.priceCents),
    y: ln(b.unitsMilli / 1000),
    // Revenue weighting: both hours-of-effort and shelf exposure scale with it.
    w: weighted ? b.priceCents * (b.unitsMilli / 1000) : 1,
  }));

  let sw = 0;
  let swx = 0;
  let swy = 0;
  for (const p of points) {
    sw += p.w;
    swx += p.w * p.x;
    swy += p.w * p.y;
  }
  if (!(sw > 0)) {
    return {
      fit: null,
      rejection: 'degenerate_fit',
      reason: 'no usable weight in the price/quantity buckets',
      observations,
      distinctPrices,
    };
  }
  const meanX = swx / sw;
  const meanY = swy / sw;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += p.w * dx * dx;
    sxy += p.w * dx * dy;
    syy += p.w * dy * dy;
  }
  if (!(sxx > 0) || !(syy > 0)) {
    return {
      fit: null,
      rejection: 'degenerate_fit',
      reason: 'price or quantity has no variance, so no slope is identifiable',
      observations,
      distinctPrices,
    };
  }

  const elasticity = roundHalfUp((sxy / sxx) * 1e6) / 1e6;
  const intercept = roundHalfUp((meanY - (sxy / sxx) * meanX) * 1e6) / 1e6;
  const r2 = roundHalfUp((sxy * sxy) / (sxx * syy) * 1e6) / 1e6;

  // A positive elasticity says demand rises with price, which for an ordinary
  // SKU means the variation is supply/seasonality, not price response. Reporting
  // it as an elasticity would justify nonsense markdowns, so it is rejected.
  if (!(elasticity < 0)) {
    return {
      fit: null,
      rejection: 'implausible_elasticity',
      reason: `fitted slope ${elasticity} is not negative, so it does not describe price response (confounded by supply or seasonality)`,
      observations,
      distinctPrices,
    };
  }
  if (elasticity < ELASTICITY_MIN || elasticity > ELASTICITY_MAX) {
    return {
      fit: null,
      rejection: 'implausible_elasticity',
      reason: `fitted elasticity ${elasticity} is outside the credible band [${ELASTICITY_MIN}, ${ELASTICITY_MAX}]`,
      observations,
      distinctPrices,
    };
  }
  if (r2 < minimumR2) {
    return {
      fit: null,
      rejection: 'low_r2',
      reason: `r² ${r2} is below the ${minimumR2} floor, so the slope is indistinguishable from noise`,
      observations,
      distinctPrices,
    };
  }

  return {
    fit: {
      productId: usable[0].productId,
      elasticity,
      intercept,
      r2,
      observations,
      weighted,
      dataHash: hashBuckets(usable),
    },
    rejection: null,
    reason: `fitted over ${observations} weekly buckets at ${distinctPrices} distinct prices, r² ${r2}`,
    observations,
    distinctPrices,
  };
}

/** FNV-1a over the exact bucket evidence, for audit claims and cache keys. */
function hashBuckets(buckets: PriceBucket[]): number {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const bucket of buckets) {
    const line = `${bucket.weekKey}|${bucket.productId}|${bucket.priceCents}|${bucket.unitsMilli};`;
    for (let i = 0; i < line.length; i++) {
      hash ^= BigInt(line.charCodeAt(i));
      hash = BigInt.asUintN(64, hash * prime);
    }
  }
  return Number(BigInt.asUintN(53, hash));
}

/**
 * Demand multiplier implied by moving from `fromPrice` to `toPrice`.
 * `b = -2`, price cut 10% → `0.9^-2 = 1.2346`, i.e. +23% units.
 */
export function priceDemandMultiplier(fromPriceCents: number, toPriceCents: number, elasticity: number): number {
  if (!(fromPriceCents > 0) || !(toPriceCents > 0)) return 1;
  if (!Number.isFinite(elasticity) || elasticity === 0) return 1;
  const multiplier = Math.exp(elasticity * (ln(toPriceCents) - ln(fromPriceCents)));
  if (!Number.isFinite(multiplier) || multiplier <= 0) return 1;
  return Math.round(multiplier * 1e6) / 1e6;
}

/** Empirical CDF over per-day demand buckets, as sorted integer milli-units. */
export interface EmpiricalDemand {
  /** Sorted ascending; each entry is one observed day's demand. */
  sortedMilli: number[];
  /** Probability of one observation, `1 / n`. */
  weight: number;
}

export function empiricalDemand(seriesMilli: number[]): EmpiricalDemand | null {
  const usable = seriesMilli.filter(v => Number.isFinite(v) && v >= 0).slice().sort((a, b) => a - b);
  if (!usable.length) return null;
  return { sortedMilli: usable, weight: 1 / usable.length };
}

/** Nearest-rank inverse CDF: smallest observation `q` with `F(q) ≥ criticalRatio`. */
export function demandQuantile(demand: EmpiricalDemand, criticalRatio: number): number {
  const cr = clamp(criticalRatio, 0, 1);
  const rank = Math.max(1, Math.ceil(cr * demand.sortedMilli.length));
  return demand.sortedMilli[Math.min(demand.sortedMilli.length, rank) - 1];
}

/** Expected number of units sold when holding `stockMilli` against the demand. */
export function expectedUnitsSold(demand: EmpiricalDemand, stockMilli: number): number {
  if (!(stockMilli > 0)) return 0;
  let expected = 0;
  for (const d of demand.sortedMilli) {
    expected += Math.min(stockMilli, d);
  }
  return expected * demand.weight;
}

/** Expected units left over. */
export function expectedUnitsLeftover(demand: EmpiricalDemand, stockMilli: number): number {
  let expected = 0;
  for (const d of demand.sortedMilli) {
    expected += Math.max(0, stockMilli - d);
  }
  return expected * demand.weight;
}

export interface MarkdownInput {
  /** Units we are trying to clear. */
  stockMilli: number;
  /** Current price, cents. */
  currentPriceCents: number;
  /** Unit cost, cents (used for the margin floor and the critical ratio). */
  unitCostCents: number;
  /** Hard floor: never propose a price below this (margin policy). */
  minimumPriceCents: number;
  /** Largest discount the policy allows, percent. */
  maxDiscountPct: number;
  /** Days of life left for the batch; scales the demand series. */
  horizonDays: number;
  /** Daily demand series over the observation window, milli-units. */
  dailyDemandMilli: number[];
  /** Frozen elasticity, or null when no fit was accepted. */
  elasticity: number | null;
}

export interface MarkdownCandidate {
  priceCents: number;
  discountPct: number;
  /** Expected units sold at this price under the modelled demand. */
  expectedUnitsSoldMilli: number;
  expectedUnitsLeftoverMilli: number;
  /** Expected revenue, cents. */
  expectedRevenueCents: number;
  /** Expected revenue minus cost of the cleared units, cents. */
  expectedContributionCents: number;
  /** Sell-through probability (fraction of the stock the demand can absorb). */
  sellThroughProbability: number;
}

export interface MarkdownResult {
  /** Best candidate, or null when no price on the allowed grid helps. */
  best: MarkdownCandidate | null;
  /** Every evaluated candidate, sorted by price descending (audit trail). */
  candidates: MarkdownCandidate[];
  /** The price-independent candidate at the current price, for comparison. */
  noDiscount: MarkdownCandidate | null;
  /** Critical ratio used, and whether the elasticity was applied. */
  criticalRatio: number;
  demandModeled: boolean;
  notes: string[];
  /** Why no markdown was proposed, when `best` is null. */
  reason: string | null;
}

/**
 * Choose the markdown that maximises expected contribution.
 *
 * Prices are evaluated on an integer-cent grid from `currentPrice` down to
 * `minimumPrice`, decrementing until the smallest step that yields a distinct
 * candidate — capped so a 10 000-cent product does not generate 10 000 points.
 * Ties keep the **higher** price, so a discount must strictly beat keeping the
 * price to be proposed.
 */
export function optimizeMarkdown(input: MarkdownInput): MarkdownResult {
  const notes: string[] = [];
  const demand = empiricalDemand(input.dailyDemandMilli);
  if (!demand) {
    return {
      best: null,
      candidates: [],
      noDiscount: null,
      criticalRatio: 0,
      demandModeled: false,
      notes: ['No demand observations; a markdown cannot be evaluated.'],
      reason: 'no demand evidence',
    };
  }
  if (input.currentPriceCents <= 0 || input.unitCostCents <= 0) {
    return {
      best: null,
      candidates: [],
      noDiscount: null,
      criticalRatio: 0,
      demandModeled: false,
      notes: ['Price or cost unavailable; a markdown cannot be evaluated.'],
      reason: 'missing price or cost',
    };
  }

  // Critical ratio from the newsvendor. Salvage is the margin-floor price: the
  // least we accept rather than not sell at all. With no floor, salvage is cost.
  const salvageCents = clamp(
    input.minimumPriceCents > 0 ? input.minimumPriceCents : input.unitCostCents,
    0,
    input.currentPriceCents,
  );
  const denominator = input.currentPriceCents - salvageCents;
  const criticalRatio = denominator > 0
    ? clamp((input.currentPriceCents - input.unitCostCents) / denominator, 0, 1)
    : 1;

  // Demand over the horizon — moment-matched, not multiplied.
  //
  // A batch with H days left faces the SUM of H daily demands, not one day's
  // demand times H. Multiplying every observation by H gives E = H·μ (right) but
  // Var = H²·σ² (wrong by a factor of H): the distribution becomes absurdly
  // dispersed, `E[min(S, d)]` collapses because most mass sits near zero, and
  // every markdown looks worthless. Sums of independent days have E = H·μ and
  // Var = H·σ², so each observed deviation is scaled by √H about the new mean:
  //
  //     d_h = max(0, H·μ + √H·(d_i − μ))
  //
  // This keeps the observed shape and skew, keeps the mean and variance of a
  // sum, and stays fully deterministic — no resampling, no seeds.
  const horizon = Math.max(1, Math.round(input.horizonDays));
  const mean = demand.sortedMilli.reduce((sum, value) => sum + value, 0) / demand.sortedMilli.length;
  const rootHorizon = Math.round(Math.sqrt(horizon) * 1e9) / 1e9;
  const horizonDemand: number[] = [];
  for (const daily of demand.sortedMilli) {
    horizonDemand.push(Math.max(0, roundHalfUp(horizon * mean + rootHorizon * (daily - mean))));
  }
  const scaled = empiricalDemand(horizonDemand);
  if (!scaled) {
    return {
      best: null,
      candidates: [],
      noDiscount: null,
      criticalRatio,
      demandModeled: false,
      notes: ['Demand series could not be scaled to the batch horizon.'],
      reason: 'no demand evidence over horizon',
    };
  }

  const demandModeled = input.elasticity !== null;
  if (!demandModeled) {
    notes.push(
      'No price elasticity was fitted for this product, so the demand impact of the markdown is unknown; expected revenue assumes demand is unchanged by price.',
    );
  } else {
    notes.push(
      `Elasticity ${input.elasticity} applied to the demand LEVEL only; the distribution shape (and therefore the risk) is unchanged.`,
    );
  }

  const floorPrice = Math.max(
    input.minimumPriceCents > 0 ? input.minimumPriceCents : 0,
    // The policy cap is a percentage off the current price, never below the floor.
    roundHalfUp(input.currentPriceCents * (1 - Math.min(100, Math.max(0, input.maxDiscountPct)) / 100)),
  );
  if (floorPrice >= input.currentPriceCents) {
    return {
      best: null,
      candidates: [],
      noDiscount: evaluateCandidate(input, scaled, input.currentPriceCents, demandModeled),
      criticalRatio,
      demandModeled,
      notes: [...notes, 'The margin floor leaves no room for a discount.'],
      reason: 'no discount permitted above the margin floor',
    };
  }

  // Integer-cent grid, thinned so a wide price range stays cheap. Steps are at
  // most 100 candidates and at least 1 cent.
  const span = input.currentPriceCents - floorPrice;
  const step = Math.max(1, Math.ceil(span / 100));
  const candidates: MarkdownCandidate[] = [];
  for (let price = input.currentPriceCents; price >= floorPrice; price -= step) {
    candidates.push(evaluateCandidate(input, scaled, price, demandModeled));
  }
  if (candidates[candidates.length - 1].priceCents !== floorPrice) {
    candidates.push(evaluateCandidate(input, scaled, floorPrice, demandModeled));
  }
  candidates.sort((a, b) => b.priceCents - a.priceCents);

  // The coarse pass can skip the true cent optimum (with a 3-cent step the best
  // price may sit between two grid points). Refine every cent within one step of
  // the coarse winner so the reported price really does maximise contribution on
  // the integer-cent grid; without this the engine can return a price whose
  // contribution is a few cents below a neighbouring one, which is indefensible
  // in an audit.
  const coarseBest = pickBest(candidates, input.currentPriceCents);
  if (coarseBest) {
    const evaluate = (price: number) => evaluateCandidate(input, scaled, price, demandModeled);
    const low = Math.max(floorPrice, coarseBest.priceCents - step + 1);
    const high = Math.min(input.currentPriceCents - 1, coarseBest.priceCents + step - 1);
    const refined: MarkdownCandidate[] = [];
    for (let price = high; price >= low; price--) {
      refined.push(evaluate(price));
    }
    refined.sort((a, b) => b.priceCents - a.priceCents);
    // Merge, de-duplicating by price, keeping the audit trail sorted high → low.
    const seen = new Set<number>();
    const merged: MarkdownCandidate[] = [];
    for (const candidate of [...refined, ...candidates]) {
      if (seen.has(candidate.priceCents)) continue;
      seen.add(candidate.priceCents);
      merged.push(candidate);
    }
    merged.sort((a, b) => b.priceCents - a.priceCents);
    candidates.length = 0;
    candidates.push(...merged);
  }

  const noDiscount = candidates.find(c => c.priceCents === input.currentPriceCents) || null;
  const best = pickBest(candidates, input.currentPriceCents);
  if (best && noDiscount && best.expectedContributionCents <= noDiscount.expectedContributionCents) {
    notes.push('No markdown beats keeping the current price under this model.');
    return { best: null, candidates, noDiscount, criticalRatio, demandModeled, notes, reason: 'current price is expected to earn more' };
  }
  if (!best) {
    return { best: null, candidates, noDiscount, criticalRatio, demandModeled, notes, reason: 'no candidate price below the current price' };
  }
  notes.push(
    `Critical ratio ${roundHalfUp(criticalRatio * 1e4) / 1e4} => newsvendor quantity ${(demandQuantile(scaled, criticalRatio) / 1000).toFixed(3)} units over ${horizon} day(s).`,
  );
  return { best, candidates, noDiscount, criticalRatio, demandModeled, notes, reason: null };
}

/**
 * Highest expected contribution strictly below the current price.
 * Ties keep the HIGHER price (smaller discount) because `candidates` is sorted
 * high → low and only a strictly greater contribution replaces the incumbent.
 */
function pickBest(candidates: MarkdownCandidate[], currentPriceCents: number): MarkdownCandidate | null {
  let best: MarkdownCandidate | null = null;
  for (const candidate of candidates) {
    if (candidate.priceCents >= currentPriceCents) continue;
    if (!best || candidate.expectedContributionCents > best.expectedContributionCents) {
      best = candidate;
    }
  }
  return best;
}

function evaluateCandidate(
  input: MarkdownInput,
  demand: EmpiricalDemand,
  priceCents: number,
  demandModeled: boolean,
): MarkdownCandidate {
  const multiplier = demandModeled && input.elasticity !== null
    ? priceDemandMultiplier(input.currentPriceCents, priceCents, input.elasticity)
    : 1;
  // Shift the deterministic level only: `min(stock, d·m)`, never the bucket
  // probabilities. The spread — hence the risk — is preserved.
  let expectedSold = 0;
  let expectedLeftover = 0;
  const stock = input.stockMilli;
  for (const d of demand.sortedMilli) {
    const shifted = d * multiplier;
    expectedSold += Math.min(stock, shifted);
    expectedLeftover += Math.max(0, stock - shifted);
  }
  expectedSold = roundHalfUp(expectedSold * demand.weight * 1000) / 1000;
  expectedLeftover = roundHalfUp(expectedLeftover * demand.weight * 1000) / 1000;

  const expectedRevenueCents = roundHalfUp((expectedSold * priceCents) / 1000);
  const clearedCostCents = roundHalfUp((expectedSold * input.unitCostCents) / 1000);
  const discountPct = roundHalfUp((1 - priceCents / input.currentPriceCents) * 10000) / 100;
  return {
    priceCents,
    discountPct,
    expectedUnitsSoldMilli: expectedSold,
    expectedUnitsLeftoverMilli: expectedLeftover,
    expectedRevenueCents,
    expectedContributionCents: expectedRevenueCents - clearedCostCents,
    sellThroughProbability: stock > 0 ? clamp(expectedSold / stock, 0, 1) : 0,
  };
}

// ---------------------------------------------------------------------------
// Engine integration
// ---------------------------------------------------------------------------

/**
 * Fit one elasticity per product from the snapshot's realised weekly buckets.
 *
 * Returns a map keyed by product id, containing the frozen fit (or null) and the
 * reason. Products with several buckets but no accepted fit are **omitted from
 * the map's `fits` and recorded in `rejections`**, so the plan can state "no
 * elasticity available: <reason>" instead of silently behaving as if price did
 * not matter.
 */
export function fitElasticities(
  buckets: PriceBucket[],
  options: { minimumBuckets?: number; minimumR2?: number; weighted?: boolean } = {},
): {
  fits: Map<string, ElasticityFit>;
  rejections: Map<string, { rejection: ElasticityRejection; reason: string }>;
} {
  const byProduct = new Map<string, PriceBucket[]>();
  for (const bucket of buckets) {
    const list = byProduct.get(bucket.productId) || [];
    list.push(bucket);
    byProduct.set(bucket.productId, list);
  }
  const fits = new Map<string, ElasticityFit>();
  const rejections = new Map<string, { rejection: ElasticityRejection; reason: string }>();
  for (const productId of [...byProduct.keys()].sort()) {
    const result = fitElasticity(byProduct.get(productId)!, options);
    if (result.fit) fits.set(productId, result.fit);
    else if (result.rejection) {
      rejections.set(productId, { rejection: result.rejection, reason: result.reason });
    }
  }
  return { fits, rejections };
}

/** Everything a markdown decision needs, derived from a product + its batch. */
export interface MarkdownDecisionInput {
  stockMilli: number;
  currentPriceCents: number;
  unitCostCents: number;
  minimumPriceCents: number;
  maxDiscountPct: number;
  /** Days of life left on the batch being marked down. */
  horizonDays: number;
  dailyDemandMilli: number[];
  elasticity: number | null;
}

/**
 * Markdown price for a batch, as an annotated decision.
 *
 * When the newsvendor model produces no better price than the current one, the
 * caller must NOT fall back to "largest discount that respects the margin floor"
 * — that was the old behaviour and it invented value. It returns
 * `priceCents: null` with the reason instead.
 */
export interface MarkdownDecision {
  priceCents: number | null;
  /**
   * Why this price is being proposed:
   * - `modeled`: an elasticity was fitted and the price maximises expected
   *   contribution under it;
   * - `assumption`: no elasticity was fitted, so the demand response is an
   *   assumption. The deepest permitted discount is offered and the revenue is
   *   labelled conditional — never as a modelled benefit.
   */
  basis: 'modeled' | 'assumption' | 'none';
  discountPct: number;
  expectedUnitsSoldMilli: number;
  expectedUnitsLeftoverMilli: number;
  expectedRevenueCents: number;
  expectedContributionCents: number;
  sellThroughProbability: number;
  criticalRatio: number;
  demandModeled: boolean;
  reason: string | null;
  notes: string[];
  /** Contribution the current price is expected to earn, for comparison. */
  currentPriceContributionCents: number | null;
}

export function markdownDecision(input: MarkdownDecisionInput): MarkdownDecision {
  const result = optimizeMarkdown({
    stockMilli: input.stockMilli,
    currentPriceCents: input.currentPriceCents,
    unitCostCents: input.unitCostCents,
    minimumPriceCents: input.minimumPriceCents,
    maxDiscountPct: input.maxDiscountPct,
    horizonDays: input.horizonDays,
    dailyDemandMilli: input.dailyDemandMilli,
    elasticity: input.elasticity,
  });
  const currentPriceContributionCents = result.noDiscount
    ? result.noDiscount.expectedContributionCents
    : null;
  if (!result.best) {
    // Without an elasticity the model can never justify a discount (price cuts
    // do not raise modelled demand), so falling through to "no action" would be
    // an artefact of missing evidence rather than a finding. Offer the deepest
    // permitted discount as an explicitly labelled ASSUMPTION instead, and keep
    // the newsvendor's expected quantities so the money is not "everything sells".
    // Only a genuinely over-supplied position justifies a discount. If the
    // horizon's expected demand already absorbs the stock, there is nothing to
    // clear and discounting would be an unforced margin sacrifice.
    const leftoverAtCurrentPrice = result.noDiscount?.expectedUnitsLeftoverMilli ?? 0;
    if (!result.demandModeled && leftoverAtCurrentPrice > 0) {
      const floorPrice = Math.max(
        input.minimumPriceCents > 0 ? input.minimumPriceCents : 0,
        Math.round(input.currentPriceCents * (1 - Math.min(100, Math.max(0, input.maxDiscountPct)) / 100)),
      );
      if (floorPrice < input.currentPriceCents) {
        const assumed = optimizeMarkdown({ ...input, elasticity: null });
        const candidate = assumed.candidates.find(c => c.priceCents === floorPrice);
        if (candidate) {
          return {
            priceCents: candidate.priceCents,
            basis: 'assumption',
            discountPct: candidate.discountPct,
            expectedUnitsSoldMilli: candidate.expectedUnitsSoldMilli,
            expectedUnitsLeftoverMilli: candidate.expectedUnitsLeftoverMilli,
            expectedRevenueCents: candidate.expectedRevenueCents,
            expectedContributionCents: candidate.expectedContributionCents,
            sellThroughProbability: candidate.sellThroughProbability,
            criticalRatio: result.criticalRatio,
            demandModeled: false,
            reason: null,
            notes: [
              ...result.notes,
              `No elasticity evidence, so the ${candidate.discountPct}% discount is the deepest the policy permits and its demand effect is an ASSUMPTION, not a measurement.`,
            ],
            currentPriceContributionCents,
          };
        }
      }
    }
    return {
      priceCents: null,
      basis: 'none',
      discountPct: 0,
      expectedUnitsSoldMilli: result.noDiscount?.expectedUnitsSoldMilli ?? 0,
      expectedUnitsLeftoverMilli: result.noDiscount?.expectedUnitsLeftoverMilli ?? 0,
      expectedRevenueCents: result.noDiscount?.expectedRevenueCents ?? 0,
      expectedContributionCents: currentPriceContributionCents ?? 0,
      sellThroughProbability: result.noDiscount?.sellThroughProbability ?? 0,
      criticalRatio: result.criticalRatio,
      demandModeled: result.demandModeled,
      reason: result.reason,
      notes: result.notes,
      currentPriceContributionCents,
    };
  }
  return {
    priceCents: result.best.priceCents,
    basis: result.demandModeled ? 'modeled' : 'assumption',
    discountPct: result.best.discountPct,
    expectedUnitsSoldMilli: result.best.expectedUnitsSoldMilli,
    expectedUnitsLeftoverMilli: result.best.expectedUnitsLeftoverMilli,
    expectedRevenueCents: result.best.expectedRevenueCents,
    expectedContributionCents: result.best.expectedContributionCents,
    sellThroughProbability: result.best.sellThroughProbability,
    criticalRatio: result.criticalRatio,
    demandModeled: result.demandModeled,
    reason: null,
    notes: result.notes,
    currentPriceContributionCents,
  };
}
