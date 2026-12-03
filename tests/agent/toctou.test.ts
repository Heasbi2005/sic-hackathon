import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPgliteDb, type AgentTestDb } from './helpers/pglite.ts';

const TENANT_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_ID = 'eeee1111-1111-4111-8111-111111111111';
const STAFF_ID = 'eeee2222-1111-4111-8111-111111111111';
const PROD_1 = 'ffff1111-1111-4111-8111-111111111111';
const PROD_2 = 'ffff2222-2222-4222-8222-222222222222';

describe('Stage 1 Exit Gate: TOCTOU Detection, Lock Ordering, Idempotency & Stock-Safe Reversal', () => {
  let env: AgentTestDb;

  before(async () => {
    env = await createAgentPgliteDb();
    await env.seedUser({ id: OWNER_ID, email: 'owner@toctou.local' });
    await env.seedUser({ id: STAFF_ID, email: 'staff@toctou.local' });
    await env.seedTenant({ id: TENANT_ID, name: 'TOCTOU Store', ownerId: OWNER_ID });
    await env.addMember({ tenantId: TENANT_ID, userId: STAFF_ID, role: 'staff' });
    await env.seedProduct({
      id: PROD_1,
      tenantId: TENANT_ID,
      name: 'رز الضحى 1ك',
      costPrice: 30,
      salePrice: 40,
      quantityOnHand: 12,
    });
    await env.seedProduct({
      id: PROD_2,
      tenantId: TENANT_ID,
      name: 'سكر الأسرة 1ك',
      costPrice: 25,
      salePrice: 35,
      quantityOnHand: 10,
    });
  });

  after(async () => {
    await env.close();
  });

  async function previewAndApprove(opts: {
    actorId: string;
    toolName: string;
    actionType: string;
    payload: unknown;
    riskTier?: number;
    ttlSeconds?: number;
  }) {
    return env.asRole(
      { role: 'service_role', gucTenantId: TENANT_ID, gucActorId: opts.actorId },
      async (tx) => {
        const res = await tx.query<{ agent_preview: any }>(
          `SELECT public.agent_preview(
             $1::uuid, $2::uuid, $3, $4, $5::jsonb, $6::smallint, null, null, $7::integer, 'corr-toctou'
           )`,
          [
            TENANT_ID,
            opts.actorId,
            opts.toolName,
            opts.actionType,
            JSON.stringify(opts.payload),
            opts.riskTier ?? 1,
            opts.ttlSeconds ?? 900,
          ],
        );
        const preview = res.rows[0].agent_preview;
        assert.equal(preview.ok, true);
        if ((opts.riskTier ?? 1) >= 2) {
          await tx.query(
            `UPDATE public.agent_approvals
                SET decision = 'approved', approver_id = $2::uuid, decided_at = now()
              WHERE tenant_id = $1::uuid AND proposal_id = $3::uuid`,
            [TENANT_ID, OWNER_ID, preview.proposal_id],
          );
        }
        return preview;
      },
    );
  }

  it('detects concurrent stock drift with state_changed and zero partial writes or negative stock', async () => {
    const preview = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: {
        lines: [
          { item_id: PROD_2, qty: '4' },
          { item_id: PROD_1, qty: '10' }, // intentionally unsorted input order
        ],
      },
    });

    // Verify preview sorted lines deterministically by (warehouse_id, item_id) ascending
    assert.equal(preview.preview_snapshot.lines[0].item_id, PROD_1);
    assert.equal(preview.preview_snapshot.lines[1].item_id, PROD_2);

    // Concurrent external sale reduces PROD_1 from 12 down to 5
    await env.db.query(
      `INSERT INTO public.inventory_movements (tenant_id, product_id, movement_type, quantity, note)
       VALUES ($1::uuid, $2::uuid, 'sale', -7, 'concurrent_pos_sale')`,
      [TENANT_ID, PROD_1],
    );

    const exec = await env.asRole(
      { role: 'service_role', gucTenantId: TENANT_ID, gucActorId: STAFF_ID },
      async (tx) => {
        const res = await tx.query<{ agent_execute_proposal: any }>(
          `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-stock-drift', null)`,
          [TENANT_ID, STAFF_ID, preview.proposal_id, preview.nonce, preview.payload_hash],
        );
        return res.rows[0].agent_execute_proposal;
      },
    );

    assert.equal(exec.ok, false);
    assert.equal(exec.code, 'state_changed');
    assert.equal(exec.reason, 'stock_changed');

    // Zero partial writes: PROD_1 stays 5, PROD_2 stays 10, zero ledger entries for preview.proposal_id
    const stocks = await env.db.query<{ id: string; quantity_on_hand: string }>(
      `SELECT id, quantity_on_hand::text FROM public.products WHERE tenant_id = $1::uuid ORDER BY id`,
      [TENANT_ID],
    );
    assert.equal(stocks.rows[0].quantity_on_hand, '5.000');
    assert.equal(stocks.rows[1].quantity_on_hand, '10.000');

    const ledger = await env.db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.agent_stock_ledger WHERE proposal_id = $1::uuid`,
      [preview.proposal_id],
    );
    assert.equal(ledger.rows[0].cnt, '0');
  });

  it('detects concurrent price change, permission demotion, and closed accounting period with state_changed', async () => {
    // 1. Price drift
    const pPrice = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '2' },
    });
    await env.db.query(
      `UPDATE public.products SET sale_price = 99 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
      [TENANT_ID, PROD_2],
    );
    const rPrice = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pPrice.proposal_id, pPrice.nonce, pPrice.payload_hash],
      ),
    );
    assert.equal(rPrice.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(rPrice.rows[0].agent_execute_proposal.reason, 'price_changed');

    // 2. Permission demotion between preview & execute
    const pPerm = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '2' },
    });
    await env.addMember({ tenantId: TENANT_ID, userId: STAFF_ID, role: 'viewer' });
    const rPerm = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, OWNER_ID, pPerm.proposal_id, pPerm.nonce, pPerm.payload_hash],
      ),
    );
    assert.equal(rPerm.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(rPerm.rows[0].agent_execute_proposal.reason, 'permission_changed');
    await env.addMember({ tenantId: TENANT_ID, userId: STAFF_ID, role: 'staff' });

    // 3. Accounting period closed between preview & execute
    const pPeriod = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '2' },
    });
    const currentPeriod = new Date().toISOString().slice(0, 7);
    await env.db.query(
      `INSERT INTO public.app_records (tenant_id, collection, record_id, data)
       VALUES ($1::uuid, 'closedPeriods', $2, $3::jsonb)`,
      [TENANT_ID, currentPeriod, JSON.stringify({ period: currentPeriod, closed: true })],
    );
    const rPeriod = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pPeriod.proposal_id, pPeriod.nonce, pPeriod.payload_hash],
      ),
    );
    assert.equal(rPeriod.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(rPeriod.rows[0].agent_execute_proposal.reason, 'period_closed');

    // Re-open period for subsequent tests
    await env.db.query(
      `DELETE FROM public.app_records WHERE tenant_id = $1::uuid AND collection = 'closedPeriods'`,
      [TENANT_ID],
    );
  });

  it('enforces idempotency 409 conflict and single-use stock-safe receipt reversal', async () => {
    // 1. Purchase +10 units of PROD_2 (stock goes 10 -> 20)
    const pBuy = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_purchase',
      actionType: 'record_purchase',
      payload: { item_id: PROD_2, qty: '10' },
    });
    const execBuy = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-buy-1', null)`,
        [TENANT_ID, STAFF_ID, pBuy.proposal_id, pBuy.nonce, pBuy.payload_hash],
      ),
    );
    assert.equal(execBuy.rows[0].agent_execute_proposal.ok, true);

    // 2. Reusing same idempotency_key with a DIFFERENT payload_hash returns 409 idempotency_conflict
    const pOther = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '1' },
    });
    const conflict = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-buy-1', null)`,
        [TENANT_ID, STAFF_ID, pOther.proposal_id, pOther.nonce, pOther.payload_hash],
      ),
    );
    assert.equal(conflict.rows[0].agent_execute_proposal.ok, false);
    assert.equal(conflict.rows[0].agent_execute_proposal.status, 409);
    assert.equal(conflict.rows[0].agent_execute_proposal.code, 'idempotency_conflict');

    // 3. Sell 15 units of PROD_2 (stock goes 20 -> 5). Now reversing the +10 purchase MUST fail (5 - 10 = -5 < 0)!
    const pSell = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '15' },
    });
    const execSell = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-sell-15', null)`,
        [TENANT_ID, STAFF_ID, pSell.proposal_id, pSell.nonce, pSell.payload_hash],
      ),
    );
    assert.equal(execSell.rows[0].agent_execute_proposal.ok, true);

    const unsafeRev = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_receipt', null)`,
        [TENANT_ID, OWNER_ID, pBuy.proposal_id],
      ),
    );
    assert.equal(unsafeRev.rows[0].agent_reverse_proposal.ok, false);
    assert.equal(unsafeRev.rows[0].agent_reverse_proposal.code, 'state_changed');
    assert.equal(unsafeRev.rows[0].agent_reverse_proposal.reason, 'negative_stock_on_reversal');

    // 4. Reverse the -15 sale first (stock goes 5 -> 20), then reverse the +10 purchase (20 -> 10), then reject second reversal!
    const revSell = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_sale', null)`,
        [TENANT_ID, OWNER_ID, pSell.proposal_id],
      ),
    );
    assert.equal(revSell.rows[0].agent_reverse_proposal.ok, true);

    const revBuy = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_purchase', null)`,
        [TENANT_ID, OWNER_ID, pBuy.proposal_id],
      ),
    );
    assert.equal(revBuy.rows[0].agent_reverse_proposal.ok, true);

    const doubleRev = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_twice', null)`,
        [TENANT_ID, OWNER_ID, pBuy.proposal_id],
      ),
    );
    assert.equal(doubleRev.rows[0].agent_reverse_proposal.ok, false);
    assert.equal(doubleRev.rows[0].agent_reverse_proposal.code, 'already_reversed');

    // Final reconciliation: sum(delta) == balance == products.quantity_on_hand == 10
    const recon = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_report: any }>(
        `SELECT public.agent_report($1::uuid, 'ledger_reconciliation')`,
        [TENANT_ID],
      ),
    );
    const prod2Row = recon.rows[0].agent_report.data.find((r: any) => r.item_id === PROD_2);
    assert.equal(Number(prod2Row.sum_deltas), 10);
    assert.equal(Number(prod2Row.latest_balance), 10);
  });

  it('enforces kill-switch TOCTOU, approval expiry, Four-Eyes/change_ticket constraints, and outbox claim + janitor', async () => {
    // 1. Kill switch activated between preview and execute
    const pKill = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '1' },
    });
    await env.db.query(
      `INSERT INTO public.agent_kill_switches (tenant_id, scope, tool_name, mode, reason)
       VALUES ($1::uuid, 'tenant', '*', 'read_only', 'emergency_freeze')
       ON CONFLICT (tenant_id, scope, tool_name) DO UPDATE SET mode = 'read_only'`,
      [TENANT_ID],
    );
    const rKill = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pKill.proposal_id, pKill.nonce, pKill.payload_hash],
      ),
    );
    assert.equal(rKill.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(rKill.rows[0].agent_execute_proposal.reason, 'kill_switch_active');

    await env.db.query(
      `UPDATE public.agent_kill_switches SET mode = 'active' WHERE tenant_id = $1::uuid`,
      [TENANT_ID],
    );

    // 2. Approval expiry TOCTOU
    const pExp = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '1' },
      riskTier: 2,
    });
    await env.db.query(
      `UPDATE public.agent_approvals SET expires_at = now() - interval '5 minutes' WHERE proposal_id = $1::uuid`,
      [pExp.proposal_id],
    );
    const rExp = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, OWNER_ID, pExp.proposal_id, pExp.nonce, pExp.payload_hash],
      ),
    );
    assert.equal(rExp.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(rExp.rows[0].agent_execute_proposal.reason, 'approval_missing_or_expired');

    // 3. Four-Eyes & Tier 3 change_ticket DB check constraints
    const pTier3 = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, async (tx) => {
      const r = await tx.query<{ agent_preview: any }>(
        `SELECT public.agent_preview($1::uuid, $2::uuid, 'stock_adjustment', 'stock_adjustment', $3::jsonb, 3::smallint)`,
        [TENANT_ID, STAFF_ID, JSON.stringify({ item_id: PROD_2, delta: '-1' })],
      );
      return r.rows[0].agent_preview;
    });
    await assert.rejects(
      env.db.query(
        `UPDATE public.agent_approvals SET decision = 'approved', approver_id = $2::uuid, change_ticket = 'CHG-1' WHERE proposal_id = $1::uuid`,
        [pTier3.proposal_id, STAFF_ID],
      ),
      /check constraint/i,
    );
    await assert.rejects(
      env.db.query(
        `UPDATE public.agent_approvals SET decision = 'approved', approver_id = $2::uuid, change_ticket = '' WHERE proposal_id = $1::uuid`,
        [pTier3.proposal_id, OWNER_ID],
      ),
      /check constraint/i,
    );

    // 4. Outbox FOR UPDATE SKIP LOCKED claim + janitor stuck-lease recovery
    await env.db.query(
      `INSERT INTO public.agent_outbox (tenant_id, job_type, payload, status)
       VALUES ($1::uuid, 'execute_proposal', '{}'::jsonb, 'queued')`,
      [TENANT_ID],
    );
    const claimed = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_claim_job: any }>(
        `SELECT public.agent_claim_job($1::uuid, 'worker-a', 30)`,
        [TENANT_ID],
      ),
    );
    assert.equal(claimed.rows[0].agent_claim_job.claimed, true);
    const jobId = claimed.rows[0].agent_claim_job.job.id;

    // Simulate expired lease -> janitor re-queues
    await env.db.query(
      `UPDATE public.agent_outbox SET lease_expires_at = now() - interval '1 minute' WHERE id = $1::uuid`,
      [jobId],
    );
    const jan = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_janitor: any }>(`SELECT public.agent_janitor($1::uuid)`, [TENANT_ID]),
    );
    assert.equal(jan.rows[0].agent_janitor.ok, true);
    assert.ok(jan.rows[0].agent_janitor.requeued_jobs >= 1);
  });

  it('prevents negative stock on reversal after external ERP movements and reconciles without wedging', async () => {
    const PROD_EXT = 'ffff3333-3333-4333-8333-333333333333';
    await env.seedProduct({
      id: PROD_EXT,
      tenantId: TENANT_ID,
      name: 'زيت ذرة',
      costPrice: 50,
      salePrice: 70,
      quantityOnHand: 0,
    });

    // 1. Agent purchase +10 (qoh = 10, ledger = 10)
    const pRec = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_purchase',
      actionType: 'record_purchase',
      payload: { item_id: PROD_EXT, qty: '10' },
    });
    const eRec = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pRec.proposal_id, pRec.nonce, pRec.payload_hash],
      ),
    );
    assert.equal(eRec.rows[0].agent_execute_proposal.ok, true);

    // 2. External ERP sale (-6) lowers products.quantity_on_hand to 4 while ledger stays 10
    await env.db.query(
      `INSERT INTO public.inventory_movements (tenant_id, product_id, movement_type, quantity, note)
       VALUES ($1::uuid, $2::uuid, 'sale', -6, 'external_pos_sale')`,
      [TENANT_ID, PROD_EXT],
    );

    // 3. Reversing the +10 receipt must fail safely (4 - 10 = -6 < 0) without driving qoh negative
    const badRev = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'unsafe_external_rev', null)`,
        [TENANT_ID, OWNER_ID, pRec.proposal_id],
      ),
    );
    assert.equal(badRev.rows[0].agent_reverse_proposal.ok, false);
    assert.equal(badRev.rows[0].agent_reverse_proposal.code, 'state_changed');
    assert.equal(badRev.rows[0].agent_reverse_proposal.reason, 'negative_stock_on_reversal');

    const qohCheck = await env.db.query<{ quantity_on_hand: string }>(
      `SELECT quantity_on_hand::text FROM public.products WHERE tenant_id = $1::uuid AND id = $2::uuid`,
      [TENANT_ID, PROD_EXT],
    );
    assert.equal(qohCheck.rows[0].quantity_on_hand, '4.000');

    // 4. Subsequent preview + execute on PROD_EXT must NOT wedge; it reconciles ledger (10 -> 4 -> 2)
    const pNext = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_EXT, qty: '2' },
    });
    assert.equal(Number(pNext.preview_snapshot.lines[0].stock_before), 4);
    const eNext = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pNext.proposal_id, pNext.nonce, pNext.payload_hash],
      ),
    );
    assert.equal(eNext.rows[0].agent_execute_proposal.ok, true);
    assert.equal(Number(eNext.rows[0].agent_execute_proposal.lines[0].balance_after), 2);

    const recon = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_report: any }>(`SELECT public.agent_report($1::uuid, 'ledger_reconciliation')`, [TENANT_ID]),
    );
    const row = recon.rows[0].agent_report.data.find((r: any) => r.item_id === PROD_EXT);
    assert.equal(Number(row.sum_deltas), 2);
    assert.equal(Number(row.latest_balance), 2);
  });

  it('accumulates duplicate (warehouse_id, item_id) lines safely in preview, execute, and reverse without 23514', async () => {
    const PROD_DUP = 'ffff4444-4444-4444-8444-444444444444';
    await env.seedProduct({
      id: PROD_DUP,
      tenantId: TENANT_ID,
      name: 'مكرونة 400جم',
      costPrice: 12,
      salePrice: 18,
      quantityOnHand: 10,
    });

    // 1. Preview with duplicate lines totaling 12 > 10 must fail cleanly with insufficient_stock
    const dupPreviewFail = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_preview: any }>(
        `SELECT public.agent_preview($1::uuid, $2::uuid, 'record_sale', 'record_sale', $3::jsonb, 1::smallint)`,
        [
          TENANT_ID,
          STAFF_ID,
          JSON.stringify({
            lines: [
              { item_id: PROD_DUP, qty: '6' },
              { item_id: PROD_DUP, qty: '6' },
            ],
          }),
        ],
      ),
    );
    assert.equal(dupPreviewFail.rows[0].agent_preview.ok, false);
    assert.equal(dupPreviewFail.rows[0].agent_preview.code, 'insufficient_stock');

    // 2. Tampered/crafted duplicate-line execute exceeding running stock must return state_changed (no 23514 crash)
    const pDupOk = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: {
        lines: [
          { item_id: PROD_DUP, qty: '4' },
          { item_id: PROD_DUP, qty: '4' },
        ],
      },
    });
    assert.equal(Number(pDupOk.preview_snapshot.lines[0].stock_before), 10);
    assert.equal(Number(pDupOk.preview_snapshot.lines[1].stock_before), 6);

    // Lower stock via external movement to 6, or test explicit insufficient_stock on line 2 when snapshot line 1=10->6, line 2=6->0 -> wait: test direct delta overshoot via snapshot update
    await env.db.query(
      `UPDATE public.agent_proposals
          SET preview_snapshot = jsonb_set(preview_snapshot, '{lines,1,delta}', '"-8"'::jsonb)
        WHERE id = $1::uuid`,
      [pDupOk.proposal_id],
    );
    const dupExecFail = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pDupOk.proposal_id, pDupOk.nonce, pDupOk.payload_hash],
      ),
    );
    assert.equal(dupExecFail.rows[0].agent_execute_proposal.ok, false);
    assert.equal(dupExecFail.rows[0].agent_execute_proposal.code, 'state_changed');
    assert.equal(dupExecFail.rows[0].agent_execute_proposal.reason, 'insufficient_stock');

    // 3. Two-line purchase (+5, +5 => qoh 20), then sell 13 (qoh 7). Reversing the (+5, +5) purchase must fail cleanly without 23514
    const pDupBuy = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_purchase',
      actionType: 'record_purchase',
      payload: {
        lines: [
          { item_id: PROD_DUP, qty: '5' },
          { item_id: PROD_DUP, qty: '5' },
        ],
      },
    });
    const eDupBuy = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pDupBuy.proposal_id, pDupBuy.nonce, pDupBuy.payload_hash],
      ),
    );
    assert.equal(eDupBuy.rows[0].agent_execute_proposal.ok, true);

    const pSell13 = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_DUP, qty: '13' },
    });
    const eSell13 = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pSell13.proposal_id, pSell13.nonce, pSell13.payload_hash],
      ),
    );
    assert.equal(eSell13.rows[0].agent_execute_proposal.ok, true);

    const dupRevFail = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'dup_rev_fail', null)`,
        [TENANT_ID, OWNER_ID, pDupBuy.proposal_id],
      ),
    );
    assert.equal(dupRevFail.rows[0].agent_reverse_proposal.ok, false);
    assert.equal(dupRevFail.rows[0].agent_reverse_proposal.code, 'state_changed');
    assert.equal(dupRevFail.rows[0].agent_reverse_proposal.reason, 'negative_stock_on_reversal');
  });

  it('wires record_payment/record_expense, rejects unknown action_type, enforces status/reversal guards, and rejects NULL approver_id', async () => {
    const CUST_ID = 'ffff5555-5555-4555-8555-555555555555';
    await env.db.query(
      `INSERT INTO public.customers (id, tenant_id, name) VALUES ($1::uuid, $2::uuid, 'عميل اختبار')`,
      [CUST_ID, TENANT_ID],
    );

    // 1. Unknown action_type is rejected in preview and execute
    const badAction = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_preview: any }>(
        `SELECT public.agent_preview($1::uuid, $2::uuid, 'unknown_tool', 'unknown_action', '{}'::jsonb, 1::smallint)`,
        [TENANT_ID, STAFF_ID],
      ),
    );
    assert.equal(badAction.rows[0].agent_preview.ok, false);
    assert.equal(badAction.rows[0].agent_preview.code, 'unsupported_action_type');

    // Also verify agent_execute_proposal explicitly rejects unsupported action_type
    const pUnkExec = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '1' },
    });
    await env.db.query(`UPDATE public.agent_proposals SET action_type = 'unknown_action' WHERE id = $1::uuid`, [
      pUnkExec.proposal_id,
    ]);
    const rUnkExec = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pUnkExec.proposal_id, pUnkExec.nonce, pUnkExec.payload_hash],
      ),
    );
    assert.equal(rUnkExec.rows[0].agent_execute_proposal.ok, false);
    assert.equal(rUnkExec.rows[0].agent_execute_proposal.code, 'unsupported_action_type');

    // 2. record_payment genuinely writes to public.payments and reverses via compensating payment
    const pPay = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_payment',
      actionType: 'record_payment',
      payload: { party_type: 'customer', party_id: CUST_ID, direction: 'in', amount: '250.50', notes: 'دفعة عميل' },
    });
    const ePay = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pPay.proposal_id, pPay.nonce, pPay.payload_hash],
      ),
    );
    assert.equal(ePay.rows[0].agent_execute_proposal.ok, true);
    assert.ok(ePay.rows[0].agent_execute_proposal.payment_id);

    const payRows = await env.db.query<{ amount: string; direction: string }>(
      `SELECT amount::text, direction::text FROM public.payments WHERE id = $1::uuid`,
      [ePay.rows[0].agent_execute_proposal.payment_id],
    );
    assert.equal(payRows.rows.length, 1);
    assert.equal(payRows.rows[0].amount, '250.50');
    assert.equal(payRows.rows[0].direction, 'in');

    const revPay = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_payment', null)`,
        [TENANT_ID, OWNER_ID, pPay.proposal_id],
      ),
    );
    assert.equal(revPay.rows[0].agent_reverse_proposal.ok, true);
    assert.ok(revPay.rows[0].agent_reverse_proposal.compensating_payment_id);

    // Reversing a reversal proposal must be rejected
    const revOfRev = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'rev_of_rev', null)`,
        [TENANT_ID, OWNER_ID, revPay.rows[0].agent_reverse_proposal.reversal_proposal_id],
      ),
    );
    assert.equal(revOfRev.rows[0].agent_reverse_proposal.ok, false);
    assert.equal(revOfRev.rows[0].agent_reverse_proposal.code, 'cannot_reverse_reversal');

    // 3. record_expense genuinely writes to public.expenses and reverses cleanly
    const pExp = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_expense',
      actionType: 'record_expense',
      payload: { category: 'utilities', amount: '120.00', description: 'فاتورة كهرباء' },
    });
    const eExp = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
        [TENANT_ID, STAFF_ID, pExp.proposal_id, pExp.nonce, pExp.payload_hash],
      ),
    );
    assert.equal(eExp.rows[0].agent_execute_proposal.ok, true);
    assert.ok(eExp.rows[0].agent_execute_proposal.expense_id);

    const expRow = await env.db.query<{ category: string; amount: string }>(
      `SELECT category, amount::text FROM public.expenses WHERE id = $1::uuid`,
      [eExp.rows[0].agent_execute_proposal.expense_id],
    );
    assert.equal(expRow.rows[0].category, 'utilities');
    assert.equal(expRow.rows[0].amount, '120.00');

    const revExp = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
      tx.query<{ agent_reverse_proposal: any }>(
        `SELECT public.agent_reverse_proposal($1::uuid, $2::uuid, $3::uuid, 'undo_expense', null)`,
        [TENANT_ID, OWNER_ID, pExp.proposal_id],
      ),
    );
    assert.equal(revExp.rows[0].agent_reverse_proposal.ok, true);

    const expAfter = await env.db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.expenses WHERE id = $1::uuid`,
      [eExp.rows[0].agent_execute_proposal.expense_id],
    );
    assert.equal(expAfter.rows[0].cnt, '0');

    // 4. 'failed' / 'draft' proposals cannot be executed
    const pFailed = await previewAndApprove({
      actorId: STAFF_ID,
      toolName: 'record_sale',
      actionType: 'record_sale',
      payload: { item_id: PROD_2, qty: '1' },
    });
    for (const badStatus of ['failed', 'draft', 'executing']) {
      await env.db.query(`UPDATE public.agent_proposals SET status = $2 WHERE id = $1::uuid`, [
        pFailed.proposal_id,
        badStatus,
      ]);
      const rBadStatus = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
        tx.query<{ agent_execute_proposal: any }>(
          `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, null, null)`,
          [TENANT_ID, STAFF_ID, pFailed.proposal_id, pFailed.nonce, pFailed.payload_hash],
        ),
      );
      assert.equal(rBadStatus.rows[0].agent_execute_proposal.ok, false);
      assert.equal(rBadStatus.rows[0].agent_execute_proposal.code, 'state_changed');
      assert.equal(rBadStatus.rows[0].agent_execute_proposal.reason, 'invalid_proposal_status');
    }

    // 5. agent_approvals CHECK constraint rejects decision = 'approved' with approver_id IS NULL
    const pNullApp = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, async (tx) => {
      const r = await tx.query<{ agent_preview: any }>(
        `SELECT public.agent_preview($1::uuid, $2::uuid, 'record_sale', 'record_sale', $3::jsonb, 2::smallint)`,
        [TENANT_ID, STAFF_ID, JSON.stringify({ item_id: PROD_2, qty: '1' })],
      );
      return r.rows[0].agent_preview;
    });
    await assert.rejects(
      env.db.query(
        `UPDATE public.agent_approvals SET decision = 'approved', approver_id = NULL WHERE proposal_id = $1::uuid`,
        [pNullApp.proposal_id],
      ),
      /check constraint/i,
    );
  });
});
