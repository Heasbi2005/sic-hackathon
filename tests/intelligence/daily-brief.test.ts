import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyBrief, generatePlan } from '../../src/intelligence';
import type { PlanBuildInput } from '../../src/intelligence/plan';

function sampleBuildInput(): PlanBuildInput {
  return {
    tenantId: 'tenant-brief',
    createdBy: 'owner',
    planId: 'plan-brief-1',
    analysisDate: '2026-12-10',
    timezone: 'Africa/Cairo',
    data: {
      products: [
        {
          id: 'p-exp',
          name: 'Yogurt 170g',
          sku: 'YOG-170',
          quantity: 40,
          salePrice: 12,
          costPrice: 8,
          minStockLimit: 10,
          batches: [
            {
              id: 'b-1',
              batchNumber: 'B01',
              quantity: 40,
              remainingQuantity: 40,
              expiryDate: '2026-12-14',
              purchasePrice: 8,
            },
          ],
        },
        {
          id: 'p-low',
          name: 'Milk 1L',
          sku: 'MLK-1L',
          quantity: 2,
          salePrice: 45,
          costPrice: 36,
          minStockLimit: 25,
          batches: [],
        },
      ],
      stockOutInvoices: [
        {
          id: 'inv-1',
          date: '2026-12-09',
          status: 'confirmed',
          items: [
            { productId: 'p-low', quantity: 12, unitPrice: 45 },
            { productId: 'p-exp', quantity: 2, unitPrice: 12 },
          ],
        },
        {
          id: 'inv-2',
          date: '2026-12-08',
          status: 'confirmed',
          items: [{ productId: 'p-low', quantity: 10, unitPrice: 45 }],
        },
      ],
      purchaseInvoices: [
        {
          id: 'po-1',
          date: '2026-11-20',
          status: 'received',
          items: [{ productId: 'p-low', quantity: 30, unitCost: 36 }],
        },
      ],
      returns: [],
      movements: [
        { id: 'mv-1', createdAt: '2026-12-09T10:00:00.000Z', productId: 'p-low', quantity: -12 },
      ],
    },
  };
}

test('buildDailyBrief surfaces prioritized decisions, freshness, and stale sources deterministically', () => {
  const input = sampleBuildInput();
  const plan = generatePlan(input);
  const brief = buildDailyBrief({
    plan,
    planSource: 'stored',
    data: input.data,
    analysisDate: '2026-12-10',
    timezone: 'Africa/Cairo',
    generatedAt: '2026-12-10T11:00:00.000Z',
    maxDecisions: 5,
  });

  assert.equal(brief.planMeta?.planId, plan.id);
  assert.equal(brief.planMeta?.source, 'stored');
  assert.equal(brief.analysisWindow.to, '2026-12-10');
  assert.equal(brief.analysisWindow.timezone, 'Africa/Cairo');
  // Purchases last updated 2026-11-20 (>7 days before 2026-12-10) -> stale
  assert.ok(brief.freshness.staleSources.includes('purchases'));
  assert.ok(!brief.freshness.staleSources.includes('sales'));
  assert.ok(!brief.freshness.staleSources.includes('movements'));
  assert.ok(brief.topDecisions.length >= 1);
  assert.ok(brief.counts.decisionsWaiting >= 1);
  assert.ok(brief.highlights.length >= 1);
  for (const h of brief.highlights) {
    assert.ok(h.sourceRefs.length >= 1, `highlight ${h.id} must link to source refs`);
  }
});

test('buildDailyBrief handles null plan cleanly without inventing numbers', () => {
  const brief = buildDailyBrief({
    plan: null,
    data: { products: [], stockOutInvoices: [], purchaseInvoices: [], movements: [] },
    analysisDate: '2026-12-10',
    timezone: 'Africa/Cairo',
    generatedAt: '2026-12-10T11:00:00.000Z',
  });

  assert.equal(brief.planMeta, null);
  assert.deepEqual(brief.topDecisions, []);
  assert.deepEqual(brief.highlights, []);
  assert.equal(brief.counts.decisionsWaiting, 0);
  assert.equal(brief.counts.readyToExecute, 0);
  assert.equal(brief.counts.staleDecisions, 0);
  assert.deepEqual(brief.freshness.staleSources, ['sales', 'purchases', 'movements']);
});
