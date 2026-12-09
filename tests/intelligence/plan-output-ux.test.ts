/**
 * tests/intelligence/plan-output-ux.test.ts
 *
 * The spec's acceptance test, in one place.
 *
 * §5 required that a non-technical shop owner can answer fourteen questions from
 * a single recommendation without asking anyone. §16 forbade a specific list of
 * terms in the primary UI. This file walks a realistic plan — the kind the demo
 * tenant actually produces — and asserts both, using the same functions the page
 * calls. Nothing here mocks the formatting layer.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { InventoryPlan, InventoryPlanAction } from '../../src/intelligence/types';
import { buildRecommendationCopy } from '../../src/intelligence/recommendationCopy';
import { metricForAction, PRIMARY_METRIC_FOR_ACTION, summarizePlanMoney } from '../../src/intelligence/metricDictionary';
import { buildDecisionBrief } from '../../src/intelligence/decisionBrief';
import { conditionProblemSentence } from '../../src/intelligence/explain';

/** Terms the spec bans from the primary UI. */
const BANNED = [
  'مراجعة بدون إجراء',
  'استرداد متوقع',
  'المال على الطاولة',
  'قابل للتنفيذ الآن',
  'cycle service',
  'class Z',
  'mu_d',
  'No purchase-order draft workflow exists in this backend',
  'purchase-order',
];

function makeAction(over: Partial<InventoryPlanAction> & { actionType: any }): InventoryPlanAction {
  const base: any = {
    id: `act-${over.actionType}`,
    planId: 'plan-1',
    productId: 'p1',
    productName: 'شيبسي عائلي طماطم',
    sku: 'CHP-TOM-12',
    category: 'مقرمشات',
    batchId: null,
    batchNumber: null,
    warehouseId: null,
    condition: 'overstock',
    priority: { class: 'high', score: 0.5, rule: 'R', expiryRisk: 0, shortageImpact: 0, financialExposure: 0, operationalUrgency: 0 },
    status: 'proposed',
    proposedQuantityMilli: 57000,
    proposedPriceCents: 945,
    financial: {
      inventoryValueAtRiskCents: 62700,
      potentialRecoveryCents: 53865,
      netBenefitCents: 12000,
      benefitBasis: 'conditional_unknown_demand',
      operatingCostCents: 0,
      avoidedLossCents: 0,
      currentPriceCents: 1100,
      unitCostCents: 900,
      minimumPriceCents: 850,
      proposedPriceCents: 945,
      proposedDiscountPct: 14.1,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'unknown',
      notes: [],
    },
    evidence: [],
    calculationTrace: { formula: '', inputs: [], result: '', precision: '' },
    assumptions: [],
    dataQuality: 'validated',
    approvalRequired: false,
    executionSupported: true,
    executionNote: '',
    sourceState: { productAvailableMilli: 57000, productPriceCents: 1100, productCostCents: 900, batchRemainingMilli: null, batchExpiryDate: null },
  };
  return { ...base, ...over } as InventoryPlanAction;
}

const markdown = makeAction({ actionType: 'price_reduction' });
const refund = makeAction({
  id: 'act-return',
  actionType: 'supplier_return',
  productId: 'p2',
  productName: 'عصير جهينة برتقال',
  category: 'مشروبات',
  condition: 'slow_moving',
  proposedPriceCents: null,
  financial: { ...makeAction({ actionType: 'supplier_return' }).financial, potentialRecoveryCents: 21000 },
  executionSupported: false,
  executionNote: 'Supplier return is performed on the returns screen.',
  sourceState: { productAvailableMilli: 24000, productPriceCents: 1500, productCostCents: 1100, batchRemainingMilli: null, batchExpiryDate: null },
});
const purchase = makeAction({
  id: 'act-buy',
  actionType: 'replenish',
  productId: 'p3',
  productName: 'نسكافيه كلاسيك',
  category: 'قهوة',
  condition: 'replenishment_shortage',
  proposedQuantityMilli: 12000,
  proposedPriceCents: null,
  financial: { ...makeAction({ actionType: 'replenish' }).financial, potentialRecoveryCents: 4800, unitCostCents: 11000, currentPriceCents: 15000 },
  evidence: [
    { label: 'Available quantity', value: '36', source: 'stock' },
    { label: 'Reorder level (policy)', value: '48', source: 'policy' },
  ],
  executionSupported: false,
  executionNote: 'No purchase-order draft workflow exists in this backend; create the purchase through the existing purchasing screen.',
  sourceState: { productAvailableMilli: 36000, productPriceCents: 15000, productCostCents: 11000, batchRemainingMilli: null, batchExpiryDate: null },
});
const disposal = makeAction({
  id: 'act-dispose',
  actionType: 'quarantine_disposal',
  productId: 'p4',
  productName: 'جبنة رومي',
  category: 'ألبان',
  condition: 'expired_stock',
  proposedPriceCents: null,
  financial: { ...makeAction({ actionType: 'quarantine_disposal' }).financial, potentialRecoveryCents: 0, inventoryValueAtRiskCents: 45000 },
});

