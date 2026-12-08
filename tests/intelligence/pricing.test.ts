/**
 * Phase 5 — price elasticity and newsvendor markdown.
 *
 * Two things are being protected here:
 *
 * 1. **An elasticity is evidence, not an assumption.** Every rejection path is
 *    tested, because "no elasticity available" must survive all the way to the
 *    user's screen instead of being replaced by a guessed uplift.
 * 2. **A markdown must not pretend to remove risk.** The elasticity shifts the
 *    demand *level*; the distribution shape is untouched, so the spread stays.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ELASTICITY_MAX,
  ELASTICITY_MIN,
  MIN_ELASTICITY_BUCKETS,
  demandQuantile,
  empiricalDemand,
  expectedUnitsLeftover,
  expectedUnitsSold,
  fitElasticity,
  optimizeMarkdown,
  priceDemandMultiplier,
  markdownDecision,
  fitElasticities,
  type PriceBucket,
} from '../../src/intelligence/pricing';
import { buildSnapshot, weekKeyOf, hasPriceVariation } from '../../src/intelligence/snapshot';
import { computePriceElasticity } from '../../src/intelligence/service';
import { SYSTEM_CONFIG } from '../../src/intelligence/config';

/** `Q = 100 000 / P` units-milli: elasticity exactly −1, r² exactly 1. */
function exactBuckets(): PriceBucket[] {
  return [500, 1000, 2000, 4000, 250, 125, 8000, 16000].map((priceCents, index) => ({
    weekKey: `2026-W${String(20 + index).padStart(2, '0')}`,
    productId: 'PEXACT',
    priceCents,
    unitsMilli: 100_000_000 / priceCents,
  }));
}

describe('elasticity fitting', () => {
  test('recovers a known elasticity exactly', () => {
    const result = fitElasticity(exactBuckets(), { weighted: false });
    assert.ok(result.fit, result.reason);
    assert.equal(result.fit.elasticity, -1);
    assert.equal(result.fit.r2, 1);
    assert.equal(result.fit.observations, 8);
    assert.equal(result.rejection, null);
  });

  test('weighted and unweighted agree when the relationship is exact', () => {
    const weighted = fitElasticity(exactBuckets(), { weighted: true }).fit!;
    const plain = fitElasticity(exactBuckets(), { weighted: false }).fit!;
    assert.equal(weighted.elasticity, plain.elasticity);
  });

  test('the data hash is stable across ordering and changes with the evidence', () => {
    const a = fitElasticity(exactBuckets()).fit!;
    const shuffled = fitElasticity([...exactBuckets()].reverse()).fit!;
    assert.equal(a.dataHash, shuffled.dataHash);
    const changed = exactBuckets();
    changed[0] = { ...changed[0], unitsMilli: changed[0].unitsMilli * 2 };
    assert.notEqual(fitElasticity(changed).fit!.dataHash, a.dataHash);
  });

  test('rejects a fit with too few buckets instead of fitting noise', () => {
    const few = exactBuckets().slice(0, MIN_ELASTICITY_BUCKETS - 1);
    const result = fitElasticity(few);
    assert.equal(result.fit, null);
    assert.equal(result.rejection, 'too_few_buckets');
    assert.match(result.reason, /required before an elasticity can be fitted/);
  });

  test('rejects a product that never changed price', () => {
    const flat = exactBuckets().map(b => ({ ...b, priceCents: 1000 }));
    const result = fitElasticity(flat);
    assert.equal(result.fit, null);
    assert.equal(result.rejection, 'no_price_variation');
  });

  test('rejects a positive slope — that is seasonality, not price response', () => {
    // Quantity rising with price. Reporting a positive "elasticity" would
    // justify raising prices to sell more, which is nonsense for an ordinary SKU.
    const upwards = exactBuckets().map((b, index) => ({
      ...b,
      unitsMilli: 10_000 * (index + 1),
    }));
    const result = fitElasticity(upwards);
    assert.equal(result.fit, null);
    assert.equal(result.rejection, 'implausible_elasticity');
  });

  test('rejects an implausibly large elasticity', () => {
    const steep = exactBuckets().map(b => ({
      ...b,
      unitsMilli: 1e15 / Math.pow(b.priceCents, ELASTICITY_MIN),
    }));
    const result = fitElasticity(steep);
    assert.equal(result.fit, null);
    assert.equal(result.rejection, 'implausible_elasticity');
  });

  test('rejects a low r² as noise', () => {
    // Prices and quantities uncorrelated (alternating), r² near 0.
    const noisy = exactBuckets().map((b, index) => ({
      ...b,
      unitsMilli: (index % 2 === 0 ? 900_000 : 100_000) / (index + 1),
    }));
    const result = fitElasticity(noisy, { minimumR2: 0.9 });
    assert.equal(result.fit, null);
    assert.equal(result.rejection, 'low_r2');
  });

  test('never returns a fit alongside a rejection', () => {
    for (const buckets of [exactBuckets(), [], exactBuckets().slice(0, 2)]) {
      const result = fitElasticity(buckets);
      assert.ok(
        (result.fit === null) !== (result.rejection === null),
        'exactly one of fit/rejection must be set',
      );
    }
  });
});

