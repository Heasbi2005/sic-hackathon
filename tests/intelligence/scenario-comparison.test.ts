import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scenarioComparisonDelta,
  buildScenarioProductInsights,
  localizeScenarioAssumption,
  buildScenarioVerdict,
} from '../../src/intelligence/scenarioComparison';
import { isScenarioDisplayResult } from '../../src/intelligence/scenarioResponse';
import type { InventoryPlanAction } from '../../src/intelligence/types';

function mockReplenish(productId: string, name: string, qtyPieces: number): InventoryPlanAction {
  return {
    id: `act-${productId}`,
    planId: 'p1',
    productId,
    productName: name,
    sku: 'SKU-1',
    category: 'Snacks',
    batchId: null,
    batchNumber: null,
    warehouseId: null,
    condition: 'replenishment_shortage',
    actionType: 'replenish',
    priority: { class: 'high', score: 0.7, expiryRisk: 0, financialExposure: 0.5, shortageImpact: 0.7, operationalUrgency: 0.7, rule: 'R1' },
    status: 'proposed',
    proposedQuantityMilli: qtyPieces * 1000,
    proposedPriceCents: null,
    financial: {
      inventoryValueAtRiskCents: 10000,
      potentialRecoveryCents: 5000,
      netBenefitCents: 5000,
      benefitBasis: 'modeled',
      operatingCostCents: 0,
      avoidedLossCents: 0,
      currentPriceCents: 2000,
      unitCostCents: 1500,
      minimumPriceCents: null,
      proposedPriceCents: null,
      proposedDiscountPct: null,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'modeled',
      notes: [],
    },
    evidence: [],
    calculationTrace: { formula: 'S - IP', inputs: [], result: String(qtyPieces), precision: 'milli' },
    assumptions: [],
    dataQuality: 'validated',
    approvalRequired: false,
    executionSupported: false,
    executionNote: '',
    sourceState: { productAvailableMilli: 10000, productPriceCents: 2000, productCostCents: 1500, batchRemainingMilli: null, batchExpiryDate: null },
  };
}

test('scenario comparison reports proposed-action and inventory-risk deltas separately', () => {
  const delta = scenarioComparisonDelta(
    { actionsProposed: 4, totalInventoryValueAtRiskCents: 123450 },
    { actionsProposed: 2, totalInventoryValueAtRiskCents: 97500 }
  );

  assert.deepEqual(delta, { actionsProposed: -2, inventoryValueAtRiskCents: -25950 });
});

test('scenario response validation accepts only non-persisted results with display metrics', () => {
  assert.equal(isScenarioDisplayResult({
    basePlanId: 'plan-1',
    persisted: false,
    assumptions: ['Immediate availability'],
    scenarioPlan: { summary: { actionsProposed: 2, totalInventoryValueAtRiskCents: 4500 } },
  }), true);
  assert.equal(isScenarioDisplayResult({
    basePlanId: 'plan-1',
    persisted: true,
    assumptions: [],
    scenarioPlan: { summary: { actionsProposed: 2, totalInventoryValueAtRiskCents: 4500 } },
  }), false);
  assert.equal(isScenarioDisplayResult({ scenarioPlan: {} }), false);
});

test('buildScenarioProductInsights surfaces quantity reductions even when total action count stays identical', () => {
  const base = [mockReplenish('p-chips', 'شيبسي عائلي', 120)];
  const alt = [mockReplenish('p-chips', 'شيبسي عائلي', 90)];
  const insights = buildScenarioProductInsights(base, alt, new Set(['p-chips']));

  assert.equal(insights.length, 1);
  assert.equal(insights[0].status, 'qty_reduced');
  assert.equal(insights[0].baseQty, 120);
  assert.equal(insights[0].altQty, 90);
  assert.equal(insights[0].qtyDelta, -30);
  assert.match(insights[0].headlineAr, /120.*90/);
  assert.match(insights[0].adviceAr, /لسه محتاج 90 قطعة/);

  const verdict = buildScenarioVerdict(insights, 'ar');
  assert.equal(verdict.tone, 'success');
  assert.match(verdict.title, /120.*90/);
});

test('buildScenarioProductInsights explains why a tested change had no effect instead of saying nothing changed', () => {
  const base = [mockReplenish('p-chips', 'شيبسي عائلي', 120)];
  const alt = [mockReplenish('p-chips', 'شيبسي عائلي', 120)];
  const insights = buildScenarioProductInsights(base, alt, new Set(['p-chips']));

  assert.equal(insights.length, 1);
  assert.equal(insights[0].status, 'unchanged');
  assert.match(insights[0].adviceAr, /جرّب كمية أكبر/);
});

test('localizeScenarioAssumption translates engine assumption lines into Arabic cleanly', () => {
  const ar = localizeScenarioAssumption(
    'Product شيبسي عائلي: +30 units treated as available immediately (no lead time).',
    'ar',
  );
  assert.match(ar, /شيبسي عائلي/);
  assert.match(ar, /30 قطعة/);
  assert.doesNotMatch(ar, /treated as available/);
});
