/**
 * Phase 6 — economic order quantity and the (s, S) policy.
 *
 * The classic result is that the EOQ is the quantity where the annual ordering
 * cost equals the annual holding cost. That identity is used here as the primary
 * invariant: if a refactor breaks the formula, the two terms stop being equal and
 * these tests fail.
 *
 * Note on strict minimality: the engine reports annual costs in whole cents, and
 * near the optimum the cost curve is flat to well under one cent (17 088.0075 vs
 * 17 088.0104 for a half-unit move). A rounded comparison therefore CANNOT
 * distinguish the optimum from its neighbours. Minimality is asserted in exact
 * arithmetic; the reported cents are asserted only for consistency.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HOLDING_COST_PCT,
  economicOrderQuantity,
  holdingCostPerUnitCents,
  orderUpToUnits,
  replenishmentTarget,
  totalAnnualCostCents,
  type EoqInputs,
} from '../../src/intelligence/eoq';

/** K = 20.00 per order, 10 units/day over 365 days, 20 cents/unit/year. */
const INPUTS: EoqInputs = {
  orderingCostCents: 2000,
  annualDemandUnits: 3650,
  holdingCostPerUnitCents: 20,
};

/** Unrounded objective, for assertions that must not be limited by cent rounding. */
function exactTotalCost(inputs: EoqInputs, qty: number): number {
  return (
    (inputs.orderingCostCents * inputs.annualDemandUnits) / qty +
    (inputs.holdingCostPerUnitCents * qty) / 2
  );
}

describe('economic order quantity', () => {
  test('matches the closed form sqrt(2KD/h)', () => {
    const result = economicOrderQuantity(INPUTS)!;
    const expected = Math.sqrt((2 * 2000 * 3650) / 20);
    assert.equal(result.eoqUnits, Math.round(expected * 1000) / 1000);
    assert.equal(result.eoqUnits, 854.4); // sqrt(730000) = 854.4003...
  });

  test('the defining identity holds: ordering cost equals holding cost', () => {
    const result = economicOrderQuantity(INPUTS)!;
    const exactOrdering = (INPUTS.orderingCostCents * INPUTS.annualDemandUnits) / result.eoqUnits;
    const exactHolding = (INPUTS.holdingCostPerUnitCents * result.eoqUnits) / 2;

    // The identity K·D/Q = h·Q/2 is exact only at the UNROUNDED Q*. The engine
    // rounds Q* to milli-units (854.400374... -> 854.4), which perturbs the two
    // terms in opposite directions: ordering 8544.0075 vs holding 8544.0000, a
    // gap of 0.0075 cents. Asserting tight equality on the rounded value would
    // be wrong; assert that the gap is genuinely negligible.
    assert.ok(
      Math.abs(exactOrdering - exactHolding) < 0.01,
      `ordering ${exactOrdering} and holding ${exactHolding} must agree to well under a cent`,
    );

    // The identity IS exact at the unrounded optimum, which is what the formula
    // actually claims.
    const unrounded = Math.sqrt((2 * INPUTS.orderingCostCents * INPUTS.annualDemandUnits) / INPUTS.holdingCostPerUnitCents);
    assert.ok(
      Math.abs(
        (INPUTS.orderingCostCents * INPUTS.annualDemandUnits) / unrounded - (INPUTS.holdingCostPerUnitCents * unrounded) / 2,
      ) < 1e-9,
    );
  });

  test('is a true minimum in exact arithmetic', () => {
    const { eoqUnits } = economicOrderQuantity(INPUTS)!;
    const atOptimum = exactTotalCost(INPUTS, eoqUnits);
    for (const delta of [-10, -5, -1, -0.5, 0.5, 1, 5, 10]) {
      const moved = exactTotalCost(INPUTS, eoqUnits + delta);
      assert.ok(
        moved > atOptimum,
        `TC(${eoqUnits + delta}) = ${moved} must exceed TC(Q*) = ${atOptimum}`,
      );
    }
  });

  test('is flat in reported cents near the optimum (why rounded comparison is useless)', () => {
    const { eoqUnits, totalCostCents } = economicOrderQuantity(INPUTS)!;
    // Documents the real behaviour rather than hiding it behind an assertion.
    assert.equal(totalAnnualCostCents(INPUTS, eoqUnits - 5), totalCostCents);
    assert.equal(totalAnnualCostCents(INPUTS, eoqUnits + 5), totalCostCents);
    // Far away it does rise, so the metric is not simply useless.
    assert.ok(totalAnnualCostCents(INPUTS, eoqUnits * 2)! > totalCostCents);
    assert.ok(totalAnnualCostCents(INPUTS, eoqUnits / 2)! > totalCostCents);
  });

  test('reports orders per year consistently', () => {
    const result = economicOrderQuantity(INPUTS)!;
    assert.equal(result.ordersPerYear, Math.round((3650 / result.eoqUnits) * 1000) / 1000);
    assert.ok(result.ordersPerYear > 4 && result.ordersPerYear < 4.3);
  });

  test('scales as the square root of demand', () => {
    const base = economicOrderQuantity(INPUTS)!;
    const doubled = economicOrderQuantity({ ...INPUTS, annualDemandUnits: 7300 })!;
    // Demand doubles, so Q* grows by sqrt(2). Both Q* values are quantised to
    // milli-units (854.400 and 1208.305), so the ratio can only agree to about
    // 1e-6 — asserting a tighter tolerance would be testing floating point, not
    // the model.
    assert.ok(
      Math.abs(doubled.eoqUnits / base.eoqUnits - Math.SQRT2) < 1e-5,
      `ratio ${doubled.eoqUnits / base.eoqUnits} should approach sqrt(2)`,
    );
  });

  test('scales inversely with the square root of holding cost', () => {
    const base = economicOrderQuantity(INPUTS)!;
    // Quadrupling h halves Q*.
    const costlier = economicOrderQuantity({ ...INPUTS, holdingCostPerUnitCents: 80 })!;
    assert.ok(Math.abs(costlier.eoqUnits / base.eoqUnits - 0.5) < 1e-5);
  });

  test('is deterministic', () => {
    assert.deepEqual(economicOrderQuantity(INPUTS), economicOrderQuantity(INPUTS));
  });

  test('returns null when the model does not apply, never a made-up number', () => {
    assert.equal(economicOrderQuantity({ ...INPUTS, orderingCostCents: 0 }), null, 'K=0 has no trade-off');
    assert.equal(economicOrderQuantity({ ...INPUTS, annualDemandUnits: 0 }), null, 'no demand, no ordering problem');
    assert.equal(economicOrderQuantity({ ...INPUTS, holdingCostPerUnitCents: 0 }), null, 'h=0 implies infinite EOQ');
    assert.equal(economicOrderQuantity({ ...INPUTS, annualDemandUnits: -5 }), null);
    assert.equal(economicOrderQuantity({ ...INPUTS, orderingCostCents: -1 }), null);
  });

  test('totalAnnualCostCents guards its own inputs', () => {
    assert.equal(totalAnnualCostCents(INPUTS, 0), null);
    assert.equal(totalAnnualCostCents(INPUTS, -5), null);
    assert.equal(totalAnnualCostCents({ ...INPUTS, annualDemandUnits: 0 }, 10), null);
  });
});