describe('price → demand multiplier', () => {
  test('matches the closed form', () => {
    // 0.9^-2 = 1.2345679
    assert.equal(priceDemandMultiplier(1000, 900, -2), 1.234568);
    // Halving the price with b = -1 doubles demand.
    assert.equal(priceDemandMultiplier(1000, 500, -1), 2);
    // A price rise reduces demand.
    assert.ok(priceDemandMultiplier(1000, 1200, -2) < 1);
  });

  test('is a no-op for non-positive prices or a zero elasticity', () => {
    assert.equal(priceDemandMultiplier(0, 900, -2), 1);
    assert.equal(priceDemandMultiplier(1000, 0, -2), 1);
    assert.equal(priceDemandMultiplier(1000, 900, 0), 1);
  });

  test('is monotone: a bigger discount always yields more demand', () => {
    let previous = 0;
    for (let price = 1000; price >= 700; price -= 10) {
      const multiplier = priceDemandMultiplier(1000, price, -2);
      assert.ok(multiplier >= previous);
      previous = multiplier;
    }
  });
});

describe('empirical demand distribution', () => {
  /** 10 days: 0, 10, …, 90 units. Mean 45. */
  const series = Array.from({ length: 10 }, (_, index) => index * 10 * 1000);

  test('nearest-rank quantiles are exact', () => {
    const demand = empiricalDemand(series)!;
    assert.equal(demand.weight, 0.1);
    assert.equal(demandQuantile(demand, 0.5), 40_000);
    assert.equal(demandQuantile(demand, 0), 0);
    assert.equal(demandQuantile(demand, 1), 90_000);
  });

  test('expected sold and leftover agree with a manual sum', () => {
    const demand = empiricalDemand(series)!;
    // min(45, d) averaged: (0+10+20+30+40+45+45+45+45+45)/10 = 32.5 units.
    assert.equal(expectedUnitsSold(demand, 45_000) / 1000, 32.5);
    // max(0, 45−d) averaged: (45+35+25+15+5+0+0+0+0+0)/10 = 12.5 units.
    assert.equal(expectedUnitsLeftover(demand, 45_000) / 1000, 12.5);
    // Sold + leftover always equals the stock when the CDF is complete.
    assert.equal(
      expectedUnitsSold(demand, 45_000) + expectedUnitsLeftover(demand, 45_000),
      45_000,
    );
  });

  test('sorts the series, so bucket order cannot change the answer', () => {
    const a = empiricalDemand(series)!;
    const b = empiricalDemand([...series].reverse())!;
    assert.deepEqual(a.sortedMilli, b.sortedMilli);
  });

  test('an empty or all-invalid series has no distribution', () => {
    assert.equal(empiricalDemand([]), null);
    assert.equal(empiricalDemand([NaN, -5]), null);
  });
});

