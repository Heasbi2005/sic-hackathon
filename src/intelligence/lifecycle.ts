/**
 * Plan lifecycle: review decisions, stale detection, superseding.
 * Pure functions over plan records plus the current source data.
 */

import { toCents, toMilli } from './decimal';
import { dateKeyOf, type SnapshotInput } from './snapshot';
import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from './types';

export interface FreshnessResult {
  fresh: boolean;
  reason?: string;
}

/**
 * A plan action is stale when the state it was computed from changed:
 * product availability, price, cost, or the affected batch's quantity/expiry.
 * Any change is treated as material for execution safety.
 */
export function checkActionFreshness(
  action: InventoryPlanAction,
  data: SnapshotInput,
): FreshnessResult {
  const product = (data.products || []).find(item => item.id === action.productId);
  if (!product) return { fresh: false, reason: 'Product no longer exists.' };
  if (product.isArchived) return { fresh: false, reason: 'Product is archived.' };

  const availableMilli = toMilli(product.quantity);
  if (availableMilli !== action.sourceState.productAvailableMilli) {
    return {
      fresh: false,
      reason: 'Available stock changed since the snapshot was taken.',
    };
  }
  const priceCents = toCents(product.salePrice);
  if (action.sourceState.productPriceCents !== null && priceCents !== action.sourceState.productPriceCents) {
    return { fresh: false, reason: 'Selling price changed since the snapshot was taken.' };
  }
  const costCents = toCents(product.costPrice);
  if (action.sourceState.productCostCents !== null && costCents !== action.sourceState.productCostCents) {
    return { fresh: false, reason: 'Purchase cost changed since the snapshot was taken.' };
  }

  if (action.batchId) {
    const batch = (product.batches || []).find(item => item.id === action.batchId);
    if (!batch) return { fresh: false, reason: 'Affected batch no longer exists.' };
    if (toMilli(batch.remainingQuantity) !== action.sourceState.batchRemainingMilli) {
      return { fresh: false, reason: 'Batch quantity changed since the snapshot was taken.' };
    }
    if (dateKeyOf(batch.expiryDate) !== action.sourceState.batchExpiryDate) {
      return { fresh: false, reason: 'Batch expiry date changed since the snapshot was taken.' };
    }
  }
  return { fresh: true };
}

export interface DecisionResult {
  plan: InventoryPlan;
  action: InventoryPlanAction | null;
}

export function decideAction(
  plan: InventoryPlan,
  actionId: string,
  decision: 'accept' | 'reject',
  actor: string,
  note?: string,
): DecisionResult {
  const next: InventoryPlan = structuredClone(plan);
  const action = next.actions.find(item => item.id === actionId) || null;
  if (!action) return { plan, action: null };
  if (['executed', 'failed', 'expired', 'stale'].includes(action.status)) {
    return { plan, action: null };
  }
  action.status = decision === 'accept' ? 'accepted' : 'rejected';
  action.reviewedAt = new Date().toISOString();
  action.reviewedBy = actor;
  if (note) action.reviewNote = note.slice(0, 1000);
  next.status = next.actions.some(item => ['accepted', 'rejected'].includes(item.status))
    ? 'partially_reviewed'
    : next.status;
  if (next.actions.every(item => ['accepted', 'rejected', 'executed', 'failed', 'expired', 'stale'].includes(item.status))) {
    next.status = 'reviewed';
  }
  return { plan: next, action };
}

export function setActionStatus(
  plan: InventoryPlan,
  actionId: string,
  status: PlanActionStatus,
  extra: Partial<InventoryPlanAction> = {},
): InventoryPlan {
  const next: InventoryPlan = structuredClone(plan);
  const action = next.actions.find(item => item.id === actionId);
  if (!action) return plan;
  action.status = status;
  Object.assign(action, extra);
  return next;
}

export function markPlanSuperseded(plan: InventoryPlan, newPlanId: string): InventoryPlan {
  const next: InventoryPlan = structuredClone(plan);
  next.status = 'superseded';
  next.supersededByPlanId = newPlanId;
  return next;
}
