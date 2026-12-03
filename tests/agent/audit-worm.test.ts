import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentPgliteDb, type AgentTestDb } from './helpers/pglite.ts';

const TENANT_ID = '44444444-4444-4444-8444-444444444444';
const OWNER_ID = '1111aaaa-1111-4111-8111-111111111111';
const PROD_ID = '2222bbbb-2222-4222-8222-222222222222';

const DECIMAL_STR_RE = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

function normalizeDecimalStr(raw: string): string {
  if (/^-?0(?:\.0+)?$/.test(raw)) return '0';
  if (!raw.includes('.')) return raw;
  return raw.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

function canonicalJsonNode(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (Object.is(value, -0) || value === 0) return '0';
    return normalizeDecimalStr(String(value));
  }
  if (typeof value === 'string') {
    const normalized = DECIMAL_STR_RE.test(value) ? normalizeDecimalStr(value) : value;
    return JSON.stringify(normalized);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJsonNode).join(',') + ']';
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonNode(obj[k])}`).join(',') + '}';
  }
  throw new Error(`Unsupported value type: ${typeof value}`);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('Stage 1 Exit Gate: Arabic Normalization, Canonical Hashing, WORM & Audit Hash Chain', () => {
  let env: AgentTestDb;

  before(async () => {
    env = await createAgentPgliteDb();
    await env.seedUser({ id: OWNER_ID, email: 'owner@worm.local' });
    await env.seedTenant({ id: TENANT_ID, name: 'WORM Store', ownerId: OWNER_ID });
    await env.seedProduct({
      id: PROD_ID,
      tenantId: TENANT_ID,
      name: 'أرز بسمتي',
      quantityOnHand: 50,
      costPrice: 40,
      salePrice: 55,
    });
  });

  after(async () => {
    await env.close();
  });

  it('normalizes Arabic tatweel, diacritics, alef/teh marbuta/alef maksura, and digits via agent_norm_ar', async () => {
    const res = await env.db.query<{ a: string; b: string; c: string }>(
      `SELECT
         public.agent_norm_ar('شَـــايُ لِـيـبْـتُـونَ أَحْمَرُ ١٢٣') AS a,
         public.agent_norm_ar('شاي ليبتون احمر 123') AS b,
         public.agent_norm_ar('مَكْتَبَةُ   الإِسْكَنْدَرِيَّةِ   ٢٠٢٦') AS c`,
    );
    assert.equal(res.rows[0].a, 'شاي ليبتون احمر 123');
    assert.equal(res.rows[0].a, res.rows[0].b);
    assert.equal(res.rows[0].c, 'مكتبه الاسكندريه 2026');
  });

  it('produces canonical SHA-256 parity with Node for sorted keys (including astral UTF-16 keys), normalized decimals, and preserved leading-zero IDs', async () => {
    const v1 = { z: '00123', qty: '3.00', negZero: '-0.00', price: 12.5, arr: ['3.0', 3.0], '\uFF00': 1, '😀': 2 };
    const v2 = { '😀': 2, arr: ['3', 3], price: 12.50, negZero: '0', '\uFF00': 1, qty: '3', z: '00123' };

    const sqlRes = await env.db.query<{ c1: string; h1: string; c2: string; h2: string }>(
      `SELECT
         public.agent_canonical_json($1::jsonb) AS c1,
         public.agent_payload_hash($1::jsonb) AS h1,
         public.agent_canonical_json($2::jsonb) AS c2,
         public.agent_payload_hash($2::jsonb) AS h2`,
      [JSON.stringify(v1), JSON.stringify(v2)],
    );

    const expectedCanonical = canonicalJsonNode(v1);
    const expectedHash = sha256Hex(expectedCanonical);

    assert.equal(sqlRes.rows[0].c1, expectedCanonical);
    assert.equal(sqlRes.rows[0].c2, expectedCanonical);
    assert.equal(sqlRes.rows[0].h1, expectedHash);
    assert.equal(sqlRes.rows[0].h2, expectedHash);
    assert.ok(expectedCanonical.includes('"00123"'), 'leading-zero barcode/ID must be preserved');
  });

  it('enforces WORM triggers on agent_audit_logs and agent_stock_ledger, and preserves unbroken SHA-256 audit chain', async () => {
    // Run preview -> execute -> janitor to create multiple chained audit entries and ledger entries
    const prev = await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, async (tx) => {
      const r = await tx.query<{ agent_preview: any }>(
        `SELECT public.agent_preview($1::uuid, $2::uuid, 'record_sale', 'record_sale', $3::jsonb, 1::smallint, null, 'idem-worm-1', 900, 'corr-worm')`,
        [TENANT_ID, OWNER_ID, JSON.stringify({ item_id: PROD_ID, qty: '3.00' })],
      );
      return r.rows[0].agent_preview;
    });

    await env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, async (tx) => {
      await tx.query(
        `SELECT public.agent_execute_proposal($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'idem-worm-1', 'corr-worm')`,
        [TENANT_ID, OWNER_ID, prev.proposal_id, prev.nonce, prev.payload_hash],
      );
      await tx.query(`SELECT public.agent_janitor($1::uuid)`, [TENANT_ID]);
    });

    // WORM checks (even as postgres superuser!)
    await assert.rejects(
      env.db.query(`UPDATE public.agent_audit_logs SET action = 'tampered' WHERE tenant_id = $1::uuid`, [TENANT_ID]),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.db.query(`DELETE FROM public.agent_audit_logs WHERE tenant_id = $1::uuid`, [TENANT_ID]),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.db.query(`UPDATE public.agent_stock_ledger SET delta = 999 WHERE tenant_id = $1::uuid`, [TENANT_ID]),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.db.query(`DELETE FROM public.agent_stock_ledger WHERE tenant_id = $1::uuid`, [TENANT_ID]),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.db.query(`TRUNCATE public.agent_audit_logs`),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.db.query(`TRUNCATE public.agent_stock_ledger`),
      /WORM_VIOLATION/,
    );
    await assert.rejects(
      env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
        tx.query(`TRUNCATE public.agent_audit_logs`),
      ),
      /WORM_VIOLATION|permission denied/i,
    );
    await assert.rejects(
      env.asRole({ role: 'service_role', gucTenantId: TENANT_ID }, (tx) =>
        tx.query(`TRUNCATE public.agent_stock_ledger`),
      ),
      /WORM_VIOLATION|permission denied/i,
    );

    // Unique constraint on reverses_proposal_id prevents duplicate reversal rows
    await assert.rejects(
      env.db.query(
        `INSERT INTO public.agent_proposals (tenant_id, actor_id, tool_name, action_type, risk_tier, payload, canonical_payload, payload_hash, reverses_proposal_id)
         VALUES
           ($1::uuid, $2::uuid, 'rev', 'reversal', 1, '{}'::jsonb, '{}', 'h1', $3::uuid),
           ($1::uuid, $2::uuid, 'rev', 'reversal', 1, '{}'::jsonb, '{}', 'h2', $3::uuid)`,
        [TENANT_ID, OWNER_ID, prev.proposal_id],
      ),
      /duplicate key|unique constraint/i,
    );

    // Independently verify every single entry in the audit hash chain using Node crypto
    const logs = await env.db.query<{
      seq: string;
      actor_id: string | null;
      actor_role: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      proposal_id: string | null;
      run_id: string | null;
      correlation_id: string | null;
      idempotency_key: string | null;
      risk_tier: number | null;
      payload_hash: string | null;
      metadata: Record<string, unknown>;
      prev_hash: string;
      entry_hash: string;
      created_at: Date;
    }>(
      `SELECT seq::text, actor_id, actor_role, action, entity_type, entity_id,
              proposal_id, run_id, correlation_id, idempotency_key, risk_tier,
              payload_hash, metadata, prev_hash, entry_hash, created_at
         FROM public.agent_audit_logs
        WHERE tenant_id = $1::uuid
        ORDER BY seq ASC`,
      [TENANT_ID],
    );

    assert.ok(logs.rows.length >= 3);
    let expectedPrev = '0'.repeat(64);
    for (let i = 0; i < logs.rows.length; i++) {
      const row = logs.rows[i];
      assert.equal(Number(row.seq), i + 1);
      assert.equal(row.prev_hash, expectedPrev);

      const envelope = {
        tenant_id: TENANT_ID,
        seq: Number(row.seq),
        prev_hash: row.prev_hash,
        actor_id: row.actor_id,
        actor_role: row.actor_role,
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        proposal_id: row.proposal_id,
        run_id: row.run_id,
        correlation_id: row.correlation_id,
        idempotency_key: row.idempotency_key,
        risk_tier: row.risk_tier,
        payload_hash: row.payload_hash,
        metadata: row.metadata,
        created_at: new Date(row.created_at).toISOString(),
      };
      const recomputed = sha256Hex(canonicalJsonNode(envelope));
      assert.equal(row.entry_hash, recomputed, `Audit hash mismatch at seq=${row.seq}`);
      expectedPrev = row.entry_hash;
    }

    const head = await env.db.query<{ last_seq: string; last_hash: string }>(
      `SELECT last_seq::text, last_hash FROM public.agent_audit_chain_head WHERE tenant_id = $1::uuid`,
      [TENANT_ID],
    );
    assert.equal(Number(head.rows[0].last_seq), logs.rows.length);
    assert.equal(head.rows[0].last_hash, expectedPrev);
  });
});
