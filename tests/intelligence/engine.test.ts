/**
 * Deterministic Inventory Intelligence engine — mathematical and reproducibility tests.
 * These tests do not touch the network, database or clock: analysisDate is fixed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type {
  Product,
  ProductBatch,
  StockMovement,
  StockOutInvoice,
} from '../../src/types/inventory';
import {
  maxDiscountPct,
  minimumPriceCents,
  moneyForQuantity,
  quantityForDays,
  rateFromQuantity,
  stableHash,
} from '../../src/intelligence/decimal';
import { buildSnapshot, daysBetween } from '../../src/intelligence/snapshot';
import { assessBatches, computeProductMetrics } from '../../src/intelligence/metrics';
import { generatePlan, computePlanHash } from '../../src/intelligence/plan';
import { checkActionFreshness, decideAction } from '../../src/intelligence/lifecycle';
import { SYSTEM_CONFIG } from '../../src/intelligence/config';
import type { SnapshotInput } from '../../src/intelligence/snapshot';

const ANALYSIS_DATE = '2026-12-05';

function batch(overrides: Partial<ProductBatch> = {}): ProductBatch {
  return {
    id: 'BATCH-1',
    productId: 'P1',
    batchNumber: 'B-1',
    expiryDate: '2026-12-10',
    receivedQuantity: 200,
    remainingQuantity: 200,
    unitCost: 6.25,
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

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

function sale(params: {
  productId?: string;
  quantity: number;
  returnedQuantity?: number;
  date?: string;
  unitCostAtSale?: number;
  status?: StockOutInvoice['status'];
  id?: string;
}): StockOutInvoice {
  const id = params.id || `INV-${Math.random().toString(36).slice(2)}`;
  return {
    id,
    invoiceNumber: id,
    customerName: 'Customer',
    date: params.date || '2026-12-01',
    items: [
      {
        id: `${id}-1`,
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
        returnedQuantity: params.returnedQuantity || 0,
        unitCostAtSale: params.unitCostAtSale ?? 6.25,
      },
    ],
    itemsCount: 1,
    totalPieces: params.quantity,
    subtotal: params.quantity * 8,
    totalDiscount: 0,
    finalTotal: params.quantity * 8,
    status: params.status || 'confirmed',
    paymentStatus: 'paid',
    performedBy: 'tester',
    createdAt: `${params.date || '2026-12-01'}T09:00:00.000Z`,
  } as StockOutInvoice;
}

function movement(overrides: Partial<StockMovement> = {}): StockMovement {
  return {
    id: 'M1',
    type: 'initial',
    productId: 'P1',
    productCode: 'SKU-1',
    productName: 'Orange Juice 1L',
    quantity: 500,
    previousStock: 0,
    newStock: 500,
    reference: 'initial',
    party: '',
    performedBy: 'tester',
    timestamp: '2026-10-01T08:00:00.000Z',
    ...overrides,
  } as StockMovement;
}

function snapshotOf(data: SnapshotInput) {
  return buildSnapshot(data, ANALYSIS_DATE, SYSTEM_CONFIG);
}

function planOf(data: SnapshotInput, planId = 'plan-test') {
  return generatePlan({
    data,
    analysisDate: ANALYSIS_DATE,
    tenantId: 'tenant-1',
    createdBy: 'tester',
    planId,
  });
}

describe('shared decimal math', () => {
  test('minimum price and max discount match the documented example', () => {
    const floor = minimumPriceCents(7000, 10);
    assert.equal(floor, 7778);
    assert.equal(maxDiscountPct(10000, floor!), 22.22);
    assert.equal(moneyForQuantity(7778, 1000), 7778);
  });

  test('rate and quantity conversions round deterministically', () => {
    const rate = rateFromQuantity(600 * 1000, 30);
    assert.equal(rate, 20_000_000);
    assert.equal(quantityForDays(rate, 5), 100 * 1000);
    assert.equal(rateFromQuantity(1 * 1000, 3), 333333);
    assert.equal(stableHash({ b: 2, a: 1 }), stableHash({ a: 1, b: 2 }));
  });
});

describe('inventory state analysis', () => {
  test('sales demand nets returned quantities and ignores cancelled invoices', () => {
    const snapshot = snapshotOf({
      products: [product()],
      stockOutInvoices: [
        sale({ quantity: 600, returnedQuantity: 60 }),
        sale({ quantity: 500, status: 'cancelled' }),
        sale({ quantity: 300, status: 'reversed' }),
      ],
    });
    const item = snapshot.products[0];
    assert.equal(item.demand.netUnitsMilli, 540 * 1000);
    assert.equal(item.demand.dailyRateMicro, 18_000_000);
  });

  test('zero demand does not divide by zero', () => {
    const snapshot = snapshotOf({ products: [product()], stockOutInvoices: [] });
    const metrics = computeProductMetrics(snapshot.products[0], SYSTEM_CONFIG, null);
    assert.equal(metrics.daysOfCover, null);
    assert.equal(metrics.dailyRate, 0);
    assert.equal(snapshot.products[0].demand.quality, 'insufficient_data');
  });

  test('stockout days are reconstructed from the movement ledger', () => {
    const snapshot = snapshotOf({
      products: [product({ batchNumber: undefined, batches: [] })],
      stockOutInvoices: [sale({ quantity: 60 })],
      movements: [
        movement({ id: 'M1', newStock: 100, timestamp: '2026-11-01T08:00:00.000Z' }),
        movement({ id: 'M2', previousStock: 100, newStock: 0, timestamp: '2026-11-15T08:00:00.000Z', type: 'stock_out', quantity: 100 }),
        movement({ id: 'M3', previousStock: 0, newStock: 200, timestamp: '2026-11-25T08:00:00.000Z', type: 'stock_in', quantity: 200 }),
      ],
    });
    assert.equal(snapshot.products[0].demand.stockoutDays, 10);
    assert.equal(snapshot.products[0].demand.quality, 'partially_validated');
  });

  test('FEFO allocation never assigns demand to an expired batch', () => {
    const snapshot = snapshotOf({
      products: [
        product({
          quantity: 300,
          batches: [
            batch({ id: 'B-EXPIRED', expiryDate: '2026-11-01', remainingQuantity: 50 }),
            batch({ id: 'B-SOON', expiryDate: '2026-12-10', remainingQuantity: 200 }),
            batch({ id: 'B-LATER', expiryDate: '2026-12-30', remainingQuantity: 50 }),
          ],
        }),
      ],
      stockOutInvoices: [sale({ quantity: 600 })],
    });
    const metrics = computeProductMetrics(snapshot.products[0], SYSTEM_CONFIG, null);
    const expired = metrics.batches.find(item => item.batch.id === 'B-EXPIRED')!;
    const soon = metrics.batches.find(item => item.batch.id === 'B-SOON')!;
    const later = metrics.batches.find(item => item.batch.id === 'B-LATER')!;
    assert.equal(expired.expired, true);
    assert.equal(expired.expectedDemandMilli, 0);
    assert.equal(expired.atRiskMilli, 50 * 1000);
    assert.equal(soon.expectedDemandMilli, 100 * 1000);
    assert.equal(soon.atRiskMilli, 100 * 1000);
    assert.equal(later.expectedDemandMilli, 50 * 1000);
    assert.equal(later.atRiskMilli, 0);
  });

  test('missing cost and missing expiry are reported, never fabricated', () => {
    const snapshot = snapshotOf({
      products: [product({ costPrice: 0, expiryDate: undefined, batches: [] })],
      stockOutInvoices: [sale({ quantity: 30 })],
    });
    const codes = snapshot.warnings.map(warning => warning.code);
    assert.ok(codes.includes('missing_cost'));
    assert.equal(snapshot.products[0].batches.length, 0);
    assert.equal(snapshot.products[0].hasCost, false);
  });
});

describe('deterministic rule evaluation and actions', () => {
  test('expiring batch example: 200 units, 5 days, 20/day → 100 at risk', () => {
    const plan = planOf({
      products: [product({ batches: [batch()] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    });
    const action = plan.actions.find(item => item.condition === 'expiry_risk')!;
    assert.ok(action);
    assert.equal(action.proposedQuantityMilli, 100 * 1000);
    assert.equal(action.actionType, 'price_reduction');
    assert.equal(action.priority.class, 'critical');
    assert.ok(action.calculationTrace.result.includes('100'));
    assert.ok(action.proposedPriceCents! >= action.financial.minimumPriceCents!);
  });

  test('zero sales prevents an automatic discount', () => {
    const plan = planOf({ products: [product({ batches: [batch()] })], stockOutInvoices: [] });
    const priceActions = plan.actions.filter(item => item.actionType === 'price_reduction');
    assert.equal(priceActions.length, 0);
    const hold = plan.actions.find(item => item.condition === 'expiry_risk')!;
    assert.equal(hold.actionType, 'hold_review');
    assert.equal(hold.dataQuality, 'insufficient_data');
  });

  test('expired stock can never receive a sell recommendation', () => {
    const plan = planOf({
      products: [product({ batches: [batch({ expiryDate: '2026-12-01' })] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    });

    const expired = plan.actions.filter(item => item.condition === 'expired_stock');
    assert.ok(expired.length >= 1);
    assert.ok(expired.every(item => item.actionType !== 'price_reduction'));
    assert.ok(expired.some(item => item.actionType === 'quarantine_disposal'));
  });

  test('replenishment uses lead time, statistical safety stock and carton rounding', () => {
    const plan = planOf({
      products: [product({ quantity: 5, minStockLimit: 10, piecesPerCarton: 12, batches: [] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    });
    const replenish = plan.actions.find(item => item.actionType === 'replenish')!;
    assert.ok(replenish);
    // Worked example (engine-1.4.0, statistical safety stock):
    //   600 units sold on one day of a 30-day window
    //   mean  mu = 600/30 = 20 units/day
    //   sigma = sqrt( (29*20^2 + 580^2) / 29 ) = sqrt(12000) = 109.54 units/day
    //   SS    = z(0.95)*sigma*sqrt(L) = 1.6449 * 109.54 * sqrt(7) = 476.7 -> 477
    //   ROP   = mu*L + SS = 140 + 477 = 617   (floor: reorder level 10)
    //   target= max(617, mu*targetCoverDays=600) = 617
    //   order = 617 - 5 on hand = 612 -> already an exact 12-unit carton multiple
    assert.equal(replenish.proposedQuantityMilli, 612 * 1000);
    assert.equal(replenish.executionSupported, false);
    assert.equal(replenish.approvalRequired, true);
    // The trace must name the method that produced the buffer.
    const trace = replenish.calculationTrace.inputs.find(input => input.name === 'safetyStock');
    assert.ok(trace);
    assert.match(trace!.value, /statistical/);
  });

  test('overlapping batch expiry and product overstock never allocate the same units twice', () => {
    const plan = planOf({
      products: [
        product({
          quantity: 1000,
          batches: [
            batch({ id: 'B-SOON', expiryDate: '2026-12-10', remainingQuantity: 900 }),
            batch({ id: 'B-LATER', expiryDate: '2027-12-31', remainingQuantity: 100 }),
          ],
        }),
      ],
      stockOutInvoices: [sale({ quantity: 600 })],
    });

    const expiry = plan.actions.find(action => action.condition === 'expiry_risk')!;
    const overstock = plan.actions.find(action => action.condition === 'overstock')!;
    assert.ok(expiry);
    assert.ok(overstock);
    // 900 expiring units − 100 expected demand = 800 at risk.
    assert.equal(expiry.proposedQuantityMilli, 800 * 1000);
    // The overstock finding asked for 400 units, but only 200 remain unclaimed.
    assert.equal(overstock.proposedQuantityMilli, 200 * 1000);

    const claimed = plan.actions
      .filter(action => action.proposedQuantityMilli !== null && !['replenish', 'stop_replenishment'].includes(action.actionType))
      .reduce((sum, action) => sum + (action.proposedQuantityMilli || 0), 0);
    assert.equal(claimed, 1000 * 1000);
    assert.ok(claimed <= plan.actions[0].sourceState.productAvailableMilli);
  });

  test('margin floor breach is flagged and never discounted further', () => {
    const plan = planOf({
      products: [product({ costPrice: 7.5, salePrice: 8, batches: [] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    });
    const breach = plan.actions.find(item => item.condition === 'margin_floor_breach')!;
    assert.ok(breach);
    assert.equal(breach.actionType, 'margin_review');
    assert.equal(plan.actions.some(item => item.actionType === 'price_reduction'), false);
  });
});

describe('reproducibility and invariants', () => {
  test('same snapshot and configuration produce an identical plan hash', () => {
    const data: SnapshotInput = {
      products: [product({ batches: [batch()] })],
      stockOutInvoices: [sale({ quantity: 600, id: 'S1' })],
    };
    const first = planOf(data, 'plan-a');
    const second = planOf(data, 'plan-b');
    assert.equal(first.planHash, second.planHash);
    const decisionContent = (plan: typeof first) =>
      plan.actions.map(action => ({
        id: action.id,
        condition: action.condition,
        actionType: action.actionType,
        quantity: action.proposedQuantityMilli,
        price: action.proposedPriceCents,
        priority: action.priority,
        financial: action.financial,
        trace: action.calculationTrace,
      }));
    assert.equal(stableHash(decisionContent(first)), stableHash(decisionContent(second)));
    assert.equal(computePlanHash(first), first.planHash);
  });

  test('input array order does not change the decision', () => {
    const p1 = product();
    const p2 = product({ id: 'P2', code: 'SKU-2', barcode: '6221000000002', name: 'Milk', quantity: 0, batches: [], minStockLimit: 20 });
    const sales = [sale({ quantity: 600, id: 'S1' }), sale({ productId: 'P2', quantity: 300, id: 'S2' })];
    const a = planOf({ products: [p1, p2], stockOutInvoices: sales }, 'plan-a');
    const b = planOf({ products: [p2, p1], stockOutInvoices: [...sales].reverse() }, 'plan-b');
    assert.equal(a.planHash, b.planHash);
  });

  test('price actions respect every invariant', () => {
    const plan = planOf({
      products: [product({ batches: [batch()] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    });
    for (const action of plan.actions) {
      if (action.proposedQuantityMilli !== null) {
        assert.ok(
          action.proposedQuantityMilli <= action.sourceState.productAvailableMilli ||
            ['quarantine_disposal', 'replenish', 'stop_replenishment'].includes(action.actionType),
        );
      }
      if (action.actionType === 'price_reduction') {
        assert.ok(action.proposedPriceCents! >= action.financial.minimumPriceCents!);
        assert.ok(action.proposedPriceCents! <= action.financial.currentPriceCents!);
        assert.ok(action.financial.proposedDiscountPct! <= SYSTEM_CONFIG.margin.maxDiscountPct);
      }
    }
  });

  test('stale detection blocks execution after stock or price changes', () => {
    const data: SnapshotInput = {
      products: [product({ batches: [batch()] })],
      stockOutInvoices: [sale({ quantity: 600 })],
    };
    const plan = planOf(data);
    const action = plan.actions.find(item => item.actionType === 'price_reduction')!;
    assert.equal(checkActionFreshness(action, data).fresh, true);
    const changedStock = structuredClone(data);
    changedStock.products[0].quantity = 150;
    assert.equal(checkActionFreshness(action, changedStock).fresh, false);
    const changedBatch = structuredClone(data);
    changedBatch.products[0].batches![0].remainingQuantity = 150;
    assert.equal(checkActionFreshness(action, changedBatch).fresh, false);
  });

  test('review decisions are per action and preserve the rest of the plan', () => {
    const plan = planOf({
      products: [
        product({ quantity: 5, minStockLimit: 10, batches: [] }),
        product({ id: 'P2', code: 'SKU-2', name: 'Milk', quantity: 0, minStockLimit: 10, batches: [] }),
      ],
      stockOutInvoices: [sale({ quantity: 600 }), sale({ productId: 'P2', quantity: 300 })],
    });
    assert.ok(plan.actions.length >= 2);
    const { plan: reviewed, action } = decideAction(plan, plan.actions[0].id, 'accept', 'manager');
    assert.equal(action?.status, 'accepted');
    assert.equal(reviewed.status, 'partially_reviewed');
    assert.equal(reviewed.actions.length, plan.actions.length);
    assert.equal(plan.actions[0].status, 'proposed');
  });
});

describe('mathematical invariants', () => {
  test('batch allocation never exceeds availability', () => {
    const snapshot = snapshotOf({
      products: [
        product({
          quantity: 120,
          batches: [
            batch({ id: 'B1', remainingQuantity: 100, expiryDate: '2026-12-10' }),
            batch({ id: 'B2', remainingQuantity: 100, expiryDate: '2026-12-20' }),
          ],
        }),
      ],
      stockOutInvoices: [sale({ quantity: 300 })],
    });
    const metrics = computeProductMetrics(snapshot.products[0], SYSTEM_CONFIG, null);
    const allocated = metrics.batches.reduce((sum, item) => sum + item.effectiveMilli, 0);
    assert.ok(allocated <= snapshot.products[0].availableMilli);
    assert.ok(metrics.batches.every(item => item.effectiveMilli <= item.batch.remainingMilli));
  });

  test('date arithmetic is timezone-independent at day precision', () => {
    assert.equal(daysBetween('2026-12-05', '2026-12-10'), 5);
    assert.equal(daysBetween('2026-12-05', '2026-12-01'), -4);
  });
});

/**
 * Phase 6 — the economic replenishment target, through the real engine.
 *
 * `orderingCostCents: 0` is the shipped default, so these two runs must differ
 * ONLY because the economic model was switched on. If the default ever started
 * computing an EOQ, every stored plan's target stock would silently change.
 */
