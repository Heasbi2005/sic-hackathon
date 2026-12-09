/**
 * src/intelligence/supersede.ts — a review decision is not a per-run opinion.
 *
 * ## The defect this exists to fix
 *
 * Every plan run produced a fresh `proposed` copy of every action. Action ids are
 * deterministic (`act-<hash>` over product/batch/condition/type/quantity/price),
 * so the *same* recommendation came back after "إعادة حساب" — but with the review
 * erased. Measured on a real tenant: an action was `executed`, two were
 * `accepted`, one was `rejected`, and the next plan carried all four back as
 * `proposed`. The reviewer's work silently disappeared, and a rejected
 * recommendation was offered again as if nobody had ever looked at it.
 *
 * ## Why carry-forward, and not "hide what was rejected"
 *
 * Re-asking is the visible symptom; the real modelling error is that a decision
 * was stored *inside* a plan record that gets replaced. A decision belongs to the
 * recommendation, not to the run that happened to re-derive it. So when a new plan
 * reproduces an action, the prior decision travels with it.
 *
 * ## The one thing that must not be carried
 *
 * A decision is only valid for the numbers it was made on. Action ids do not
 * include `sourceState` (stock, price, cost, batch quantity, batch expiry), so an
 * id match alone is not proof that the situation is unchanged: review "reduce
 * price to 18" yesterday, receive a delivery today, and the new plan's id for
 * that condition may be identical while the world is not. Carrying the decision
 * there would forge a review the manager never gave.
 *
 * Every carried decision therefore requires an **identical evidence signature**,
 * `sourceState` included. When the signature moved, the action is left `proposed`
 * and reported in `notCarried` with the reason — a re-review that is explained,
 * not a re-review that happens silently.
 *
 * Pure: no I/O, no clock. `reviewedAt`/`executedAt` are copied from the old
 * decision, never regenerated.
 */

import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from './types';

/** Statuses that represent a human or system decision worth keeping. */
const CARRYABLE: ReadonlySet<PlanActionStatus> = new Set<PlanActionStatus>([
  'accepted',
  'rejected',
  'awaiting_approval',
  'approved',
  'executed',
  'failed',
  'expired',
  'stale',
]);

/** Statuses from which a plan counts as fully reviewed once carried. */
const SETTLED: ReadonlySet<PlanActionStatus> = new Set<PlanActionStatus>([
  'accepted',
  'rejected',
  'executed',
  'failed',
  'expired',
  'stale',
]);

export interface CarriedDecision {
  actionId: string;
  status: PlanActionStatus;
  fromPlanId: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedByNote?: string;
  executedAt?: string;
  executedBy?: string;
  executionResult?: string;
}

export interface NotCarriedDecision {
  actionId: string;
  previousStatus: PlanActionStatus;
  fromPlanId: string;
  reason: string;
}

export interface CarryForwardResult {
  plan: InventoryPlan;
  carried: CarriedDecision[];
  notCarried: NotCarriedDecision[];
}

/**
 * Everything a decision was made *about*. Two actions with the same signature are
 * literally the same recommendation in the same situation.
 */
export function evidenceSignature(action: InventoryPlanAction): string {
  const state = action.sourceState;
  return JSON.stringify([
    action.productId,
    action.batchId ?? null,
    action.condition,
    action.actionType,
    action.proposedQuantityMilli,
    action.proposedPriceCents,
    state?.productAvailableMilli ?? null,
    state?.productPriceCents ?? null,
    state?.productCostCents ?? null,
    state?.batchRemainingMilli ?? null,
    state?.batchExpiryDate ?? null,
  ]);
}

const decidedAt = (plan: InventoryPlan, action: InventoryPlanAction): string =>
  action.executedAt || action.reviewedAt || plan.createdAt;

/**
 * Applies earlier decisions to a freshly computed plan.
 *
 * @param plan    the new plan (its actions are all `proposed`)
 * @param history earlier plans, in any order — the most recent decision per
 *                action id wins, which is what a reviewer would expect if they
 *                changed their mind between two runs.
 */
export function carryForwardDecisions(
  plan: InventoryPlan,
  history: readonly InventoryPlan[],
): CarryForwardResult {
  const next: InventoryPlan = structuredClone(plan);
  const carried: CarriedDecision[] = [];
  const notCarried: NotCarriedDecision[] = [];

  // id → the most recent carryable decision found in history.
  const latest = new Map<string, { plan: InventoryPlan; action: InventoryPlanAction }>();
  for (const older of history) {
    if (!older || older.id === next.id || !Array.isArray(older.actions)) continue;
    for (const action of older.actions) {
      if (!action || !CARRYABLE.has(action.status)) continue;
      const current = latest.get(action.id);
      if (!current || decidedAt(older, action) > decidedAt(current.plan, current.action)) {
        latest.set(action.id, { plan: older, action });
      }
    }
  }

  if (latest.size === 0) return { plan: next, carried, notCarried };

  for (const action of next.actions) {
    const prior = latest.get(action.id);
    if (!prior) continue;

    if (evidenceSignature(prior.action) !== evidenceSignature(action)) {
      notCarried.push({
        actionId: action.id,
        previousStatus: prior.action.status,
        fromPlanId: prior.plan.id,
        reason: 'تغيّرت أرقام الإجراء (المخزون أو السعر أو التشغيلة) منذ القرار السابق، فيحتاج مراجعة جديدة.',
      });
      continue;
    }

    action.status = prior.action.status;
    if (prior.action.reviewedAt) action.reviewedAt = prior.action.reviewedAt;
    if (prior.action.reviewedBy) action.reviewedBy = prior.action.reviewedBy;
    if (prior.action.reviewNote) action.reviewNote = prior.action.reviewNote;
    if (prior.action.executedAt) action.executedAt = prior.action.executedAt;
    if (prior.action.executedBy) action.executedBy = prior.action.executedBy;
    if (prior.action.executionResult) action.executionResult = prior.action.executionResult;
    if (prior.action.staleReason) action.staleReason = prior.action.staleReason;

    carried.push({
      actionId: action.id,
      status: action.status,
      fromPlanId: prior.plan.id,
      reviewedAt: action.reviewedAt,
      reviewedBy: action.reviewedBy,
      reviewedByNote: action.reviewNote,
      executedAt: action.executedAt,
      executedBy: action.executedBy,
      executionResult: action.executionResult,
    });
  }

  // The plan's own status has to reflect what its actions now say. Without this a
  // plan whose every action was already settled still read `proposed`.
  if (next.actions.length > 0 && next.actions.every(action => SETTLED.has(action.status))) {
    next.status = 'reviewed';
  } else if (next.actions.some(action => SETTLED.has(action.status))) {
    next.status = 'partially_reviewed';
  }

  return { plan: next, carried, notCarried };
}
