/**
 * tests/intelligence/recommendation-copy.test.ts
 *
 * The user-facing acceptance test from the spec: a non-technical shop owner must
 * be able to read one recommendation and answer "what is the problem, what should
 * I do, what changes, why, and can the system do it".
 *
 * The previous copy was «تخفيض سعر · تكدس مخزون · مقترح» — three engine labels
 * with no quantity, no price and no sentence. These tests hold the new copy to
 * the rules that make it readable:
 *
 *  - the action line starts with a verb and names quantity + unit;
 *  - a money figure always carries its currency;
 *  - problem, action and result are three separate sentences, not one label;
 *  - a missing value is never shown as zero;
 *  - no raw English reaches the user.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecommendationCopy,
  executionSentence,
  unitLabel,
  inferUnit,
  formatEgp,
} from '../../src/intelligence/recommendationCopy';
import type { InventoryPlanAction } from '../../src/intelligence/types';

function makeAction(overrides: Partial<InventoryPlanAction> & { actionType: any }): InventoryPlanAction {
  const base = {
    id: 'act-1',
    planId: 'plan-1',
    productId: 'p1',
    productName: 'شيبسي عائلي طماطم',
    sku: 'CHP-TOM-12',
    category: 'مقرمشات',
    batchId: null,
    batchNumber: null,
    warehouseId: null,
    condition: 'overstock' as const,
    priority: { class: 'medium' as const, score: 0.4, rule: 'R', expiryRisk: 0, shortageImpact: 0, financialExposure: 0, operationalUrgency: 0 },
    status: 'proposed' as const,
    proposedQuantityMilli: 57000,
    proposedPriceCents: 945,
    financial: {
      inventoryValueAtRiskCents: 0,
      potentialRecoveryCents: 0,
      netBenefitCents: 0,
      benefitBasis: 'conditional_unknown_demand' as const,
      operatingCostCents: 0,
      avoidedLossCents: 0,
      currentPriceCents: 1100,
      unitCostCents: null,
      minimumPriceCents: null,
      proposedPriceCents: 945,
      proposedDiscountPct: 14.1,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'unknown' as const,
      notes: [],
    },
    evidence: [],
    calculationTrace: { formula: '', inputs: [], result: '', precision: '' },
    assumptions: [],
    dataQuality: 'validated' as const,
    approvalRequired: false,
    executionSupported: false,
    executionNote: '',
    sourceState: { productAvailableMilli: 57000, productPriceCents: 1100, productCostCents: null, batchRemainingMilli: null, batchExpiryDate: null },
  };
  return { ...base, ...overrides } as InventoryPlanAction;
}

describe('Arabic quantity wording', () => {
  test('the four plural cases are distinct', () => {
    assert.equal(unitLabel(1, 'piece'), 'قطعة');
    assert.equal(unitLabel(2, 'piece'), 'قطعتا');
    assert.equal(unitLabel(5, 'piece'), 'قطع');
    assert.equal(unitLabel(57, 'piece'), 'قطعة');
  });

  test('cartons and jars use their own nouns', () => {
    assert.equal(unitLabel(12, 'carton'), 'كرتونة');
    assert.equal(unitLabel(3, 'carton'), 'كراتين');
    assert.equal(unitLabel(12, 'jar'), 'برطمان');
  });

  test('an unknown unit falls back to a neutral noun, never English', () => {
    assert.equal(unitLabel(5, 'furlong'), 'وحدات');
  });

  test('the unit is inferred from the product, so the text is not generic', () => {
    assert.equal(inferUnit('مقرمشات', 'شيبسي'), 'bag');
    assert.equal(inferUnit('مشروبات', 'عصير برتقال'), 'bottle');
    assert.equal(inferUnit('', 'نسكافيه كلاسيك'), 'jar');
    assert.equal(inferUnit('', 'شيء غير معروف'), 'piece');
  });
});

describe('money formatting never invents or hides a value', () => {
  test('currency always accompanies the number', () => {
    assert.equal(formatEgp(945), '9.45 ج.م');
    assert.equal(formatEgp(132000), '1,320.00 ج.م');
  });

  test('a missing value is "غير متاح", never "0.00"', () => {
    assert.equal(formatEgp(null), 'غير متاح');
    assert.ok(!formatEgp(null).includes('0'));
  });
});

describe('a markdown card', () => {
  const action = makeAction({
    actionType: 'price_reduction',
    financial: {
      ...makeAction({ actionType: 'price_reduction' }).financial,
      potentialRecoveryCents: 53865,
    },
  });
  const copy = buildRecommendationCopy(action);

  test('the action line starts with a verb and names quantity, price and currency', () => {
    assert.match(copy.titleAr, /^خفّض/);
    assert.match(copy.titleAr, /57/);
    // 11+ takes the singular form in Arabic ("57 كيس"), not the 3–10 plural.
    assert.match(copy.titleAr, /57 كيس/);
    assert.ok(!/أكياس/.test(copy.titleAr), 'used the 3–10 plural for a count of 57');
    assert.match(copy.titleAr, /11\.00 ج\.م/);
    assert.match(copy.titleAr, /9\.45 ج\.م/);
  });

  test('the problem is stated separately from the action', () => {
    assert.ok(copy.problemAr.length > 0);
    assert.notEqual(copy.problemAr, copy.titleAr);
    assert.ok(!/^خفّض/.test(copy.problemAr), 'the problem sentence must not be the action again');
  });

  test('sales and profit are separate lines, and the word "استرداد" is absent', () => {
    const all = `${copy.titleAr} ${copy.problemAr} ${copy.resultAr}`;
    assert.ok(!all.includes('استرداد'), 'the forbidden term "recovery" is used for sales value');
    const sales = copy.impacts.find(item => item.kind === 'sales');
    const profit = copy.impacts.find(item => item.kind === 'profit');
    assert.equal(sales?.label, 'أثر على المبيعات');
    assert.equal(profit?.label, 'أثر على الربح');
    assert.match(sales?.value ?? '', /ج\.م/);
    assert.ok(!/ربح/.test(`${sales?.value ?? ''} ${sales?.note ?? ''}`), 'sales were labelled as profit');
  });

  test('a missing unit cost is admitted instead of assumed', () => {
    const profit = copy.impacts.find(item => item.kind === 'profit');
    assert.match(`${profit?.value} ${profit?.note}`, /التكلفة غير مسجلة/);
  });

  test('with a cost, the profit per unit is shown', () => {
    const withCost = buildRecommendationCopy({
      ...action,
      financial: { ...action.financial, unitCostCents: 600 },
    });
    const profit = withCost.impacts.find(item => item.kind === 'profit');
    assert.match(profit?.value ?? '', /3\.45 ج\.م للوحدة/);
  });

  test('a price below cost is a warning, and the next step says so', () => {
    const belowCost = buildRecommendationCopy({
      ...action,
      proposedPriceCents: 500,
      financial: { ...action.financial, unitCostCents: 600, proposedPriceCents: 500 },
    });
    assert.match(String(belowCost.resultAr), /أقل من تكلفة الشراء/);
    assert.match(belowCost.nextStepAr, /يبيع بخسارة/);
  });
});

describe('a replenishment card', () => {
  const copy = buildRecommendationCopy(
    makeAction({
      actionType: 'replenish',
      productName: 'نسكافيه كلاسيك',
      category: 'قهوة',
      proposedQuantityMilli: 12000,
      proposedPriceCents: null,
      financial: {
        ...makeAction({ actionType: 'replenish' }).financial,
        currentPriceCents: 15000,
        unitCostCents: 11000,
      },
      evidence: [
        { label: 'Available quantity', value: '36', source: 'stock' },
        { label: 'Reorder level (policy)', value: '48', source: 'policy' },
      ],
      executionNote: 'No purchase-order draft workflow exists in this backend; create the purchase through the existing purchasing screen.',
    }),
  );

  test('the action is an imperative purchase with quantity and unit', () => {
    assert.match(copy.titleAr, /^اشترِ/);
    assert.match(copy.titleAr, /12/);
    assert.match(copy.titleAr, /برطمان/);
  });

  test('the problem quotes on-hand, reorder level and the shortfall', () => {
    assert.match(copy.problemAr, /36/);
    assert.match(copy.problemAr, /48/);
    assert.match(copy.problemAr, /12/);
  });

  test('the cost is called a cost — money going out, not a recovery', () => {
    const cost = copy.changes.find(item => item.label === 'تكلفة الشراء');
    assert.equal(cost?.after, '1,320.00 ج.م');
    assert.match(copy.caveatAr ?? '', /خارج من الخزنة/);
    assert.ok(!String(copy.resultAr).includes('استرداد'));
  });

  test('missing purchase-order data is disclosed rather than silently ignored', () => {
    assert.match(copy.caveatAr ?? '', /في الطريق/);
  });

  test('the raw English execution note never reaches the user', () => {
    assert.ok(!/purchase-order|backend|workflow/i.test(copy.executionAr), `raw English leaked: ${copy.executionAr}`);
    assert.match(copy.executionAr, /شاشة المشتريات/);
    assert.equal(copy.manual, true);
  });
});

describe('an expiry review card', () => {
  const copy = buildRecommendationCopy(
    makeAction({
      actionType: 'hold_review',
      condition: 'expiry_risk',
      productName: 'عصير جهينة برتقال',
      category: 'مشروبات',
      proposedQuantityMilli: 63200,
      executionSupported: false,
      executionNote: 'No inventory operation is required; execution only acknowledges the review decision.',
    }),
  );

  test('it asks for a review rather than silently discounting', () => {
    assert.match(copy.titleAr, /راجع/);
    assert.ok(!/خصم|خفّض/.test(copy.titleAr), 'a review was dressed up as a discount');
  });

  test('the review is described as not moving stock', () => {
    assert.match(copy.executionAr, /لا يحرّك مخزوناً/);
    assert.equal(copy.manual, false);
  });

  test('what changes, and the sales and profit effects, are one line each', () => {
    const reviewed = buildRecommendationCopy(
      makeAction({
        actionType: 'hold_review',
        condition: 'expiry_risk',
        productName: 'توينكيز كيك محشو بالكريمة الغنية',
        category: 'كيك',
        proposedQuantityMilli: 20000,
        financial: {
          ...makeAction({ actionType: 'hold_review' }).financial,
          inventoryValueAtRiskCents: 1826,
          unitCostCents: 761,
          currentPriceCents: null,
        },
        evidence: [
          { label: 'Expected demand before expiry', value: '17.600 قطعة', source: 'sales' },
          { label: 'Remaining shelf life', value: '22 day(s)', source: 'expiry' },
        ],
      }),
    );
    assert.deepEqual(reviewed.changes, [{ label: 'السعر والكمية', before: null, after: 'بدون تغيير' }]);
    assert.equal(reviewed.impacts.find(item => item.kind === 'sales')?.value, '17.600 قطعة');
    assert.match(reviewed.impacts.find(item => item.kind === 'profit')?.value ?? '', /18\.26 ج\.م/);
    assert.ok(!/يوم\(s\)|\(s\)/.test(reviewed.resultAr ?? ''));
  });
});

describe('execution notes are translated, never leaked', () => {
  test('every known English note becomes Arabic', () => {
    for (const note of [
      'No purchase-order draft workflow exists in this backend.',
      'Supplier return is performed on the returns screen.',
      'Warehouse transfer is not supported.',
      'No inventory operation is required; execution only acknowledges the review decision.',
      '',
    ]) {
      const { textAr } = executionSentence(makeAction({ actionType: 'hold_review', executionNote: note }));
      assert.ok(!/[a-z]{3,}/i.test(textAr), `untranslated English in: ${textAr}`);
      assert.ok(textAr.length > 0);
    }
  });

  test('a supported action says it can be executed, but only after approval', () => {
    const { textAr, manual } = executionSentence(
      makeAction({ actionType: 'price_reduction', executionSupported: true }),
    );
    assert.match(textAr, /بعد موافقتك/);
    assert.equal(manual, false);
  });

  test('an executed action reports completion, and only then', () => {
    const executed = executionSentence(
      makeAction({ actionType: 'price_reduction', executionSupported: true, status: 'executed' }),
    );
    assert.match(executed.textAr, /تم تنفيذ/);
    const proposed = executionSentence(
      makeAction({ actionType: 'price_reduction', executionSupported: true, status: 'proposed' }),
    );
    assert.ok(!/تم تنفيذ/.test(proposed.textAr), '"done" was claimed before execution');
  });
});

describe('determinism and shape', () => {
  test('the same action produces the same copy twice', () => {
    const action = makeAction({ actionType: 'price_reduction' });
    assert.deepEqual(buildRecommendationCopy(action), buildRecommendationCopy(action));
  });

  test('the copy never contains the word "مقترح" as a standalone status', () => {
    const copy = buildRecommendationCopy(makeAction({ actionType: 'price_reduction' }));
    const all = `${copy.titleAr} ${copy.problemAr} ${copy.resultAr} ${copy.nextStepAr}`;
    assert.ok(!/^\s*مقترح\s*$/.test(all));
  });

  test('every action type produces a non-empty title, problem and next step', () => {
    for (const type of [
      'price_reduction',
      'supplier_return',
      'warehouse_transfer',
      'replenish',
      'stop_replenishment',
      'quarantine_disposal',
      'promotion_review',
      'margin_review',
      'hold_review',
    ]) {
      const copy = buildRecommendationCopy(makeAction({ actionType: type }));
      assert.ok(copy.titleAr.length > 3, `${type}: empty title`);
      assert.ok(copy.problemAr.length > 3, `${type}: empty problem`);
      assert.ok(copy.nextStepAr.length > 3, `${type}: empty next step`);
      assert.ok(!/[a-z]{4,}/i.test(copy.titleAr), `${type}: English in title — ${copy.titleAr}`);
    }
  });

  test('a null quantity does not become "0" in the title', () => {
    const copy = buildRecommendationCopy(makeAction({ actionType: 'price_reduction', proposedQuantityMilli: null }));
    assert.ok(!/خفّض سعر بيع 0/.test(copy.titleAr));
    assert.match(copy.titleAr, /راجع سعر بيع/);
  });
});
