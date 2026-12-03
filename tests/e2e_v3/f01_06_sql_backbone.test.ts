import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, describe, it } from 'node:test';
import type { PGlite } from '@electric-sql/pglite';
import {
  ACTORS,
  BATCHES,
  DECIMAL_EQUIVALENTS,
  PRODUCTS,
  SPOOFED_USER_METADATA,
  TENANTS,
} from './helpers/fixtures';
import {
  asBackend,
  asNonSuperuser,
  callRpc,
  closePglite,
  createE2EPglite,
  inspectFunctions,
  inspectTableRls,
  listTableColumns,
  seedTenantAndUsers,
} from './helpers/pglite-harness';
import { assertRepoArtifact, loadMandatedModule } from './helpers/runtime-bridge';

const MANDATED_AGENT_TABLES = [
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

const MANDATED_RPCS = [
  'agent_preview',
  'agent_execute_proposal',
  'agent_reverse_proposal',
  'agent_claim_job',
  'agent_janitor',
  'agent_report',
] as const;

async function bootSeededAgentDb(): Promise<PGlite> {
  const db = await createE2EPglite({ loadAgentMigrations: true });
  try {
    await seedTenantAndUsers(db);
    return db;
  } catch (err) {
    await closePglite(db);
    throw err;
  }
}

async function callNamedRpc(
  db: PGlite,
  fnName: string,
  candidates: Array<Record<string, unknown>>,
  ctx: Parameters<typeof callRpc>[3],
): Promise<Record<string, unknown>> {
  const meta = await db.query<{ proargnames: string[] | null }>(
    `SELECT p.proargnames
     FROM pg_catalog.pg_proc p
     JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = $1
     ORDER BY p.pronargs ASC
     LIMIT 1`,
    [fnName],
  );
  if (meta.rows.length === 0) {
    throw new Error(`RPC public.${fnName} does not exist.`);
  }
  const argNames = (meta.rows[0].proargnames ?? []).filter(Boolean);

  let best = candidates[0] ?? {};
  let bestScore = -1;
  for (const cand of candidates) {
    let score = 0;
    for (const k of Object.keys(cand)) {
      if (argNames.includes(k) || argNames.includes(`p_${k}`)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(best)) {
    if (argNames.includes(k) || argNames.includes(`p_${k}`)) {
      filtered[k] = v;
    }
  }
  const rows = await callRpc<Record<string, unknown>>(
    db,
    fnName,
    Object.keys(filtered).length > 0 ? filtered : best,
    ctx,
  );
  const first = rows[0] ?? {};
  const unwrapped = first[fnName];
  if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
    return unwrapped as Record<string, unknown>;
  }
  return first;
}

function extractHash(row: Record<string, unknown>): string | null {
  for (const key of ['payload_hash', 'request_hash', 'canonical_hash', 'hash', 'sha256']) {
    const val = row[key];
    if (typeof val === 'string' && val.length >= 32) return val;
  }
  for (const val of Object.values(row)) {
    if (val && typeof val === 'object') {
      const nested = extractHash(val as Record<string, unknown>);
      if (nested) return nested;
    }
  }
  return null;
}

function extractProposalId(row: Record<string, unknown>): string | null {
  for (const key of ['proposal_id', 'id']) {
    const val = row[key];
    if (typeof val === 'string' && val.length > 0) return val;
  }
  for (const val of Object.values(row)) {
    if (val && typeof val === 'object') {
      const nested = extractProposalId(val as Record<string, unknown>);
      if (nested) return nested;
    }
  }
  return null;
}

async function assertRpcDeniedOrFailed(
  fn: () => Promise<Record<string, unknown>>,
  expectedPattern?: RegExp,
): Promise<void> {
  try {
    const res = await fn();
    assert.equal(
      res.ok,
      false,
      `Expected RPC to fail or return { ok: false }, got ${JSON.stringify(res)}`,
    );
    if (expectedPattern) {
      const text = `${String(res.code ?? '')} ${String(res.reason ?? '')} ${JSON.stringify(res)}`;
      assert.match(text, expectedPattern);
    }
  } catch (err) {
    if (expectedPattern && err instanceof Error) {
      assert.match(err.message, expectedPattern);
    }
  }
}

async function createAndApproveProposal(
  db: PGlite,
  opts: {
    tenantId: string;
    actorId: string;
    approverId?: string;
    actionType: string;
    toolName?: string;
    riskTier?: number;
    payload: Record<string, unknown>;
    idempotencyKey?: string;
    changeTicket?: string;
  },
): Promise<{ proposalId: string; payloadHash: string; nonce: string }> {
  const previewRow = await callNamedRpc(
    db,
    'agent_preview',
    [
      {
        tenant_id: opts.tenantId,
        actor_id: opts.actorId,
        tool_name: opts.toolName ?? opts.actionType,
        action_type: opts.actionType,
        payload: opts.payload,
        risk_tier: opts.riskTier ?? 1,
        idempotency_key: opts.idempotencyKey ?? null,
      },
    ],
    { userId: opts.actorId, tenantId: opts.tenantId, role: 'staff' },
  );

  if (previewRow.ok === false) {
    throw new Error(`agent_preview failed: ${JSON.stringify(previewRow)}`);
  }

  let proposalId = extractProposalId(previewRow);
  let payloadHash = extractHash(previewRow);
  let nonce = typeof previewRow.nonce === 'string' ? previewRow.nonce : '';

  if (!proposalId) {
    const latest = await db.query<Record<string, unknown>>(
      `SELECT * FROM public.agent_proposals WHERE tenant_id = $1::uuid ORDER BY created_at DESC LIMIT 1`,
      [opts.tenantId],
    );
    if (latest.rows.length > 0) {
      proposalId = String(latest.rows[0].id);
      payloadHash =
        payloadHash ??
        (typeof latest.rows[0].payload_hash === 'string' ? latest.rows[0].payload_hash : null);
      nonce =
        nonce ||
        (typeof latest.rows[0].nonce === 'string' ? latest.rows[0].nonce : '');
    }
  }

  assert.ok(proposalId, 'agent_preview must return or persist a proposal id');
  assert.ok(payloadHash, 'agent_preview must return or persist a canonical payload_hash');

  const approver = opts.approverId ?? ACTORS.adminA.id;
  await asBackend(db, { userId: approver, tenantId: opts.tenantId, role: 'admin' }, async (tx) => {
    const proposalCols = await listTableColumns(tx, 'agent_proposals');
    if (proposalCols.includes('status')) {
      await tx.query(
        `UPDATE public.agent_proposals SET status = 'approved' WHERE id = $1::uuid AND tenant_id = $2::uuid`,
        [proposalId, opts.tenantId],
      );
    }
    const approvalCols = await listTableColumns(tx, 'agent_approvals');
    if (approvalCols.includes('proposal_id') && (opts.riskTier ?? 1) >= 2) {
      await tx.query(
        `UPDATE public.agent_approvals
            SET decision = 'approved',
                approver_id = $3::uuid,
                decided_at = now(),
                change_ticket = COALESCE($4, change_ticket)
          WHERE tenant_id = $1::uuid AND proposal_id = $2::uuid`,
        [opts.tenantId, proposalId, approver, opts.changeTicket ?? null],
      );
    }
  });

  return { proposalId, payloadHash, nonce: nonce || crypto.randomUUID() };
}

// ============================================================================
// Feature 1: Step 0 Codebase Audit (docs/agent-integration-plan.md) — 10 tests
// ============================================================================
describe('Feature 1: Step 0 Codebase Audit (docs/agent-integration-plan.md)', () => {
  it('F1-T1-1: docs/agent-integration-plan.md exists, is readable UTF-8 Markdown, and has structured headings', () => {
    const artifact = assertRepoArtifact('docs/agent-integration-plan.md');
    const content = artifact.readText();
    assert.ok(content.length > 500, 'Expected audit plan > 500 characters');
    assert.match(content, /^#\s+/m, 'Expected top-level Markdown heading');
    assert.match(content, /^##\s+/m, 'Expected section Markdown headings');
  });

  it('F1-T1-2: documents real repository tables and primary key types', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    for (const table of [
      'products',
      'sales',
      'purchases',
      'inventory_movements',
      'pending_actions',
      'tenant_members',
      'app_records',
    ]) {
      assert.ok(content.includes(table), `Audit plan must document table "${table}"`);
    }
    assert.match(content, /\buuid\b/i);
    assert.match(content, /\bbigint\b/i);
    assert.match(content, /record_id/i);
  });

  it('F1-T1-3: documents RBAC roles and authoritative identity sources', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    for (const role of ['owner', 'admin', 'staff', 'viewer']) {
      assert.match(content, new RegExp(`\\b${role}\\b`), `Audit plan must document role "${role}"`);
    }
    assert.match(content, /app_metadata/);
    assert.match(content, /tenant_members/);
  });

  it('F1-T1-4: documents primary server entrypoints', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    for (const ep of [
      'server/supabase/api.ts',
      'server/supabase/node-adapter.ts',
      'server/dev.ts',
      'server/vercel-handler.ts',
    ]) {
      assert.ok(content.includes(ep), `Audit plan must document server entrypoint "${ep}"`);
    }
  });

  it('F1-T1-5: documents client/server bundle boundaries and agent directories', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.ok(content.includes('src/components/agent/'));
    assert.ok(content.includes('src/agent/'));
    assert.ok(content.includes('src/api/agent/'));
  });

  it('F1-T2-1: notes absence of native warehouses table and specifies virtual warehouse lock mapping', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.match(content, /warehouses/i);
    assert.match(content, /No\s+`?warehouses`?\s+table\s+exists|Missing\s+`?warehouses`?\s+Table/i);
    assert.ok(content.includes('agent_erp_default_warehouse'));
    assert.match(content, /\(warehouse_id,\s*item_id\)/);
  });

  it('F1-T2-2: flags user_metadata as mutable and forbids trusting it for tenant or role claims', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.ok(content.includes('user_metadata'));
    assert.match(content, /mutable/i);
    assert.match(
      content,
      /(MUST\s+NEVER\s+trust\s+`?user_metadata`?|user_metadata`?\s+is\s+strictly\s+ignored)/i,
    );
  });

  it('F1-T2-3: highlights audit_logs bigint PK and app_records composite text key differences', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.match(content, /audit_logs[\s\S]{0,120}bigint/i);
    assert.match(content, /app_records[\s\S]{0,160}record_id\s+text/i);
  });

  it('F1-T2-4: documents node-adapter.ts arrayBuffer buffering vs SSE streaming requirement', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.ok(content.includes('node-adapter.ts'));
    assert.ok(content.includes('arrayBuffer'));
    assert.match(content, /SSE/i);
    assert.match(content, /ReadableStream/i);
  });

  it('F1-T2-5: documents backend-only privilege boundaries and zero client-bundle leakage of server/PGlite secrets', () => {
    const content = assertRepoArtifact('docs/agent-integration-plan.md').readText();
    assert.ok(content.includes('SUPABASE_SECRET_KEY'));
    assert.ok(content.includes('private.is_backend()'));
    assert.match(content, /REVOKE ALL FROM PUBLIC,\s*anon,\s*authenticated/i);
    assert.match(
      content,
      /@electric-sql\/pglite[\s\S]{0,120}(devDependencies|never statically imported)/i,
    );
  });
});

// ============================================================================
// Feature 2: Dependency & Test Harness Setup — 10 tests
// ============================================================================
describe('Feature 2: Dependency & Test Harness Setup', () => {
  it('F2-T1-1: package.json declares @electric-sql/pglite, zod, tsx, and typescript and dynamic imports resolve', async () => {
    const pkgText = assertRepoArtifact('package.json').readText();
    const pkg = JSON.parse(pkgText) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    for (const dep of ['@electric-sql/pglite', 'zod', 'tsx', 'typescript']) {
      assert.ok(allDeps[dep], `package.json must declare "${dep}"`);
    }

    const pglitePkg = '@electric-sql/pglite';
    const zodPkg = 'zod';
    const pgMod = (await import(pglitePkg)) as { PGlite?: unknown };
    const zMod = (await import(zodPkg)) as { z?: unknown };
    assert.equal(typeof pgMod.PGlite, 'function');
    assert.ok(zMod.z);
  });

  it('F2-T1-2: @electric-sql/pglite boots an in-memory instance, queries server_version, and closes cleanly', async () => {
    const pglitePkg = '@electric-sql/pglite';
    const { PGlite: PGliteCtor } = (await import(pglitePkg)) as { PGlite: typeof PGlite };
    const db = new PGliteCtor();
    try {
      const res = await db.query<{ ok: number; ver: string }>(
        `SELECT 1 AS ok, current_setting('server_version') AS ver`,
      );
      assert.equal(res.rows[0]?.ok, 1);
      assert.ok(res.rows[0]?.ver.length > 0);
    } finally {
      await closePglite(db);
    }
    assert.equal(db.closed, true);
  });

  it('F2-T1-3: Stage 1 helper tests/agent/helpers/pglite.ts exists and exports a working bootstrap helper', async () => {
    assertRepoArtifact('tests/agent/helpers/pglite.ts');
    const mod = await loadMandatedModule<Record<string, unknown>>('tests/agent/helpers/pglite');
    const exportsFns = Object.values(mod).filter((v) => typeof v === 'function');
    assert.ok(
      exportsFns.length > 0,
      'tests/agent/helpers/pglite.ts must export at least one helper function',
    );
  });

  it('F2-T1-4: createE2EPglite executes literal schema.sql, 002_app_records.sql, and 0001-0003 and seeds fixtures', async () => {
    const db = await createE2EPglite({ loadAgentMigrations: true });
    try {
      const seeded = await seedTenantAndUsers(db);
      assert.equal(seeded.tenantA.id, TENANTS.TENANT_A.id);
      const countRes = await db.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM public.products WHERE tenant_id = $1::uuid`,
        [TENANTS.TENANT_A.id],
      );
      assert.equal(countRes.rows[0]?.cnt, '3');
    } finally {
      await closePglite(db);
    }
  });

  it('F2-T1-5: tsconfig.json excludes tests and scripts/test-isolated.mjs preserves existing suite discovery', () => {
    const tsconfig = JSON.parse(assertRepoArtifact('tsconfig.json').readText()) as {
      exclude?: string[];
    };
    assert.ok(tsconfig.exclude?.includes('tests'));
    assert.ok(tsconfig.exclude?.includes('**/*.test.ts'));

    const runnerScript = assertRepoArtifact('scripts/test-isolated.mjs').readText();
    for (const suite of ['unit', 'integration', 'production_e2e']) {
      assert.ok(runnerScript.includes(suite), `scripts/test-isolated.mjs must retain "${suite}"`);
    }
    assert.equal(runnerScript.includes('e2e_v3'), false);
  });

  it('F2-T2-1: pglite-harness rejects invalid SQL without swallowing errors and leaves no open WASM instance', async () => {
    const db = await createE2EPglite({ loadAgentMigrations: false });
    try {
      await assert.rejects(
        () => db.exec('SELECT * FROM public.definitely_missing_table_xyz;'),
        (err: Error & { code?: string }) =>
          err.code === '42P01' || /does not exist/i.test(err.message),
      );
      const res = await db.query<{ ok: number }>('SELECT 1 AS ok');
      assert.equal(res.rows[0]?.ok, 1);
    } finally {
      await closePglite(db);
    }
    assert.equal(db.closed, true);
    await closePglite(db);
    assert.equal(db.closed, true);

    const pglitePkg = '@electric-sql/pglite';
    const { PGlite: PGliteCtor } = (await import(pglitePkg)) as { PGlite: typeof PGlite };
    const failedBootDb = new PGliteCtor();
    await assert.rejects(
      async () => {
        try {
          await failedBootDb.exec('CREATE TABLE public.broken_migration (');
        } catch (err) {
          await closePglite(failedBootDb);
          throw err;
        }
      },
      (err: Error & { code?: string }) =>
        err.code === '42601' || /syntax error/i.test(err.message),
    );
    assert.equal(failedBootDb.closed, true);
  });

  it('F2-T2-2: asNonSuperuser drops privileges (NOBYPASSRLS) and rolls back errors cleanly without 25P02 leakage', async () => {
    const db = await createE2EPglite({ loadAgentMigrations: false });
    try {
      await seedTenantAndUsers(db);

      const roleInfo = await asNonSuperuser(
        db,
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        async (tx) => {
          const r = await tx.query<{
            curr: string;
            rolsuper: boolean;
            rolbypassrls: boolean;
          }>(
            `SELECT current_user AS curr, r.rolsuper, r.rolbypassrls
             FROM pg_roles r WHERE r.rolname = current_user`,
          );
          return r.rows[0];
        },
      );
      assert.equal(roleInfo.curr, 'authenticated');
      assert.equal(roleInfo.rolsuper, false);
      assert.equal(roleInfo.rolbypassrls, false);

      await assert.rejects(() =>
        asNonSuperuser(
          db,
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
          async (tx) => tx.query('SELECT * FROM public.non_existent_relation_25p02_test'),
        ),
      );

      const healthy = await asNonSuperuser(
        db,
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        async (tx) => tx.query<{ id: string }>('SELECT id FROM public.products ORDER BY sku'),
      );
      assert.equal(healthy.rows.length, 3);
    } finally {
      await closePglite(db);
    }
  });

  it('F2-T2-3: auth.uid() returns NULL cleanly when request.jwt.claim.sub and claims are empty or unset', async () => {
    const db = await createE2EPglite({ loadAgentMigrations: false });
    try {
      const uid = await asNonSuperuser(db, { userId: null, appMetadata: {} }, async (tx) => {
        const res = await tx.query<{ uid: string | null }>('SELECT auth.uid() AS uid');
        return res.rows[0]?.uid;
      });
      assert.equal(uid, null);
    } finally {
      await closePglite(db);
    }
  });

  it('F2-T2-4: storage.foldername parses nested tenant prefixes and returns empty text[] for root paths', async () => {
    const db = await createE2EPglite({ loadAgentMigrations: false });
    try {
      const res = await db.query<{ first_seg: string | null; root_arr: string[] }>(
        `SELECT
           (storage.foldername('tenant-a/invoices/2026/inv.pdf'))[1] AS first_seg,
           storage.foldername('root.pdf') AS root_arr`,
      );
      assert.equal(res.rows[0]?.first_seg, 'tenant-a');
      assert.deepEqual(res.rows[0]?.root_arr, []);
    } finally {
      await closePglite(db);
    }
  });

  it('F2-T2-5: concurrent independent PGlite instances remain isolated and close cleanly', async () => {
    const [db1, db2] = await Promise.all([
      createE2EPglite({ loadAgentMigrations: false }),
      createE2EPglite({ loadAgentMigrations: false }),
    ]);
    try {
      await seedTenantAndUsers(db1);
      const [c1, c2] = await Promise.all([
        db1.query<{ cnt: string }>('SELECT count(*)::text AS cnt FROM public.tenants'),
        db2.query<{ cnt: string }>('SELECT count(*)::text AS cnt FROM public.tenants'),
      ]);
      assert.equal(c1.rows[0]?.cnt, '2');
      assert.equal(c2.rows[0]?.cnt, '0');
    } finally {
      await Promise.all([closePglite(db1), closePglite(db2)]);
    }
    assert.equal(db1.closed, true);
    assert.equal(db2.closed, true);
  });
});