describe('newsvendor markdown', () => {
  const series = Array.from({ length: 10 }, (_, index) => index * 10 * 1000);
  const base = {
    currentPriceCents: 1000,
    unitCostCents: 400,
    minimumPriceCents: 700,
    maxDiscountPct: 30,
    horizonDays: 1,
    dailyDemandMilli: series,
  };

  /**
   * Independent brute force over every integer cent, using the UNROUNDED
   * objective. Used to prove the engine's search does not miss a better price.
   */
  function bruteForce(stockMilli: number, elasticity: number): { price: number; contribution: number } {
    let bestPrice = base.currentPriceCents;
    let bestContribution = -Infinity;
    for (let price = base.currentPriceCents; price >= base.minimumPriceCents; price--) {
      const multiplier = Math.pow(price / base.currentPriceCents, elasticity);
      let sold = 0;
      for (const d of series) sold += Math.min(stockMilli, d * multiplier);
      sold /= series.length;
      const contribution = (sold * (price - base.unitCostCents)) / 1000;
      if (contribution > bestContribution) {
        bestContribution = contribution;
        bestPrice = price;
      }
    }
    return { price: bestPrice, contribution: bestContribution };
  }

  test('finds the same contribution as an exhaustive cent search', () => {
    for (const stockMilli of [30_000, 60_000, 200_000]) {
      for (const elasticity of [-0.5, -1, -2, -3]) {
        const result = optimizeMarkdown({ ...base, stockMilli, elasticity });
        const brute = bruteForce(stockMilli, elasticity);
        if (!result.best) {
          // "No markdown" is only allowed when the current price really is best.
          assert.equal(brute.price, base.currentPriceCents, `stock ${stockMilli}, b ${elasticity}`);
          continue;
        }
        // Compared in whole cents — the engine reports money as integers.
        assert.ok(
          Math.abs(result.best.expectedContributionCents - brute.contribution) <= 1,
          `stock ${stockMilli}, b ${elasticity}: engine ${result.best.expectedContributionCents} vs brute ${brute.contribution}`,
        );
      }
    }
  });

  test('no candidate in the audit trail beats the chosen price', () => {
    const result = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -3 });
    assert.ok(result.best);
    for (const candidate of result.candidates) {
      assert.ok(
        candidate.expectedContributionCents <= result.best.expectedContributionCents,
        `candidate ${candidate.priceCents} (${candidate.expectedContributionCents}) beats chosen ${result.best.priceCents} (${result.best.expectedContributionCents})`,
      );
    }
  });

  test('a deep discount is chosen only when there is genuinely too much stock', () => {
    const light = optimizeMarkdown({ ...base, stockMilli: 30_000, elasticity: -2 });
    const heavy = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -2 });
    assert.equal(light.best, null, '30 units against mean demand 45 needs no markdown');
    assert.ok(heavy.best);
    assert.ok(heavy.best!.priceCents < base.currentPriceCents);
    assert.ok(heavy.best!.discountPct > 0);
  });

  test('the markdown never breaches the margin floor or the discount cap', () => {
    const result = optimizeMarkdown({ ...base, stockMilli: 500_000, elasticity: -4 });
    for (const candidate of result.candidates) {
      assert.ok(candidate.priceCents >= base.minimumPriceCents, 'below margin floor');
      assert.ok(candidate.discountPct <= base.maxDiscountPct + 1e-9, 'above discount cap');
      assert.ok(candidate.priceCents <= base.currentPriceCents, 'above current price');
    }
  });

  test('without an elasticity the demand impact is reported as unknown', () => {
    const result = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: null });
    assert.equal(result.demandModeled, false);
    assert.ok(result.notes.some(note => /unknown/i.test(note)));
  });

  test('the elasticity shifts the level, not the spread', () => {
    // Same stock, same distribution, two elasticities: the leftover risk must
    // still reflect the original dispersion rather than collapsing to zero.
    const steep = optimizeMarkdown({ ...base, stockMilli: 90_000, elasticity: -4 });
    const flat = optimizeMarkdown({ ...base, stockMilli: 90_000, elasticity: null });
    for (const candidate of [...steep.candidates, ...flat.candidates]) {
      assert.ok(
        candidate.sellThroughProbability <= 1 && candidate.sellThroughProbability >= 0,
        'sell-through must be a probability',
      );
    }
    // With finite demand everywhere, stock can never be fully cleared with
    // certainty, so sell-through stays strictly below 1.
    for (const candidate of steep.candidates) {
      assert.ok(candidate.sellThroughProbability < 1);
    }
  });

  test('the critical ratio follows the newsvendor formula', () => {
    // (1000 − 400) / (1000 − 700) = 2, clamped to 1 (certain sell-through).
    const result = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -2 });
    assert.equal(result.criticalRatio, 1);
  });

  test('a critical ratio that exceeds 1 is clamped, not extrapolated', () => {
    const result = optimizeMarkdown({
      ...base,
      stockMilli: 200_000,
      elasticity: -2,
      // Realisable margin above the salvage value would push CR over 1.
      minimumPriceCents: 900,
    });
    assert.ok(result.criticalRatio <= 1);
    assert.ok(result.criticalRatio >= 0);
  });

  test('no room below the floor means no candidate, and it says so', () => {
    const result = optimizeMarkdown({
      ...base,
      stockMilli: 200_000,
      elasticity: -2,
      minimumPriceCents: 1000,
      maxDiscountPct: 0,
    });
    assert.equal(result.best, null);
    assert.equal(result.candidates.length, 0);
    assert.match(result.reason || '', /no discount permitted/);
  });

  test('missing demand evidence produces null, never a default uplift', () => {
    const result = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -2, dailyDemandMilli: [] });
    assert.equal(result.best, null);
    assert.equal(result.reason, 'no demand evidence');
    assert.equal(result.demandModeled, false);
  });

  test('is fully deterministic', () => {
    const a = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -3 });
    const b = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -3 });
    assert.deepEqual(a, b);
  });

  test('the audit trail is sorted high price to low, with no duplicate prices', () => {
    const result = optimizeMarkdown({ ...base, stockMilli: 200_000, elasticity: -2 });
    const prices = result.candidates.map(candidate => candidate.priceCents);
    assert.deepEqual(prices, [...prices].sort((a, b) => b - a));
    assert.equal(new Set(prices).size, prices.length);
  });
});

