import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunOrchestrator, type ModelPort } from '../../src/agent/orchestration/run.ts';
import { proposeInvoiceFromTask, type ActiveTask } from '../../src/agent/orchestration/taskState.ts';
import { AgentCore } from '../../src/agent/core/agent.ts';
import { parseRunBody } from '../../src/api/agent/runs.ts';
import type { AgentContext, AgentPorts, PreviewResponse, ProposalEnvelope } from '../../src/agent/core/types.ts';

function createFakeStoreCtx(seed?: {
  suppliers?: Array<{ id: string; name: string }>;
  customers?: Array<{ id: string; name: string }>;
  companies?: Array<{ id: string; name: string }>;
  products?: Array<{ id: string; name: string; pieces_per_carton?: number }>;
}): {
  ctx: AgentContext;
  dispatched: Array<{ tool: string; params: Record<string, unknown> }>;
} {
  const suppliers = seed?.suppliers ?? [];
  const customers = seed?.customers ?? [];
  const companies = seed?.companies ?? [];
  const products = seed?.products ?? [];
  const dispatched: Array<{ tool: string; params: Record<string, unknown> }> = [];
  let propSeq = 1;

  const ports: AgentPorts = {
    async preview(tool, params): Promise<PreviewResponse> {
      dispatched.push({ tool, params });
      if (tool === 'suppliers.search') {
        const q = String(params.query ?? '');
        const rows = suppliers.filter((s) => s.name.includes(q));
        return { ok: true, mode: 'read', tool, result: { rows } };
      }
      if (tool === 'customers.search') {
        const q = String(params.query ?? '');
        const rows = customers.filter((c) => c.name.includes(q));
        return { ok: true, mode: 'read', tool, result: { rows } };
      }
      if (tool === 'companies.search') {
        const q = String(params.query ?? '');
        const rows = companies.filter((c) => c.name.includes(q));
        return { ok: true, mode: 'read', tool, result: { rows } };
      }
      if (tool === 'inventory.search_products') {
        const q = String(params.query ?? '');
        const rows = products.filter((p) => p.name.includes(q));
        return { ok: true, mode: 'read', tool, result: { rows } };
      }
      const id = `prop-${propSeq++}`;
      const isTier3 = tool === 'purchase_invoices.create' || tool === 'sales_invoices.create';
      return {
        ok: true,
        mode: 'write',
        proposal_id: id,
        status: isTier3 ? 'pending_approval' : 'approved',
        risk_tier: isTier3 ? 3 : 1,
        payload_hash: `hash-${id}`,
        nonce: `nonce-${id}`,
        expires_at: '2026-12-11T00:00:00.000Z',
        preview: { tool, params },
      };
    },
    async execute(proposalId) {
      return {
        ok: true,
        status: 'executed',
        proposal_id: proposalId,
        executed_at: '2026-12-10T12:00:00.000Z',
        result: { record_id: `REC-${proposalId}` },
        undo_token: null,
      };
    },
    async recordApproval(proposalId, decision) {
      return { ok: true, proposal_id: proposalId, status: decision };
    },
    async reverse(proposalId) {
      return { ok: true, status: 'reversed', result: { proposal_id: proposalId } };
    },
    async report() {
      return {};
    },
  };

  const ctx: AgentContext = {
    tenantId: '00000000-0000-4000-8000-000000000001',
    userId: '00000000-0000-4000-8000-000000000002',
    appUserId: '00000000-0000-4000-8000-000000000002',
    role: 'owner',
    ports,
  };

  return { ctx, dispatched };
}

const unusedModel: ModelPort = {
  async complete() {
    throw new Error('Model should not be invoked when guided workflow handles the turn');
  },
};

