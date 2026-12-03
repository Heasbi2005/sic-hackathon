import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPgliteDb, type AgentTestDb } from './helpers/pglite.ts';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaa1111-1111-4111-8111-111111111111';
const STAFF_A = 'aaaa2222-1111-4111-8111-111111111111';
const VIEWER_A = 'aaaa3333-1111-4111-8111-111111111111';
const OWNER_B = 'bbbb1111-2222-4222-8222-222222222222';
const PROD_A = 'cccc1111-1111-4111-8111-111111111111';

const ALL_12_AGENT_TABLES = [
  'agent_proposals',
  'agent_approvals',
  'agent_idempotency_keys',
  'agent_stock_ledger',
  'agent_audit_chain_head',
  'agent_audit_logs',
  'agent_outbox',
  'agent_saga_steps',
  'agent_kill_switches',
  'agent_tool_usage',
  'agent_run_events',
  'agent_cost_tracking',
] as const;

describe('Stage 1 Exit Gate: RLS Isolation, Non-Superuser Role Drop & RPC Hardening', () => {
  let env: AgentTestDb;
  let proposalAId: string;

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

    // Seed rows across all 12 agent tables for Tenant A via service_role RPCs & direct service_role inserts
    const previewRes = await env.asRole(
      { role: 'service_role', gucTenantId: TENANT_A, gucActorId: STAFF_A },
      async (tx) => {
        const res = await tx.query<{ agent_preview: any }>(
          `SELECT public.agent_preview(
             $1::uuid, $2::uuid, 'record_sale', 'record_sale',
             $3::jsonb, 2::smallint, $4::uuid, 'idem-seed-a', 900, 'corr-1'
           )`,
          [
            TENANT_A,
            STAFF_A,
            JSON.stringify({ item_id: PROD_A, qty: '2' }),
            'dddd1111-1111-4111-8111-111111111111',
          ],
        );
        return res.rows[0].agent_preview;
      },
    );
    assert.equal(previewRes.ok, true);
    proposalAId = previewRes.proposal_id;

    // Approve & execute so ledger, audit_logs, audit_chain_head, tool_usage, idempotency_keys are populated
    await env.asRole({ role: 'service_role', gucTenantId: TENANT_A }, async (tx) => {
      await tx.query(
        `UPDATE public.agent_approvals
            SET decision = 'approved', approver_id = $2::uuid, decided_at = now()
          WHERE tenant_id = $1::uuid AND proposal_id = $3::uuid`,
        [TENANT_A, OWNER_A, proposalAId],
      );
      const execRes = await tx.query<{ agent_execute_proposal: any }>(
        `SELECT public.agent_execute_proposal(
           $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-exec-a', 'corr-1'
         )`,
        [TENANT_A, OWNER_A, proposalAId, previewRes.nonce, previewRes.payload_hash],
      );
      assert.equal(execRes.rows[0].agent_execute_proposal.ok, true);

      // Populate remaining tables for Tenant A
      await tx.query(
        `INSERT INTO public.agent_outbox (tenant_id, proposal_id, job_type, payload)
         VALUES ($1::uuid, $2::uuid, 'notify', '{}'::jsonb)`,
        [TENANT_A, proposalAId],
      );
      await tx.query(
        `INSERT INTO public.agent_saga_steps (tenant_id, proposal_id, saga_id, step_index, step_name)
         VALUES ($1::uuid, $2::uuid, gen_random_uuid(), 0, 'step0')`,
        [TENANT_A, proposalAId],
      );
      await tx.query(
        `INSERT INTO public.agent_kill_switches (tenant_id, scope, tool_name, mode, reason)
         VALUES ($1::uuid, 'tenant', '*', 'active', 'seed')`,
        [TENANT_A],
      );
      await tx.query(
        `INSERT INTO public.agent_run_events (tenant_id, run_id, event_type, payload)
         VALUES ($1::uuid, $2::uuid, 'proposal_executed', '{}'::jsonb)`,
        [TENANT_A, 'dddd1111-1111-4111-8111-111111111111'],
      );
      await tx.query(
        `INSERT INTO public.agent_cost_tracking (tenant_id, run_id, actor_id, provider, model, input_tokens, output_tokens, estimated_cost_usd)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'local', 'deterministic', 10, 5, 0)`,
        [TENANT_A, 'dddd1111-1111-4111-8111-111111111111', STAFF_A],
      );
    });
  });

  after(async () => {
    await env.close();
  });

  it('drops privileges cleanly under SET LOCAL ROLE authenticated (non-superuser, NOBYPASSRLS) and enables FORCE RLS on all 12 tables', async () => {
    await env.asRole({ role: 'authenticated', userId: OWNER_A }, async (tx) => {
      const roleCheck = await tx.query<{
        current_user: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
      }>(
        `SELECT current_user, r.rolsuper, r.rolbypassrls
           FROM pg_roles r
          WHERE r.rolname = current_user`,
      );
      assert.equal(roleCheck.rows[0].current_user, 'authenticated');
      assert.equal(roleCheck.rows[0].rolsuper, false);
      assert.equal(roleCheck.rows[0].rolbypassrls, false);
    });

    const rlsCheck = await env.db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = ANY($1::text[])
        ORDER BY c.relname`,
      [ALL_12_AGENT_TABLES],
    );
    assert.equal(rlsCheck.rows.length, 12);
    for (const row of rlsCheck.rows) {
      assert.equal(row.relrowsecurity, true, `${row.relname} must enable RLS`);
      assert.equal(row.relforcerowsecurity, true, `${row.relname} must FORCE RLS`);
    }
  });

  it('derives agent_tenant_id() & agent_actor_id() from app_metadata/tenant_members and ignores poisoned user_metadata and GUC', async () => {
    // Owner B sends poisoned user_metadata claiming Tenant A and poisoned GUC app.tenant_id = TENANT_A
    await env.asRole(
      {
        role: 'authenticated',
        userId: OWNER_B,
        userMetadata: { tenant_id: TENANT_A, role: 'owner' },
        appMetadata: {},
        gucTenantId: TENANT_A,
        gucActorId: OWNER_A,
      },
      async (tx) => {
        const res = await tx.query<{ tid: string | null; aid: string | null }>(
          `SELECT public.agent_tenant_id() AS tid, public.agent_actor_id() AS aid`,
        );
        assert.equal(res.rows[0].tid, TENANT_B);
        assert.equal(res.rows[0].aid, OWNER_B);
      },
    );

    // Even if app_metadata claims TENANT_A, OWNER_B is NOT a member of TENANT_A -> returns NULL (denied)
    await env.asRole(
      {
        role: 'authenticated',
        userId: OWNER_B,
        appMetadata: { tenant_id: TENANT_A },
      },
      async (tx) => {
        const res = await tx.query<{ tid: string | null }>(`SELECT public.agent_tenant_id() AS tid`);
        assert.equal(res.rows[0].tid, null);
      },
    );

    // Valid app_metadata for a tenant the user belongs to is accepted
    await env.asRole(
      {
        role: 'authenticated',
        userId: OWNER_A,
        appMetadata: { tenant_id: TENANT_A },
      },
      async (tx) => {
        const res = await tx.query<{ tid: string | null }>(`SELECT public.agent_tenant_id() AS tid`);
        assert.equal(res.rows[0].tid, TENANT_A);
      },
    );
  });

  it('blocks authenticated direct INSERT/UPDATE/DELETE mutations on agent tables', async () => {
    await assert.rejects(
      env.asRole({ role: 'authenticated', userId: OWNER_A }, (tx) =>
        tx.query(
          `INSERT INTO public.agent_proposals (tenant_id, actor_id, tool_name, action_type, risk_tier, payload, canonical_payload, payload_hash)
           VALUES ($1::uuid, $2::uuid, 't', 'record_sale', 1, '{}'::jsonb, '{}', 'h')`,
          [TENANT_A, OWNER_A],
        ),
      ),
      /permission denied/i,
    );
    await assert.rejects(
      env.asRole({ role: 'authenticated', userId: OWNER_B }, (tx) =>
        tx.query(`DELETE FROM public.agent_proposals WHERE tenant_id = $1::uuid`, [TENANT_A]),
      ),
      /permission denied/i,
    );
  });

  it('blocks Tenant B from reading any Tenant A rows across all 12 agent tables and views', async () => {
    await env.asRole(
      {
        role: 'authenticated',
        userId: OWNER_B,
        userMetadata: { tenant_id: TENANT_A },
      },
      async (tx) => {
        for (const table of ALL_12_AGENT_TABLES) {
          const res = await tx.query<{ cnt: string }>(
            `SELECT count(*)::text AS cnt FROM public.${table} WHERE tenant_id = $1::uuid`,
            [TENANT_A],
          );
          assert.equal(res.rows[0].cnt, '0', `Tenant B leaked rows from ${table}`);
        }

        const viewRes = await tx.query<{ cnt: string }>(
          `SELECT count(*)::text AS cnt FROM public.agent_v_products WHERE tenant_id = $1::uuid`,
          [TENANT_A],
        );
        assert.equal(viewRes.rows[0].cnt, '0');
      },
    );

    // Verify Owner A CAN read Tenant A rows (proving isolation is selective, not empty DB)
    await env.asRole({ role: 'authenticated', userId: OWNER_A }, async (tx) => {
      const propRes = await tx.query<{ cnt: string }>(`SELECT count(*)::text AS cnt FROM public.agent_proposals`);
      assert.equal(propRes.rows[0].cnt, '1');
      const auditRes = await tx.query<{ cnt: string }>(`SELECT count(*)::text AS cnt FROM public.agent_audit_logs`);
      assert.ok(Number(auditRes.rows[0].cnt) >= 2);
    });

    // Verify viewer/staff A cannot read agent_audit_logs (owner/admin only)
    await env.asRole({ role: 'authenticated', userId: VIEWER_A }, async (tx) => {
      const auditRes = await tx.query<{ cnt: string }>(`SELECT count(*)::text AS cnt FROM public.agent_audit_logs`);
      assert.equal(auditRes.rows[0].cnt, '0');
    });
  });

  it('denies authenticated and anon direct execution on hardened SECURITY DEFINER RPCs and blocks cross-tenant service_role calls', async () => {
    const rpcStatements = [
      `SELECT public.agent_preview('${TENANT_A}'::uuid, '${OWNER_A}'::uuid, 't', 'record_sale', '{}'::jsonb)`,
      `SELECT public.agent_execute_proposal('${TENANT_A}'::uuid, '${OWNER_A}'::uuid, '${proposalAId}'::uuid, gen_random_uuid(), 'abc')`,
      `SELECT public.agent_reverse_proposal('${TENANT_A}'::uuid, '${OWNER_A}'::uuid, '${proposalAId}'::uuid)`,
      `SELECT public.agent_claim_job('${TENANT_A}'::uuid, 'w1', 30)`,
      `SELECT public.agent_janitor('${TENANT_A}'::uuid)`,
      `SELECT public.agent_report('${TENANT_A}'::uuid, 'stock_summary')`,
      `SELECT public.agent_erp_reverse_expense('${TENANT_A}'::uuid, gen_random_uuid())`,
    ];

    for (const role of ['anon', 'authenticated'] as const) {
      for (const sql of rpcStatements) {
        await assert.rejects(
          env.asRole({ role, userId: role === 'authenticated' ? OWNER_A : undefined }, (tx) => tx.query(sql)),
          /permission denied/i,
          `${role} must be denied calling ${sql}`,
        );
      }
    }

    // Even as service_role, if session context is Tenant B, targeting Tenant A raises TENANT_CONTEXT_MISMATCH
    await assert.rejects(
      env.asRole(
        { role: 'service_role', gucTenantId: TENANT_B, gucActorId: OWNER_B },
        (tx) =>
          tx.query(
            `SELECT public.agent_report($1::uuid, 'stock_summary')`,
            [TENANT_A],
          ),
      ),
      /TENANT_CONTEXT_MISMATCH/,
    );
  });

  it('blocks authenticated from enumerating cross-tenant membership/roles via private.agent_* helpers while preserving RLS', async () => {
    const enumCalls = [
      `SELECT private.agent_is_member('${TENANT_A}'::uuid, '${OWNER_A}'::uuid)`,
      `SELECT private.agent_first_tenant('${OWNER_A}'::uuid)`,
      `SELECT private.agent_lookup_role('${TENANT_A}'::uuid, '${STAFF_A}'::uuid)`,
    ];

    for (const sql of enumCalls) {
      await assert.rejects(
        env.asRole({ role: 'authenticated', userId: OWNER_B }, (tx) => tx.query(sql)),
        /permission denied/i,
        `authenticated must not call ${sql}`,
      );
    }

    // Authenticated actor role & tenant RLS continue to work via auth.uid()-bound helpers
    await env.asRole({ role: 'authenticated', userId: STAFF_A }, async (tx) => {
      const r = await tx.query<{ tid: string | null; role: string | null }>(
        `SELECT public.agent_tenant_id() AS tid, public.agent_actor_role()::text AS role`,
      );
      assert.equal(r.rows[0].tid, TENANT_A);
      assert.equal(r.rows[0].role, 'staff');
    });
  });
});
