/**
 * tests/intelligence/metric-dictionary.test.ts
 *
 * The audit finding: `financial.potentialRecoveryCents` means a different thing
 * per action type — sales revenue for a markdown, a supplier refund for a return,
 * gross profit for a replenishment — and `plan.summary.totalPotentialRecoveryCents`
 * summed all of them into one number that the UI printed as «استرداد متوقع».
 *
 * Adding revenue to profit to cash produces a number that means nothing. These
 * tests exist so that cannot come back:
 *
 *   - every metric declares its kind, and only same-kind values are tallied;
 *   - a value that cannot be computed is null with a reason, never 0;
 *   - a purchase cost is never labelled revenue and an expected sale is never
 *     labelled profit.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  METRICS,
  metricForAction,
  summarizeMoney,
  PRIMARY_METRIC_FOR_ACTION,
} from '../../src/intelligence/metricDictionary';
import type { InventoryPlanAction } from '../../src/intelligence/types';

/** Build a minimal action of a given type; only the fields the metrics read. */
function action(overrides: Partial<InventoryPlanAction> & { actionType: any }): InventoryPlanAction {
  return {
    id: overrides.id ?? `act-${overrides.actionType}`,
    planId: 'plan-1',
    productId: 'p1',
    productName: 'شيبسي',
    sku: 'CHP-1',
    category: 'مقرمشات',
    batchId: null,
    batchNumber: null,
    warehouseId: null,
    condition: 'overstock',
    priority: { class: 'medium', score: 0.4, rule: 'R', expiryRisk: 0, shortageImpact: 0, financialExposure: 0, operationalUrgency: 0 },
    status: 'proposed',
    proposedQuantityMilli: 57000,
    proposedPriceCents: 945,
    financial: {
      inventoryValueAtRiskCents: 0,
      potentialRecoveryCents: 0,
      netBenefitCents: 0,
      benefitBasis: 'conditional_unknown_demand',
      operatingCostCents: 0,
      avoidedLossCents: 0,
      currentPriceCents: 1100,
      unitCostCents: null,
      minimumPriceCents: null,
      proposedPriceCents: 945,
      proposedDiscountPct: 14.1,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'unknown',
      notes: [],
    },
    evidence: [],
    calculationTrace: { formula: '', inputs: [], result: '', precision: '' },
    assumptions: [],
    dataQuality: 'validated',
    approvalRequired: false,
    executionSupported: false,
    executionNote: '',
    sourceState: { productAvailableMilli: 57000, productPriceCents: 1100, productCostCents: null, batchRemainingMilli: null, batchExpiryDate: null },
    ...overrides,
  } as InventoryPlanAction;
}

describe('every metric declares what kind of money it is', () => {
  test('no metric is left untyped', () => {
    for (const [key, definition] of Object.entries(METRICS)) {
      assert.ok(definition.kind, `${key} has no kind`);
      assert.ok(definition.labelAr.length > 0, `${key} has no Arabic label`);
      assert.ok(definition.formulaAr.length > 0, `${key} has no formula`);
    }
  });

  test('a purchase cost is a cost, never revenue', () => {
    assert.equal(METRICS.purchaseCost.kind, 'cost');
  });

  test('an expected sale is revenue, not profit', () => {
    assert.equal(METRICS.expectedSalesRevenue.kind, 'revenue');
    assert.equal(METRICS.potentialSalesValue.kind, 'revenue');
  });

  test('gross profit is its own kind', () => {
    assert.equal(METRICS.grossProfitAtRisk.kind, 'profit');
  });

  test('a supplier refund is the only figure claimed as cash', () => {
    const cash = Object.values(METRICS).filter(metric => metric.kind === 'cash');
    assert.deepEqual(cash.map(metric => metric.key), ['supplierRefund']);
  });

  test('book value is never described as receivable', () => {
    assert.match(METRICS.inventoryBookValue.descriptionAr, /ليست مبلغاً ستحصل عليه/);
  });
});