const actions = [markdown, refund, purchase, disposal];

const plan: InventoryPlan = {
  id: 'plan-1', tenantId: 't1', createdBy: 'owner', createdAt: '2026-12-08T10:00:00Z',
  analysisDate: '2026-12-08', timezone: 'Africa/Cairo', status: 'proposed',
  snapshotAt: '2026-12-08T09:00:00Z', snapshotHash: 's', planHash: 'p',
  rulesetVersion: 'r', configurationVersion: 'c', algorithmVersion: 'a', calculationVersion: 'm',
  numericPrecision: 'v1', config: {} as any,
  summary: {
    productsAnalyzed: 4, productsRequiringAttention: 4, criticalIssues: 1, actionsProposed: 4,
    actionsByCondition: {}, totalInventoryValueAtRiskCents: 0,
    money: summarizePlanMoney(actions), totalNetBenefitCents: 0,
    dataQualityWarnings: 0, expiredBatchCount: 1, batchesAnalyzed: 2,
  },
  dataQuality: [], stages: [], actions,
};

describe('§5 — the fourteen questions, answered from the data alone', () => {
  for (const action of actions) {
    const copy = buildRecommendationCopy(action);
    const metric = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);

    test(`${action.actionType}: problem, action and next step are all present`, () => {
      assert.ok(copy.titleAr.trim().length > 0, 'no action sentence');
      assert.ok(copy.problemAr.trim().length > 0, 'no problem sentence');
      assert.ok(copy.nextStepAr.trim().length > 0, 'no next step');
      assert.notEqual(copy.titleAr, copy.problemAr, 'problem and action are the same string');
    });

    test(`${action.actionType}: the money names its kind, or says why it cannot`, () => {
      if (metric.cents === null) {
        assert.ok((metric.unavailableReasonAr ?? '').length > 10, 'unknown money has no explanation');
      } else {
        assert.ok(metric.labelAr.length > 0, 'money has no label');
        assert.ok(['revenue', 'cost', 'profit', 'cash', 'book_value'].includes(metric.kind));
        // Either the copy states the figure with its currency, or it states that
        // the figure cannot be computed. A silent omission is the failure mode.
        const statesMoney = /ج\.م/.test(copy.resultAr ?? '');
        const admitsGap = /غير متاح|غير مسجلة|لا يمكن|التكلفة غير/.test(copy.resultAr ?? '');
        assert.ok(statesMoney || admitsGap, `money is neither shown nor explained: ${copy.resultAr}`);
      }
    });

    test(`${action.actionType}: auto vs manual is stated, and approval is not execution`, () => {
      assert.ok(copy.executionAr.length > 0);
      assert.equal(copy.manual, action.executionSupported !== true);
      if (action.status === 'proposed') {
        assert.ok(!/تم تنفيذ/.test(copy.executionAr), 'execution claimed before it happened');
      }
    });
  }

  test('a quantity always carries its unit noun', () => {
    const copy = buildRecommendationCopy(markdown);
    assert.match(copy.titleAr, /\d+\s(كيس|أكياس|قطعة|قطع)/);
    assert.ok(!/\d+\s*$/.test(copy.titleAr.trim()), 'quantity with no unit');
  });

  test('the problem is a sentence, not a bare status noun', () => {
    for (const action of actions) {
      const sentence = conditionProblemSentence(action);
      assert.ok(sentence.includes(':'), 'the problem sentence has no predicate');
      assert.ok(sentence.length > 25, `too terse to be a sentence: ${sentence}`);
    }
  });
});

