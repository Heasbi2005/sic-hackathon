/**
 * Phase 2 — the plan service must be the single source of truth.
 *
 * The REST handler and the agent's `intelligence.*` tools both compute plans
 * through `src/intelligence/service.ts`. These tests pin the properties that
 * make that safe: the same data yields the same plan hash regardless of the
 * caller-supplied plan id, scenarios never persist, and the summary shape the
 * assistant quotes is complete enough to explain a decision.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, StockOutInvoice } from '../../src/types/inventory';
import {
  computePlan,
  computeScenario,
  planSummaryOf,
  toPlanInput,
  type PlanningData,
} from '../../src/intelligence/service';

const ANALYSIS_DATE = '2026-12-05';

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
    quantity: 5,
    minStockLimit: 10,
    costPrice: 6.25,
    salePrice: 8,
    location: 'main',
    status: 'available',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function sale(quantity: number, id: string, date = '2026-12-01'): StockOutInvoice {
  return {
    id,
    invoiceNumber: id,
    customerName: 'Customer',
    date,
    items: [
      {
        id: `${id}-1`,
        productId: 'P1',
        productName: 'Orange Juice 1L',
        productCode: 'SKU-1',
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
        unitCostAtSale: 6.25,
      },
    ],
    itemsCount: 1,
    totalPieces: quantity,
    subtotal: quantity * 8,
    discount: 0,
    tax: 0,
    total: quantity * 8,
    status: 'confirmed',
    createdAt: `${date}T10:00:00.000Z`,
  } as StockOutInvoice;
}

const data: PlanningData = {
  products: [product()],
  stockOutInvoices: [sale(600, 'S1')],
};

const options = {
  tenantId: 'T1',
  createdBy: 'staff@example.com',
  planId: 'plan-a',
  analysisDate: ANALYSIS_DATE,
};

describe('plan service', () => {
  test('adapts loose collections into typed engine input', () => {
    const input = toPlanInput(data, options);
    assert.equal(input.analysisDate, ANALYSIS_DATE);
    assert.equal(input.tenantId, 'T1');
    assert.equal(input.data.products?.length, 1);
    assert.equal(input.data.movements?.length, 0, 'absent collections become empty arrays');
  });

  test('is deterministic and independent of the plan id', () => {
    const a = computePlan(data, options);
    const b = computePlan(data, { ...options, planId: 'plan-b' });
    assert.equal(a.planHash, b.planHash);
    assert.notEqual(a.id, b.id, 'the id is metadata, not decision content');
  });

  test('never reads the clock: the same analysis date always reproduces the plan', () => {
    const first = computePlan(data, options);
    const second = computePlan(data, options);
    assert.equal(first.planHash, second.planHash);
    assert.equal(first.analysisDate, ANALYSIS_DATE);
  });

  test('the summary the assistant quotes carries every version stamp', () => {
    const summary = planSummaryOf(computePlan(data, options));
    assert.ok(summary.planHash);
    assert.ok(summary.snapshotHash);
    assert.equal(summary.rulesetVersion, 'rules-2026-12-09.3');
    assert.equal(summary.algorithmVersion, 'engine-1.4.0');
    assert.equal(summary.calculationVersion, 'math-1.4.0');
    assert.ok(summary.summary.actionsProposed > 0);
  });

  test('scenarios are computed but never persisted', () => {
    const base = computePlan(data, options);
    const scenario = computeScenario(
      data,
      { additionalOrderUnits: [{ productId: 'P1', units: 500 }] },
      { ...options, planId: 'scenario-a' },
      base,
    );
    assert.equal(scenario.persisted, false);
    assert.equal(scenario.basePlanId, base.id);
    assert.ok(scenario.assumptions.length > 0);
    // Extra stock must reduce the replenishment need.
    const baseOrder = base.actions.find((action) => action.actionType === 'replenish');
    const scenarioOrder = scenario.scenarioPlan.actions.find((action) => action.actionType === 'replenish');
    assert.ok(
      (scenarioOrder?.proposedQuantityMilli ?? 0) < (baseOrder?.proposedQuantityMilli ?? 0),
      'adding stock cannot increase the recommended order',
    );
  });

  test('a scenario over different data changes the hash', () => {
    const base = computePlan(data, options);
    const changed = computePlan(
      { ...data, stockOutInvoices: [sale(600, 'S1'), sale(120, 'S2', '2026-12-02')] },
      options,
    );
    assert.notEqual(base.planHash, changed.planHash);
  });
});
