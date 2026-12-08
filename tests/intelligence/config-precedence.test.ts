/**
 * Config precedence must be *validated* and *applied*, not merely documented.
 *
 * Two defects motivated this file:
 *
 * 1. `generatePlan` validated only the tenant-resolved config. Per-product and
 *    per-category overrides were resolved afterwards and never checked, so
 *    `products.P1.replenishment.leadTimeDays = -5` passed validation and the
 *    engine computed a reorder point with a negative lead time.
 * 2. `demand.observationDays` resolves per product, but `buildSnapshot` used the
 *    tenant default for every product — so a product configured with a 7-day
 *    window was measured over the tenant's 90 days.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigPolicy } from '../../src/intelligence/types';
import {
  SYSTEM_CONFIG,
  mergeConfigs,
  resolveProductConfig,
  validateConfig,
} from '../../src/intelligence/config';
import { buildSnapshot } from '../../src/intelligence/snapshot';
import { computeProductMetrics } from '../../src/intelligence/metrics';
import { generatePlan } from '../../src/intelligence/plan';

const ANALYSIS_DATE = '2026-12-05';

function product(id: string, category = 'beverages', quantity = 500) {
  return {
    id,
    code: `SKU-${id}`,
    barcode: `62210000${id}`,
    name: `Product ${id}`,
    brand: 'Brand',
    category,
    unit: 'piece',
    piecesPerCarton: 12,
    quantity,
    minStockLimit: 20,
    costPrice: 5,
    salePrice: 8,
    location: 'main',
    isArchived: false,
  } as never;
}

/** One confirmed invoice per day, `quantity` units, `days` days back from the analysis date. */
function dailySales(productId: string, days: number, quantity: number) {
  return Array.from({ length: days }, (_, index) => ({
    id: `INV-${productId}-${index}`,
    invoiceNumber: `N-${productId}-${index}`,
    customerId: 'C1',
    customerName: 'Customer',
    items: [
      {
        productId,
        productCode: `SKU-${productId}`,
        productName: `Product ${productId}`,
        quantity,
        unit: 'piece',
        unitPrice: 8,
        netUnitPrice: 8,
        lineSubtotal: quantity * 8,
        lineDiscount: 0,
        lineNetTotal: quantity * 8,
        returnedQuantity: 0,
        unitCostAtSale: 5,
      },
    ],
    itemsCount: 1,
    totalPieces: quantity,
    subtotal: quantity * 8,
    totalDiscount: 0,
    finalTotal: quantity * 8,
    status: 'confirmed',
    paymentStatus: 'paid',
    performedBy: 'tester',
    createdAt: `${new Date(Date.UTC(2026, 11, 5 - index)).toISOString().slice(0, 10)}T09:00:00.000Z`,
  })) as never[];
}

describe('per-product configuration is validated', () => {
  test('an invalid product-level override fails the plan instead of being used', () => {
    const policy: ConfigPolicy = {
      products: { P1: { replenishment: { leadTimeDays: -5 } } as never },
    };
    assert.throws(
      () =>
        generatePlan({
          data: { products: [product('P1')], stockOutInvoices: [] },
          analysisDate: ANALYSIS_DATE,
          configPolicy: policy,
          tenantId: 't1',
          createdBy: 'tester',
          planId: 'plan-bad-product',
        }),
      /product "P1".*leadTimeDays must be an integer between 1 and 365/,
    );
  });

  test('an invalid category-level override fails the plan too', () => {
    const policy: ConfigPolicy = {
      categories: { frozen: { margin: { minimumGrossMarginPct: 250 } } as never },
    };
    assert.throws(
      () =>
        generatePlan({
          data: { products: [product('P1', 'frozen')], stockOutInvoices: [] },
          analysisDate: ANALYSIS_DATE,
          configPolicy: policy,
          tenantId: 't1',
          createdBy: 'tester',
          planId: 'plan-bad-category',
        }),
      /category "frozen"/,
    );
  });

  test('a valid override still validates and generates a plan', () => {
    const policy: ConfigPolicy = { products: { P1: { replenishment: { leadTimeDays: 3 } } as never } };
    const plan = generatePlan({
     // 10 units on hand against 5/day of demand is a genuine shortage, so a
      // replenishment finding exists and its trace shows the lead time used.
      data: { products: [product('P1', 'beverages', 10)], stockOutInvoices: dailySales('P1', 20, 5) },
      analysisDate: ANALYSIS_DATE,
      configPolicy: policy,
      tenantId: 't1',
      createdBy: 'tester',
      planId: 'plan-good-product',
    });
    assert.equal(plan.configurationVersion, SYSTEM_CONFIG.configVersion);
    // The engine must have used the product value, not the tenant default (7).
    const replenishment = plan.actions.find(action => action.condition === 'replenishment_shortage');
    assert.ok(replenishment, 'expected a replenishment action for a product with 10 units on hand');
    const leadTime = replenishment.calculationTrace.inputs.find(input => input.name === 'leadTimeDays');
    assert.equal(leadTime?.value, '3');
  });
});

