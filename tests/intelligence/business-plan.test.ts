import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFutureBusinessPlan, generatePlan } from '../../src/intelligence';
import type { InventoryPlan, InventoryPlanAction } from '../../src/intelligence/types';

function makeAction(overrides: Partial<InventoryPlanAction> & Pick<InventoryPlanAction, 'id' | 'productId' | 'productName' | 'sku' | 'condition' | 'actionType'>): InventoryPlanAction {
  return {
    id: overrides.id,
    planId: overrides.planId ?? 'plan-test',
    productId: overrides.productId,
    productName: overrides.productName,
    sku: overrides.sku,
    batchId: overrides.batchId ?? null,
    batchNumber: overrides.batchNumber ?? null,
    condition: overrides.condition,
    actionType: overrides.actionType,
    status: overrides.status ?? 'proposed',
    priority: overrides.priority ?? { class: 'high', score: 80, label: 'عالية' },
    proposedQuantityMilli: overrides.proposedQuantityMilli ?? null,
    proposedPriceCents: overrides.proposedPriceCents ?? null,
    financial: overrides.financial ?? {
      currentPriceCents: 2000,
      proposedPriceCents: null,
      minimumPriceCents: 1500,
      unitCostCents: 1400,
      proposedDiscountPct: null,
      inventoryValueAtRiskCents: 14000,
      potentialRecoveryCents: 0,
      netBenefitCents: 0,
      benefitBasis: 'conditional_unknown_demand',
      demandImpact: 'unknown',
      requiredUnitsToRecoverCost: null,
    },
    evidence: overrides.evidence ?? [],
    formula: overrides.formula ?? 'test formula',
    assumptions: overrides.assumptions ?? [],
    calculationTrace: overrides.calculationTrace ?? { inputs: {}, intermediate: {}, outputs: {} },
    calculationSteps: overrides.calculationSteps ?? [],
    dataQuality: overrides.dataQuality ?? 'validated',
    approvalRequired: overrides.approvalRequired ?? true,
    executionSupported: overrides.executionSupported ?? false,
    executionNote: overrides.executionNote ?? null,
    sourceState: overrides.sourceState ?? {
      stockHash: 'h1',
      priceHash: 'h2',
      batchHash: 'h3',
      snapshotAt: '2026-12-10T00:00:00.000Z',
    },
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    executedBy: null,
    executedAt: null,
    executionRef: null,
    executionError: null,
    staleReason: null,
  };
}

function makePlan(actions: InventoryPlanAction[]): InventoryPlan {
  return {
    id: 'plan-test',
    tenantId: 'tenant-1',
    createdBy: 'owner',
    createdAt: '2026-12-10T10:00:00.000Z',
    analysisDate: '2026-12-10',
    timezone: 'Africa/Cairo',
    status: 'active',
    configSnapshot: {} as InventoryPlan['configSnapshot'],
    summary: {
      totalActions: actions.length,
      byPriority: { critical: 0, high: 0, medium: 0, low: 0 },
      byCondition: {},
      byActionType: {},
      totalInventoryValueAtRiskCents: actions.reduce((s, a) => s + a.financial.inventoryValueAtRiskCents, 0),
      totalPotentialRecoveryCents: 0,
      totalNetBenefitCents: 0,
      dataQualityCounts: { validated: actions.length, partial: 0, fallback: 0, blocked: 0 },
    },
    actions,
    dataQuality: {
      overall: 'validated',
      warnings: [],
      missingFields: [],
    },
    supersededByPlanId: null,
  };
}