describe('holding cost from a rate', () => {
  test('converts a percentage of unit cost to whole cents', () => {
    assert.equal(holdingCostPerUnitCents(500, 0.2), 100);
    assert.equal(holdingCostPerUnitCents(1234, 0.2), 247, '246.8 rounds to 247');
  });

  test('rejects unusable inputs by returning zero', () => {
    assert.equal(holdingCostPerUnitCents(0, 0.2), 0);
    assert.equal(holdingCostPerUnitCents(500, 0), 0);
    assert.equal(holdingCostPerUnitCents(-1, 0.2), 0);
  });

  test('the default rate is a stated constant, not a magic number', () => {
    assert.equal(DEFAULT_HOLDING_COST_PCT, 0.2);
  });
});

describe('(s, S) order-up-to level', () => {
  test('orders up to s + Q*, so the order size is the economic quantity', () => {
    // 617 + 85.44 = 702.44 -> 703 whole units.
    assert.equal(orderUpToUnits({ reorderPointUnits: 617, eoqUnits: 85.44 }), 703);
    // 100 + 854.4 = 954.4 -> 955.
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 854.4 }), 955);
  });

  test('rounds up to a whole carton', () => {
    // 702.44 -> 708 (59 cartons); 954.4 -> 960 (80 cartons).
    assert.equal(orderUpToUnits({ reorderPointUnits: 617, eoqUnits: 85.44, cartonUnits: 12 }), 708);
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 854.4, cartonUnits: 12 }), 960);
  });

  test('a coverage floor can only raise the target', () => {
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 10, minimumTargetUnits: 500 }), 500);
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 900, minimumTargetUnits: 500 }), 1000);
    // A non-positive or junk floor is ignored rather than treated as a target.
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 10, minimumTargetUnits: 0 }), 110);
  });

  test('refuses to answer when the economic model is unusable', () => {
    assert.equal(orderUpToUnits({ reorderPointUnits: 100, eoqUnits: 0 }), null);
    assert.equal(orderUpToUnits({ reorderPointUnits: -1, eoqUnits: 10 }), null);
  });
});

// ---------------------------------------------------------------------------
// Integration with the engine: the target is only economic when it can be.
// ---------------------------------------------------------------------------

