/**
 * Fill rate as an alternative service promise (OR_UPGRADE_PLAN §2.2).
 *
 * A cycle service level α says "95% of replenishment cycles end with no
 * stockout". A fill rate β says "95% of the units customers ask for are served".
 * The plan called for both to be available and named, because buyers mean the
 * second one. These tests pin the identity β = 1 − σ·L(z)/Q, the published
 * values of the normal loss function, and the reporting rule that the right
 * number is quoted for the metric that was actually targeted.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalLoss, normalPdf, normalCdf } from '../../src/intelligence/decimal';
import {
  FILL_RATE_MAX_Z,
  achievedFillRatePct,
  computeProductMetrics,
  effectiveServiceLevelPct,
  safetyStockForFillRate,
} from '../../src/intelligence/metrics';
import { buildSnapshot } from '../../src/intelligence/snapshot';
import { SYSTEM_CONFIG } from '../../src/intelligence/config';

describe('normal loss function', () => {
  test('matches published values to 6 dp', () => {
    // Standard tables for L(z) = φ(z) − z·(1 − Φ(z)).
    assert.equal(normalLoss(0).toFixed(6), '0.398942');
    assert.equal(normalLoss(1).toFixed(6), '0.083315');
    assert.equal(normalLoss(2).toFixed(6), '0.008491');
    assert.equal(normalLoss(-1).toFixed(6), '1.083315');
  });

  test('satisfies the identity L(z) − L(−z) = −z', () => {
    for (const z of [-2, -1, -0.5, 0, 0.5, 1, 2]) {
      assert.ok(Math.abs(normalLoss(z) - normalLoss(-z) + z) < 1e-9, `z=${z}`);
    }
  });

  test('is strictly decreasing and non-negative', () => {
    let previous = Infinity;
    for (let z = -6; z <= 6; z += 0.25) {
      const value = normalLoss(z);
      assert.ok(value >= 0, `L(${z}) must not be negative`);
      assert.ok(value < previous, `L must decrease at z=${z}`);
      previous = value;
    }
  });

  test('the density integrates to the CDF', () => {
    // Trapezoidal check of Φ against φ, so a broken density is caught here rather
    // than surfacing as a slightly wrong safety stock.
    let area = 0;
    const step = 0.001;
    for (let z = -6; z < 1; z += step) area += ((normalPdf(z) + normalPdf(z + step)) / 2) * step;
    assert.ok(Math.abs(area - normalCdf(1)) < 1e-6);
  });
});

describe('fill-rate safety stock', () => {
  /** σ over lead time = 100 units, order quantity 500 units. */
  const base = { leadTimeDemandStdDevMilli: 100_000, orderQuantityMilli: 500_000 };

  test('hits the requested fill rate exactly', () => {
    for (const beta of [0.8, 0.9, 0.95, 0.99]) {
      const result = safetyStockForFillRate({ ...base, fillRate: beta })!;
      assert.ok(result, `beta ${beta} should be solvable`);
      assert.ok(
        Math.abs(result.achievedFillRate! - beta) < 1e-6,
        `beta ${beta}: achieved ${result.achievedFillRate}`,
      );
    }
  });

  test('the solution satisfies the defining identity', () => {
    const result = safetyStockForFillRate({ ...base, fillRate: 0.95 })!;
    // L(z*) must equal (1 − β)·Q/σ.
    assert.ok(Math.abs(normalLoss(result.z!) - result.requiredLoss) < 1e-6);
    assert.ok(Math.abs(result.requiredLoss - 0.25) < 1e-9, '0.05 × 500/100');
  });

  test('a higher target needs a bigger buffer', () => {
    let previous = -Infinity;
    for (const beta of [0.7, 0.8, 0.9, 0.95, 0.99]) {
      const result = safetyStockForFillRate({ ...base, fillRate: beta })!;
      assert.ok(result.safetyStockMilli >= previous, `beta ${beta} must not shrink the buffer`);
      previous = result.safetyStockMilli;
    }
  });

  test('a larger order quantity needs a SMALLER buffer for the same fill rate', () => {
    // This is the whole point of a fill rate: the promise is per unit, not per
    // cycle, so ordering more per cycle buys the same service with less buffer.
    const small = safetyStockForFillRate({ ...base, orderQuantityMilli: 100_000, fillRate: 0.95 })!;
    const large = safetyStockForFillRate({ ...base, orderQuantityMilli: 2_000_000, fillRate: 0.95 })!;
    assert.ok(small.z! > large.z!, `${small.z} should exceed ${large.z}`);
  });

  test('a buffer of zero can still meet a modest fill rate', () => {
    // Q = 2000 with σ = 100: 5% of one order is 100 units = one σ, so no buffer
    // is needed. A cycle-service target at the same α would demand 165 units.
    const result = safetyStockForFillRate({ ...base, orderQuantityMilli: 2_000_000, fillRate: 0.95 })!;
    assert.ok(result.z! < 0);
    assert.equal(Math.max(0, Math.round(result.z! * 100_000)), 0);
  });

  test('a fill rate of 1 is rejected rather than approximated', () => {
    // L(z) → 0 only as z → ∞, so β = 1 is unreachable for any finite buffer.
    assert.equal(safetyStockForFillRate({ ...base, fillRate: 1 }), null);
    assert.equal(safetyStockForFillRate({ ...base, fillRate: 0 }), null);
  });

  test('a target beyond the search bound is rejected, not silently capped', () => {
    // Rejection needs requiredLoss = (1-β)·Q/σ BELOW L(MAX_Z), i.e. a demand
    // standard deviation so large relative to the order that no buffer inside
    // the search band could satisfy the promise.
    const impossible = safetyStockForFillRate({
      fillRate: 1 - 2.3e-16,
      leadTimeDemandStdDevMilli: 1e300,
      orderQuantityMilli: 1,
    });
    assert.equal(impossible, null);
    assert.ok(normalLoss(FILL_RATE_MAX_Z) > 0);
  });

  test('a numerically extreme but solvable target is solved, not rejected', () => {
    // The mirror case: a very high β with a normal σ is reachable (z ≈ 5.3), so
    // the search must find it rather than bail out on "looks extreme".
    const result = safetyStockForFillRate({
      fillRate: 0.999999999,
      leadTimeDemandStdDevMilli: 43_943,
      orderQuantityMilli: 400_000,
    })!;
    assert.ok(result);
    assert.ok(result.z! > 5 && result.z! < 6);
    assert.ok(Math.abs(result.achievedFillRate! - 0.999999999) < 1e-9);
  });

  test('degenerate inputs return null instead of a fabricated number', () => {
    assert.equal(safetyStockForFillRate({ ...base, fillRate: 0.95, leadTimeDemandStdDevMilli: 0 }), null);
    assert.equal(safetyStockForFillRate({ ...base, fillRate: 0.95, orderQuantityMilli: 0 }), null);
    assert.equal(safetyStockForFillRate({ ...base, fillRate: 0.95, orderQuantityMilli: -5 }), null);
  });

  test('is deterministic', () => {
    const a = safetyStockForFillRate({ ...base, fillRate: 0.95 });
    const b = safetyStockForFillRate({ ...base, fillRate: 0.95 });
    assert.deepEqual(a, b);
  });
});

