import type { PlanSummary } from './types';

type ScenarioSummaryMetrics = Pick<PlanSummary, 'actionsProposed' | 'totalInventoryValueAtRiskCents'>;

export interface ScenarioComparisonDelta {
  actionsProposed: number;
  inventoryValueAtRiskCents: number;
}

export function scenarioComparisonDelta(
  base: ScenarioSummaryMetrics,
  alternative: ScenarioSummaryMetrics
): ScenarioComparisonDelta {
  return {
    actionsProposed: alternative.actionsProposed - base.actionsProposed,
    inventoryValueAtRiskCents:
      alternative.totalInventoryValueAtRiskCents - base.totalInventoryValueAtRiskCents,
  };
}