describe('replenishment target selection', () => {
  /** 10 units/day, 20% of a 500-cent unit cost = 100 cents/unit/year. */
  const BASE = {
    reorderPointMilli: 617_000,
    coverageTargetMilli: 300_000,
    expectedDailyRateMicro: 10_000_000,
    unitCostCents: 500,
    config: { orderingCostCents: 2000, holdingCostPctPerYear: 0.2 },
    cartonUnits: 12,
  };

  test('uses the (s, S) target when ordering and holding costs are known', () => {
    const target = replenishmentTarget(BASE);
    assert.equal(target.applicable, true);
    assert.equal(target.notApplicableReason, null);
    assert.equal(target.method, 'eoq_order_up_to');
    assert.equal(target.holdingCostPerUnitCents, 100);
    assert.equal(target.annualDemandUnits, 3650);
    // Q* = sqrt(2*2000*3650/100) = 382.0994 -> S = s + Q* = 617 + 382.099 =
    // 999.099 -> 1008 with a 12-unit carton.
    assert.equal(target.eoqUnits, 382.099);
    assert.equal(target.targetStockMilli, 1_008_000);
    assert.equal(target.coverageFloorBinding, false);
    // The economic target is above the bare coverage target, as intended.
    assert.ok(target.targetStockMilli > BASE.coverageTargetMilli);
  });

  test('falls back to coverage and says why when no ordering cost is configured', () => {
    const target = replenishmentTarget({ ...BASE, config: { ...BASE.config, orderingCostCents: 0 } });
    assert.equal(target.applicable, false);
    assert.equal(target.method, 'coverage');
    assert.equal(target.notApplicableReason, 'no fixed ordering cost configured');
    assert.equal(target.targetStockMilli, 617_000);
    assert.equal(target.coverageFloorBinding, false);
  });

  test('an unknown unit cost cannot be economical', () => {
    const target = replenishmentTarget({ ...BASE, unitCostCents: 0 });
    assert.equal(target.applicable, false);
    assert.equal(target.notApplicableReason, 'unit cost unknown');
    assert.equal(target.targetStockMilli, 617_000);
  });

  test('zero demand has no ordering problem', () => {
    const target = replenishmentTarget({ ...BASE, expectedDailyRateMicro: 0 });
    assert.equal(target.applicable, false);
    assert.equal(target.notApplicableReason, 'no expected demand');
  });

  test('the coverage convention is a floor, and is reported as the binding one', () => {
    // Without a floor the target is s + Q* = 1008. A 1500-unit coverage
    // requirement must not be silently cut back to the economic number: the shop
    // asked for 1500 units of target stock, so 1500 (rounded to a carton) wins
    // and the result says the floor is what bound it.
    const target = replenishmentTarget({ ...BASE, coverageTargetMilli: 1_500_000 });
    assert.equal(target.applicable, true);
    assert.equal(target.targetStockMilli, 1_500_000);
    assert.equal(target.coverageFloorBinding, true);
    assert.equal(target.eoqUnits, 382.099);
  });

  test('the economic target is never below the pre-EOQ coverage behaviour', () => {
    // Regression guard: switching the economic model on must not reduce target
    // stock for any coverage level, because reducing stock silently would trade
    // service level for cost without anyone deciding to.
    for (const coverage of [0, 100_000, 300_000, 617_000, 2_000_000]) {
      const target = replenishmentTarget({ ...BASE, coverageTargetMilli: coverage });
      const legacy = Math.max(BASE.reorderPointMilli, coverage);
      assert.ok(
        target.targetStockMilli >= legacy,
        `coverage ${coverage}: target ${target.targetStockMilli} fell below legacy ${legacy}`,
      );
    }
  });
});

describe('overstock baseline follows the active policy', () => {
  test('the coverage target is always reported, whatever the method', () => {
    const off = replenishmentTarget({
      reorderPointMilli: 140_000,
      coverageTargetMilli: 300_000,
      expectedDailyRateMicro: 10_000_000,
      unitCostCents: 500,
      config: { orderingCostCents: 0, holdingCostPctPerYear: 0.2 },
      cartonUnits: 12,
    });
    const on = replenishmentTarget({
      reorderPointMilli: 140_000,
      coverageTargetMilli: 300_000,
      expectedDailyRateMicro: 10_000_000,
      unitCostCents: 500,
      config: { orderingCostCents: 2000, holdingCostPctPerYear: 0.2 },
      cartonUnits: 12,
    });
    assert.equal(off.coverageTargetMilli, 300_000);
    assert.equal(on.coverageTargetMilli, 300_000);
    assert.equal(off.targetStockMilli, 300_000);
    assert.equal(on.targetStockMilli, 528_000);
  });
});