describe('quoting the right service number', () => {
  const sigma = 100_000; // milli-units over the lead time
  const leadTime = 4;    // days
  const daily = sigma / Math.sqrt(leadTime);

  test('achieved fill rate is consistent with the loss function', () => {
    const buffer = 50_000;
    const pct = achievedFillRatePct(buffer, daily, leadTime, 500_000)!;
    const z = buffer / sigma;
    const expected = 1 - (normalLoss(z) * sigma) / 500_000;
    // The function reports percent rounded to 2 dp, so the tolerance is 0.005%.
    assert.ok(Math.abs(pct / 100 - expected) < 5e-5, `pct ${pct} vs exact ${expected * 100}`);
  });

  test('cycle service and fill rate are DIFFERENT numbers for the same buffer', () => {
    // A reviewer must be able to tell which promise a plan keeps. If these ever
    // came out equal the distinction would be meaningless.
    const buffer = 46_000;
    const cycle = effectiveServiceLevelPct(buffer, daily, leadTime)!;
    const fill = achievedFillRatePct(buffer, daily, leadTime, 500_000)!;
    assert.ok(fill > cycle, `fill ${fill} should exceed cycle ${cycle} for Q > σ`);
  });

  test('fill rate is undefined without an order quantity', () => {
    assert.equal(achievedFillRatePct(50_000, daily, leadTime, 0), null);
  });
});