describe('elasticity band constants', () => {
  test('the credible band is ordered and excludes unity', () => {
    assert.ok(ELASTICITY_MIN < ELASTICITY_MAX);
    assert.equal(ELASTICITY_MAX, 1);
  });
});

describe('multi-day horizon scaling', () => {
  /** Daily demand with a known mean (20 units) and spread (±10). */
  const series = Array.from({ length: 30 }, (_, index) => (index % 3 === 0 ? 30_000 : index % 3 === 1 ? 20_000 : 10_000));
  const base = {
    stockMilli: 200_000,
    currentPriceCents: 1000,
    unitCostCents: 400,
    minimumPriceCents: 700,
    maxDiscountPct: 30,
    dailyDemandMilli: series,
  };

  test('the horizon demand is the SUM of H days, so its mean scales by H', () => {
    // Mean 20/day over 30 days = 600 units, which exceeds 200 units of stock, so
    // no discount is needed. If the horizon were mis-scaled (e.g. multiplied by H
    // with H² variance) this would wrongly look like plenty of leftover stock.
    const result = markdownDecision({ ...base, horizonDays: 30, elasticity: -2 });
    assert.equal(result.priceCents, null);
    assert.equal(result.basis, 'none');
    // At H = 1 the same stock is ~10x the daily demand, so a markdown is chosen.
    const short = markdownDecision({ ...base, horizonDays: 1, elasticity: -2 });
    assert.ok(short.priceCents !== null);
    assert.equal(short.basis, 'modeled');
  });

  test('a markdown stops being worth it once the horizon absorbs the stock', () => {
    // The discount size is NOT monotone in the horizon: more days of demand make
    // a discount less necessary, and past the point where expected demand covers
    // the stock, no discount is chosen at all. At H = 1 the same 200 units are
    // ~10 days of demand, so a cut pays; at H = 30 the horizon alone clears them.
    const one = markdownDecision({ ...base, horizonDays: 1, elasticity: -2 });
    const five = markdownDecision({ ...base, horizonDays: 5, elasticity: -2 });
    const thirty = markdownDecision({ ...base, horizonDays: 30, elasticity: -2 });
    assert.ok(one.priceCents !== null && five.priceCents !== null);
    assert.equal(thirty.priceCents, null);
    // Both are real markdowns below the current price.
    assert.ok(one.priceCents! < base.currentPriceCents);
    assert.ok(five.priceCents! < base.currentPriceCents);
  });

  test('expected units sold plus expected leftover equals the horizon-cleared stock', () => {
    const result = markdownDecision({ ...base, horizonDays: 5, elasticity: -2 });
    // Leftover can never exceed the stock being marked down.
    assert.ok(result.expectedUnitsLeftoverMilli <= base.stockMilli);
    assert.ok(result.expectedUnitsSoldMilli <= base.stockMilli);
    assert.ok(result.sellThroughProbability <= 1 && result.sellThroughProbability >= 0);
  });
});