describe('economic replenishment target (EOQ)', () => {
  /** 10 units/day for 30 days, known cost, 12 pieces per carton. */
  function demandInput(): SnapshotInput {
    return {
      products: [product({ quantity: 200, costPrice: 5, salePrice: 8 })],
      // Every sale must sit inside the observation window (the 30 days ending on
      // ANALYSIS_DATE), otherwise the engine — correctly — treats the missing
      // days as zero-demand days and the expected rate drops.
      stockOutInvoices: Array.from({ length: 30 }, (_, i) =>
        sale({
          quantity: 10,
          date: new Date(Date.UTC(2026, 10, 6 + i)).toISOString().slice(0, 10),
        }),
      ),
    };
  }

  const eoqConfig = {
    ...SYSTEM_CONFIG,
    replenishment: { ...SYSTEM_CONFIG.replenishment, orderingCostCents: 2000 },
  };

  function metricsWith(config: typeof SYSTEM_CONFIG) {
    const snapshot = buildSnapshot(demandInput(), ANALYSIS_DATE, config);
    return computeProductMetrics(snapshot.products[0], config, null);
  }

  test('the default configuration keeps the coverage-based target', () => {
    const metrics = metricsWith(SYSTEM_CONFIG);
    assert.equal(SYSTEM_CONFIG.replenishment.orderingCostCents, 0);
    assert.equal(metrics.replenishment.applicable, false);
    assert.equal(metrics.replenishment.method, 'coverage');
    assert.equal(metrics.replenishment.notApplicableReason, 'no fixed ordering cost configured');
    // max(reorderPoint 140, mu_d × targetCoverDays 300) = 300; the 200 units on
    // hand leave 100 short, rounded up to 108 (9 cartons).
    assert.equal(metrics.reorderPointMilli, 140_000);
    assert.equal(metrics.targetStockMilli, 300_000);
    assert.equal(metrics.reorderQuantityMilli, 108_000);
  });

  test('switching the model on produces an (s, S) target of s + Q*', () => {
    const metrics = metricsWith(eoqConfig);
    assert.equal(metrics.replenishment.applicable, true);
    assert.equal(metrics.replenishment.method, 'eoq_order_up_to');
    // D = 10/day × 365 = 3650/yr; h = 20% × 500 cents = 100 cents/unit/yr;
    // Q* = sqrt(2 × 2000 × 3650 / 100) = 382.099...
    // S = s + Q* = 140 + 382.099 = 522.099 -> 528 with a 12-unit carton, which
    // also clears the 300-unit coverage floor.
    assert.equal(metrics.replenishment.holdingCostPerUnitCents, 100);
    assert.equal(metrics.replenishment.annualDemandUnits, 3650);
    assert.equal(metrics.replenishment.eoqUnits, 382.099);
    assert.equal(metrics.replenishment.coverageFloorBinding, false);
    assert.equal(metrics.targetStockMilli, 528_000);
    assert.equal(metrics.reorderQuantityMilli, 336_000);
    // 528 − 200 on hand = 328 short, rounded up to 336 (28 cartons).
  });

  test('the reorder point itself is untouched by the economic model', () => {
    // (s, S) changes the order-up-to level, never the trigger level: safety stock
    // is a service-level decision, and cost optimisation must not degrade it.
    const off = metricsWith(SYSTEM_CONFIG);
    const on = metricsWith(eoqConfig);
    assert.equal(on.reorderPointMilli, off.reorderPointMilli);
    assert.equal(on.safetyStockMilli, off.safetyStockMilli);
    assert.equal(on.serviceLevelZ, off.serviceLevelZ);
  });
});