test('end-to-end guided workflow: add company -> clarify supplier -> purchase invoice with missing product -> mid-flow edit -> confirm -> create product + chain invoice', async () => {
  const { ctx, dispatched } = createFakeStoreCtx();
  const run = createRunOrchestrator({
    model: unusedModel,
    enableGuidedWorkflows: true,
    newRunId: () => 'run-test-1234',
  });

  // Turn 1: "ضيف شركة أحمد بن لادن" -> MUST check duplicates and ask role (NEVER blindly create!)
  const t1 = await run({ message: 'ضيف شركة أحمد بن لادن', ctx });
  assert.equal(t1.proposals.length, 0, 'Must NOT propose creation before clarifying supplier vs customer');
  assert.ok(dispatched.some((d) => d.tool === 'suppliers.search'));
  assert.ok(dispatched.some((d) => d.tool === 'customers.search'));
  assert.equal(t1.activeTask?.kind, 'add_party');
  assert.equal(t1.activeTask?.awaitingField, 'party_role');
  assert.ok((t1.suggestedReplies ?? []).some((r) => r.label === 'مورد'));
  assert.ok((t1.suggestedReplies ?? []).some((r) => r.label === 'عميل'));

  // Turn 2: "مورد" -> asks optional contact info with skip chip
  const t2 = await run({ message: 'مورد', activeTask: t1.activeTask, ctx });
  assert.equal(t2.proposals.length, 0);
  assert.equal(t2.activeTask?.party.role, 'supplier');
  assert.equal(t2.activeTask?.awaitingField, 'party_optional_contact');
  assert.ok((t2.suggestedReplies ?? []).some((r) => r.label.includes('بدون')));

  // Turn 3: "كمّل بدون رقم أو عنوان" -> proposes suppliers.create (NOT companies.create!)
  const t3 = await run({ message: 'كمّل بدون رقم أو عنوان', activeTask: t2.activeTask, ctx });
  assert.equal(t3.proposals.length, 1);
  assert.equal(dispatched[dispatched.length - 1].tool, 'suppliers.create');
  assert.equal(dispatched[dispatched.length - 1].params.name, 'أحمد بن لادن');
  // Does not lie that creation already completed before backend execution
  assert.ok(!t3.text.includes('تم اعتماد'));
  // Simulate backend execution storing real supplier ID on lastParty
  const afterPartyTask: ActiveTask = {
    ...t3.activeTask!,
    lastParty: { name: 'أحمد بن لادن', role: 'supplier', recordId: 'SUP-9001' },
  };

  // Turn 4: "أنا اشتريت 5 كراتين مياه" (missing product in catalog) -> starts guided product creation inside invoice flow!
  const t4 = await run({ message: 'أنا اشتريت 5 كراتين مياه', activeTask: afterPartyTask, ctx });
  assert.equal(t4.activeTask?.kind, 'purchase_invoice');
  assert.equal(t4.activeTask?.party.name, 'أحمد بن لادن');
  assert.equal(t4.activeTask?.items[0].quantity, 5);
  assert.equal(t4.activeTask?.items[0].unitMode, 'cartons');
  assert.equal(t4.activeTask?.items[0].existsInCatalog, false);
  assert.equal(t4.activeTask?.awaitingField, 'product_name');
  assert.ok((t4.suggestedReplies ?? []).some((r) => r.label === 'مياه معدنية'));

  // Turn 5: "مياه معدنية أكوا" -> asks pieces per carton (6 / 12 / 24)
  const t5 = await run({ message: 'مياه معدنية أكوا', activeTask: t4.activeTask, ctx });
  assert.equal(t5.activeTask?.items[0].productName, 'مياه معدنية أكوا');
  assert.equal(t5.activeTask?.awaitingField, 'pieces_per_carton');
  assert.ok((t5.suggestedReplies ?? []).some((r) => r.value === '12'));

  // Turn 6: "12" -> computes 5 * 12 = 60 and asks confirmed price (NEVER invents price!)
  const t6 = await run({ message: '12', activeTask: t5.activeTask, ctx });
  assert.equal(t6.activeTask?.items[0].piecesPerCarton, 12);
  assert.equal(t6.activeTask?.items[0].totalPieces, 60);
  assert.equal(t6.activeTask?.items[0].unitPrice, null);
  assert.equal(t6.activeTask?.awaitingField, 'unit_price');

  // Turn 7 (mid-flow amendment!): "خليهم 7 كراتين بدل 5" -> updates to 7 * 12 = 84 without restarting!
  const t7 = await run({ message: 'خليهم 7 كراتين بدل 5', activeTask: t6.activeTask, ctx });
  assert.equal(t7.activeTask?.items[0].quantity, 7);
  assert.equal(t7.activeTask?.items[0].totalPieces, 84);
  assert.equal(t7.activeTask?.awaitingField, 'unit_price');
  assert.ok(t7.text.includes('84'));

  // Turn 8: "60" -> asks optional selling price
  const t8 = await run({ message: '60', activeTask: t7.activeTask, ctx });
  assert.equal(t8.activeTask?.items[0].unitPrice, '60');
  assert.equal(t8.activeTask?.awaitingField, 'sale_price_optional');

  // Turn 9: skip selling price -> asks whether goods are already received into stock
  const t9 = await run({ message: 'تخطي سعر البيع الآن', activeTask: t8.activeTask, ctx });
  assert.equal(t9.activeTask?.awaitingField, 'goods_received');

  // Turn 10: "نعم استلمت البضاعة" -> displays full review summary with grounded total 7 * 60 = 420.00
  const t10 = await run({ message: 'نعم استلمت البضاعة', activeTask: t9.activeTask, ctx });
  assert.equal(t10.activeTask?.status, 'confirming');
  assert.ok(t10.text.includes('أحمد بن لادن'));
  assert.ok(t10.text.includes('مياه معدنية أكوا'));
  assert.ok(t10.text.includes('84'));
  assert.ok(t10.text.includes('420.00'));
  assert.equal(t10.proposals.length, 0, 'Must NOT execute before explicit user confirmation');

  // Turn 11: "اعتماد وتنفيذ" -> proposes inventory.create_product (qty=0!) + flags pendingChainedInvoice
  const t11 = await run({ message: 'اعتماد وتنفيذ', activeTask: t10.activeTask, ctx });
  assert.equal(t11.proposals.length, 1);
  assert.equal(t11.pendingChainedInvoice, true);
  const prodCall = dispatched[dispatched.length - 1];
  assert.equal(prodCall.tool, 'inventory.create_product');
  assert.equal(prodCall.params.quantity, 0, 'New catalog product must NOT inflate stock before purchase invoice approval');
  assert.equal(prodCall.params.pieces_per_carton, 12);
  assert.equal(prodCall.params.cost_price, '5.00');

  // Step 12 (chained invoice proposal after verified product creation):
  const chainedProposals: ProposalEnvelope[] = [];
  const core = new AgentCore();
  const invProp = await proposeInvoiceFromTask(core, ctx, 'run-test-1234', t11.activeTask!, 'PRD-NEW-1', chainedProposals);
  assert.equal(invProp.risk_tier, 3);
  assert.equal(invProp.status, 'pending_approval');
  const invCall = dispatched[dispatched.length - 1];
  assert.equal(invCall.tool, 'purchase_invoices.create');
  assert.equal(invCall.params.supplier_name, 'أحمد بن لادن');
  const invItems = invCall.params.items as Array<Record<string, unknown>>;
  assert.equal(invItems[0].product_id, 'PRD-NEW-1');
  assert.equal(invItems[0].cartons, 7);
  assert.equal(invItems[0].pieces_per_carton, 12);
  assert.equal(invItems[0].pieces, 84);
  assert.equal(invItems[0].unit_price, '5.00');
});