describe('service-level metric in the engine', () => {
  const product = {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000005',
    name: 'Steady',
    brand: 'Brand',
    category: 'beverages',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 200,
    minStockLimit: 20,
    costPrice: 5,
    salePrice: 8,
    location: 'main',
    isArchived: false,
  } as never;

  /** 30 days of 0/20/40 → mean 20/day, sample sd 16.609. */
  const sales = Array.from({ length: 30 }, (_, index) => ({
    id: `S${index}`,
    invoiceNumber: `I${index}`,
    customerId: 'C1',
    customerName: 'Customer',
    items: [
      {
        productId: 'P1',
        productCode: 'SKU-1',
        productName: 'Steady',
        quantity: [0, 20, 40][index % 3],
        unit: 'piece',
        unitPrice: 8,
        netUnitPrice: 8,
        lineSubtotal: 0,
        lineDiscount: 0,
        lineNetTotal: 0,
        returnedQuantity: 0,
        unitCostAtSale: 5,
      },
    ],
    itemsCount: 1,
    totalPieces: [0, 20, 40][index % 3],
    subtotal: 0,
    totalDiscount: 0,
    finalTotal: 0,
    status: 'confirmed',
    paymentStatus: 'paid',
    performedBy: 'tester',
    createdAt: `${new Date(Date.UTC(2026, 11, 5 - index)).toISOString().slice(0, 10)}T09:00:00.000Z`,
  })) as never[];

  function metricsWith(metric: 'cycle' | 'fill', fillRate = 0.95) {
    const config = {
      ...SYSTEM_CONFIG,
      replenishment: { ...SYSTEM_CONFIG.replenishment, serviceLevelMetric: metric, fillRateTarget: fillRate },
    };
    const snapshot = buildSnapshot({ products: [product], stockOutInvoices: sales }, '2026-12-05', config);
    return { metrics: computeProductMetrics(snapshot.products[0], config, null), config };
  }

  test('the default metric is cycle service, so nothing changes silently', () => {
    assert.equal(SYSTEM_CONFIG.replenishment.serviceLevelMetric, 'cycle');
    const { metrics } = metricsWith('cycle');
    assert.equal(metrics.serviceLevelMetric, 'cycle');
    assert.equal(metrics.serviceLevelZ, 1.644854);
    assert.equal(metrics.safetyStockMilli, 72_280);
  });

  test('switching to a fill rate changes the buffer and says which metric ran', () => {
    const cycle = metricsWith('cycle').metrics;
    const fill = metricsWith('fill').metrics;
    assert.equal(fill.serviceLevelMetric, 'fill');
    assert.notEqual(fill.safetyStockMilli, cycle.safetyStockMilli);
    // Every plan carries the metric, so a reviewer can tell which promise holds.
    assert.equal(fill.effectiveFillRatePct !== null, true);
  });

  test('the fill-rate plan reports its own achieved fill rate', () => {
    const { metrics } = metricsWith('fill');
    // Achieved fill rate must be at least the target, or the buffer missed it.
    assert.ok(
      metrics.effectiveFillRatePct !== null && metrics.effectiveFillRatePct >= 94.99,
      `achieved ${metrics.effectiveFillRatePct} should meet the 95% target`,
    );
  });

  test('an extreme but reachable target is solved, and the buffer is large', () => {
    const baseline = metricsWith('fill', 0.95).metrics;
    const extreme = metricsWith('fill', 0.999999999).metrics;
    assert.equal(extreme.safetyStockMethod, 'statistical');
    assert.ok(
      extreme.safetyStockMilli > baseline.safetyStockMilli,
      `${extreme.safetyStockMilli} should exceed ${baseline.safetyStockMilli}`,
    );
  });

  test('a policy fallback still reports the metric it was asked for', () => {
    // `safetyStockMethod: 'policy'` disables the statistical path entirely; the
    // reported metric must still name what was requested, so the evidence row
    // cannot imply a fill-rate promise from a flat days-of-cover buffer.
    const config = {
      ...SYSTEM_CONFIG,
      replenishment: {
        ...SYSTEM_CONFIG.replenishment,
        safetyStockMethod: 'policy' as const,
        serviceLevelMetric: 'fill' as const,
      },
    };
    const snapshot = buildSnapshot({ products: [product], stockOutInvoices: sales }, '2026-12-05', config);
    const metrics = computeProductMetrics(snapshot.products[0], config, null);
    assert.equal(metrics.safetyStockMethod, 'policy_fallback');
    assert.equal(metrics.serviceLevelMetric, 'fill');
    assert.equal(metrics.effectiveFillRatePct !== null, true);
  });
});