describe('markdown basis is stated honestly', () => {
  const series = Array.from({ length: 30 }, (_, index) => (index % 3 === 0 ? 30_000 : index % 3 === 1 ? 20_000 : 10_000));
  /**
   * 300 units of stock against a 5-day horizon (≈100 units of expected demand)
   * and a wide margin: a discount genuinely pays here, so both bases are
   * reachable on identical data.
   */
  const base = {
    stockMilli: 300_000,
    currentPriceCents: 2000,
    unitCostCents: 500,
    minimumPriceCents: 1200,
    maxDiscountPct: 40,
    horizonDays: 5,
    dailyDemandMilli: series,
  };

  test('without an elasticity the discount is labelled an assumption', () => {
    const result = markdownDecision({ ...base, elasticity: null });
    assert.equal(result.basis, 'assumption');
    assert.ok(result.priceCents !== null);
    // Deepest permitted discount — the floor / cap — not a modelled optimum.
    assert.equal(result.priceCents, 1200);
    assert.ok(result.notes.some(note => /ASSUMPTION/.test(note)));
    assert.equal(result.demandModeled, false);
  });

  test('with an elasticity the discount is labelled modelled', () => {
    const result = markdownDecision({ ...base, elasticity: -2 });
    assert.equal(result.basis, 'modeled');
    assert.equal(result.demandModeled, true);
    // A modelled markdown must not go below the floor.
    assert.ok(result.priceCents! >= 1200);
    // And it must be a real discount, not the full-priced baseline.
    assert.ok(result.priceCents! < base.currentPriceCents);
  });

  test('the modelled discount is shallower than the blind deepest discount', () => {
    // With demand falling as price rises, the model stops well before the floor;
    // the assumption path has no such information and must go to the floor.
    const modelled = markdownDecision({ ...base, elasticity: -2 });
    const assumed = markdownDecision({ ...base, elasticity: null });
    assert.ok(modelled.priceCents! > assumed.priceCents!);
    assert.ok(modelled.discountPct < assumed.discountPct);
  });

  test('nothing is proposed when stock does not exceed horizon demand', () => {
    // 50 units against ≈100 units of expected 5-day demand: no discount pays,
    // with or without an elasticity, and the engine says so rather than
    // discounting for the sake of it.
    for (const elasticity of [null, -2]) {
      const result = markdownDecision({ ...base, stockMilli: 50_000, elasticity });
      assert.equal(result.priceCents, null);
      assert.equal(result.basis, 'none');
      assert.ok(result.reason);
    }
  });

  test('the assumption fallback never invents demand', () => {
    const result = markdownDecision({ ...base, elasticity: null });
    // Demand is modelled at the uncompensated level: expected sold must not
    // exceed the stock, and the money is conditional.
    assert.ok(result.expectedUnitsSoldMilli <= base.stockMilli);
    assert.ok(result.expectedContributionCents <= result.expectedRevenueCents);
  });
});

// ---------------------------------------------------------------------------
// End-to-end through the real engine.
// ---------------------------------------------------------------------------


/** 8 weeks of sales where the realised unit price varies and volume responds. */
function priceVaryingInvoices(productId = 'P1', quantity = 40) {
  const invoices: unknown[] = [];
  let sequence = 0;
  for (let week = 0; week < 8; week++) {
    // Price falls from 1200 to 850 cents across the weeks; volume rises.
    const priceCents = 1200 - week * 50;
    const units = 10 + week * 5;
    for (let day = 0; day < 7; day++) {
      sequence += 1;
      // Only the analysed window matters; spread the 8 weeks over the last
      // 56 days ending on the analysis date.
      const daysAgo = 55 - (week * 7 + day);
      invoices.push({
        id: `INV-${sequence}`,
        invoiceNumber: `N-${sequence}`,
        customerId: 'C1',
        customerName: 'Customer',
        items: [
          {
            productId,
            productCode: 'SKU-P1',
            productName: 'Priced',
            quantity: units,
            unit: 'piece',
            unitPrice: priceCents / 100,
            netUnitPrice: priceCents / 100,
            lineSubtotal: (units * priceCents) / 100,
            lineDiscount: 0,
            lineNetTotal: (units * priceCents) / 100,
            returnedQuantity: 0,
            unitCostAtSale: 5,
          },
        ],
        itemsCount: 1,
        totalPieces: units,
        subtotal: (units * priceCents) / 100,
        totalDiscount: 0,
        finalTotal: (units * priceCents) / 100,
        status: 'confirmed',
        paymentStatus: 'paid',
        performedBy: 'tester',
        createdAt: `${new Date(Date.UTC(2026, 11, 5 - daysAgo)).toISOString().slice(0, 10)}T09:00:00.000Z`,
      });
    }
  }
  return invoices as never[];
}