test('expired stock is strictly quarantined and never leaks into toMove or toBuy', () => {
  const expired = makeAction({
    id: 'act-exp',
    productId: 'p-milk',
    productName: 'لبن كامل الدسم 1 لتر',
    sku: 'MLK-1L',
    condition: 'expired_stock',
    actionType: 'quarantine_disposal',
    priority: { class: 'critical', score: 100, label: 'حرجة' },
    proposedQuantityMilli: 48000,
    financial: {
      currentPriceCents: 4500,
      proposedPriceCents: null,
      minimumPriceCents: null,
      unitCostCents: 1400,
      proposedDiscountPct: null,
      inventoryValueAtRiskCents: 67200,
      potentialRecoveryCents: 0,
      netBenefitCents: -67200,
      benefitBasis: 'conditional_unknown_demand',
      demandImpact: 'unknown',
      requiredUnitsToRecoverCost: null,
    },
  });

  const nearExpiry = makeAction({
    id: 'act-soon',
    productId: 'p-yog',
    productName: 'زبادي طبيعي 170 جم',
    sku: 'YOG-170',
    condition: 'expiry_risk',
    actionType: 'price_reduction',
    priority: { class: 'high', score: 85, label: 'عالية' },
    proposedQuantityMilli: 30000,
    proposedPriceCents: 970,
    financial: {
      currentPriceCents: 1200,
      proposedPriceCents: 970,
      minimumPriceCents: 850,
      unitCostCents: 800,
      proposedDiscountPct: 19,
      inventoryValueAtRiskCents: 24000,
      potentialRecoveryCents: 0,
      netBenefitCents: 0,
      benefitBasis: 'conditional_unknown_demand',
      demandImpact: 'unknown',
      requiredUnitsToRecoverCost: null,
    },
  });

  const buyItem = makeAction({
    id: 'act-buy',
    productId: 'p-chips',
    productName: 'شيبسي عائلي بالجبنة',
    sku: 'CHP-12',
    condition: 'replenishment_shortage',
    actionType: 'replenish',
    priority: { class: 'high', score: 78, label: 'عالية' },
    proposedQuantityMilli: 168000,
    evidence: [
      { label: 'Available quantity', value: '5 pcs' },
      { label: 'Reorder point', value: '12 pcs' },
    ],
  });

  const bp = buildFutureBusinessPlan(makePlan([expired, nearExpiry, buyItem]), {
    horizonDays: 7,
    focus: 'balanced',
  });

  // Expired vs Expiring Soon are strictly separated
  assert.equal(bp.expiredRisks.length, 1);
  assert.equal(bp.expiredRisks[0].actionId, 'act-exp');
  assert.equal(bp.expiredRisks[0].quantityRole, 'quarantine');

  assert.equal(bp.expiringSoonRisks.length, 1);
  assert.equal(bp.expiringSoonRisks[0].actionId, 'act-soon');

  // Expired item NEVER appears in toMove or toBuy
  assert.ok(!bp.toMove.some(i => i.actionId === 'act-exp'));
  assert.ok(!bp.toBuy.some(i => i.actionId === 'act-exp'));

  // Expiring soon item appears in toMove with explicit assumption-based discount warning
  assert.equal(bp.toMove.length, 1);
  assert.equal(bp.toMove[0].quantityRole, 'move');
  assert.ok(bp.toMove[0].checklistAr.some(line => line.includes('افتراض') && line.includes('19%')));
  assert.ok(bp.toMove[0].checklistEn.some(line => line.includes('assumption-based') && line.includes('19%')));

  // Replenishment item has explicit purchase role, evidence fields, and open-PO caveat
  assert.equal(bp.toBuy.length, 1);
  assert.equal(bp.toBuy[0].quantityRole, 'buy');
  assert.equal(bp.toBuy[0].quantityUnits, 168);
  assert.equal(bp.toBuy[0].currentStockLabel, '5 pcs');
  assert.equal(bp.toBuy[0].reorderPointLabel, '12 pcs');
  assert.ok(bp.toBuy[0].checklistAr.some(line => line.includes('أوامر الشراء')));
  assert.ok(bp.toBuy[0].checklistEn.some(line => line.includes('open POs')));

  // Top advice leads with quarantining expired stock
  assert.equal(bp.topAdvice.tone, 'danger');
  assert.ok(bp.topAdvice.titleAr.includes('منتهي'));
});