describe('deriving a value for one action', () => {
  test('a markdown yields revenue from the expected quantity', () => {
    const value = metricForAction(
      action({
        actionType: 'price_reduction',
        financial: { ...action({ actionType: 'price_reduction' }).financial, potentialRecoveryCents: 53865 },
      }),
      'expectedSalesRevenue',
    );
    assert.equal(value.kind, 'revenue');
    assert.equal(value.cents, 53865);
  });

  test('a replenishment yields a PURCHASE COST, not recovery', () => {
    const value = metricForAction(
      action({
        actionType: 'replenish',
        proposedQuantityMilli: 12000,
        financial: { ...action({ actionType: 'replenish' }).financial, unitCostCents: 11000 },
      }),
      'purchaseCost',
    );
    assert.equal(value.kind, 'cost');
    assert.equal(value.cents, 132000, '12 × 110.00 should be 1,320.00');
  });

  test('a missing unit cost means the purchase cost is unavailable, NOT zero', () => {
    const value = metricForAction(
      action({ actionType: 'replenish', financial: { ...action({ actionType: 'replenish' }).financial, unitCostCents: null } }),
      'purchaseCost',
    );
    assert.equal(value.cents, null, 'a missing cost was reported as zero');
    assert.match(String(value.unavailableReasonAr), /تكلفة شراء الوحدة غير مسجلة/);
  });

  test('a missing selling price means potential sales value is unavailable', () => {
    const value = metricForAction(
      action({ actionType: 'price_reduction', financial: { ...action({ actionType: 'price_reduction' }).financial, currentPriceCents: null } }),
      'potentialSalesValue',
    );
    assert.equal(value.cents, null);
    assert.match(String(value.unavailableReasonAr), /سعر البيع الحالي غير مسجل/);
  });

  test('gross profit is unavailable when either input is missing', () => {
    const noCost = metricForAction(
      action({ actionType: 'replenish', financial: { ...action({ actionType: 'replenish' }).financial, currentPriceCents: 1100, unitCostCents: null } }),
      'grossProfitAtRisk',
    );
    assert.equal(noCost.cents, null);
    assert.match(String(noCost.unavailableReasonAr), /سعر البيع وتكلفة الشراء/);
  });

  test('a metric is refused for an action type it does not describe', () => {
    const value = metricForAction(action({ actionType: 'quarantine_disposal' }), 'purchaseCost');
    assert.equal(value.cents, null);
    assert.match(String(value.unavailableReasonAr), /لا ينطبق/);
  });
});

describe('the plan money summary is disjoint, never one number', () => {
  const markdown = action({
    id: 'a-markdown',
    actionType: 'price_reduction',
    financial: { ...action({ actionType: 'price_reduction' }).financial, potentialRecoveryCents: 53865 },
  });
  const replenish = action({
    id: 'a-replenish',
    productName: 'نسكافيه',
    actionType: 'replenish',
    proposedQuantityMilli: 12000,
    financial: { ...action({ actionType: 'replenish' }).financial, unitCostCents: 11000 },
  });
  const supplierReturn = action({
    id: 'a-return',
    productName: 'عصير',
    actionType: 'supplier_return',
    financial: { ...action({ actionType: 'supplier_return' }).financial, potentialRecoveryCents: 45000 },
  });

  test('revenue, cost and cash are reported in separate groups', () => {
    const summary = summarizeMoney([markdown, replenish, supplierReturn]);
    const keys = summary.tallies.map(tally => tally.metricKey).sort();
    assert.deepEqual(keys, ['expectedSalesRevenue', 'purchaseCost', 'supplierRefund']);

    const kinds = new Set(summary.tallies.map(tally => tally.kind));
    assert.ok(kinds.has('revenue'));
    assert.ok(kinds.has('cost'));
    assert.ok(kinds.has('cash'));
  });

  test('there is no way to obtain a single merged total', () => {
    const summary = summarizeMoney([markdown, replenish, supplierReturn]);
    // No field named total/recovery exists; each tally stands alone.
    assert.equal((summary as any).total, undefined);
    assert.equal((summary as any).totalCents, undefined);
    assert.equal(summary.tallies.length, 3);
  });

  test('each tally carries the action ids so the total is auditable', () => {
    const summary = summarizeMoney([markdown, replenish]);
    const revenue = summary.tallies.find(tally => tally.kind === 'revenue')!;
    assert.deepEqual(revenue.actionIds, ['a-markdown']);
    const cost = summary.tallies.find(tally => tally.kind === 'cost')!;
    assert.deepEqual(cost.actionIds, ['a-replenish']);
  });

  test('same-kind values add up', () => {
    const second = action({
      id: 'a-markdown-2',
      actionType: 'price_reduction',
      financial: { ...action({ actionType: 'price_reduction' }).financial, potentialRecoveryCents: 10000 },
    });
    const summary = summarizeMoney([markdown, second]);
    const revenue = summary.tallies.find(tally => tally.kind === 'revenue')!;
    assert.equal(revenue.cents, 63865);
    assert.deepEqual(revenue.actionIds, ['a-markdown', 'a-markdown-2']);
  });

  test('an unpriceable action is listed, not counted as zero', () => {
    const noCost = action({
      id: 'a-nocost',
      actionType: 'replenish',
      financial: { ...action({ actionType: 'replenish' }).financial, unitCostCents: null },
    });
    const summary = summarizeMoney([noCost]);
    assert.equal(summary.tallies.length, 0, 'an unavailable value was included in a total');
    assert.equal(summary.unavailable.length, 1);
    assert.equal(summary.unavailable[0].actionId, 'a-nocost');
    assert.match(summary.unavailable[0].reasonAr, /تكلفة/);
    assert.equal(summary.incomplete, true);
  });

  test('ordering is deterministic', () => {
    const first = summarizeMoney([markdown, replenish, supplierReturn]);
    const second = summarizeMoney([markdown, replenish, supplierReturn]);
    assert.deepEqual(first, second);
  });

  test('every action type maps to a metric', () => {
    for (const type of [
      'price_reduction',
      'supplier_return',
      'warehouse_transfer',
      'replenish',
      'stop_replenishment',
      'quarantine_disposal',
      'promotion_review',
      'margin_review',
      'hold_review',
    ]) {
      assert.ok(PRIMARY_METRIC_FOR_ACTION[type], `${type} has no primary metric`);
    }
  });
});
