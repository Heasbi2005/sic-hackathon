/**
 * Deterministic prioritization.
 *
 * ## What the score is, and what it is not
 *
 * `class` comes from explicit rule thresholds and is what actually ranks
 * actions: selection inside a product's stock pool is lexicographic on class,
 * condition and id (`actions.ts`), never on the weighted score.
 *
 * The weighted score `0.4·expiry + 0.3·exposure + 0.2·shortage + 0.1·ops` is a
 * **display-only** summary of four normalised inputs. It is not a value function
 * with elicited trade-offs, so it must not drive decisions — presenting
 * hand-picked weights as a priority that decides anything would be an
 * unjustifiable parameter in an audit.
 *
 * Because it is display-only it is deliberately **excluded from the action
 * ordering**: ordering on it would make the display value rank actions, which is
 * exactly the confusion this separation exists to prevent. See
 * `OR_UPGRADE_PLAN.md` §2.6.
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

/**
 * Display order for actions: priority class only.
 *
 * The weighted score is intentionally **not** a tie-break here. Consumers add
 * their own deterministic tie-breaks (condition, product id, batch id) so the
 * order is fully specified by auditable fields rather than by a weighted sum of
 * hand-picked constants.
 */
export function comparePriority(a: PriorityAssessment, b: PriorityAssessment): number {
  return CLASS_ORDER[a.class] - CLASS_ORDER[b.class];
}

/** Human-facing description of the display-only score. */
export const PRIORITY_SCORE_NOTE =
  'weighted display score (0.4 expiry + 0.3 exposure + 0.2 shortage + 0.1 ops); it does not rank actions — priority class and condition do';

export function priorityRank(value: PriorityClass): number {
  return CLASS_ORDER[value];
}

export function priorityLabel(value: PriorityClass): string {
  return value;
}