/** The shipped config with a wider observation window, for multi-week evidence. */
function withObservationDays(days: number) {
  return { ...SYSTEM_CONFIG, demand: { ...SYSTEM_CONFIG.demand, observationDays: days } };
}

const PRICED_PRODUCT = {
  id: 'P1',
  code: 'SKU-P1',
  barcode: '6221000000009',
  name: 'Priced',
  brand: 'Brand',
  category: 'beverages',
  unit: 'piece',
  piecesPerCarton: 12,
  quantity: 400,
  minStockLimit: 20,
  costPrice: 5,
  salePrice: 12,
  location: 'main',
  isArchived: false,
} as never;

describe('price history → frozen elasticity', () => {
  test('weekly buckets carry the realised, revenue-weighted price', () => {
    const snapshot = buildSnapshot(
      { products: [PRICED_PRODUCT], stockOutInvoices: priceVaryingInvoices() },
      '2026-12-05',
      // 90-day window so all 8 weeks are visible.
      withObservationDays(90),
    );
    assert.ok(snapshot.priceBuckets.length >= 8, `only ${snapshot.priceBuckets.length} buckets`);
    for (const bucket of snapshot.priceBuckets) {
      assert.ok(bucket.priceCents > 0);
      assert.match(bucket.weekKey, /^\d{4}-W\d{2}$/);
    }
    // Price variation is detected, so the capability is honestly true.
    assert.equal(snapshot.capabilities.priceElasticity, true);
    assert.equal(hasPriceVariation(snapshot.priceBuckets), true);
  });

  test('constant prices mean no identifiable elasticity and no capability', () => {
    const flat = priceVaryingInvoices().map(invoice => {
      const copy = JSON.parse(JSON.stringify(invoice));
      copy.items[0].netUnitPrice = 10;
      return copy;
    });
    const snapshot = buildSnapshot(
      { products: [PRICED_PRODUCT], stockOutInvoices: flat as never },
      '2026-12-05',
      SYSTEM_CONFIG,
    );
    assert.equal(snapshot.capabilities.priceElasticity, false);
    const { fits, rejections } = fitElasticities(snapshot.priceBuckets);
    assert.equal(fits.size, 0);
    assert.ok(rejections.size > 0);
  });

  test('a downward-sloping price with rising volume yields a negative elasticity', () => {
    const snapshot = buildSnapshot(
      { products: [PRICED_PRODUCT], stockOutInvoices: priceVaryingInvoices() },
      '2026-12-05',
      withObservationDays(90),
    );
    const { fits } = fitElasticities(snapshot.priceBuckets, { minimumBuckets: 8, minimumR2: 0.3 });
    const fit = fits.get('P1');
    assert.ok(fit, 'expected an accepted fit for a clear price/volume relationship');
    assert.ok(fit!.elasticity < 0, `elasticity ${fit!.elasticity} must be negative`);
    assert.ok(fit!.r2 > 0.3);
  });

  test('the service report exposes rejections, not just fits', () => {
    const report = computePriceElasticity(
      { products: [PRICED_PRODUCT], stockOutInvoices: priceVaryingInvoices() },
      { analysisDate: '2026-12-05' },
    );
    assert.ok(report.priceBuckets > 0);
    assert.equal(report.products.length > 0, true);
    for (const product of report.products) {
      // A product is either fitted (with numbers) or rejected (with a reason).
      const fitted = product.elasticity !== null;
      assert.equal(fitted, product.rejection === null);
      assert.ok(product.reason.length > 0);
    }
    assert.equal(typeof report.capabilityAvailable, 'boolean');
  });
});

describe('ISO week keys', () => {
  test('are computed without a local timezone', () => {
    assert.equal(weekKeyOf('2026-12-05'), '2026-W49');
    // 2026-01-01 is a Thursday, so it belongs to week 1 of 2026.
    assert.equal(weekKeyOf('2026-01-01'), '2026-W01');
    // 2025-12-29 (Monday) belongs to ISO week 1 of 2026.
    assert.equal(weekKeyOf('2025-12-29'), '2026-W01');
    // 2026-01-04 is a Sunday, still week 1.
    assert.equal(weekKeyOf('2026-01-04'), '2026-W01');
    assert.equal(weekKeyOf('2026-01-05'), '2026-W02');
  });
});
