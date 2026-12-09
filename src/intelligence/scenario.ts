/**
 * Hypothetical scenario analysis. Runs the same deterministic engine over a
 * modified in-memory copy of the source data. Never writes inventory.
 */

import { compareIds, roundHalfUp, toCents } from './decimal';
import { summarizeMoney } from './metricDictionary';
import { computePlanHash, generatePlan, type PlanBuildInput } from './plan';
import { comparePriority } from './priority';
import type { InventoryPlan, ScenarioRequest, ScenarioResult } from './types';

export function runScenario(
  request: ScenarioRequest,
  build: PlanBuildInput,
  basePlan: InventoryPlan | null,
  newPlanId: string,
): ScenarioResult {
  const data = structuredClone(build.data);
  const assumptions: string[] = [
    'Scenario results are hypothetical and are not persisted as an operational plan.',
    'No demand elasticity or sales uplift is assumed for price changes.',
  ];

  for (const change of request.priceChangePct || []) {
    const product = data.products.find(item => item.id === change.productId);
    if (!product) continue;
    const pct = Math.max(-90, Math.min(90, Number(change.pct) || 0));
    const next = roundHalfUp(toCents(product.salePrice) * (1 + pct / 100));
    product.salePrice = next / 100;
    assumptions.push(`Product ${product.name}: selling price adjusted by ${pct}% (scenario only).`);
  }
  for (const order of request.additionalOrderUnits || []) {
    const product = data.products.find(item => item.id === order.productId);
    if (!product) continue;
    const units = Math.max(0, Math.floor(Number(order.units) || 0));
    product.quantity = Number(product.quantity || 0) + units;
    assumptions.push(`Product ${product.name}: +${units} units treated as available immediately (no lead time).`);
  }
  if ((request.additionalOrderUnits || []).length) {
    assumptions.push('Incoming order quantity is treated as on-hand for the scenario; this differs from real receiving.');
  }

  const scenarioPlan = generatePlan({ ...build, data, planId: newPlanId });
  const stop = new Set(request.stopReplenishmentFor || []);
  if (stop.size) {
    scenarioPlan.actions = scenarioPlan.actions
      .filter(action => !(action.actionType === 'replenish' && stop.has(action.productId)))
      .sort(
        (a, b) =>
          comparePriority(a.priority, b.priority) ||
          compareIds(a.productId, b.productId) ||
          compareIds(String(a.batchId || ''), String(b.batchId || '')),
      );
    // Rebuild the whole summary from the filtered action list. Recomputing only
    // some fields left `actionsByCondition` describing actions that no longer
    // exist (e.g. actionsProposed 0 while the breakdown still listed a
    // replenishment), which made the scenario report internally inconsistent.
    const actionsByCondition: Record<string, number> = {};
    for (const action of scenarioPlan.actions) {
      actionsByCondition[action.condition] = (actionsByCondition[action.condition] || 0) + 1;
    }
    scenarioPlan.summary = {
      ...scenarioPlan.summary,
      actionsProposed: scenarioPlan.actions.length,
      actionsByCondition,
      productsRequiringAttention: new Set(scenarioPlan.actions.map(action => action.productId)).size,
      criticalIssues: scenarioPlan.actions.filter(action => action.priority.class === 'critical').length,
      totalInventoryValueAtRiskCents: scenarioPlan.actions.reduce((sum, action) => sum + action.financial.inventoryValueAtRiskCents, 0),
      money: summarizeMoney(scenarioPlan.actions),
      totalNetBenefitCents: scenarioPlan.actions.reduce((sum, action) => sum + action.financial.netBenefitCents, 0),
    };
    scenarioPlan.planHash = computePlanHash(scenarioPlan);
    assumptions.push('Replenishment actions were withheld for the selected products.');
  }

  return {
    scenarioPlan,
    basePlanId: basePlan?.id || null,
    deltas: {
      actionsProposed: scenarioPlan.summary.actionsProposed - (basePlan?.summary.actionsProposed || 0),
      inventoryValueAtRiskCents:
        scenarioPlan.summary.totalInventoryValueAtRiskCents - (basePlan?.summary.totalInventoryValueAtRiskCents || 0),
      // Durations of money deltas per kind are reported as counts of affected
      // actions rather than as a mixed total; the previous single delta added
      // revenue to profit. See metricDictionary.ts.
      pricedActions:
        scenarioPlan.summary.money.tallies.reduce((sum, tally) => sum + tally.actionIds.length, 0) -
        (basePlan?.summary.money.tallies.reduce((sum, tally) => sum + tally.actionIds.length, 0) || 0),
      netBenefitCents:
        scenarioPlan.summary.totalNetBenefitCents - (basePlan?.summary.totalNetBenefitCents || 0),
    },
    assumptions,
    persisted: false,
  };
}
