import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPgliteDb, type AgentTestDb } from './helpers/pglite.ts';

/**
 * 0004_agent_api.sql — HTTP API surface for the agent backend.
 *
 * Covers the six service-role RPCs the Vercel/Node handler calls:
 *   private.agent_api_guard            (via every RPC below)
 *   public.agent_api_append_event      + agent_api_events   (WORM run stream)
 *   public.agent_api_kill_switch_list  + agent_api_kill_switch_set
 *   public.agent_api_inbox
 *   public.agent_api_approve           + agent_api_reject   (Four-Eyes, tier-3 ticket)
 *
 * Business failures come back as { ok:false, code, reason } (0002 style);
 * context/auth problems raise SQLSTATE (45010 / 42501 / 22023).
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaa1111-1111-4111-8111-111111111111';
const STAFF_A = 'aaaa2222-1111-4111-8111-111111111111';
const VIEWER_A = 'aaaa3333-1111-4111-8111-111111111111';
const OWNER_B = 'bbbb1111-2222-4222-8222-222222222222';
const PROD_A = 'cccc1111-1111-4111-8111-111111111111';
const RUN_A = 'dddd1111-1111-4111-8111-111111111111';

type RpcResult = Record<string, unknown>;

describe('Stage 3 API surface: 0004_agent_api.sql RPCs', () => {
  let env: AgentTestDb;

  async function rpc(
    fn: string,
    args: unknown[],
    opts: { role?: 'service_role' | 'authenticated'; gucTenantId?: string; gucActorId?: string } = {},
  ): Promise<RpcResult> {
    const res = await env.asRole(
      { role: opts.role ?? 'service_role', gucTenantId: opts.gucTenantId, gucActorId: opts.gucActorId },
      async (tx) =>
        tx.query(
          `SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`,
          args as never[],
        ),
    );
    return res.rows[0][fn] as RpcResult;
  }

  async function expectRaise(fn: string, args: unknown[], sqlstate: string): Promise<void> {
    let err: Error | null = null;
    try {
      await rpc(fn, args);
    } catch (e) {
      err = e as Error;
    }
    assert.ok(err, `expected ${fn} to raise ${sqlstate}`);
    const code = (err as Error & { code?: string }).code;
    assert.ok(
      code === sqlstate || new RegExp(sqlstate).test(err.message),
      `expected ${sqlstate} but got code=${code ?? '?'} message=${err.message}`,
    );
  }

  async function previewSale(runId: string | null, idemKey?: string) {
    return rpc('agent_preview', [
      TENANT_A,
      STAFF_A,
      'record_sale',
      'record_sale',
      JSON.stringify({ item_id: PROD_A, qty: '2' }),
      2,
      runId,
      idemKey ?? null,
    ]);
  }

  before(async () => {
    env = await createAgentPgliteDb();
    await env.seedUser({ id: OWNER_A, email: 'owner-a@test.local' });
    await env.seedUser({ id: STAFF_A, email: 'staff-a@test.local' });
    await env.seedUser({ id: VIEWER_A, email: 'viewer-a@test.local' });
    await env.seedUser({ id: OWNER_B, email: 'owner-b@test.local' });

    await env.seedTenant({ id: TENANT_A, name: 'Store A', ownerId: OWNER_A });
    await env.addMember({ tenantId: TENANT_A, userId: STAFF_A, role: 'staff' });
    await env.addMember({ tenantId: TENANT_A, userId: VIEWER_A, role: 'viewer' });
    await env.seedTenant({ id: TENANT_B, name: 'Store B', ownerId: OWNER_B });
    await env.seedProduct({
      id: PROD_A,
      tenantId: TENANT_A,
      name: 'شاي ليبتون',
      quantityOnHand: 20,
      costPrice: 50,
      salePrice: 70,
    });
  });

  it('API-1: guard rejects null tenant (45010) and non-member actors (42501)', async () => {
    await expectRaise('agent_api_events', [null, OWNER_A, RUN_A, 0, 10], '45010');
    await expectRaise('agent_api_events', [TENANT_A, OWNER_B, RUN_A, 0, 10], '42501');
  });

  it('API-2: append_event + events round-trip with after_id replay cursor', async () => {
    const id1 = Number(await rpc('agent_api_append_event', [TENANT_A, STAFF_A, RUN_A, 'run.started', {}]));
    const id2 = Number(
      await rpc('agent_api_append_event', [
        TENANT_A,
        STAFF_A,
        RUN_A,
        'tool.call',
        { tool: 'inventory.search_products' },
      ]),
    );
    assert.ok(Number.isFinite(id1) && id1 > 0);
    assert.ok(id2 > id1, 'event ids must be monotonic per tenant');

    const all = (await rpc('agent_api_events', [TENANT_A, STAFF_A, RUN_A, 0, 50])) as Array<
      Record<string, unknown>
    >;
    assert.equal(all.length, 2);
    assert.equal(all[0].event_type, 'run.started');

    const after = (await rpc('agent_api_events', [
      TENANT_A,
      STAFF_A,
      RUN_A,
      id1,
      50,
    ])) as Array<Record<string, unknown>>;
    assert.equal(after.length, 1);
    assert.equal(after[0].event_type, 'tool.call');

    // other tenant cannot read the stream
    const foreign = (await rpc('agent_api_events', [TENANT_B, OWNER_B, RUN_A, 0, 50])) as unknown[];
    assert.equal(foreign.length, 0);
  });

  it('API-3: kill-switch console — admin-only arm, effective mode, release', async () => {
    // staff cannot arm
    await expectRaise(
      'agent_api_kill_switch_set',
      [TENANT_A, STAFF_A, 'tenant', null, 'disabled', 'nope'],
      '42501',
    );
    // tool scope requires tool_name
    await expectRaise(
      'agent_api_kill_switch_set',
      [TENANT_A, OWNER_A, 'tool', '  ', 'disabled', 'nope'],
      '22023',
    );
    // invalid mode
    await expectRaise(
      'agent_api_kill_switch_set',
      [TENANT_A, OWNER_A, 'tenant', null, 'paused', 'nope'],
      '22023',
    );

    const armed = await rpc('agent_api_kill_switch_set', [
      TENANT_A,
      OWNER_A,
      'tenant',
      null,
      'disabled',
      'incident 42',
    ]);
    assert.equal(armed.ok, true);

    const listed = await rpc('agent_api_kill_switch_list', [TENANT_A, OWNER_A]);
    assert.equal(listed.effective_mode, 'disabled');
    const switches = listed.switches as Array<Record<string, unknown>>;
    assert.ok(switches.some((s) => s.scope === 'tenant' && s.mode === 'disabled'));

    // release -> effective back to active
    const released = await rpc('agent_api_kill_switch_set', [
      TENANT_A,
      OWNER_A,
      'tenant',
      null,
      'active',
      'incident closed',
    ]);
    assert.equal(released.ok, true);
    const after = await rpc('agent_api_kill_switch_list', [TENANT_A, OWNER_A]);
    assert.equal(after.effective_mode, 'active');
  });

  it('API-4: inbox shows pending tier-2 proposal; approve enforces nonce + Four-Eyes; execute then succeeds', async () => {
    const preview = await previewSale(RUN_A, 'idem-api-4');
    assert.equal(preview.ok, true);
    const proposalId = preview.proposal_id as string;
    const nonce = preview.nonce as string;
    const payloadHash = preview.payload_hash as string;

    const inbox = (await rpc('agent_api_inbox', [TENANT_A, STAFF_A, 'pending_approval', RUN_A, 20])) as Array<
      Record<string, unknown>
    >;
    const row = inbox.find((r) => r.id === proposalId);
    assert.ok(row, 'proposal must appear in the inbox filtered by run');
    assert.equal(row.approval_decision, 'pending');
    assert.equal(row.four_eyes_required, true);
    assert.equal(row.nonce, nonce);

    // wrong nonce -> binding mismatch
    const badNonce = await rpc('agent_api_approve', [
      TENANT_A,
      OWNER_A,
      proposalId,
      '99999999-9999-4999-8999-999999999999',
    ]);
    assert.equal(badNonce.ok, false);
    assert.equal(badNonce.code, 'binding_mismatch');

    // requester cannot approve own proposal (Four-Eyes)
    const selfApprove = await rpc('agent_api_approve', [TENANT_A, STAFF_A, proposalId, nonce]);
    assert.equal(selfApprove.ok, false);
    assert.equal(selfApprove.code, 'four_eyes_violation');

    // viewer cannot approve
    const viewerApprove = await rpc('agent_api_approve', [TENANT_A, VIEWER_A, proposalId, nonce]);
    assert.equal(viewerApprove.ok, false);
    assert.equal(viewerApprove.code, 'forbidden');

    // owner approves
    const approved = await rpc('agent_api_approve', [TENANT_A, OWNER_A, proposalId, nonce]);
    assert.equal(approved.ok, true);
    assert.equal(approved.status, 'approved');

    // idempotent re-approve
    const again = await rpc('agent_api_approve', [TENANT_A, OWNER_A, proposalId, nonce]);
    assert.equal(again.ok, true);
    assert.equal(again.idempotent, true);

    // execute with the binding material from preview
    const executed = await rpc('agent_execute_proposal', [
      TENANT_A,
      OWNER_A,
      proposalId,
      nonce,
      payloadHash,
      'idem-api-4-exec',
    ]);
    assert.equal(executed.ok, true, JSON.stringify(executed));

    const stock = await env.db.query<{ quantity_on_hand: string }>(
      `SELECT quantity_on_hand::text FROM public.products WHERE id = $1::uuid`,
      [PROD_A],
    );
    assert.equal(Number(stock.rows[0].quantity_on_hand), 18);
  });

  it('API-5: reject closes the proposal and blocks later execution', async () => {
    const preview = await previewSale(null, 'idem-api-5');
    const proposalId = preview.proposal_id as string;
    const nonce = preview.nonce as string;
    const payloadHash = preview.payload_hash as string;

    const rejected = await rpc('agent_api_reject', [TENANT_A, OWNER_A, proposalId, nonce, 'لا']);
    assert.equal(rejected.ok, true);
    assert.equal(rejected.status, 'rejected');

    const executed = await rpc('agent_execute_proposal', [
      TENANT_A,
      OWNER_A,
      proposalId,
      nonce,
      payloadHash,
    ]);
    assert.equal(executed.ok, false);
    assert.equal(executed.code, 'state_changed');
  });

  it('API-6: tier-3 approve requires a change ticket, then passes', async () => {
    const preview = await rpc('agent_preview', [
      TENANT_A,
      STAFF_A,
      'inventory.bulk_price_change',
      'update_price',
      JSON.stringify({ item_id: PROD_A, new_sale_price: '75' }),
      3,
      null,
      'idem-api-6',
    ]);
    assert.equal(preview.ok, true);
    const proposalId = preview.proposal_id as string;
    const nonce = preview.nonce as string;

    const noTicket = await rpc('agent_api_approve', [TENANT_A, OWNER_A, proposalId, nonce]);
    assert.equal(noTicket.ok, false);
    assert.equal(noTicket.code, 'change_ticket_required');

    const withTicket = await rpc('agent_api_approve', [
      TENANT_A,
      OWNER_A,
      proposalId,
      nonce,
      'CHG-2026-001',
      'موافقة إدارية',
    ]);
    assert.equal(withTicket.ok, true);

    const inbox = (await rpc('agent_api_inbox', [TENANT_A, OWNER_A, 'approved', null, 50])) as Array<
      Record<string, unknown>
    >;
    const row = inbox.find((r) => r.id === proposalId);
    assert.ok(row);
    assert.equal(row.change_ticket, 'CHG-2026-001');
    assert.equal(row.approval_decision, 'approved');
  });

  it('API-7: non-member tenant cannot use the API surface at all', async () => {
    await expectRaise('agent_api_inbox', [TENANT_A, OWNER_B, 'all', null, 10], '42501');
    await expectRaise('agent_api_approve', [TENANT_A, OWNER_B, '00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000'], '42501');
  });

  it('API-8: agent_api_proposal fetches one proposal for binding pre-flight', async () => {
    const preview = await previewSale(null, 'idem-api-8');
    const proposalId = preview.proposal_id as string;

    const row = (await rpc('agent_api_proposal', [TENANT_A, STAFF_A, proposalId])) as Record<string, unknown>;
    assert.equal(row.id, proposalId);
    assert.equal(row.tool_name, 'record_sale');
    assert.equal(row.action_type, 'record_sale');
    assert.equal(row.status, 'pending_approval');
    assert.equal(row.nonce, preview.nonce);
    assert.equal(row.payload_hash, preview.payload_hash);

    // unknown id → null (not an error); cross-tenant → 42501
    const missing = await rpc('agent_api_proposal', [
      TENANT_A,
      STAFF_A,
      '00000000-0000-4000-8000-000000000000',
    ]);
    assert.equal(missing, null);
    await expectRaise('agent_api_proposal', [TENANT_A, OWNER_B, proposalId], '42501');
  });
});