describe('§16 — banned terms do not reach the UI strings', () => {
  test('no banned term appears in any recommendation copy', () => {
    for (const action of actions) {
      const copy = buildRecommendationCopy(action);
      const all = [copy.titleAr, copy.problemAr, copy.resultAr, copy.nextStepAr, copy.executionAr].join(' ');
      for (const term of BANNED) {
        assert.ok(!all.includes(term), `banned term «${term}» leaked into ${action.actionType}`);
      }
    }
  });

  test('no banned term appears in the brief', () => {
    const brief = buildDecisionBrief(plan)!;
    const serialized = JSON.stringify(brief);
    for (const term of BANNED) {
      assert.ok(!serialized.includes(term), `banned term «${term}» leaked into the decision brief`);
    }
  });

  test('no Arabic sentence carries raw English words', () => {
    for (const action of actions) {
      const copy = buildRecommendationCopy(action);
      assert.ok(!/[A-Za-z]{4,}/.test(copy.titleAr), `English in title: ${copy.titleAr}`);
      assert.ok(!/[A-Za-z]{4,}/.test(copy.problemAr), `English in problem: ${copy.problemAr}`);
      assert.ok(!/[A-Za-z]{4,}/.test(copy.executionAr), `English in execution: ${copy.executionAr}`);
    }
  });
});

describe('§7 — money of different kinds is never added', () => {
  const money = summarizePlanMoney(actions);

  test('each kind is reported separately, with the action ids behind it', () => {
    const keys = money.all.tallies.map(t => t.metricKey).sort();
    assert.deepEqual(keys, ['expectedSalesRevenue', 'inventoryBookValue', 'purchaseCost', 'supplierRefund']);
    for (const tally of money.all.tallies) {
      assert.ok(tally.actionIds.length > 0, `${tally.metricKey} has a total but no source actions`);
    }
  });

  test('there is no field that could hold a merged total', () => {
    const asRecord = money as unknown as Record<string, unknown>;
    for (const key of ['total', 'totalCents', 'grandTotal', 'totalRecoveryCents']) {
      assert.ok(!(key in asRecord), `the summary exposes a merged total as ${key}`);
    }
  });

  test('the four figures sum to more than any one of them — which is why summing is wrong', () => {
    const sum = money.all.tallies.reduce((acc, t) => acc + t.cents, 0);
    const largest = Math.max(...money.all.tallies.map(t => t.cents));
    assert.ok(sum > largest);
    // revenue 538.65 + cash 210.00 + purchase cost 1320.00 + book value 450.00
    // would have been shown as a single "recovery" of 2518.65.
    assert.equal(sum, 251865);
  });

  test('zero and unknown are different', () => {
    const zeroValue = makeAction({ id: 'z', actionType: 'supplier_return', financial: { ...markdown.financial, potentialRecoveryCents: 0 } });
    const unknown = makeAction({ id: 'u', actionType: 'replenish', financial: { ...markdown.financial, unitCostCents: null } });
    const zeroMetric = metricForAction(zeroValue, 'supplierRefund');
    const unknownMetric = metricForAction(unknown, 'purchaseCost');
    assert.equal(zeroMetric.cents, null);
    assert.notEqual(zeroMetric.unavailableReasonAr, unknownMetric.unavailableReasonAr, 'zero and unknown share one message');
    const summary = summarizePlanMoney([zeroValue, unknown]);
    assert.equal(summary.open.tallies.length, 0, 'an unpriceable action was counted as zero');
    assert.equal(summary.open.unavailable.length, 2, 'an unpriceable action was dropped silently');
  });
});

describe('§9 — decision status and execution status are separate facts', () => {
  test('an approved action is not reported as executed', () => {
    const approved = makeAction({ actionType: 'price_reduction', status: 'approved' });
    const copy = buildRecommendationCopy(approved);
    assert.ok(!/تم تنفيذ/.test(copy.executionAr), 'approval was reported as execution');
    assert.match(copy.executionAr, /موافقتك/);
  });

  test('an executed action does report completion', () => {
    const done = makeAction({ actionType: 'price_reduction', status: 'executed' });
    assert.match(buildRecommendationCopy(done).executionAr, /تم تنفيذ/);
  });

  test('a rejected action asks for nothing further', () => {
    const rejected = makeAction({ actionType: 'price_reduction', status: 'rejected' });
    assert.ok(!/موافقتك/.test(buildRecommendationCopy(rejected).nextStepAr), 'a rejected action still asks for approval');
  });

  test('no action claims automation the backend does not have', () => {
    for (const action of actions) {
      if (!action.executionSupported) {
        assert.equal(buildRecommendationCopy(action).manual, true, `${action.actionType} claims automation the backend does not have`);
      }
    }
  });
});

describe('§10 — same input, same output', () => {
  test('the whole plan reconstructs identically', () => {
    const once = actions.map(a => buildRecommendationCopy(a));
    const twice = actions.map(a => buildRecommendationCopy(a));
    assert.deepEqual(once, twice);
    assert.deepEqual(summarizePlanMoney(actions), summarizePlanMoney(actions));
    assert.deepEqual(buildDecisionBrief(plan), buildDecisionBrief(plan));
  });
});
