import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { configureAgentBackend, resetAgentBackendForTests } from '../../src/api/agent/db.ts';
import { handleAgentRoute } from '../../src/api/agent/routes.ts';
import type { AgentSession } from '../../src/api/agent/context.ts';

/**
 * tests/agent/http-routes.test.ts — the /api/agent/* HTTP layer against a
 * FAKE Supabase REST API (no network, no real project):
 *
 *   handleAgentRoute → runs/approvals/kill-switch handlers
 *     → orchestrator + keyless deterministic model (Arabic keywords)
 *     → src/agent/adapters/supabase.ts (payload translation, tier hints)
 *     → supabase-js rpc()/select() intercepted by the fake fetch
 *
 * This is the serverless-wiring proof: the same dispatcher the Vercel
 * function and server/dev.ts mount inside handleApi.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const STAFF = 'aaaa2222-1111-4111-8111-111111111111';
const ADMIN = 'aaaa1111-1111-4111-8111-111111111111';
const PROD = 'cccc1111-1111-4111-8111-111111111111';
const PROP = 'dddd1111-1111-4111-8111-111111111111';
const HASH64 = 'a'.repeat(64);
const NONCE = '12345678-1234-4123-8123-123456789abc';

const STAFF_SESSION: AgentSession = { userId: STAFF, tenantId: TENANT_A, role: 'staff', isAdmin: false };
const ADMIN_SESSION: AgentSession = { userId: ADMIN, tenantId: TENANT_A, role: 'admin', isAdmin: true };

interface FakeCall {
  fn: string;
  args: Record<string, unknown>;
}
interface FakeTableCall {
  table: string;
  url: string;
  objectMode: boolean;
}

type RpcHandler = (args: Record<string, unknown>) => unknown;

function makeFake(rpcHandlers: Record<string, RpcHandler>, tableRows: Record<string, unknown[]> = {}) {
  const rpcCalls: FakeCall[] = [];
  const tableCalls: FakeTableCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const rpcMatch = url.match(/\/rpc\/([A-Za-z_]+)$/);
    if (rpcMatch) {
      const fn = rpcMatch[1];
      const args = (JSON.parse(String(init?.body ?? '{}')) ?? {}) as Record<string, unknown>;
      rpcCalls.push({ fn, args });
      const handler = rpcHandlers[fn];
      if (!handler) {
        return Response.json(
          { code: 'PGRST202', message: `function public.${fn} does not exist`, details: null, hint: null },
          { status: 400 },
        );
      }
      const out = handler(args);
      if (out && typeof out === 'object' && '__error' in (out as Record<string, unknown>)) {
        const err = (out as { __error: Record<string, unknown> }).__error;
        return Response.json(err, { status: 400 });
      }
      return Response.json(out);
    }
    const tableMatch = url.match(/\/rest\/v1\/([A-Za-z_]+)(\?|$)/);
    if (tableMatch) {
      const table = tableMatch[1];
      const headers = new Headers(init?.headers ?? undefined);
      const objectMode = (headers.get('accept') ?? '').includes('pgrst.object');
      tableCalls.push({ table, url, objectMode });
      const rows = tableRows[table] ?? [];
      if (objectMode) return Response.json(rows[0] ?? null);
      return Response.json(rows);
    }
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, rpcCalls, tableCalls };
}

function useFake(fake: ReturnType<typeof makeFake>): void {
  configureAgentBackend({
    url: 'https://fake.supabase.test',
    secretKey: 'sb_secret_test',
    fetchImpl: fake.fetchImpl,
  });
}

function agentReq(path: string, init?: { method?: string; body?: unknown }): { req: Request; url: URL } {
  const method = init?.method ?? 'GET';
  const req = new Request(`https://app.test${path}`, {
    method,
    ...(init?.body !== undefined
      ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } }
      : {}),
  });
  return { req, url: new URL(req.url) };
}

const PRODUCT_ROW = {
  id: PROD,
  name: 'صابون لوكس 120 جم',
  sku: 'LX-120',
  barcode: null,
  unit: 'piece',
  quantity_on_hand: '60',
  cost_price: '50.0000',
  sale_price: '70.00',
  reorder_level: '5.000',
};

const INBOX_ROW = {
  id: PROP,
  run_id: null,
  actor_id: STAFF,
  tool_name: 'inventory.stock_adjustment',
  action_type: 'stock_adjustment',
  risk_tier: 2,
  status: 'pending_approval',
  payload: { item_id: PROD, delta: '-5' },
  payload_hash: HASH64,
  nonce: NONCE,
  preview_snapshot: {
    actor_role: 'staff',
    lines: [
      {
        warehouse_id: 'wh-1',
        item_id: PROD,
        item_name: 'صابون لوكس 120 جم',
        uom: 'piece',
        delta: '-5',
        stock_before: '60',
        stock_after: '55',
        unit_cost: '50.0000',
        sale_price: '70.00',
      },
    ],
    total_qty: '5',
    total_value: '250.00',
  },
  expires_at: new Date(Date.now() + 600_000).toISOString(),
  created_at: new Date().toISOString(),
  executed_at: null,
  error_code: null,
  error_message: null,
  result_summary: null,
  reverses_proposal_id: null,
  reversed_at: null,
  approval_decision: 'pending',
  approver_id: null,
  four_eyes_required: true,
  change_ticket: null,
  note: null,
  decided_at: null,
};

beforeEach(() => {
  resetAgentBackendForTests();
});

describe('Agent HTTP layer (web-standard dispatch over fake Supabase)', () => {
  it('ROUTE-1: non-agent paths pass through (null) and missing session → 401', async () => {
    const fake = makeFake({});
    useFake(fake);
    const { req, url } = agentReq('/api/health');
    assert.equal(await handleAgentRoute(req, url, '/api/health', STAFF_SESSION), null);

    const { req: r2, url: u2 } = agentReq('/api/agent/runs', { method: 'POST', body: { message: 'x' } });
    const res = await handleAgentRoute(r2, u2, '/api/agent/runs', null);
    assert.equal(res?.status, 401);
    const body = (await res?.json()) as { error: { sqlstate: string } };
    assert.equal(body.error.sqlstate, '45010');
  });

  it('ROUTE-2: read run — deterministic model → agent_report, events persisted, identity server-derived', async () => {
    let eventSeq = 0;
    const fake = makeFake(
      {
        agent_api_kill_switch_list: () => ({ effective_mode: 'active', switches: [] }),
        agent_api_append_event: () => ++eventSeq,
        agent_report: (args) => {
          assert.equal(args.p_tenant_id, TENANT_A);
          assert.equal(args.p_report_type, 'stock_summary');
          assert.equal(typeof args.p_params, 'object');
          return { ok: true, report_type: 'stock_summary', data: [{ name: 'شاي ليبتون', quantity_on_hand: '20' }] };
        },
      },
      { products: [PRODUCT_ROW] },
    );
    useFake(fake);

    const { req, url } = agentReq('/api/agent/runs', { method: 'POST', body: { message: 'ملخص المخزون' } });
    const res = await handleAgentRoute(req, url, '/api/agent/runs', STAFF_SESSION);
    assert.equal(res?.status, 200);
    const body = (await res?.json()) as {
      success: boolean;
      run_id: string;
      reads: Array<{ tool: string; result: { data: unknown[] } }>;
      error: unknown;
    };
    assert.equal(body.success, true);
    assert.match(body.run_id, /^[0-9a-f-]{36}$/);
    assert.equal(body.error, null);
    assert.equal(body.reads.length, 1);
    assert.equal(body.reads[0].tool, 'reports.stock_summary');

    // run.started + every orchestrator event persisted by the HTTP layer.
    const events = fake.rpcCalls.filter((c) => c.fn === 'agent_api_append_event').map((c) => c.args.p_event_type);
    assert.ok(events.includes('run.started'), `run.started persisted, got ${JSON.stringify(events)}`);
    assert.ok(events.includes('run.completed') || events.includes('run.failed'));
    assert.ok(events.every((t) => typeof t === 'string'));
  });

  it('ROUTE-3: kill switch armed → 423 before the model runs', async () => {
    const fake = makeFake({
      agent_api_kill_switch_list: () => ({
        effective_mode: 'disabled',
        switches: [{ id: 'k1', tenant_id: TENANT_A, scope: 'tenant', tool_name: '*', mode: 'disabled', reason: 'x', updated_by: ADMIN, created_at: '', updated_at: '' }],
      }),
      agent_api_append_event: () => 1,
    });
    useFake(fake);

    const { req, url } = agentReq('/api/agent/runs', { method: 'POST', body: { message: 'ملخص المخزون' } });
    const res = await handleAgentRoute(req, url, '/api/agent/runs', STAFF_SESSION);
    assert.equal(res?.status, 423);
    assert.equal(fake.rpcCalls.filter((c) => c.fn === 'agent_api_append_event').length, 0);
  });

  it('ROUTE-4: write run — param translation, tier hint, and tier-1 auto-execute with run idempotency key', async () => {
    const fake = makeFake(
      {
        agent_api_kill_switch_list: () => ({ effective_mode: 'active', switches: [] }),
        agent_api_append_event: () => 1,
        agent_report: () => ({ ok: true, report_type: 'stock_summary', data: [] }),
        agent_preview: (args) => {
          assert.equal(args.p_tenant_id, TENANT_A);
          assert.equal(args.p_actor_id, STAFF);
          assert.equal(args.p_tool_name, 'inventory.stock_adjustment');
          assert.equal(args.p_action_type, 'stock_adjustment');
          const payload = args.p_payload as Record<string, unknown>;
          assert.equal(payload.item_id, PROD);
          assert.equal(payload.delta, '-5');
          assert.ok((args.p_risk_tier as number) >= 1, 'tier hint applied');
          return {
            ok: true,
            proposal_id: PROP,
            status: 'previewed',
            risk_tier: args.p_risk_tier,
            payload_hash: HASH64,
            preview_hash: HASH64,
            nonce: NONCE,
            expires_at: new Date(Date.now() + 600_000).toISOString(),
            preview_snapshot: { actor_role: 'staff', lines: [] },
          };
        },
        agent_execute_proposal: (args) => {
          assert.equal(args.p_proposal_id, PROP);
          assert.equal(args.p_nonce, NONCE);
          assert.equal(args.p_payload_hash, HASH64);
          const key = String(args.p_idempotency_key);
          assert.match(key, /^run:[0-9a-f-]{36}:dddd1111/, 'deterministic run idempotency key');
          return { ok: true, status: 'executed', proposal_id: PROP, rotated_nonce: NONCE, lines: [] };
        },
      },
      { products: [PRODUCT_ROW] },
    );
    useFake(fake);

    const { req, url } = agentReq('/api/agent/runs', { method: 'POST', body: { message: 'اخصم 5 من صابون لوكس' } });
    const res = await handleAgentRoute(req, url, '/api/agent/runs', STAFF_SESSION);
    assert.equal(res?.status, 200);
    const body = (await res?.json()) as {
      success: boolean;
      proposals: Array<{ proposal_id: string; status: string }>;
      executed: Array<{ ok: boolean; proposal_id: string }>;
      execution_errors: unknown[];
    };
    assert.equal(body.success, true);
    assert.ok(body.proposals.length >= 1, 'proposal created');
    assert.equal(body.proposals[0].status, 'approved', 'fork previewed → origin approved vocabulary');
    assert.equal(body.executed.length, 1);
    assert.equal(body.executed[0].ok, true);
    assert.equal(body.execution_errors.length, 0);
  });

  it('ROUTE-5: inbox maps fork rows onto the origin UI shape (impact via mapForkImpact)', async () => {
    const fake = makeFake({
      agent_api_inbox: () => [INBOX_ROW],
    });
    useFake(fake);

    const { req, url } = agentReq('/api/agent/approvals?status=pending_approval');
    const res = await handleAgentRoute(req, url, '/api/agent/approvals', STAFF_SESSION);
    assert.equal(res?.status, 200);
    const body = (await res?.json()) as {
      success: boolean;
      items: Array<Record<string, any>>;
      viewer: { role: string; canApprove: boolean };
    };
    const item = body.items[0];
    assert.equal(item.tool, 'inventory.stock_adjustment');
    assert.equal(item.requester_id, STAFF);
    assert.equal(item.requester_role, 'staff');
    assert.equal(item.approval_decision, 'pending');
    assert.equal(item.preview.kind, 'stock');
    assert.equal(item.preview.stock_after, '55');
    assert.equal(item.preview.expected_balance, '60');
    assert.equal(body.viewer.role, 'staff');
    assert.equal(body.viewer.canApprove, false);
  });

  it('ROUTE-6: kill-switch console — scope mapping + admin gate', async () => {
    const fake = makeFake({
      agent_api_kill_switch_list: () => ({
        effective_mode: 'disabled',
        switches: [
          { id: 'k1', tenant_id: TENANT_A, scope: 'tenant', tool_name: '*', mode: 'disabled', reason: 'حادث', updated_by: ADMIN, created_at: '', updated_at: '' },
        ],
      }),
      agent_api_kill_switch_set: (args) => {
        assert.equal(args.p_scope, 'tenant');
        assert.equal(args.p_mode, 'disabled');
        return { ok: true, switch: { id: 'k1', tenant_id: TENANT_A, scope: 'tenant', tool_name: '*', mode: 'disabled', reason: args.p_reason, updated_by: STAFF, created_at: '', updated_at: '' } };
      },
    });
    useFake(fake);

    // GET maps tenant-scope disabled → effective_scope 'writes'
    const get = agentReq('/api/agent/kill-switch');
    const getRes = await handleAgentRoute(get.req, get.url, '/api/agent/kill-switch', STAFF_SESSION);
    assert.equal(getRes?.status, 200);
    const getState = (await getRes?.json()) as { effective_scope: string; switches: Array<{ scope: string; active: boolean }> };
    assert.equal(getState.effective_scope, 'writes');
    assert.equal(getState.switches[0].active, true);

    // POST as staff → 403 (admin gate, no RPC)
    const postStaff = agentReq('/api/agent/kill-switch', { method: 'POST', body: { scope: 'writes', reason: 'x' } });
    const staffRes = await handleAgentRoute(postStaff.req, postStaff.url, '/api/agent/kill-switch', STAFF_SESSION);
    assert.equal(staffRes?.status, 403);
    assert.equal(fake.rpcCalls.filter((c) => c.fn === 'agent_api_kill_switch_set').length, 0);

    // POST as admin → 201 + fork vocabulary
    const postAdmin = agentReq('/api/agent/kill-switch', { method: 'POST', body: { scope: 'writes', reason: 'حادث' } });
    const adminRes = await handleAgentRoute(postAdmin.req, postAdmin.url, '/api/agent/kill-switch', ADMIN_SESSION);
    assert.equal(adminRes?.status, 201);
  });

  it('ROUTE-7: approve binding mismatch → 403; /sync retired → 410', async () => {
    const fake = makeFake({
      agent_api_proposal: () => INBOX_ROW,
    });
    useFake(fake);

    const { req, url } = agentReq(`/api/agent/approvals/${PROP}/approve`, {
      method: 'POST',
      body: { nonce: '99999999-9999-4999-8999-999999999999', payload_hash: HASH64 },
    });
    const res = await handleAgentRoute(req, url, `/api/agent/approvals/${PROP}/approve`, ADMIN_SESSION);
    assert.equal(res?.status, 403);
    const body = (await res?.json()) as { error: { code: string; sqlstate: string } };
    assert.equal(body.error.code, 'confirmation_binding_mismatch');
    assert.equal(body.error.sqlstate, '45004');

    const sync = agentReq('/api/agent/sync', { method: 'POST', body: {} });
    const syncRes = await handleAgentRoute(sync.req, sync.url, '/api/agent/sync', ADMIN_SESSION);
    assert.equal(syncRes?.status, 410);
  });

  it('ROUTE-8: SQLSTATE from PostgREST maps to HTTP (42501 → 403)', async () => {
    const fake = makeFake({
      agent_api_inbox: () => ({ __error: { code: '42501', message: 'forbidden: actor is not an active member', details: null, hint: null } }),
    });
    useFake(fake);
    const { req, url } = agentReq('/api/agent/approvals');
    const res = await handleAgentRoute(req, url, '/api/agent/approvals', STAFF_SESSION);
    assert.equal(res?.status, 403);
  });
});