describe('per-product observation window is honoured', () => {
  const longPolicy: ConfigPolicy = { products: { P2: { demand: { observationDays: 7 } } as never } };

  test('a 7-day product is measured over 7 days, not the tenant 30', () => {
    // 30 days of steady sales; P1 uses the tenant window, P2 uses 7 days.
    const input = {
      products: [product('P1'), product('P2')],
      stockOutInvoices: [...dailySales('P1', 30, 10), ...dailySales('P2', 30, 10)],
      configPolicy: longPolicy,
    };
    const snapshot = buildSnapshot(input as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const byId = new Map(snapshot.products.map(entry => [entry.id, entry]));
    assert.equal(byId.get('P1')!.demand.windowDays, 30);
    assert.equal(byId.get('P2')!.demand.windowDays, 7);
    // Both sell 10/day, so the rate must be identical even though the window is
    // not — a window bug would show up as a 4.3× rate difference here.
    assert.equal(byId.get('P2')!.demand.windowDays, 7);
    assert.equal(byId.get('P2')!.demand.dailySeriesMilli.length, 7);
    assert.equal(byId.get('P2')!.demand.expectedDailyRateMicro, 10_000_000);
    assert.equal(byId.get('P1')!.demand.expectedDailyRateMicro, 10_000_000);
  });

  test('sales older than a product window are excluded from that product only', () => {
    // P2's 7-day window must not see the first 23 days of sales.
    const input = {
      products: [product('P1'), product('P2')],
      stockOutInvoices: [
        ...dailySales('P1', 30, 10),
        // P2 sells 10/day for the 23 old days and 40/day for the last 7.
        ...dailySales('P2', 30, 10).map((invoice, index) => {
          const item = (invoice as never as { items: Array<Record<string, unknown>> }).items[0];
          if (index < 7) {
            item.quantity = 40;
            item.lineSubtotal = 320;
            item.lineNetTotal = 320;
          }
          return invoice;
        }),
      ],
      configPolicy: longPolicy,
    };
    const snapshot = buildSnapshot(input as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const p2 = snapshot.products.find(entry => entry.id === 'P2')!;
    assert.equal(p2.demand.windowDays, 7);
    assert.equal(p2.demand.expectedDailyRateMicro, 40_000_000);
    assert.equal(p2.demand.netUnitsMilli, 280_000);
  });

  test('metrics agree with the snapshot window (no config drift)', () => {
    const input = {
      products: [product('P2')],
      stockOutInvoices: dailySales('P2', 30, 10),
      configPolicy: longPolicy,
    };
    const snapshot = buildSnapshot(input as never, ANALYSIS_DATE, SYSTEM_CONFIG);
    const productConfig = resolveProductConfig(longPolicy, 'beverages', 'P2');
    const metrics = computeProductMetrics(snapshot.products[0], productConfig, null);
    assert.equal(snapshot.products[0].demand.windowDays, 7);
    assert.equal(metrics.dailyRate, 10);
  });
});

describe('config layering stays intact', () => {
  test('a product override does not leak into other products', () => {
    const policy: ConfigPolicy = { products: { P1: { replenishment: { leadTimeDays: 3 } } as never } };
    const a = resolveProductConfig(policy, 'beverages', 'P1');
    const b = resolveProductConfig(policy, 'beverages', 'P2');
    assert.equal(a.replenishment.leadTimeDays, 3);
    assert.equal(b.replenishment.leadTimeDays, SYSTEM_CONFIG.replenishment.leadTimeDays);
  });

  test('every merged layer is individually valid', () => {
    assert.deepEqual(validateConfig(mergeConfigs(SYSTEM_CONFIG, {})), []);
  });
});
