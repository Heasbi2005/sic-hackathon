/**
 * A review decision must survive regeneration, and must not outlive its evidence.
 *
 * Both cases are taken from a real tenant's stored plans: an action that had been
 * `executed` reappeared as `proposed`, and actions that had been `accepted` /
 * `rejected` were offered again untouched.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from '../../src/intelligence/types';
import { carryForwardDecisions, evidenceSignature } from '../../src/intelligence/supersede';
import { decideAction, setActionStatus } from '../../src/intelligence/lifecycle';

function action(overrides: Partial<InventoryPlanAction> = {}): InventoryPlanAction {
  return {
    id: 'act-d79a11de83f94f',
    planId: 'plan-1',
    productId: 'PRD-e7c0e2e4',
    productName: 'كيك',
    sku: 'SKU-5251',
    category: 'بسكويت وكيك',
    batchId: 'BATCH-1',
    batchNumber: 'B-1',
    warehouseId: null,
    condition: 'overstock',
    actionType: 'price_reduction',
    priority: {
      class: 'high',
      score: 0.31,
      expiryRisk: 0,
      financialExposure: 0.39,
      shortageImpact: 0,
      operationalUrgency: 0.35,
      rule: 'OVERSTOCK',
    },
    status: 'proposed',
    proposedQuantityMilli: 12_000,
    proposedPriceCents: 1_800,
    financial: {
      inventoryValueAtRiskCents: 120_000,
      potentialRecoveryCents: 40_000,
      netBenefitCents: 40_000,
      grossMarginCents: 20_000,
      discountCents: 2_000,
      costOfActionCents: 0,
      minimumPriceCents: 1_500,
      breakEvenUnitsMilli: 4_000,
      maximumDiscountPct: 0.2,
      demandImpact: 'unknown',
      currency: 'EGP',
      assumptions: [],
    },
    evidence: [],
    calculationTrace: { rule: 'OVERSTOCK', steps: [], inputs: {}, constants: {}, result: {} },
    assumptions: [],
    dataQuality: { status: 'sufficient', warnings: [] },
    approvalRequired: false,
    executionSupported: true,
    executionNote: '',
    sourceState: {
      productAvailableMilli: 360_000,
      productPriceCents: 2_000,
      productCostCents: 10_000,
      batchRemainingMilli: 360_000,
      batchExpiryDate: '2026-12-20',
    },
    ...overrides,
  };
}

function plan(overrides: Partial<InventoryPlan> = {}): InventoryPlan {
  return {
    id: 'plan-new',
    tenantId: 'tenant-1',
    createdBy: 'owner',
    createdAt: '2026-12-08T21:38:20.110Z',
    analysisDate: '2026-12-08',
    timezone: 'Africa/Cairo',
    status: 'proposed',
    snapshotAt: '2026-12-08T21:38:20.000Z',
    snapshotHash: 'snap-1',
    planHash: 'plan-hash-1',
    rulesetVersion: 'rules-1',
    configurationVersion: 'config-1',
    algorithmVersion: 'engine-1',
    calculationVersion: 'calc-1',
    numericPrecision: 'v1',
    config: {} as InventoryPlan['config'],
    summary: {
      productsAnalyzed: 13,
      productsRequiringAttention: 13,
      criticalIssues: 0,
      actionsProposed: 1,
      actionsByCondition: { overstock: 1 },
      totalInventoryValueAtRiskCents: 0,
      money: { tallies: [], unavailable: [], incomplete: false },
      totalNetBenefitCents: 0,
      dataQualityWarnings: 7,
      expiredBatchCount: 0,
      batchesAnalyzed: 12,
    },
    dataQuality: [],
    stages: [],
    actions: [action()],
    ...overrides,
  };
}

/** A prior plan in which one action reached `status`. */
function priorWith(status: PlanActionStatus, overrides: Partial<InventoryPlanAction> = {}) {
  return plan({
    id: 'plan-old',
    createdAt: '2026-12-07T20:16:20.091Z',
    analysisDate: '2026-12-07',
    actions: [action({ status, reviewedAt: '2026-12-07T21:00:00.000Z', reviewedBy: 'owner', ...overrides })],
  });
}

