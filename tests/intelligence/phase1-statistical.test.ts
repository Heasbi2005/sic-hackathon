/**
 * Phase 0 + Phase 1 upgrades — determinism fixes and the demand distribution.
 *
 * These tests cover behaviour introduced in engine-1.1.0 / math-1.1.0:
 *   - locale-free id ordering (Phase 0.1)
 *   - exact integer margin-floor arithmetic (Phase 0.4)
 *   - daily demand distribution, sigma and XYZ class (Phase 1.1)
 *   - statistical safety stock / reorder point (Phase 1.2)
 *
 * No network, database or clock: analysisDate is fixed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, StockOutInvoice } from '../../src/types/inventory';
import {
  compareIds,
  minimumPriceCents,
  normalCdf,
  normalQuantile,
  quantileNearestRank,
  sampleStdDev,
  sampleVariance,
} from '../../src/intelligence/decimal';
import { buildSnapshot } from '../../src/intelligence/snapshot';
import { computeProductMetrics, safetyStockMilli } from '../../src/intelligence/metrics';
import { SYSTEM_CONFIG, mergeConfigs, validateConfig } from '../../src/intelligence/config';
import { generatePlan } from '../../src/intelligence/plan';

const ANALYSIS_DATE = '2026-12-05';
const WINDOW_DAYS = SYSTEM_CONFIG.demand.observationDays; // 30

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000001',
    name: 'Orange Juice 1L',
    brand: 'Brand',
    category: 'beverages',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 200,
    minStockLimit: 20,
    costPrice: 6.25,
    salePrice: 8,
    location: 'main',
    status: 'available',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function sale(params: { quantity: number; date: string; id: string; productId?: string }): StockOutInvoice {
  return {
    id: params.id,
    invoiceNumber: params.id,
    customerName: 'Customer',
    date: params.date,
    items: [
      {
        id: `${params.id}-1`,
        productId: params.productId || 'P1',
        productName: 'Orange Juice 1L',
        productCode: 'SKU-1',
        unit: 'piece',
        quantityMode: 'pieces',
        cartons: 0,
        pieces: params.quantity,
        quantity: params.quantity,
        piecesPerCarton: 12,
        originalUnitPrice: 8,
        discountType: 'fixed',
        discountValue: 0,
        discountPercentage: 0,
        discountAmount: 0,
        netUnitPrice: 8,
        lineSubtotal: params.quantity * 8,
        lineDiscount: 0,
        lineNetTotal: params.quantity * 8,
        returnedQuantity: 0,
        unitCostAtSale: 6.25,
      },
    ],
    itemsCount: 1,
    totalPieces: params.quantity,
    subtotal: params.quantity * 8,
    discount: 0,
    tax: 0,
    total: params.quantity * 8,
    status: 'confirmed',
    createdAt: `${params.date}T10:00:00.000Z`,
  } as StockOutInvoice;
}

/** Build a sales history with `unitsPerDay` on each of the last `days` days. */
function steadySales(unitsPerDay: number, days: number): StockOutInvoice[] {
  const invoices: StockOutInvoice[] = [];
  for (let dayAgo = 0; dayAgo < days; dayAgo++) {
    const date = new Date(`${ANALYSIS_DATE}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - dayAgo);
    invoices.push(
      sale({
        quantity: unitsPerDay,
        date: date.toISOString().slice(0, 10),
        id: `INV-${dayAgo}`,
      }),
    );
  }
  return invoices;
}

function metricsOf(invoices: StockOutInvoice[], overrides: Partial<Product> = {}, config = SYSTEM_CONFIG) {
  const snapshot = buildSnapshot(
    { products: [product(overrides)], stockOutInvoices: invoices },
    ANALYSIS_DATE,
    config,
  );
  const item = snapshot.products[0];
  return { item, metrics: computeProductMetrics(item, config, null) };
}

// ---------------------------------------------------------------------------
// Phase 0.1 — locale-free ordering
// ---------------------------------------------------------------------------
describe('phase 0.1: deterministic string ordering', () => {
  test('compareIds orders by UTF-16 code unit, never by locale', () => {
    // The exact fixture that differs between localeCompare and code-point order.
    const ids = ['B', 'a', 'A', 'b', '_x', 'Z'];
    const sorted = [...ids].sort(compareIds);
    assert.deepEqual(sorted, ['A', 'B', 'Z', '_x', 'a', 'b']);
    // Guard against a regression back to localeCompare.
    const localeOrder = [...ids].sort((a, b) => a.localeCompare(b));
    assert.notDeepEqual(sorted, localeOrder, 'code-point order must differ from locale collation');
  });

  test('compareIds is a total order and is antisymmetric', () => {
    const ids = ['', 'a', 'ab', 'A', '0', 'ä', 'aa'];
    for (const a of ids) {
      assert.equal(compareIds(a, a), 0);
      for (const b of ids) {
        // Plain === so that 0 and -0 compare equal (assert/strict uses SameValue).
        assert.ok(Math.sign(compareIds(a, b)) === -Math.sign(compareIds(b, a)));
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Phase 0.4 — exact integer margin floor
// ---------------------------------------------------------------------------
describe('phase 0.4: integer margin floor', () => {
  test('worked example still matches the documented value', () => {
    // cost 70.00, price 100.00, margin 10% -> floor 77.78
    assert.equal(minimumPriceCents(7000, 10), 7778);
  });

  test('awkward margin percentages never round the floor down', () => {
    // (1 - 0.3333) is not representable in binary; the integer path must not
    // lose a cent and breach the floor.
    const floor = minimumPriceCents(10_000, 33.33)!;
    assert.equal(floor, 15_000); // 10000 / 0.6667 = 14999.25 -> 15000 (rounded UP)
    assert.ok(floor * (1 - 0.3333) >= 10_000 - 1e-6);
  });

  test('invalid margins are rejected rather than silently clamped', () => {
    assert.equal(minimumPriceCents(1000, 100), null);
    assert.equal(minimumPriceCents(1000, -1), null);
    assert.equal(minimumPriceCents(-5, 10), null);
  });
});

// ---------------------------------------------------------------------------
// Statistical primitives
// ---------------------------------------------------------------------------
describe('statistical primitives', () => {
  test('sample variance is Bessel-corrected', () => {
    // [2,4,4,4,5,5,7,9] -> population var 4, sample var 32/7
    assert.ok(Math.abs(sampleVariance([2, 4, 4, 4, 5, 5, 7, 9]) - 32 / 7) < 1e-12);
    assert.equal(sampleStdDev([2, 4, 4, 4, 5, 5, 7, 9]), 2.13809);
    assert.equal(sampleVariance([5]), 0, 'a single observation has no variance');
    assert.equal(sampleVariance([]), 0);
  });

  test('quantileNearestRank returns a member of the series', () => {
    const series = [0, 0, 1, 2, 3, 5, 8, 13, 21, 34];
    for (const p of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
      assert.ok(series.includes(quantileNearestRank(series, p)));
    }
    assert.equal(quantileNearestRank(series, 0.5), 3);
    assert.equal(quantileNearestRank(series, 1), 34);
    assert.equal(quantileNearestRank([], 0.5), 0);
  });

  test('normal quantile / CDF round-trip to the documented accuracy', () => {
    assert.equal(normalQuantile(0.95), 1.644854);
    assert.equal(normalQuantile(0.5), 0);
    assert.equal(normalQuantile(0.99), 2.326348);
    assert.equal(normalQuantile(0), null);
    assert.equal(normalQuantile(1), null);
    // CDF(z) must invert the quantile to ~4 decimals.
    for (const p of [0.6, 0.8, 0.9, 0.95, 0.99]) {
      const z = normalQuantile(p)!;
      assert.ok(Math.abs(normalCdf(z) - p) < 1e-4, `round-trip failed for p=${p}`);
    }
  });
});

// ---------------------------------------------------------------------------
// Phase 1.1 — demand distribution
// ---------------------------------------------------------------------------
describe('phase 1.1: daily demand distribution', () => {
  test('steady demand yields near-zero variability and an X class', () => {
    const { item } = metricsOf(steadySales(10, WINDOW_DAYS));
    assert.equal(item.demand.dailyRateMicro, 10_000_000);
    assert.equal(item.demand.stdDevDailyMilli, 0);
    assert.equal(item.demand.coefficientOfVariation, 0);
    assert.equal(item.demand.variabilityClass, 'X');
  });

  test('erratic demand is classified Z and carries a large sigma', () => {
    // All 300 units on one day of a 30-day window -> mean 10/day.
    // sigma = sqrt((290^2 + 29*10^2) / 29) = sqrt(2900 + 2900/29) ... = 54.772 units/day
    const { item } = metricsOf([sale({ quantity: 300, date: '2026-12-01', id: 'S1' })]);
    assert.equal(item.demand.dailyRateMicro, 10_000_000);
    assert.equal(item.demand.stdDevDailyMilli, 54_772);
    assert.ok((item.demand.coefficientOfVariation ?? 0) > 1);
    assert.equal(item.demand.variabilityClass, 'Z');
  });

  test('the series length always equals the observation window', () => {
    const short = metricsOf(steadySales(5, 3));
    assert.equal(short.item.demand.dailySeriesMilli.length, WINDOW_DAYS);
    // Missing days are real zeros, not missing data.
    assert.equal(short.item.demand.dailySeriesMilli[0], 0);
    assert.equal(short.item.demand.dailySeriesMilli[WINDOW_DAYS - 1], 5000);
    const total = short.item.demand.dailySeriesMilli.reduce((a, b) => a + b, 0);
    assert.equal(total, short.item.demand.netUnitsMilli);
  });

  test('zero-sales products carry no variability class', () => {
    const { item } = metricsOf([]);
    assert.equal(item.demand.dailyRateMicro, 0);
    assert.equal(item.demand.variabilityClass, null);
    assert.equal(item.demand.coefficientOfVariation, null);
  });
});

// ---------------------------------------------------------------------------
// Phase 1.2 — statistical safety stock and reorder point
// ---------------------------------------------------------------------------
describe('phase 1.2: statistical safety stock', () => {
  test('safety stock scales with sigma and sqrt(lead time)', () => {
    const config = SYSTEM_CONFIG;
    const base = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 5_000, observationDays: 30 }, config);
    assert.equal(base.method, 'statistical');
    // z(0.95)=1.644854, sigma=5 units, L=7 -> 1.644854*5*sqrt(7) = 21.759373 units
    assert.equal(base.safetyStockMilli, 21_759);

    const noisier = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 10_000, observationDays: 30 }, config);
    // Each buffer is rounded to whole units independently, so allow 1 unit.
    assert.ok(
      Math.abs(noisier.safetyStockMilli - 2 * base.safetyStockMilli) <= 1,
      'doubling sigma must double the buffer',
    );
  });

  test('unavailable variance falls back to the policy buffer and says so', () => {
    const result = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 0, observationDays: 30 }, SYSTEM_CONFIG);
    assert.equal(result.method, 'policy_fallback');
    assert.equal(result.z, null);
    // safetyDays=7 at 10 units/day = 70 units
    assert.equal(result.safetyStockMilli, 70_000);
  });

  test('policy method is still selectable for regulated/legacy behaviour', () => {
    const config = mergeConfigs({ replenishment: { safetyStockMethod: 'policy' } });
    const result = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 9_000, observationDays: 30 }, config);
    assert.equal(result.method, 'policy_fallback');
    assert.equal(result.safetyStockMilli, 70_000);
  });

  test('a higher service level produces a strictly larger buffer', () => {
    const low = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 5_000, observationDays: 30 },
      mergeConfigs({ replenishment: { cycleServiceLevel: 0.8 } }));
    const high = safetyStockMilli({ dailyRateMicro: 10_000_000, demandStdDevMilli: 5_000, observationDays: 30 },
      mergeConfigs({ replenishment: { cycleServiceLevel: 0.99 } }));
    assert.ok(high.safetyStockMilli > low.safetyStockMilli);
  });

  test('reorder point decomposes into lead-time demand plus safety stock', () => {
    const { metrics } = metricsOf(steadySales(10, WINDOW_DAYS), { quantity: 5, minStockLimit: 0, batches: [] });
    // Steady demand -> zero variance -> documented policy fallback of 7 days.
    assert.equal(metrics.safetyStockMethod, 'policy_fallback');
    assert.equal(metrics.safetyStockMilli, 70_000);
    assert.equal(metrics.reorderPointMilli, 70_000 + 70_000);
  });

  test('effective service level is reported from the realised buffer', () => {
    const config = SYSTEM_CONFIG;
    const { metrics } = metricsOf([sale({ quantity: 300, date: '2026-12-01', id: 'S1' })], { quantity: 5, minStockLimit: 0, batches: [] }, config);
    assert.equal(metrics.safetyStockMethod, 'statistical');
    assert.ok(metrics.effectiveServiceLevelPct !== null);
    // Buoyed by rounding to whole units, the realised level is at least the target.
    assert.ok(metrics.effectiveServiceLevelPct! >= config.replenishment.cycleServiceLevel * 100 - 2);
    assert.ok(metrics.effectiveServiceLevelPct! <= 100);
  });

  test('erratic demand asks for a bigger order than steady demand', () => {
    const steady = metricsOf(steadySales(20, WINDOW_DAYS), { quantity: 5, minStockLimit: 0, batches: [] }).metrics;
    const erratic = metricsOf([sale({ quantity: 600, date: '2026-12-01', id: 'S1' })], { quantity: 5, minStockLimit: 0, batches: [] }).metrics;
    assert.equal(steady.dailyRate, erratic.dailyRate, 'same mean demand');
    assert.ok(
      erratic.reorderQuantityMilli > steady.reorderQuantityMilli,
      'the erratic product must carry more buffer at the same mean',
    );
  });
});

// ---------------------------------------------------------------------------
// Config integrity + end-to-end determinism
// ---------------------------------------------------------------------------
describe('configuration and end-to-end determinism', () => {
  test('the shipped default configuration validates', () => {
    assert.deepEqual(validateConfig(SYSTEM_CONFIG), []);
  });

  test('invalid statistical configuration fails closed', () => {
    assert.ok(validateConfig(mergeConfigs({ replenishment: { cycleServiceLevel: 0.5 } })).length > 0);
    assert.ok(validateConfig(mergeConfigs({ replenishment: { cycleServiceLevel: 1 } })).length > 0);
    assert.ok(validateConfig(mergeConfigs({ demand: { variabilityXMax: 2, variabilityYMax: 1 } })).length > 0);
  });

  test('the statistical engine is reproducible for the same snapshot', () => {
    const data = {
      products: [product({ batches: [] })],
      stockOutInvoices: steadySales(8, WINDOW_DAYS),
    };
    const a = generatePlan({
      data, analysisDate: ANALYSIS_DATE, tenantId: 'T1', createdBy: 'U1', planId: 'plan-a',
    });
    const b = generatePlan({
      data, analysisDate: ANALYSIS_DATE, tenantId: 'T1', createdBy: 'U1', planId: 'plan-b',
    });
    assert.equal(a.planHash, b.planHash);
    assert.equal(a.rulesetVersion, 'rules-2026-12-09.3');
    assert.equal(a.algorithmVersion, 'engine-1.4.0');
    assert.equal(a.calculationVersion, 'math-1.4.0');
  });
});