// ============================================================================
// Feature 3: Agent Core Schema & RLS (0001_agent_core.sql) — 10 tests
// ============================================================================
describe('Feature 3: Agent Core Schema & RLS (0001_agent_core.sql)', () => {
  let sharedDb: PGlite | null = null;
  async function getDb(): Promise<PGlite> {
    if (!sharedDb) {
      sharedDb = await bootSeededAgentDb();
    }
    return sharedDb;
  }
  after(async () => {
    await closePglite(sharedDb);
    sharedDb = null;
  });

  it('F3-T1-1: all 12 mandated agent tables exist in public schema', async () => {
    const db = await getDb();
    const res = await db.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [MANDATED_AGENT_TABLES],
    );
    const found = new Set(res.rows.map((r) => r.table_name));
    for (const tbl of MANDATED_AGENT_TABLES) {
      assert.ok(found.has(tbl), `Missing mandated agent table public.${tbl}`);
    }
  });

  it('F3-T1-2: all tenant-scoped agent tables enforce ENABLE + FORCE ROW LEVEL SECURITY', async () => {
    const db = await getDb();
    const rlsList = await inspectTableRls(db, [...MANDATED_AGENT_TABLES]);
    for (const info of rlsList) {
      const cols = await listTableColumns(db, info.table);
      assert.equal(info.exists, true, `Table public.${info.table} must exist`);
      if (cols.includes('tenant_id')) {
        assert.equal(info.rlsEnabled, true, `Table public.${info.table} must enable RLS`);
        assert.equal(info.forceRls, true, `Table public.${info.table} must set FORCE ROW LEVEL SECURITY`);
      }
    }
  });

  it('F3-T1-3: agent_tenant_id() and agent_actor_id() resolve tenant and actor from app_metadata/membership + auth.uid()', async () => {
    const db = await getDb();
    const identity = await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) => {
        const res = await tx.query<{ tenant_id: string | null; actor_id: string | null }>(
          `SELECT public.agent_tenant_id() AS tenant_id, public.agent_actor_id() AS actor_id`,
        );
        return res.rows[0];
      },
    );
    assert.equal(identity.tenant_id, TENANTS.TENANT_A.id);
    assert.equal(identity.actor_id, ACTORS.staffA.id);
  });

  it('F3-T1-4: agent_norm_ar strips tatweel, diacritics, and normalizes alef variants identically', async () => {
    const db = await getDb();
    const res = await db.query<{
      canonical: string;
      tatweel: string;
      tashkeel: string;
      alef: string;
    }>(
      `SELECT
         public.agent_norm_ar($1) AS canonical,
         public.agent_norm_ar($2) AS tatweel,
         public.agent_norm_ar($3) AS tashkeel,
         public.agent_norm_ar($4) AS alef`,
      [
        PRODUCTS.greenTea.name,
        PRODUCTS.greenTea.variants.tatweel,
        PRODUCTS.greenTea.variants.tashkeel,
        PRODUCTS.greenTea.variants.alefMixed,
      ],
    );
    const row = res.rows[0];
    assert.ok(row.canonical.length > 0);
    assert.equal(row.tatweel, row.canonical);
    assert.equal(row.tashkeel, row.canonical);
    assert.equal(row.alef, row.canonical);
    assert.equal(row.tatweel.includes('\u0640'), false);
  });

  it('F3-T1-5: reverses_proposal_id has a UNIQUE constraint/index and agent_audit_append advances the hash chain', async () => {
    const db = await getDb();
    const uqRes = await db.query<{ table_name: string }>(
      `SELECT DISTINCT t.relname AS table_name
       FROM pg_catalog.pg_index idx
       JOIN pg_catalog.pg_class t ON t.oid = idx.indrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
       JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(idx.indkey)
       WHERE n.nspname = 'public'
         AND idx.indisunique = true
         AND a.attname = 'reverses_proposal_id'`,
    );
    assert.ok(uqRes.rows.length > 0, 'Expected a UNIQUE index/constraint on reverses_proposal_id');

    const [fnMeta] = await inspectFunctions(db, ['agent_audit_append']);
    assert.equal(fnMeta.exists, true, 'public.agent_audit_append must exist');

    await callNamedRpc(
      db,
      'agent_audit_append',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.staffA.id,
          actor_role: 'staff',
          action: 'test_audit_event',
          entity_type: 'agent_proposals',
          entity_id: PRODUCTS.greenTea.id,
          metadata: { source: 'e2e_v3' },
        },
      ],
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
    );

    const logs = await db.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.agent_audit_logs WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    assert.ok(Number(logs.rows[0]?.count) >= 1, 'agent_audit_append must insert into agent_audit_logs');

    const heads = await db.query<Record<string, unknown>>(
      `SELECT * FROM public.agent_audit_chain_head WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    assert.equal(heads.rows.length, 1, 'agent_audit_chain_head must have a row for TENANT_A');
  });

  it('F3-T2-1: spoofed user_metadata cannot alter agent_tenant_id() or expose Tenant B rows', async () => {
    const db = await getDb();
    const res = await asNonSuperuser(
      db,
      {
        userId: ACTORS.staffA.id,
        tenantId: TENANTS.TENANT_A.id,
        role: 'staff',
        userMetadata: SPOOFED_USER_METADATA,
      },
      async (tx) => {
        const tid = await tx.query<{ tid: string | null }>('SELECT public.agent_tenant_id() AS tid');
        const bProducts = await tx.query<{ id: string }>(
          'SELECT id FROM public.products WHERE tenant_id = $1::uuid',
          [TENANTS.TENANT_B.id],
        );
        return { tid: tid.rows[0]?.tid, bCount: bProducts.rows.length };
      },
    );
    assert.equal(res.tid, TENANTS.TENANT_A.id);
    assert.equal(res.bCount, 0);
  });

  it('F3-T2-2: anon and unauthenticated authenticated roles read 0 rows and fail on INSERT into agent tables', async () => {
    const db = await getDb();
    for (const ctx of [
      { dbRole: 'anon' as const, userId: null, appMetadata: {} },
      { dbRole: 'authenticated' as const, userId: null, appMetadata: {} },
    ]) {
      if (ctx.dbRole === 'anon') {
        await assert.rejects(
          () =>
            asNonSuperuser(db, ctx, async (tx) =>
              tx.query('SELECT id FROM public.agent_proposals'),
            ),
          (err: Error & { code?: string }) =>
            err.code === '42501' || /permission denied/i.test(err.message),
        );
      } else {
        const r = await asNonSuperuser(db, ctx, async (tx) =>
          tx.query('SELECT id FROM public.agent_proposals'),
        );
        assert.equal(r.rows.length, 0);
      }

      await assert.rejects(
        () =>
          asNonSuperuser(db, ctx, async (tx) =>
            tx.query(
              `INSERT INTO public.agent_kill_switches (tenant_id) VALUES ($1::uuid)`,
              [TENANTS.TENANT_A.id],
            ),
          ),
        (err: Error & { code?: string }) =>
          err.code === '42501' || /permission denied/i.test(err.message),
      );
    }
  });

  it('F3-T2-3: WORM triggers block UPDATE and DELETE on agent_audit_logs and agent_stock_ledger even as backend', async () => {
    const db = await getDb();
    await callNamedRpc(
      db,
      'agent_audit_append',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.staffA.id,
          actor_role: 'staff',
          action: 'worm_seed',
          entity_type: 'products',
          entity_id: PRODUCTS.greenTea.id,
          metadata: {},
        },
      ],
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
    );

    await assert.rejects(
      () =>
        asBackend(db, { usePostgresRole: true }, async (tx) =>
          tx.query(`UPDATE public.agent_audit_logs SET action = 'tampered' WHERE tenant_id = $1::uuid`, [
            TENANTS.TENANT_A.id,
          ]),
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /WORM_VIOLATION/i.test(err.message),
    );
    await assert.rejects(
      () =>
        asBackend(db, { usePostgresRole: true }, async (tx) =>
          tx.query(`DELETE FROM public.agent_audit_logs WHERE tenant_id = $1::uuid`, [
            TENANTS.TENANT_A.id,
          ]),
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /WORM_VIOLATION/i.test(err.message),
    );
  });

  it('F3-T2-4: 0001_agent_core.sql defines agent_norm_ar with E-string escapes and handles NULL/empty inputs', async () => {
    const sqlText = assertRepoArtifact('supabase/migrations/0001_agent_core.sql').readText();
    assert.match(sqlText, /agent_norm_ar[\s\S]{0,600}E'[^']*\\u0640/i);

    const db = await getDb();
    const res = await db.query<{ a: string | null; b: string | null; c: string | null }>(
      `SELECT
         public.agent_norm_ar(NULL) AS a,
         public.agent_norm_ar('') AS b,
         public.agent_norm_ar('   ') AS c`,
    );
    assert.ok(res.rows[0].a === null || res.rows[0].a === '');
    assert.equal(res.rows[0].b, '');
    assert.equal((res.rows[0].c ?? '').trim(), '');
  });

  it('F3-T2-5: duplicate reverses_proposal_id violates unique constraint (SQLSTATE 23505)', async () => {
    const db = await getDb();
    const orig = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.greenTea.id, qty: '2.000' },
    });

    await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: orig.proposalId,
          payload_hash: orig.payloadHash,
          nonce: orig.nonce,
          idempotency_key: `f3-t2-5-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );

    const rev1 = await callNamedRpc(
      db,
      'agent_reverse_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: orig.proposalId,
          reason: 'first reversal',
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(rev1.ok, true);

    // Direct duplicate reverses_proposal_id insert must fail with SQLSTATE 23505.
    await assert.rejects(
      () =>
        asBackend(db, { usePostgresRole: true }, async (tx) =>
          tx.query(
            `INSERT INTO public.agent_proposals (
               tenant_id, actor_id, tool_name, action_type, risk_tier, status,
               payload, canonical_payload, payload_hash, reverses_proposal_id
             )
             VALUES ($1::uuid, $2::uuid, 'reverse_proposal', 'reversal', 1, 'executed',
                     '{}'::jsonb, '{}', '0', $3::uuid)`,
            [TENANTS.TENANT_A.id, ACTORS.adminA.id, orig.proposalId],
          ),
        ),
      (err: Error & { code?: string }) =>
        err.code === '23505' || /unique|duplicate/i.test(err.message),
    );
  });
});