test('owner focus reorders timeline phases and adapts horizon labels', () => {
  const buy = makeAction({
    id: 'act-buy',
    productId: 'p1',
    productName: 'شاي 250 جم',
    sku: 'TEA-250',
    condition: 'replenishment_shortage',
    actionType: 'replenish',
    proposedQuantityMilli: 50000,
  });
  const reduce = makeAction({
    id: 'act-reduce',
    productId: 'p2',
    productName: 'مكرونة 400 جم',
    sku: 'PST-400',
    condition: 'overstock',
    actionType: 'stop_replenishment',
  });
  const margin = makeAction({
    id: 'act-margin',
    productId: 'p3',
    productName: 'زيت ذرة 1 لتر',
    sku: 'OIL-1L',
    condition: 'margin_floor_breach',
    actionType: 'margin_review',
  });

  const plan = makePlan([buy, reduce, margin]);

  const cashPlan = buildFutureBusinessPlan(plan, { horizonDays: 14, focus: 'protect_cash' });
  assert.equal(cashPlan.timeline[0].id, 'move-and-reduce');
  assert.equal(cashPlan.timeline[1].id, 'purchase-review');
  assert.equal(cashPlan.timeline[0].whenEn, 'Days 1–2');
  assert.ok(cashPlan.topAdvice.titleEn.includes('excess stock'));

  const boostPlan = buildFutureBusinessPlan(plan, { horizonDays: 30, focus: 'boost_sales' });
  assert.equal(boostPlan.timeline[0].id, 'profit-opportunities');
  assert.equal(boostPlan.timeline[0].whenEn, 'Week 1 (Immediate)');
  assert.equal(boostPlan.timeline[boostPlan.timeline.length - 1].id, 'end-of-period-review');
  assert.equal(boostPlan.timeline[boostPlan.timeline.length - 1].whenEn, 'End of month (Week 4)');
});

test('healthy plan with zero open actions stays honest without inventing items', () => {
  const bp = buildFutureBusinessPlan(makePlan([]), { horizonDays: 7, focus: 'balanced' });
  assert.equal(bp.counts.toBuy, 0);
  assert.equal(bp.counts.toMove, 0);
  assert.equal(bp.counts.expired, 0);
  assert.equal(bp.counts.expiringSoon, 0);
  assert.equal(bp.topAdvice.tone, 'success');
  assert.equal(bp.timeline.length, 1);
  assert.equal(bp.timeline[0].id, 'end-of-period-review');
});

test('integrates cleanly with a real generatePlan() output', () => {
  const plan = generatePlan({
    tenantId: 't-int',
    createdBy: 'owner',
    planId: 'plan-int',
    analysisDate: '2026-12-10',
    timezone: 'Africa/Cairo',
    data: {
      products: [
        {
          id: 'p-expired',
          name: 'عصير تفاح 1 لتر',
          sku: 'JUC-1L',
          quantity: 12,
          salePrice: 30,
          costPrice: 20,
          minStockLimit: 5,
          batches: [
            {
              id: 'b-exp',
              batchNumber: 'B-OLD',
              quantity: 12,
              remainingQuantity: 12,
              expiryDate: '2026-12-01',
              purchasePrice: 20,
            },
          ],
        },
        {
          id: 'p-low',
          name: 'سكر 1 كجم',
          sku: 'SUG-1K',
          quantity: 2,
          salePrice: 35,
          costPrice: 28,
          minStockLimit: 20,
          batches: [],
        },
      ],
      stockOutInvoices: [
        {
          id: 's1',
          date: '2026-12-09',
          status: 'confirmed',
          items: [{ productId: 'p-low', quantity: 10, unitPrice: 35 }],
        },
      ],
      purchaseInvoices: [],
      returns: [],
      movements: [],
    },
  });

  const bp = buildFutureBusinessPlan(plan, { horizonDays: 7, focus: 'balanced' });
  assert.ok(bp.expiredRisks.some(i => i.productId === 'p-expired'));
  assert.ok(!bp.toMove.some(i => i.productId === 'p-expired'));
  assert.ok(bp.toBuy.some(i => i.productId === 'p-low'));
});
