import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioComparisonDelta } from '../../src/intelligence/scenarioComparison';
import { isScenarioDisplayResult } from '../../src/intelligence/scenarioResponse';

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