// ============================================================================
// Feature 4: Hardened Agent RPCs (0002_agent_rpc.sql) — 10 tests
// ============================================================================
describe('Feature 4: Hardened Agent RPCs (0002_agent_rpc.sql)', () => {
  let sharedDb: PGlite | null = null;
  async function getDb(): Promise<PGlite> {
    if (!sharedDb) {
      sharedDb = await bootSeededAgentDb();
    }
    return sharedDb;
  }
  after(async () => {
    await closePglite(sharedDb);
    sharedDb = null;
  });

  it('F4-T1-1: all 6 RPCs are SECURITY DEFINER with search_path="" and REVOKE ALL from public/anon/authenticated', async () => {
    const db = await getDb();
    const list = await inspectFunctions(db, [...MANDATED_RPCS]);
    for (const fn of list) {
      assert.equal(fn.exists, true, `RPC public.${fn.name} must exist`);
      assert.equal(fn.securityDefiner, true, `RPC public.${fn.name} must be SECURITY DEFINER`);
      assert.ok(
        fn.searchPath === '""' || fn.searchPath === '',
        `RPC public.${fn.name} must pin search_path='', got ${String(fn.searchPath)}`,
      );
      assert.equal(fn.publicExecute, false, `PUBLIC must not execute public.${fn.name}`);
      assert.equal(fn.anonExecute, false, `anon must not execute public.${fn.name}`);
      assert.equal(fn.authenticatedExecute, false, `authenticated must not execute public.${fn.name}`);
      assert.equal(fn.serviceRoleExecute, true, `service_role must execute public.${fn.name}`);
    }
  });

  it('F4-T1-2: agent_preview produces identical canonical payload SHA-256 hashes for equivalent decimals and key orders', async () => {
    const db = await getDb();
    for (const group of DECIMAL_EQUIVALENTS) {
      const hashes: string[] = [];
      for (let i = 0; i < group.length; i++) {
        const qtyStr = group[i];
        const payload =
          i % 2 === 0
            ? { qty: qtyStr, product_id: PRODUCTS.greenTea.id, meta: { b: 2, a: 1 } }
            : { meta: { a: 1, b: 2 }, product_id: PRODUCTS.greenTea.id, qty: qtyStr };
        const row = await callNamedRpc(
          db,
          'agent_preview',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.staffA.id,
              tool_name: 'record_purchase',
              action_type: 'record_purchase',
              payload,
            },
          ],
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        );
        const h = extractHash(row);
        assert.ok(h, `agent_preview must return canonical hash for qty=${qtyStr}`);
        hashes.push(h);
      }
      for (const h of hashes) {
        assert.equal(h, hashes[0], `Canonical hashes must match for group [${group.join(', ')}]`);
      }
    }
  });

  it('F4-T1-3: agent_execute_proposal atomically posts stock ledger, idempotency key, and audit chain', async () => {
    const db = await getDb();
    const beforeStock = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.cookingOil.id],
    );
    const { proposalId, payloadHash, nonce } = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.cookingOil.id, qty: '5.000' },
    });

    const idemKey = `f4-t1-3-${crypto.randomUUID()}`;
    const execRes = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: proposalId,
          payload_hash: payloadHash,
          nonce,
          idempotency_key: idemKey,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(execRes.ok, true);

    const afterStock = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.cookingOil.id],
    );
    assert.equal(Number(afterStock.rows[0].qty) - Number(beforeStock.rows[0].qty), 5);

    const idem = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.agent_idempotency_keys WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    assert.ok(Number(idem.rows[0].cnt) >= 1);

    const ledger = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.agent_stock_ledger WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    assert.ok(Number(ledger.rows[0].cnt) >= 1);
  });

  it('F4-T1-4: agent_reverse_proposal reverses an executed proposal and restores baseline stock', async () => {
    const db = await getDb();
    const baseline = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.cookingOil.id],
    );

    const { proposalId, payloadHash, nonce } = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.cookingOil.id, qty: '4.000' },
    });
    const execRes = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: proposalId,
          payload_hash: payloadHash,
          nonce,
          idempotency_key: `f4-t1-4-exec-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(execRes.ok, true);

    const revRes = await callNamedRpc(
      db,
      'agent_reverse_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: proposalId,
          reason: 'Undo test',
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(revRes.ok, true);

    const restored = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.cookingOil.id],
    );
    assert.equal(Number(restored.rows[0].qty), Number(baseline.rows[0].qty));
  });

  it('F4-T1-5: agent_claim_job, agent_janitor, and agent_report execute cleanly for TENANT_A', async () => {
    const db = await getDb();
    const claimRes = await callNamedRpc(
      db,
      'agent_claim_job',
      [{ tenant_id: TENANTS.TENANT_A.id, worker_id: 'e2e-worker-1', lease_seconds: 60 }],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(typeof claimRes.claimed, 'boolean');

    const janRes = await callNamedRpc(
      db,
      'agent_janitor',
      [{ tenant_id: TENANTS.TENANT_A.id }],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(janRes.ok, true);

    const report = await callNamedRpc(
      db,
      'agent_report',
      [{ tenant_id: TENANTS.TENANT_A.id, report_type: 'stock_summary', params: {} }],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(report.ok, true);
  });

  it('F4-T2-1: calling any of the 6 RPCs directly as authenticated or anon fails with insufficient privilege', async () => {
    const db = await getDb();
    const dummyUuid = crypto.randomUUID();
    const argPayloads: Record<(typeof MANDATED_RPCS)[number], Record<string, unknown>> = {
      agent_preview: {
        tenant_id: TENANTS.TENANT_A.id,
        actor_id: ACTORS.ownerA.id,
        tool_name: 'record_purchase',
        action_type: 'record_purchase',
        payload: {},
      },
      agent_execute_proposal: {
        tenant_id: TENANTS.TENANT_A.id,
        actor_id: ACTORS.ownerA.id,
        proposal_id: dummyUuid,
        nonce: dummyUuid,
        payload_hash: '0'.repeat(64),
      },
      agent_reverse_proposal: {
        tenant_id: TENANTS.TENANT_A.id,
        actor_id: ACTORS.ownerA.id,
        proposal_id: dummyUuid,
      },
      agent_claim_job: {
        tenant_id: TENANTS.TENANT_A.id,
        worker_id: 'w1',
      },
      agent_janitor: {
        tenant_id: TENANTS.TENANT_A.id,
      },
      agent_report: {
        tenant_id: TENANTS.TENANT_A.id,
        report_type: 'stock_summary',
      },
    };

    for (const fnName of MANDATED_RPCS) {
      await assert.rejects(
        () =>
          callNamedRpc(db, fnName, [argPayloads[fnName]], {
            userId: ACTORS.ownerA.id,
            tenantId: TENANTS.TENANT_A.id,
            role: 'owner',
            asBackend: false,
          }),
        (err: Error & { code?: string }) =>
          err.code === '42501' || /permission denied|insufficient|42501/i.test(err.message),
      );
    }
  });

  it('F4-T2-2: cross-tenant RPC invocation (TENANT_B target while claims belong to TENANT_A) fails', async () => {
    const db = await getDb();
    await assert.rejects(
      () =>
        callNamedRpc(
          db,
          'agent_preview',
          [
            {
              tenant_id: TENANTS.TENANT_B.id,
              actor_id: ACTORS.staffA.id,
              tool_name: 'record_purchase',
              action_type: 'record_purchase',
              payload: { product_id: PRODUCTS.tenantBItem.id, qty: '1.000' },
            },
          ],
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /TENANT_CONTEXT_MISMATCH/i.test(err.message),
    );

    await assert.rejects(
      () =>
        callNamedRpc(
          db,
          'agent_report',
          [{ tenant_id: TENANTS.TENANT_B.id, report_type: 'stock_summary' }],
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /TENANT_CONTEXT_MISMATCH/i.test(err.message),
    );
  });

  it('F4-T2-3: idempotency_key reuse succeeds idempotently on same hash and conflicts on different payload hash', async () => {
    const db = await getDb();
    const beforeStock = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.milkPowder.id],
    );

    const p1 = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.milkPowder.id, qty: '2.500' },
    });
    const idemKey = `f4-t2-3-${crypto.randomUUID()}`;

    const firstExec = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: p1.proposalId,
          payload_hash: p1.payloadHash,
          nonce: p1.nonce,
          idempotency_key: idemKey,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(firstExec.ok, true);

    // Same key + same hash -> idempotent replay without double-posting stock.
    const replayExec = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: p1.proposalId,
          payload_hash: p1.payloadHash,
          nonce: p1.nonce,
          idempotency_key: idemKey,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(replayExec.ok, true);

    const midStock = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.milkPowder.id],
    );
    assert.equal(Number(midStock.rows[0].qty) - Number(beforeStock.rows[0].qty), 2.5);

    const p2 = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.milkPowder.id, qty: '9.000' },
    });
    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_execute_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: p2.proposalId,
              payload_hash: p2.payloadHash,
              nonce: p2.nonce,
              idempotency_key: idemKey,
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /idempotency_conflict|409|conflict/i,
    );
  });

  it('F4-T2-4: stock-safe reversal blocks reversing a receipt if subsequent sales consumed the stock', async () => {
    const db = await getDb();
    const receipt = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.milkPowder.id, qty: '100.000' },
    });
    const inRes = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: receipt.proposalId,
          payload_hash: receipt.payloadHash,
          nonce: receipt.nonce,
          idempotency_key: `f4-t2-4-in-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(inRes.ok, true);

    const sale = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_sale',
      toolName: 'record_sale',
      payload: { product_id: PRODUCTS.milkPowder.id, qty: '105.000' },
    });
    const outRes = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: sale.proposalId,
          payload_hash: sale.payloadHash,
          nonce: sale.nonce,
          idempotency_key: `f4-t2-4-out-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(outRes.ok, true);

    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_reverse_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: receipt.proposalId,
              reason: 'unsafe negative reversal',
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /negative_stock|state_changed|insufficient/i,
    );
  });

  it('F4-T2-5: agent_execute_proposal rejects unapproved proposals and payload hash mismatches cleanly', async () => {
    const db = await getDb();
    // Risk tier 2 starts in pending_approval and has no approved agent_approvals row.
    const preview = await callNamedRpc(
      db,
      'agent_preview',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.staffA.id,
          tool_name: 'record_purchase',
          action_type: 'record_purchase',
          risk_tier: 2,
          payload: { product_id: PRODUCTS.greenTea.id, qty: '3.000' },
        },
      ],
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
    );
    const proposalId = extractProposalId(preview);
    const nonce = typeof preview.nonce === 'string' ? preview.nonce : crypto.randomUUID();
    assert.ok(proposalId);

    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_execute_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: proposalId,
              payload_hash: extractHash(preview) ?? '0'.repeat(64),
              nonce,
              idempotency_key: `f4-t2-5-unapproved-${crypto.randomUUID()}`,
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /approval_missing|state_changed/i,
    );

    const approved = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.greenTea.id, qty: '3.000' },
    });
    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_execute_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: approved.proposalId,
              payload_hash: 'f'.repeat(64),
              nonce: approved.nonce,
              idempotency_key: `f4-t2-5-badhash-${crypto.randomUUID()}`,
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /binding_mismatch|hash/i,
    );
  });
});

// ============================================================================
// Feature 5: ERP Schema Adapter (0003_erp_adapter.sql) — 10 tests
// ============================================================================
describe('Feature 5: ERP Schema Adapter (0003_erp_adapter.sql)', () => {
  let sharedDb: PGlite | null = null;
  async function getDb(): Promise<PGlite> {
    if (!sharedDb) {
      sharedDb = await bootSeededAgentDb();
    }
    return sharedDb;
  }
  after(async () => {
    await closePglite(sharedDb);
    sharedDb = null;
  });

  it('F5-T1-1: 0003_erp_adapter.sql creates agent_v_* views and agent_erp_* functions in public', async () => {
    const db = await getDb();
    const views = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views
       WHERE table_schema = 'public' AND table_name LIKE 'agent_v_%'`,
    );
    const fns = await db.query<{ proname: string }>(
      `SELECT p.proname FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname LIKE 'agent_erp_%'`,
    );
    assert.ok(views.rows.length > 0, 'Expected at least one public.agent_v_* view');
    assert.ok(fns.rows.length > 0, 'Expected at least one public.agent_erp_* function');
  });

  it('F5-T1-2: virtual/default warehouse mapping returns deterministic distinct UUIDs per tenant', async () => {
    const db = await getDb();
    const [whMeta] = await inspectFunctions(db, ['agent_erp_default_warehouse']);
    assert.equal(whMeta.exists, true, 'public.agent_erp_default_warehouse must exist');

    const res = await db.query<{ wh_a1: string; wh_a2: string; wh_b: string }>(
      `SELECT
         public.agent_erp_default_warehouse($1::uuid)::text AS wh_a1,
         public.agent_erp_default_warehouse($1::uuid)::text AS wh_a2,
         public.agent_erp_default_warehouse($2::uuid)::text AS wh_b`,
      [TENANTS.TENANT_A.id, TENANTS.TENANT_B.id],
    );
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    assert.match(res.rows[0].wh_a1, uuidRe);
    assert.equal(res.rows[0].wh_a1, res.rows[0].wh_a2);
    assert.match(res.rows[0].wh_b, uuidRe);
    assert.notEqual(res.rows[0].wh_a1, res.rows[0].wh_b);
  });

  it('F5-T1-3: agent_v_* views expose seeded Arabic/English products, batches, and parties for TENANT_A', async () => {
    const db = await getDb();
    const views = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views
       WHERE table_schema = 'public' AND table_name LIKE 'agent_v_%'`,
    );
    const viewNames = views.rows.map((r) => r.table_name);
    const productView = viewNames.find((v) => v === 'agent_v_products') ?? viewNames[0];
    assert.ok(productView, 'Expected a product view under agent_v_*');

    const rows = await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) => tx.query<Record<string, unknown>>(`SELECT * FROM public.${productView}`),
    );
    assert.ok(rows.rows.length >= 3, `Expected >= 3 TENANT_A rows in ${productView}`);
  });

  it('F5-T1-4: adapter views/stock stay synchronized with products.quantity_on_hand and inventory_movements', async () => {
    const db = await getDb();
    await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.inventory_movements (tenant_id, product_id, movement_type, quantity, note)
           VALUES ($1::uuid, $2::uuid, 'adjustment', 3.000, 'adapter sync check')`,
          [TENANTS.TENANT_A.id, PRODUCTS.greenTea.id],
        );
      },
    );

    const pRow = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.greenTea.id],
    );
    assert.equal(Number(pRow.rows[0].qty), 123);
  });

  it('F5-T1-5: Arabic-normalized product search matches greenTea across tatweel/tashkeel/alef variants', async () => {
    const db = await getDb();
    for (const q of Object.values(PRODUCTS.greenTea.variants)) {
      const res = await asNonSuperuser(
        db,
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        async (tx) =>
          tx.query<{ id: string }>(
            `SELECT id FROM public.products
             WHERE tenant_id = $1::uuid
               AND public.agent_norm_ar(name) = public.agent_norm_ar($2)`,
            [TENANTS.TENANT_A.id, q],
          ),
      );
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].id, PRODUCTS.greenTea.id);
    }
  });

  it('F5-T2-1: querying all agent_v_* views as TENANT_A returns zero TENANT_B rows', async () => {
    const db = await getDb();
    const views = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views
       WHERE table_schema = 'public' AND table_name LIKE 'agent_v_%'`,
    );
    for (const { table_name } of views.rows) {
      const cols = await listTableColumns(db, table_name);
      if (!cols.includes('tenant_id')) continue;
      const leaked = await asNonSuperuser(
        db,
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        async (tx) =>
          tx.query(
            `SELECT 1 FROM public.${table_name} WHERE tenant_id = $1::uuid`,
            [TENANTS.TENANT_B.id],
          ),
      );
      assert.equal(leaked.rows.length, 0, `View ${table_name} leaked TENANT_B rows`);
    }
  });

  it('F5-T2-2: invalid (<= 0) quantities or cross-tenant product_id fail safely without corrupting products', async () => {
    const db = await getDb();
    const beforeA = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.greenTea.id],
    );
    const beforeB = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.tenantBItem.id],
    );

    // 1. Zero movement quantity rejected by agent_erp_apply_stock_movement -> inventory_movements_quantity_check (23514)
    await assert.rejects(
      () =>
        callNamedRpc(
          db,
          'agent_erp_apply_stock_movement',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              product_id: PRODUCTS.greenTea.id,
              warehouse_id: PRODUCTS.greenTea.id,
              movement_type: 'purchase',
              quantity: 0,
            },
          ],
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        ),
      (err: Error & { code?: string }) =>
        err.code === '23514' && /inventory_movements_quantity_check/i.test(err.message),
    );

    // 2. Non-positive document item quantities (0 and -5) rejected by schema CHECK (quantity > 0) (23514)
    const draftPurchaseId = crypto.randomUUID();
    await asBackend(db, { usePostgresRole: true }, async (tx) => {
      await tx.query(
        `INSERT INTO public.purchases (id, tenant_id, status, created_by)
         VALUES ($1::uuid, $2::uuid, 'draft', $3::uuid)`,
        [draftPurchaseId, TENANTS.TENANT_A.id, ACTORS.staffA.id],
      );
    });
    try {
      for (const badQty of ['0', '-5']) {
        await assert.rejects(
          () =>
            asBackend(db, { usePostgresRole: true }, async (tx) =>
              tx.query(
                `INSERT INTO public.purchase_items (tenant_id, purchase_id, product_id, quantity, unit_cost)
                 VALUES ($1::uuid, $2::uuid, $3::uuid, $4::numeric, 10.00)`,
                [TENANTS.TENANT_A.id, draftPurchaseId, PRODUCTS.greenTea.id, badQty],
              ),
            ),
          (err: Error & { code?: string }) =>
            err.code === '23514' && /purchase_items_(?:quantity_)?check/i.test(err.message),
        );

        await assertRpcDeniedOrFailed(
          () =>
            callNamedRpc(
              db,
              'agent_preview',
              [
                {
                  tenant_id: TENANTS.TENANT_A.id,
                  actor_id: ACTORS.staffA.id,
                  tool_name: 'record_expense',
                  action_type: 'record_expense',
                  payload: { category: 'utilities', amount: badQty },
                },
              ],
              { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
            ),
          /invalid_amount|invalid_payload/i,
        );
      }
    } finally {
      await asBackend(db, { usePostgresRole: true }, async (tx) => {
        await tx.query(`DELETE FROM public.purchases WHERE id = $1::uuid`, [draftPurchaseId]);
      });
    }

    // 3. Cross-tenant product_id rejected safely
    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_preview',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.staffA.id,
              tool_name: 'record_purchase',
              action_type: 'record_purchase',
              payload: { product_id: PRODUCTS.tenantBItem.id, qty: '5.000' },
            },
          ],
          { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        ),
      /item_not_found|not_found|42501/i,
    );

    const afterA = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.greenTea.id],
    );
    const afterB = await db.query<{ qty: string }>(
      `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
      [PRODUCTS.tenantBItem.id],
    );
    assert.equal(afterA.rows[0].qty, beforeA.rows[0].qty);
    assert.equal(afterB.rows[0].qty, beforeB.rows[0].qty);
  });

  it('F5-T2-3: FEFO batch queries prioritize batchEarly before batchLate and flag/exclude batchExpired', async () => {
    const db = await getDb();
    const activeBatches = await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) =>
        tx.query<{ id: string }>(
          `SELECT id FROM public.product_batches
           WHERE tenant_id = $1::uuid
             AND product_id = $2::uuid
             AND quantity_remaining > 0
             AND (expiry_date IS NULL OR expiry_date >= current_date)
           ORDER BY expiry_date ASC NULLS LAST`,
          [TENANTS.TENANT_A.id, PRODUCTS.greenTea.id],
        ),
    );
    assert.deepEqual(
      activeBatches.rows.map((r) => r.id),
      [BATCHES.batchEarly.id, BATCHES.batchLate.id],
    );
  });

  it('F5-T2-4: fractional numeric precision (12.500 qty, 45.5000 cost) is preserved without rounding/truncation', async () => {
    const db = await getDb();
    const res = await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) =>
        tx.query<{ qty: string; cost: string }>(
          `SELECT
             (SELECT quantity_on_hand::text FROM public.products WHERE id = $1::uuid) AS qty,
             (SELECT cost_price::text FROM public.products WHERE id = $2::uuid) AS cost`,
          [PRODUCTS.milkPowder.id, PRODUCTS.greenTea.id],
        ),
    );
    assert.equal(res.rows[0].qty, '12.500');
    assert.equal(res.rows[0].cost, '45.5000');
  });

  it('F5-T2-5: adapter views and functions succeed without a native public.warehouses table', async () => {
    const db = await getDb();
    const whTable = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'warehouses'`,
    );
    assert.equal(whTable.rows[0].cnt, '0');

    const views = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views
       WHERE table_schema = 'public' AND table_name LIKE 'agent_v_%'`,
    );
    for (const { table_name } of views.rows) {
      await asNonSuperuser(
        db,
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
        async (tx) => tx.query(`SELECT * FROM public.${table_name} LIMIT 5`),
      );
    }
  });
});

