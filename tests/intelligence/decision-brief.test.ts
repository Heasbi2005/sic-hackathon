/**
 * The plan screen answered "here are 15 recommendations" and nothing else.
 *
 * Opening a new plan, the user could not tell what to do first, how much money
 * was actually actionable, or why some rows could not be executed. This test
 * pins the summary that answers those three questions — and pins the honesty
 * rules: money we cannot act on is never counted as actionable.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from '../../src/intelligence/types';
import { buildDecisionBrief } from '../../src/intelligence/decisionBrief';

function action(overrides: Partial<InventoryPlanAction> = {}): InventoryPlanAction {
  return {
    id: 'act-1',
    planId: 'p1',
    productId: 'PRD-1',
    productName: 'هوهوز كيك',
    sku: 'ED-HOH-24',
    category: 'بسكويت وكيك',
    batchId: null,
    batchNumber: null,
    warehouseId: null,
    condition: 'overstock',
    actionType: 'price_reduction',
    priority: {
      class: 'high',
      score: 0.15,
      expiryRisk: 0,
      financialExposure: 0.39,
      shortageImpact: 0,
      operationalUrgency: 0.35,
      rule: 'OVERSTOCK',
    },
    status: 'proposed',
    proposedQuantityMilli: 126000,
    proposedPriceCents: 695,
    financial: {
      inventoryValueAtRiskCents: 78750,
      potentialRecoveryCents: 25984,
      netBenefitCents: 2617,
      grossMarginCents: 0,
      discountCents: 0,
      costOfActionCents: 0,
      minimumPriceCents: 695,
      breakEvenUnitsMilli: 0,
      maximumDiscountPct: 13.12,
      demandImpact: 'unknown',
      currency: 'EGP',
      assumptions: [],
    } as InventoryPlanAction['financial'],
    evidence: [],
    calculationTrace: {} as InventoryPlanAction['calculationTrace'],
    assumptions: [],
    dataQuality: 'validated',
    approvalRequired: false,
    executionSupported: true,
    executionNote: '',
    sourceState: {
      productAvailableMilli: 174000,
      productPriceCents: 800,
      productCostCents: 625,
      batchRemainingMilli: null,
      batchExpiryDate: null,
    },
    ...overrides,
  };
}

function plan(actions: InventoryPlanAction[], overrides: Partial<InventoryPlan> = {}): InventoryPlan {
  return {
    id: 'p1',
    tenantId: 't1',
    createdBy: 'owner',
    createdAt: '2026-12-08T21:38:20.110Z',
    analysisDate: '2026-12-08',
    timezone: 'Africa/Cairo',
    status: 'proposed',
    snapshotAt: '2026-12-08T21:38:00.000Z',
    snapshotHash: 's',
    planHash: 'p',
    rulesetVersion: 'r',
    configurationVersion: 'c',
    algorithmVersion: 'engine-1.4.0',
    calculationVersion: 'math-1.4.0',
    numericPrecision: 'v1',
    config: {} as InventoryPlan['config'],
    summary: {
      productsAnalyzed: 13,
      productsRequiringAttention: 10,
      criticalIssues: 2,
      actionsProposed: actions.length,
      actionsByCondition: {},
      totalInventoryValueAtRiskCents: 0,
      money: { tallies: [], unavailable: [], incomplete: false },
      totalNetBenefitCents: 0,
      dataQualityWarnings: 0,
      expiredBatchCount: 0,
      batchesAnalyzed: 12,
    },
    dataQuality: [],
    stages: [],
    actions,
    ...overrides,
  };
}

describe('decision brief: what to do first', () => {
  test('no plan yields no brief', () => {
    assert.equal(buildDecisionBrief(null), null);
  });

  test('a plan with no recommendations says so instead of inventing one', () => {
    const brief = buildDecisionBrief(plan([]))!;
    assert.equal(brief.topAction, null);
    assert.equal(brief.headline, 'لا توجد توصيات في هذه الخطة');
    assert.equal(brief.needsDecisionCount, 0);
  });

  test('the critical action is offered first, not the richest one', () => {
    // A medium-priority action with far more money must not outrank a critical.
    const critical = action({ id: 'act-critical', priority: { ...action().priority, class: 'critical' }, financial: { ...action().financial, potentialRecoveryCents: 1000 } as any });
    const rich = action({ id: 'act-rich', priority: { ...action().priority, class: 'medium' }, financial: { ...action().financial, potentialRecoveryCents: 900000 } as any });
    const brief = buildDecisionBrief(plan([rich, critical]))!;
    assert.equal(brief.topAction?.actionId, 'act-critical');
  });

  test('within one class the larger recovery comes first', () => {
    const small = action({ id: 'act-small', financial: { ...action().financial, potentialRecoveryCents: 5000 } as any });
    const large = action({ id: 'act-large', financial: { ...action().financial, potentialRecoveryCents: 70000 } as any });
    const brief = buildDecisionBrief(plan([small, large]))!;
    assert.equal(brief.topAction?.actionId, 'act-large');
    assert.deepEqual(brief.nextActions.map(entry => entry.actionId), ['act-small']);
  });

  test('already-decided actions are not in the brief', () => {
    const settled = action({ id: 'act-done', status: 'accepted' });
    const waiting = action({ id: 'act-waiting' });
    const brief = buildDecisionBrief(plan([settled, waiting]))!;
    assert.equal(brief.needsDecisionCount, 1);
    assert.equal(brief.topAction?.actionId, 'act-waiting');
  });

  test('the headline counts the decisions, with correct Arabic plural', () => {
    assert.equal(buildDecisionBrief(plan([action()]))!.headline, 'قرار واحد يحتاجك');
    assert.equal(buildDecisionBrief(plan([action({ id: 'a' }), action({ id: 'b' })]))!.headline, '2 قرارات تحتاجك');
  });

  test('conditions are summarised largest first', () => {
    const brief = buildDecisionBrief(plan([
      action({ id: 'a1', condition: 'overstock' }),
      action({ id: 'a2', condition: 'overstock' }),
      action({ id: 'a3', condition: 'expiry_risk' }),
    ]))!;
    assert.deepEqual(brief.byCondition, [
      { condition: 'overstock', count: 2 },
      { condition: 'expiry_risk', count: 1 },
    ]);
  });
});

describe('decision brief: money is grouped, never mixed', () => {
  test('a markdown and a supplier return stay in separate groups', () => {
    // A price reduction produces REVENUE; a supplier return produces CASH.
    // The old brief added the two into one "recovery" total.
    const executable = action({ id: 'a1', financial: { ...action().financial, potentialRecoveryCents: 25000 } as any });
    const noWorkflow = action({
      id: 'a2',
      actionType: 'supplier_return',
      executionSupported: false,
      executionNote: 'مرتجعات الموردين غير مفعّلة',
      financial: { ...action().financial, potentialRecoveryCents: 40000 } as any,
    });
    const brief = buildDecisionBrief(plan([executable, noWorkflow]))!;

    const openByKey = Object.fromEntries(brief.money.tallies.map(t => [t.metricKey, t.cents]));
    assert.deepEqual(openByKey, { expectedSalesRevenue: 25000, supplierRefund: 40000 });
    assert.ok(!('total' in brief.money), 'there must be no merged total on the summary');

    // Actionability still splits the same way, and still per kind.
    assert.deepEqual(
      brief.actionableMoney.tallies.map(t => [t.metricKey, t.cents]),
      [['expectedSalesRevenue', 25000]],
      'only the executable action counts as actionable',
    );
    assert.deepEqual(
      brief.stuckMoney.tallies.map(t => [t.metricKey, t.cents]),
      [['supplierRefund', 40000]],
    );
  });

  test('money computed from blocked data is never actionable', () => {
    const blocked = action({
      id: 'a1',
      dataQuality: 'blocked',
      financial: { ...action().financial, potentialRecoveryCents: 90000 } as any,
    });
    const brief = buildDecisionBrief(plan([blocked], {
      dataQuality: [{ code: 'NO_SALES_HISTORY', message: 'لا يوجد تاريخ بيع', severity: 'blocking', productId: 'PRD-1' } as any],
    }))!;
    assert.equal(brief.actionableMoney.tallies.length, 0);
    assert.deepEqual(brief.stuckMoney.tallies.map(t => [t.metricKey, t.cents]), [['expectedSalesRevenue', 90000]]);
    assert.equal(brief.blocked.length, 1);
    assert.match(String(brief.blocked[0].blockedReason), /NO_SALES_HISTORY/);
  });

  test('a non-executable action is explained, not silently dropped', () => {
    const brief = buildDecisionBrief(plan([
      action({ id: 'a1', executionSupported: false, executionNote: 'لا يوجد مسار تنفيذ آلي' }),
    ]))!;
    assert.equal(brief.blocked.length, 1);
    assert.match(String(brief.blocked[0].blockedReason), /مسار تنفيذ|مسار/);
    // Still listed as a decision to make — the user can act on it manually.
    assert.equal(brief.needsDecisionCount, 1);
  });

  test('data blockers are deduplicated by code', () => {
    const brief = buildDecisionBrief(plan([action()], {
      dataQuality: [
        { code: 'NO_SALES_HISTORY', message: 'x', severity: 'blocking' } as any,
        { code: 'NO_SALES_HISTORY', message: 'y', severity: 'blocking' } as any,
        { code: 'no_reservations', message: 'z', severity: 'info' } as any,
      ],
    }))!;
    assert.equal(brief.dataBlockers.length, 1);
    assert.equal(brief.dataBlockers[0].code, 'NO_SALES_HISTORY');
  });

  test('quick wins are executable, unblocked and worth money', () => {
    const brief = buildDecisionBrief(plan([
      action({ id: 'w1', financial: { ...action().financial, potentialRecoveryCents: 30000 } as any }),
      action({ id: 'w2', financial: { ...action().financial, potentialRecoveryCents: 10000 } as any }),
      action({ id: 'no-money', financial: { ...action().financial, potentialRecoveryCents: 0 } as any }),
      action({ id: 'no-path', executionSupported: false }),
    ]))!;
    const ids = brief.quickWins.map(entry => entry.actionId);
    assert.deepEqual(ids, ['w1', 'w2']);
    assert.ok(!ids.includes('no-money'));
    assert.ok(!ids.includes('no-path'));
  });
});

describe('decision brief: agreement with the action list', () => {
  test('a single open action is neither top nor "next" — it is not duplicated', () => {
    const brief = buildDecisionBrief(plan([action()]))!;
    assert.ok(brief.topAction);
    assert.deepEqual(brief.nextActions, []);
  });

  test('next actions respect the requested limit', () => {
    const many = Array.from({ length: 9 }, (_, n) => action({ id: `act-${n}` }));
    const brief = buildDecisionBrief(plan(many), 2)!;
    assert.equal(brief.nextActions.length, 2);
  });

  test('waiting-on-approval counts as a decision the user still owns', () => {
    const status: PlanActionStatus = 'awaiting_approval';
    const brief = buildDecisionBrief(plan([action({ status })]))!;
    assert.equal(brief.needsDecisionCount, 1);
  });

  test('the brief never mutates the plan', () => {
    const source = plan([action(), action({ id: 'a2', status: 'executed' })]);
    const before = JSON.stringify(source);
    buildDecisionBrief(source);
    assert.equal(JSON.stringify(source), before);
  });
});
