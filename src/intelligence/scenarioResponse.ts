import type { PlanSummary } from './types';

type ScenarioSummary = Pick<PlanSummary, 'actionsProposed' | 'totalInventoryValueAtRiskCents'>;

export interface ScenarioDisplayResult {
  basePlanId: string | null;
  persisted: false;
  assumptions: string[];
  scenarioPlan: { summary: ScenarioSummary };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isScenarioDisplayResult(value: unknown): value is ScenarioDisplayResult {
  if (!isRecord(value)) return false;
  if (value.persisted !== false || (typeof value.basePlanId !== 'string' && value.basePlanId !== null)) return false;
  if (!Array.isArray(value.assumptions) || !value.assumptions.every(item => typeof item === 'string')) return false;
  if (!isRecord(value.scenarioPlan) || !isRecord(value.scenarioPlan.summary)) return false;

  const summary = value.scenarioPlan.summary;
  return (
    typeof summary.actionsProposed === 'number' &&
    Number.isSafeInteger(summary.actionsProposed) &&
    typeof summary.totalInventoryValueAtRiskCents === 'number' &&
    Number.isSafeInteger(summary.totalInventoryValueAtRiskCents)
  );
}
