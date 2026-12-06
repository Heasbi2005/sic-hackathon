/**
 * Deterministic prioritization.
 *
 * Urgency, financial impact, shortage impact and operational urgency stay
 * visible as separate normalized inputs; the weighted score is only a stable
 * ordering aid. The priority *class* comes from explicit rule thresholds.
 */

import { clamp, roundHalfUp } from './decimal';
import type { PriorityClass, PriorityAssessment } from './types';

export interface PriorityInputs {
  rule: string;
  class: PriorityClass;
  expiryRisk: number;
  financialExposure: number;
  shortageImpact: number;
  operationalUrgency: number;
}

const CLASS_ORDER: Record<PriorityClass, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const PRIORITY_WEIGHTS = {
  expiryRisk: 0.4,
  financialExposure: 0.3,
  shortageImpact: 0.2,
  operationalUrgency: 0.1,
} as const;

export function assessPriority(input: PriorityInputs): PriorityAssessment {
  const expiryRisk = clamp(input.expiryRisk, 0, 1);
  const financialExposure = clamp(input.financialExposure, 0, 1);
  const shortageImpact = clamp(input.shortageImpact, 0, 1);
  const operationalUrgency = clamp(input.operationalUrgency, 0, 1);
  const raw =
    PRIORITY_WEIGHTS.expiryRisk * expiryRisk +
    PRIORITY_WEIGHTS.financialExposure * financialExposure +
    PRIORITY_WEIGHTS.shortageImpact * shortageImpact +
    PRIORITY_WEIGHTS.operationalUrgency * operationalUrgency;
  return {
    class: input.class,
    score: roundHalfUp(raw * 1_000_000) / 1_000_000,
    expiryRisk,
    financialExposure,
    shortageImpact,
    operationalUrgency,
    rule: input.rule,
  };
}

export function comparePriority(a: PriorityAssessment, b: PriorityAssessment): number {
  return CLASS_ORDER[a.class] - CLASS_ORDER[b.class] || b.score - a.score;
}

export function priorityRank(value: PriorityClass): number {
  return CLASS_ORDER[value];
}

export function priorityLabel(value: PriorityClass): string {
  return value;
}
