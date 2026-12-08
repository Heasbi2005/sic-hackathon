/**
 * Regressions for defects found while auditing Phases 1-2.
 *
 * Each test names the specific wrong behaviour that existed before the fix, so
 * a future refactor that reintroduces it fails loudly.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, StockMovement, StockOutInvoice } from '../../src/types/inventory';
import { SYSTEM_CONFIG, mergeConfigs } from '../../src/intelligence/config';
import { buildSnapshot } from '../../src/intelligence/snapshot';
import { computeProductMetrics } from '../../src/intelligence/metrics';
import { computePlan, computeScenario } from '../../src/intelligence/service';
import { checkNumericGrounding } from '../../src/agent/gate/numericGuard';
import type { ReadEnvelope } from '../../src/agent/core/types';

const ANALYSIS_DATE = '2026-12-05';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000001',
    name: 'Soap',
    category: 'x',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 100,
    minStockLimit: 0,
    costPrice: 5,
    salePrice: 8,
    status: 'available',
    batches: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Product;
}

function sale(quantity: number, date: string, id: string): StockOutInvoice {
  return {
    id,
    invoiceNumber: id,
    customerName: 'c',
    date,
    status: 'confirmed',
    createdAt: `${date}T10:00:00.000Z`,
    items: [
      {
        id: `${id}-1`,
        productId: 'P1',
        productName: 'Soap',
        unit: 'piece',
        quantityMode: 'pieces',
        cartons: 0,
        pieces: quantity,
        quantity,
        piecesPerCarton: 12,
        originalUnitPrice: 8,
        discountType: 'fixed',
        discountValue: 0,
        discountPercentage: 0,
        discountAmount: 0,
        netUnitPrice: 8,
        lineSubtotal: quantity * 8,
        lineDiscount: 0,
        lineNetTotal: quantity * 8,
        returnedQuantity: 0,
        unitCostAtSale: 5,
      },
    ],
  } as StockOutInvoice;
}

function movement(overrides: Partial<StockMovement>): StockMovement {
  return {
    id: 'M1',
    type: 'initial',
    productId: 'P1',
    productCode: 'SKU-1',
    productName: 'Soap',
    quantity: 0,
    previousStock: 0,
    newStock: 0,
    reference: 'x',
    party: '',
    performedBy: 't',
    timestamp: '2026-11-06T10:00:00.000Z',
    ...overrides,
  } as StockMovement;
}

/** 10 units sold on each of the last `days` days. */
function dailySales(units: number, days: number): StockOutInvoice[] {
  const out: StockOutInvoice[] = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(`${ANALYSIS_DATE}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - d);
    out.push(sale(units, date.toISOString().slice(0, 10), `INV-${d}`));
  }
  return out;
}

describe('DEFECT 1: censored stockout days corrupt mean and variance', () => {
  // Before the fix: a product selling a flat 10/day but out of stock for 20 of
  // 30 days was reported as 3.33/day with CV 1.44 and class "Z" (erratic).
  const stockoutScenario = {
    products: [product()],
    stockOutInvoices: dailySales(10, 10),
    movements: [
      // Zero stock from the start of the window until day 21.
      movement({ id: 'M1', type: 'initial', newStock: 0, timestamp: '2026-11-06T10:00:00.000Z' }),
      movement({ id: 'M2', type: 'stock_in', quantity: 100, previousStock: 0, newStock: 100, timestamp: '2026-11-26T10:00:00.000Z' }),
    ],
  };

  test('the expected rate uses selling days, not calendar days', () => {
    const snapshot = buildSnapshot(stockoutScenario as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const item = snapshot.products[0];
    assert.equal(item.demand.stockoutDays, 20);
    assert.equal(item.demand.sellingDays, 10);
    // 100 units over 10 selling days = 10/day, not 3.33/day.
    assert.equal(item.demand.expectedDailyRateMicro, 10_000_000);
    assert.equal(item.demand.dailyRateMicro, 3_333_333, 'the raw window mean is still reported as evidence');
  });

  test('steady selling is NOT misclassified as erratic', () => {
    const snapshot = buildSnapshot(stockoutScenario as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const item = snapshot.products[0];
    assert.equal(item.demand.stdDevDailyMilli, 0, 'variance must ignore censored days');
    assert.equal(item.demand.coefficientOfVariation, 0);
    assert.equal(item.demand.variabilityClass, 'X');
  });

  test('the reorder point is based on the selling-day rate', () => {
    const snapshot = buildSnapshot(stockoutScenario as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const metrics = computeProductMetrics(snapshot.products[0], SYSTEM_CONFIG, null);
    assert.equal(metrics.dailyRate, 10);
    // Steady demand -> documented policy fallback: 7 days at 10/day = 70.
    assert.equal(metrics.safetyStockMilli, 70_000);
    assert.equal(metrics.reorderPointMilli, 70_000 + 70_000);
  });

  test('WITHOUT ledger evidence no day is treated as censored', () => {
    // Same sales, no movements. The stockout estimate is a smoke detector, not
    // evidence, so demand must not be multiplied up.
    const snapshot = buildSnapshot(
      { products: [product()], stockOutInvoices: dailySales(10, 10) } as never,
      ANALYSIS_DATE,
      SYSTEM_CONFIG,
    );
    const item = snapshot.products[0];
    assert.equal(item.demand.sellingDays, SYSTEM_CONFIG.demand.observationDays);
    assert.equal(item.demand.expectedDailyRateMicro, item.demand.dailyRateMicro);
  });

  test('treatStockoutAsSuppressed=false disables the correction', () => {
    const config = mergeConfigs({ demand: { treatStockoutAsSuppressed: false } });
    const snapshot = buildSnapshot(stockoutScenario as never, ANALYSIS_DATE, config);
    const item = snapshot.products[0];
    // `stockoutDays` feeds data-quality classification only, so disabling
    // suppression zeroes it (no day is treated as censored) rather than leaving
    // a count the policy would otherwise use.
    assert.equal(item.demand.stockoutDays, 0);
    assert.equal(item.demand.sellingDays, SYSTEM_CONFIG.demand.observationDays);
    assert.equal(item.demand.expectedDailyRateMicro, item.demand.dailyRateMicro);
  });
});

describe('DEFECT 2: scenario summary contradicted its own action list', () => {
  test('actionsByCondition is rebuilt when replenishment is withheld', () => {
    const data = {
      products: [product({ quantity: 5, minStockLimit: 10 })],
      stockOutInvoices: [sale(600, '2026-12-01', 'S1')],
    };
    const options = { tenantId: 'T', createdBy: 'u', planId: 'p', analysisDate: ANALYSIS_DATE };
    const base = computePlan(data as never, options);
    assert.ok(base.actions.some((a) => a.actionType === 'replenish'), 'precondition: a replenishment exists');

    const scenario = computeScenario(data as never, { stopReplenishmentFor: ['P1'] }, { ...options, planId: 's' }, base);
    assert.equal(scenario.scenarioPlan.actions.length, 0);
    assert.equal(scenario.scenarioPlan.summary.actionsProposed, 0);
    // Before the fix this still said { replenishment_shortage: 1 }.
    assert.deepEqual(scenario.scenarioPlan.summary.actionsByCondition, {});
  });
});

describe('DEFECT 3: numeric guard counted dates and articles as claims', () => {
  const read: ReadEnvelope = {
    ok: true,
    mode: 'read',
    tool: 'intelligence.get_plan',
    result: { quantity: 617, price: 7.78 },
  };

  test('English month + day is a date, not a quantity', () => {
    const result = checkNumericGrounding('Scheduled for December 8.', [read]);
    assert.equal(result.ok, true);
    assert.equal(result.checked, 0);
  });

  test('the Arabic article applied to a count is not a quantity', () => {
    const result = checkNumericGrounding('الـ 3 منتجات تحتاج مراجعة', [read]);
    assert.equal(result.ok, true);
  });

  test('a rounded quoted value is accepted but a different integer is not', () => {
    const precise: ReadEnvelope = { ok: true, mode: 'read', tool: 'x', result: { v: 3856.25 } };
    assert.equal(checkNumericGrounding('القيمة 3856 جنيه', [precise]).ok, true);
    assert.equal(checkNumericGrounding('القيمة 3857 جنيه', [precise]).ok, false);
  });

  test('tolerance is half of the last displayed digit', () => {
    // 99.9 displayed as "100" is honest rounding and must be accepted; 99.9
    // displayed as "97" is not. The guard must not be so strict that normal
    // display rounding fails, nor so loose that any integer passes.
    const nearMiss: ReadEnvelope = { ok: true, mode: 'read', tool: 'x', result: { v: 99.9 } };
    assert.equal(checkNumericGrounding('اطلب 100 وحدة', [nearMiss]).ok, true);
    assert.equal(checkNumericGrounding('اطلب 97 وحدة', [nearMiss]).ok, false);
    // Two decimals shown demands two-decimal agreement.
    assert.equal(checkNumericGrounding('القيمة 99.9', [nearMiss]).ok, true);
    assert.equal(checkNumericGrounding('القيمة 99.94', [nearMiss]).ok, false);
  });
});