test('duplicate detection prevents re-creating an existing supplier', async () => {
  const { ctx } = createFakeStoreCtx({
    suppliers: [{ id: 'SUP-101', name: 'شركة المراعي' }],
  });
  const run = createRunOrchestrator({ model: unusedModel, enableGuidedWorkflows: true });

  const res = await run({ message: 'ضيف شركة المراعي', ctx });
  assert.equal(res.proposals.length, 0);
  assert.ok(res.text.includes('موجود بالفعل'));
  assert.ok(res.text.includes('SUP-101'));
  assert.equal(res.activeTask?.party.alreadyExists, true);
});

test('Rule #8: goods not received yet does NOT propose a stock-increasing purchase invoice', async () => {
  const { ctx, dispatched } = createFakeStoreCtx({
    suppliers: [{ id: 'SUP-1', name: 'شركة النيل' }],
    products: [{ id: 'PRD-1', name: 'مياه بركة', pieces_per_carton: 12 }],
  });
  const run = createRunOrchestrator({ model: unusedModel, enableGuidedWorkflows: true });

  const t1 = await run({ message: 'اشتريت 5 كراتين مياه بركة من شركة النيل', ctx });
  assert.equal(t1.activeTask?.awaitingField, 'unit_price');

  const t2 = await run({ message: '50', activeTask: t1.activeTask, ctx });
  assert.equal(t2.activeTask?.awaitingField, 'goods_received');

  const t3 = await run({ message: 'لا لم استلمها بعد', activeTask: t2.activeTask, ctx });
  assert.equal(t3.activeTask?.status, 'confirming');
  assert.ok(t3.text.includes('لم تُستلم بعد'));

  const t4 = await run({ message: 'اعتماد وتنفيذ', activeTask: t3.activeTask, ctx });
  assert.equal(t4.proposals.length, 0);
  assert.ok(!dispatched.some((d) => d.tool === 'purchase_invoices.create'));
  assert.ok(t4.text.includes('لم تُستلم بعد'));
});

test('cancellation cleanly stops an in-progress task with zero writes', async () => {
  const { ctx } = createFakeStoreCtx();
  const run = createRunOrchestrator({ model: unusedModel, enableGuidedWorkflows: true });

  const t1 = await run({ message: 'ضيف شركة الفجر', ctx });
  assert.equal(t1.activeTask?.status, 'collecting');

  const t2 = await run({ message: 'إلغاء', activeTask: t1.activeTask, ctx });
  assert.equal(t2.proposals.length, 0);
  assert.ok(t2.text.includes('إلغاء'));
  assert.ok(t2.activeTask === null || t2.activeTask.status === 'cancelled');
});

test('parseRunBody accepts valid active_task and rejects invalid shapes', () => {
  const valid = parseRunBody({
    message: 'مورد',
    active_task: {
      id: 'task-1',
      kind: 'add_party',
      status: 'collecting',
      locale: 'ar',
      party: { name: 'أحمد بن لادن', role: null, recordId: null },
      items: [],
      paymentStatus: null,
      goodsReceived: null,
      awaitingField: 'party_role',
      missingFields: ['party_role'],
      completedSteps: [],
      updatedAt: '2026-12-10T12:00:00.000Z',
    },
  });
  assert.notEqual(typeof valid, 'string');
  if (typeof valid !== 'string') {
    assert.equal(valid.activeTask?.id, 'task-1');
  }

  const badKind = parseRunBody({
    message: 'hi',
    active_task: { id: 'x', kind: 'unknown', status: 'collecting', party: {}, items: [] },
  });
  assert.equal(badKind, 'active_task invalid');
});