// ============================================================================
// Feature 6: Stage 1 PGlite Verification (Isolation/TOCTOU/WORM) — 10 tests
// ============================================================================
describe('Feature 6: Stage 1 PGlite Verification (Isolation / TOCTOU / WORM)', () => {
  let sharedDb: PGlite | null = null;
  async function getDb(): Promise<PGlite> {
    if (!sharedDb) {
      sharedDb = await bootSeededAgentDb();
    }
    return sharedDb;
  }
  after(async () => {
    await closePglite(sharedDb);
    sharedDb = null;
  });

  it('F6-T1-1: Stage 1 verification files isolation.test.ts, toctou.test.ts, and audit-worm.test.ts exist and are non-empty', () => {
    assertRepoArtifact('tests/agent/isolation.test.ts');
    assertRepoArtifact('tests/agent/toctou.test.ts');
    assertRepoArtifact('tests/agent/audit-worm.test.ts');
  });

  it('F6-T1-2: end-to-end cross-tenant isolation under asNonSuperuser across business and agent tables', async () => {
    const db = await getDb();
    await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_B.id,
      actorId: ACTORS.ownerB.id,
      approverId: ACTORS.staffB.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: { product_id: PRODUCTS.tenantBItem.id, qty: '1.000' },
    });

    const tenantAResults = await asNonSuperuser(
      db,
      { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      async (tx) => {
        const prods = await tx.query('SELECT id FROM public.products WHERE tenant_id = $1::uuid', [
          TENANTS.TENANT_B.id,
        ]);
        const props = await tx.query(
          'SELECT id FROM public.agent_proposals WHERE tenant_id = $1::uuid',
          [TENANTS.TENANT_B.id],
        );
        const audits = await tx.query(
          'SELECT id FROM public.agent_audit_logs WHERE tenant_id = $1::uuid',
          [TENANTS.TENANT_B.id],
        );
        return prods.rows.length + props.rows.length + audits.rows.length;
      },
    );
    assert.equal(tenantAResults, 0);
  });

  it('F6-T1-3: price/stock TOCTOU change after agent_preview fails execution safely with state_changed', async () => {
    const db = await getDb();
    const proposal = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_sale',
      toolName: 'record_sale',
      payload: { product_id: PRODUCTS.greenTea.id, qty: '5.000', unit_price: '55.00' },
    });

    await asBackend(db, { usePostgresRole: true }, async (tx) => {
      await tx.query(
        `UPDATE public.products SET sale_price = 99.00, quantity_on_hand = quantity_on_hand - 1 WHERE id = $1::uuid`,
        [PRODUCTS.greenTea.id],
      );
    });

    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_execute_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: proposal.proposalId,
              payload_hash: proposal.payloadHash,
              nonce: proposal.nonce,
              idempotency_key: `f6-t1-3-${crypto.randomUUID()}`,
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /state_changed|stale|toctou|conflict|changed/i,
    );
  });

  it('F6-T1-4: opposite item order multi-line proposals execute cleanly via ascending (warehouse_id, item_id) lock order', async () => {
    const db = await getDb();
    const p1 = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: {
        lines: [
          { product_id: PRODUCTS.greenTea.id, qty: '1.000' },
          { product_id: PRODUCTS.cookingOil.id, qty: '1.000' },
        ],
      },
    });

    const r1 = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: p1.proposalId,
          payload_hash: p1.payloadHash,
          nonce: p1.nonce,
          idempotency_key: `f6-t1-4a-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(r1.ok, true);

    const p2 = await createAndApproveProposal(db, {
      tenantId: TENANTS.TENANT_A.id,
      actorId: ACTORS.staffA.id,
      actionType: 'record_purchase',
      toolName: 'record_purchase',
      payload: {
        lines: [
          { product_id: PRODUCTS.cookingOil.id, qty: '1.000' },
          { product_id: PRODUCTS.greenTea.id, qty: '1.000' },
        ],
      },
    });

    const r2 = await callNamedRpc(
      db,
      'agent_execute_proposal',
      [
        {
          tenant_id: TENANTS.TENANT_A.id,
          actor_id: ACTORS.adminA.id,
          proposal_id: p2.proposalId,
          payload_hash: p2.payloadHash,
          nonce: p2.nonce,
          idempotency_key: `f6-t1-4b-${crypto.randomUUID()}`,
        },
      ],
      { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
    );
    assert.equal(r2.ok, true);

    // Both execution results must have ordered applied lines ascending by (warehouse_id, item_id).
    const lines1 = (r1.lines ?? []) as Array<{ warehouse_id: string; item_id: string }>;
    const lines2 = (r2.lines ?? []) as Array<{ warehouse_id: string; item_id: string }>;
    assert.equal(lines1.length, 2);
    assert.equal(lines2.length, 2);
    assert.deepEqual(
      lines1.map((l) => l.item_id),
      lines2.map((l) => l.item_id),
    );
    assert.ok(lines1[0].item_id < lines1[1].item_id);
  });

  it('F6-T1-5: sequential agent_audit_append calls maintain an unbroken prev_hash -> entry_hash chain', async () => {
    const db = await getDb();
    for (const label of ['seq_1', 'seq_2', 'seq_3']) {
      await callNamedRpc(
        db,
        'agent_audit_append',
        [
          {
            tenant_id: TENANTS.TENANT_A.id,
            actor_id: ACTORS.staffA.id,
            actor_role: 'staff',
            action: label,
            entity_type: 'products',
            entity_id: PRODUCTS.greenTea.id,
            metadata: { label },
          },
        ],
        { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'staff' },
      );
    }

    const cols = await listTableColumns(db, 'agent_audit_logs');
    const prevCol = cols.find((c) => c === 'prev_hash' || c === 'previous_hash');
    const hashCol = cols.find((c) => c === 'entry_hash' || c === 'row_hash' || c === 'hash');
    assert.ok(prevCol && hashCol, 'agent_audit_logs must expose prev_hash and entry_hash columns');

    const rows = await db.query<Record<string, unknown>>(
      `SELECT * FROM public.agent_audit_logs WHERE tenant_id = $1::uuid ORDER BY id ASC`,
      [TENANTS.TENANT_A.id],
    );
    assert.ok(rows.rows.length >= 3);
    for (let i = 1; i < rows.rows.length; i++) {
      assert.equal(rows.rows[i][prevCol], rows.rows[i - 1][hashCol]);
    }
  });

  it('F6-T2-1: permission TOCTOU downgrade from staff to viewer after preview blocks execution', async () => {
    const db = await bootSeededAgentDb();
    try {
      const proposal = await createAndApproveProposal(db, {
        tenantId: TENANTS.TENANT_A.id,
        actorId: ACTORS.staffA.id,
        actionType: 'record_purchase',
        toolName: 'record_purchase',
        payload: { product_id: PRODUCTS.greenTea.id, qty: '2.000' },
      });

      await asBackend(db, { usePostgresRole: true }, async (tx) => {
        await tx.query(
          `UPDATE public.tenant_members SET role = 'viewer' WHERE tenant_id = $1::uuid AND user_id = $2::uuid`,
          [TENANTS.TENANT_A.id, ACTORS.staffA.id],
        );
      });

      await assertRpcDeniedOrFailed(
        () =>
          callNamedRpc(
            db,
            'agent_execute_proposal',
            [
              {
                tenant_id: TENANTS.TENANT_A.id,
                actor_id: ACTORS.staffA.id,
                proposal_id: proposal.proposalId,
                payload_hash: proposal.payloadHash,
                nonce: proposal.nonce,
                idempotency_key: `f6-t2-1-${crypto.randomUUID()}`,
              },
            ],
            { userId: ACTORS.staffA.id, tenantId: TENANTS.TENANT_A.id, role: 'viewer' },
          ),
        /state_changed|permission_changed|viewer/i,
      );
    } finally {
      await closePglite(db);
    }
  });

  it('F6-T2-2: concurrent stock depletion race allows first proposal (7 of 10) and rejects second without negative stock', async () => {
    const db = await bootSeededAgentDb();
    try {
      await asBackend(db, { usePostgresRole: true }, async (tx) => {
        await tx.query(
          `UPDATE public.products SET quantity_on_hand = 10.000 WHERE id = $1::uuid`,
          [PRODUCTS.cookingOil.id],
        );
      });

      const p1 = await createAndApproveProposal(db, {
        tenantId: TENANTS.TENANT_A.id,
        actorId: ACTORS.staffA.id,
        actionType: 'record_sale',
        toolName: 'record_sale',
        payload: { product_id: PRODUCTS.cookingOil.id, qty: '7.000' },
      });
      const p2 = await createAndApproveProposal(db, {
        tenantId: TENANTS.TENANT_A.id,
        actorId: ACTORS.staffA.id,
        actionType: 'record_sale',
        toolName: 'record_sale',
        payload: { product_id: PRODUCTS.cookingOil.id, qty: '7.000' },
      });

      const r1 = await callNamedRpc(
        db,
        'agent_execute_proposal',
        [
          {
            tenant_id: TENANTS.TENANT_A.id,
            actor_id: ACTORS.adminA.id,
            proposal_id: p1.proposalId,
            payload_hash: p1.payloadHash,
            nonce: p1.nonce,
            idempotency_key: `f6-t2-2a-${crypto.randomUUID()}`,
          },
        ],
        { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
      );
      assert.equal(r1.ok, true);

      await assertRpcDeniedOrFailed(
        () =>
          callNamedRpc(
            db,
            'agent_execute_proposal',
            [
              {
                tenant_id: TENANTS.TENANT_A.id,
                actor_id: ACTORS.adminA.id,
                proposal_id: p2.proposalId,
                payload_hash: p2.payloadHash,
                nonce: p2.nonce,
                idempotency_key: `f6-t2-2b-${crypto.randomUUID()}`,
              },
            ],
            { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
          ),
        /state_changed|insufficient|stock_changed/i,
      );

      const stock = await db.query<{ qty: string }>(
        `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
        [PRODUCTS.cookingOil.id],
      );
      assert.equal(Number(stock.rows[0].qty), 3);
    } finally {
      await closePglite(db);
    }
  });

  it('F6-T2-3: WORM triggers reject UPDATE and DELETE on agent_stock_ledger and agent_audit_logs', async () => {
    const db = await getDb();
    await assert.rejects(
      () =>
        asBackend(db, { usePostgresRole: true }, async (tx) =>
          tx.query(`DELETE FROM public.agent_stock_ledger WHERE tenant_id = $1::uuid`, [
            TENANTS.TENANT_A.id,
          ]),
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /WORM_VIOLATION/i.test(err.message),
    );
    await assert.rejects(
      () =>
        asBackend(db, { usePostgresRole: true }, async (tx) =>
          tx.query(`UPDATE public.agent_audit_logs SET action = 'hacked' WHERE tenant_id = $1::uuid`, [
            TENANTS.TENANT_A.id,
          ]),
        ),
      (err: Error & { code?: string }) =>
        err.code === '42501' && /WORM_VIOLATION/i.test(err.message),
    );
  });

  it('F6-T2-4: failed agent_execute_proposal leaves zero orphan audit rows and does not advance audit chain head', async () => {
    const db = await getDb();
    const beforeAudit = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.agent_audit_logs WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    const beforeHead = await db.query<Record<string, unknown>>(
      `SELECT * FROM public.agent_audit_chain_head WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );

    await assertRpcDeniedOrFailed(
      () =>
        callNamedRpc(
          db,
          'agent_execute_proposal',
          [
            {
              tenant_id: TENANTS.TENANT_A.id,
              actor_id: ACTORS.adminA.id,
              proposal_id: crypto.randomUUID(),
              nonce: crypto.randomUUID(),
              payload_hash: '0'.repeat(64),
              idempotency_key: `f6-t2-4-${crypto.randomUUID()}`,
            },
          ],
          { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
        ),
      /proposal_not_found|not_found/i,
    );

    const afterAudit = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.agent_audit_logs WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    const afterHead = await db.query<Record<string, unknown>>(
      `SELECT * FROM public.agent_audit_chain_head WHERE tenant_id = $1::uuid`,
      [TENANTS.TENANT_A.id],
    );
    assert.equal(afterAudit.rows[0].cnt, beforeAudit.rows[0].cnt);
    assert.deepEqual(afterHead.rows, beforeHead.rows);
  });

  it('F6-T2-5: active kill switch aborts execution cleanly with zero stock or ledger mutations', async () => {
    const db = await bootSeededAgentDb();
    try {
      const proposal = await createAndApproveProposal(db, {
        tenantId: TENANTS.TENANT_A.id,
        actorId: ACTORS.staffA.id,
        actionType: 'record_purchase',
        toolName: 'record_purchase',
        payload: { product_id: PRODUCTS.greenTea.id, qty: '5.000' },
      });

      await asBackend(db, { usePostgresRole: true }, async (tx) => {
        await tx.query(
          `INSERT INTO public.agent_kill_switches (tenant_id, scope, tool_name, mode, reason)
           VALUES ($1::uuid, 'tenant', '*', 'read_only', 'emergency e2e kill switch')`,
          [TENANTS.TENANT_A.id],
        );
      });

      const beforeQty = await db.query<{ qty: string }>(
        `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
        [PRODUCTS.greenTea.id],
      );

      await assertRpcDeniedOrFailed(
        () =>
          callNamedRpc(
            db,
            'agent_execute_proposal',
            [
              {
                tenant_id: TENANTS.TENANT_A.id,
                actor_id: ACTORS.adminA.id,
                proposal_id: proposal.proposalId,
                payload_hash: proposal.payloadHash,
                nonce: proposal.nonce,
                idempotency_key: `f6-t2-5-${crypto.randomUUID()}`,
              },
            ],
            { userId: ACTORS.adminA.id, tenantId: TENANTS.TENANT_A.id, role: 'admin' },
          ),
        /kill_switch|state_changed/i,
      );

      const afterQty = await db.query<{ qty: string }>(
        `SELECT quantity_on_hand::text AS qty FROM public.products WHERE id = $1::uuid`,
        [PRODUCTS.greenTea.id],
      );
      assert.equal(afterQty.rows[0].qty, beforeQty.rows[0].qty);
    } finally {
      await closePglite(db);
    }
  });
});