describe('carryForwardDecisions', () => {
  test('a brand-new plan is unchanged when there is no history', () => {
    const { plan: next, carried, notCarried } = carryForwardDecisions(plan(), []);
    assert.equal(carried.length, 0);
    assert.equal(notCarried.length, 0);
    assert.equal(next.actions[0].status, 'proposed');
    assert.equal(next.status, 'proposed');
  });

  test('an executed action is not offered again as new work', () => {
    const { plan: next, carried } = carryForwardDecisions(plan(), [
      priorWith('executed', { executedAt: '2026-12-07T22:00:00.000Z', executedBy: 'owner' }),
    ]);
    assert.equal(next.actions[0].status, 'executed');
    assert.equal(next.actions[0].executedBy, 'owner');
    assert.equal(carried.length, 1);
    assert.equal(carried[0].fromPlanId, 'plan-old');
  });

  test('accept and reject both survive regeneration', () => {
    const accepted = carryForwardDecisions(plan(), [priorWith('accepted')]);
    assert.equal(accepted.plan.actions[0].status, 'accepted');
    assert.equal(accepted.plan.actions[0].reviewedBy, 'owner');

    const rejected = carryForwardDecisions(plan(), [priorWith('rejected')]);
    assert.equal(rejected.plan.actions[0].status, 'rejected');
  });

  test('the plan status follows the carried actions instead of staying proposed', () => {
    // Two actions: one reviewed before, one genuinely new — so the plan is only
    // partially reviewed. A plan left at `proposed` here would tell the user that
    // none of their earlier work counted.
    const twoActions = plan({
      actions: [action(), action({ id: 'act-brand-new', condition: 'slow_moving' })],
    });
    const { plan: next, carried } = carryForwardDecisions(twoActions, [priorWith('accepted')]);
    assert.equal(carried.length, 1);
    assert.equal(next.status, 'partially_reviewed');
    assert.equal(next.actions[1].status, 'proposed');
  });

  test('a plan whose actions are all settled reads as reviewed, not proposed', () => {
    const { plan: next } = carryForwardDecisions(plan(), [priorWith('executed')]);
    assert.equal(next.status, 'reviewed');
  });

  test('the most recent decision wins when the reviewer changed their mind', () => {
    const older = plan({
      id: 'plan-older',
      createdAt: '2026-12-06T16:16:36.948Z',
      actions: [action({ status: 'accepted', reviewedAt: '2026-12-06T17:00:00.000Z' })],
    });
    const newer = plan({
      id: 'plan-newer',
      createdAt: '2026-12-07T20:16:20.091Z',
      actions: [action({ status: 'rejected', reviewedAt: '2026-12-07T21:00:00.000Z' })],
    });
    // Passed oldest-last to prove the module compares timestamps, not array order.
    const { plan: next, carried } = carryForwardDecisions(plan(), [newer, older]);
    assert.equal(next.actions[0].status, 'rejected');
    assert.equal(carried[0].fromPlanId, 'plan-newer');
  });

  test('a decision is NOT carried when the numbers it was made on changed', () => {
    // The same action id, but the cost has moved since the decision was taken.
    const { plan: next, carried, notCarried } = carryForwardDecisions(plan(), [
      priorWith('accepted', {
        sourceState: {
          productAvailableMilli: 360_000,
          productPriceCents: 2_000,
          productCostCents: 11_000,
          batchRemainingMilli: 360_000,
          batchExpiryDate: '2026-12-20',
        },
      }),
    ]);
    assert.equal(next.actions[0].status, 'proposed', 'a forged review must not be created');
    assert.equal(carried.length, 0);
    assert.equal(notCarried.length, 1);
    assert.match(notCarried[0].reason, /مراجعة جديدة/);
  });

  test('the evidence signature ignores evidence text but not source state', () => {
    const base = action();
    const reworded = action({
      evidence: [
        {
          label: 'EXPECTED_MARGIN',
          value: '20%',
          source: 'computed',
          detail: 'صياغة مختلفة تماماً',
        } as any,
      ],
    });
    assert.equal(evidenceSignature(base), evidenceSignature(reworded));

    const moved = action({
      sourceState: { ...base.sourceState, productAvailableMilli: 300_000 },
    });
    assert.notEqual(evidenceSignature(base), evidenceSignature(moved));
  });

  test('history is never mutated', () => {
    const older = priorWith('accepted');
    const snapshot = JSON.stringify(older);
    carryForwardDecisions(plan(), [older]);
    assert.equal(JSON.stringify(older), snapshot);
  });

  test('a decision recorded through the real lifecycle carries end to end', () => {
    const first = plan({ id: 'plan-1' });
    const reviewed = decideAction(first, first.actions[0].id, 'accept', 'manager').plan;
    const executed = setActionStatus(reviewed, first.actions[0].id, 'executed', {
      executedAt: '2026-12-07T22:00:00.000Z',
      executedBy: 'manager',
    });

    const regenerated = plan({ id: 'plan-2' });
    const { plan: next } = carryForwardDecisions(regenerated, [executed]);
    assert.equal(next.actions[0].status, 'executed');
    assert.equal(next.actions[0].reviewedBy, 'manager');
  });
});
