/**
 * src/agent/adapters/supabase.ts — Supabase-backed AgentPorts (serverless shape).
 *
 * Replaces the origin repo's pglite.ts / rest.ts adapters: the team's app
 * stores everything in Supabase Postgres, and the Vercel/Node backend holds
 * the SECRET key, so every agent RPC is a `client.rpc(...)` call. The import
 * of `@supabase/supabase-js` is TYPE-ONLY (plan §3 bundle rule) — the client
 * instance is injected by the HTTP layer, so this file adds zero runtime
 * dependency and can never pull the SDK into the browser bundle.
 *
 * RPC map (0002/0003/0004 of supabase/migrations/):
 *   read  reports.stock_summary|low_stock|expiring_batches → agent_report
 *   read  inventory.search_products|get_stock              → direct SELECT
 *         (service client, tenant-filtered, numeric::text so decimals stay
 *         strings — no float ever crosses this boundary)
 *   write agent_preview(tenant, actor, tool, action_type, payload, tier, …)
 *   exec  agent_execute_proposal(tenant, actor, proposal, nonce, payload_hash, …)
 *   hitl  agent_api_approve / agent_api_reject (0004)
 *   undo  agent_reverse_proposal(tenant, actor, proposal, reason, …)
 *   ops   agent_report(audit_summary|cost_summary)
 *
 * Identity (plan §2.3): ctx.tenantId / ctx.userId come from the server-verified
 * Supabase session (cookie → resolveUser/resolveTenant in server/supabase/api.ts).
 * Headers and user_metadata are never consulted; every RPC passes them
 * explicitly and the SQL guard re-verifies membership (private.agent_api_guard /
 * private.agent_assert_rpc_context).
 *
 * Business failures: the fork's RPCs return { ok:false, code, reason } with
 * HTTP 200 (0002 style). toForkError() converts them into AgentRpcError with
 * the origin SQLSTATE vocabulary so the whole HTTP/error/SSE machinery of the
 * ported layer keeps working unchanged.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

import type {
  AgentContext,
  AgentPorts,
  ApprovalEnvelope,
  ExecuteEnvelope,
  ExecuteOkEnvelope,
  PreviewResponse,
  ProposalEnvelope,
  ReadEnvelope,
  ReverseEnvelope,
  RiskTier,
} from '../core/types.ts';
import { AgentRpcError } from '../core/errors.ts';
import { mapForkImpact } from '../core/impact.ts';
import { classifyTierHint } from '../gate/policyGate.ts';
import { getToolMeta } from '../tools/registry.ts';
import { NATIVE_WRITE_TOOLS } from '../../api/agent/appBridge.ts';
import { payloadHash, canonicalJson, type JsonValue } from '../core/canonical.ts';

// ---------------------------------------------------------------------------
// Fork business-code → origin SQLSTATE vocabulary
// ---------------------------------------------------------------------------

/** Prepared native-write params keyed by proposalId (shared between preview
 *  and execute for native app_records writes). */
const nativeWriteParams = new Map<string, {
  tool: string;
  prepared: Record<string, unknown>;
  actorId: string;
}>();

const FORK_CODE_TO_SQLSTATE: Readonly<Record<string, string>> = {
  already_executed: '45002',
  already_reversed: '45002',
  idempotency_conflict: '45001',
  state_changed: '45002',
  not_executed: '45002',
  binding_mismatch: '45004',
  kill_switch_active: '45005',
  period_closed: '45006',
  insufficient_stock: '45007',
  worm_violation: '45008',
  approval_missing_or_expired: '45003',
  four_eyes_violation: '45011',
  change_ticket_required: '45011',
  tier_violation: '45011',
  proposal_not_found: '45012',
  item_not_found: '45012',
  party_not_found: '45012',
  payment_not_found: '45012',
  expired: '45013',
  forbidden: '45014',
  tool_denied: '45014',
  invalid_payload: '22023',
  unsupported_action_type: '22023',
  lines_required: '22023',
  new_price_required: '22023',
  item_inactive: '22023',
  party_inactive: '22023',
  cannot_reverse_reversal: '22023',
  no_approval_row: '22023',
  unknown_report_type: '22023',
  privilege_denied: '42501',
};

/** Throws the typed error for a { ok:false } RPC envelope. */
function toForkError(res: Record<string, unknown>): never {
  const code = String(res.code ?? 'state_changed');
  const reason = typeof res.reason === 'string' ? ` (${res.reason})` : '';
  const sqlstate = FORK_CODE_TO_SQLSTATE[code] ?? '45002';
  throw new AgentRpcError(sqlstate, `${code}${reason}`);
}

/** Converts a PostgREST/supabase-js error into an AgentRpcError. */
function toRpcError(err: { message?: string; code?: string; details?: string | null } | null): AgentRpcError {
  const message = err?.message ?? 'database request failed';
  const code = err?.code ?? '';
  // PostgREST surfaces the raised SQLSTATE in error.code for plpgsql raises.
  if (FORK_CODE_TO_SQLSTATE[code] !== undefined || /^[0-9A-Z]{5}$/.test(code)) {
    return new AgentRpcError(code || 'XX000', message);
  }
  return new AgentRpcError('XX000', `${message}${code ? ` [${code}]` : ''}`);
}

// ---------------------------------------------------------------------------
// Tool → fork RPC vocabulary
// ---------------------------------------------------------------------------

/** Write tool → fork agent_preview(p_action_type). */
const TOOL_ACTION: Readonly<Record<string, string>> = {
  'inventory.stock_adjustment': 'stock_adjustment',
  'inventory.stock_write_off': 'stock_adjustment',
  'sales.record_payment': 'record_payment',
  'inventory.bulk_price_change': 'update_price',
};

/** Read tool → fork agent_report(p_report_type). */
const REPORT_MAP: Readonly<Record<string, string>> = {
  'reports.stock_summary': 'stock_summary',
  'reports.low_stock': 'low_stock',
  'reports.expiring_batches': 'expiring_batches',
};

// ---------------------------------------------------------------------------
// Arabic folding (TS mirror of public.agent_norm_ar — search only; the SQL
// layer stays authoritative for anything transactional). Pure char codes:
// no Number/parseFloat/Math under src/agent/.
// ---------------------------------------------------------------------------

const ARABIC_INDIC_START = 0x0660; // ٠
const ARABIC_INDIC_END = 0x0669; // ٩
const EXTENDED_ARABIC_INDIC_START = 0x06f0; // ۰
const EXTENDED_ARABIC_INDIC_END = 0x06f9; // ۹

/**
 * Normalises Arabic text for substring search: strips tatweel and diacritics,
 * folds alef/teh-marbuta variants, converts Arabic-Indic digits to ASCII,
 * lowercases and collapses whitespace. Mirrors agent_norm_ar exactly enough
 * for LIKE-style containment checks done in TS.
 */
export function arFold(input: string): string {
  let out = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0x0640) continue; // tatweel
    if ((cp >= 0x064b && cp <= 0x065f) || cp === 0x0670 || (cp >= 0x06d6 && cp <= 0x06ed)) continue;
    if (cp >= ARABIC_INDIC_START && cp <= ARABIC_INDIC_END) {
      out += String.fromCharCode(48 + (cp - ARABIC_INDIC_START));
      continue;
    }
    if (cp >= EXTENDED_ARABIC_INDIC_START && cp <= EXTENDED_ARABIC_INDIC_END) {
      out += String.fromCharCode(48 + (cp - EXTENDED_ARABIC_INDIC_START));
      continue;
    }
    let c = ch;
    if (c === 'آ' || c === 'أ' || c === 'إ' || c === 'ٱ') c = 'ا';
    else if (c === 'ى') c = 'ي';
    else if (c === 'ة') c = 'ه';
    out += c.toLowerCase();
  }
  return out.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Payload translation (origin tool params → fork preview payload)
// ---------------------------------------------------------------------------

function stockPayload(params: Record<string, unknown>): Record<string, unknown> {
  return {
    item_id: params.item_record_id,
    delta: params.delta,
    ...(typeof params.warehouse_id === 'string' ? { warehouse_id: params.warehouse_id } : {}),
    ...(typeof params.unit === 'string' ? { unit: params.unit, uom: params.unit } : {}),
    ...(typeof params.reason === 'string' ? { reason: params.reason } : {}),
    ...(typeof params.expected_balance === 'string' ? { expected_balance: params.expected_balance } : {}),
    ...(typeof params.period_key === 'string' ? { period_key: params.period_key } : {}),
    // App-data mode only: preserved so approvals can show the real record id.
    ...(typeof params.app_item_record_id === 'string'
      ? { app_item_record_id: params.app_item_record_id }
      : {}),
  };
}

function bulkPayload(params: Record<string, unknown>): Record<string, unknown> {
  const updates = Array.isArray(params.updates) ? params.updates : [];
  return {
    lines: updates.map((u) => {
      const row = u as Record<string, unknown>;
      return {
        item_id: row.item_record_id,
        ...(typeof row.sale_price === 'string' ? { new_sale_price: row.sale_price } : {}),
        ...(typeof row.cost_price === 'string' ? { new_cost_price: row.cost_price } : {}),
        ...(typeof row.expected_sale_price === 'string' ? { expected_sale_price: row.expected_sale_price } : {}),
        ...(typeof row.expected_cost_price === 'string' ? { expected_cost_price: row.expected_cost_price } : {}),
        ...(typeof row.app_item_record_id === 'string'
          ? { app_item_record_id: row.app_item_record_id }
          : {}),
      };
    }),
    ...(typeof params.period_key === 'string' ? { period_key: params.period_key } : {}),
  };
}

// ---------------------------------------------------------------------------
// The adapter
// ---------------------------------------------------------------------------

/** Numeric columns are always selected with ::text casts (decimal strings). */
const PRODUCT_READ_COLS =
  'id, name, sku, barcode, unit, quantity_on_hand::text, cost_price::text, sale_price::text, reorder_level::text';

interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  quantity_on_hand: string;
  cost_price: string;
  sale_price: string;
  reorder_level: string;
}

/**
 * Restores app-record ids in a mapped preview. App-mode writes execute against
 * synthetic mirror UUIDs; the UI must keep showing the original app ids.
 */
function restoreAppPreviewIds(
  preview: Record<string, unknown>,
  params: Record<string, unknown>,
): Record<string, unknown> {
  const mapping = new Map<string, string>();
  if (typeof params.item_record_id === 'string' && typeof params.app_item_record_id === 'string') {
    mapping.set(params.item_record_id, params.app_item_record_id);
  }
  if (Array.isArray(params.updates)) {
    for (const raw of params.updates) {
      const row = (raw ?? {}) as Record<string, unknown>;
      if (typeof row.item_record_id === 'string' && typeof row.app_item_record_id === 'string') {
        mapping.set(row.item_record_id, row.app_item_record_id);
      }
    }
  }
  const restore = (value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    return mapping.get(value) ?? value;
  };
  if (preview.item_record_id !== undefined) {
    preview.item_record_id = restore(preview.item_record_id);
  }
  if (Array.isArray(preview.items)) {
    preview.items = preview.items.map((raw) => {
      const item = { ...(raw as Record<string, unknown>) };
      if (item.item_record_id !== undefined) item.item_record_id = restore(item.item_record_id);
      return item;
    });
  }
  if (Array.isArray(preview.lines)) {
    preview.lines = preview.lines.map((raw) => {
      const line = { ...(raw as Record<string, unknown>) };
      if (line.item_id !== undefined) line.item_id = restore(line.item_id);
      if (line.item_record_id !== undefined) line.item_record_id = restore(line.item_record_id);
      return line;
    });
  }
  if (typeof params.app_party_record_id === 'string') {
    preview.party_record_id = params.app_party_record_id;
  }
  return preview;
}

/** Synthetic mirror ids carried by execute/reverse result lines. */
function lineItemIds(lines: unknown): string[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .map((raw) => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>).item_id : null))
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** Shapes a product row the way the origin read tools / model expect. */
function productOut(p: ProductRow): Record<string, unknown> {
  return {
    record_id: p.id,
    item_record_id: p.id,
    code: p.sku ?? p.barcode ?? '',
    barcode: p.barcode ?? '',
    name: p.name,
    unit: p.unit,
    quantity: p.quantity_on_hand,
    quantity_on_hand: p.quantity_on_hand,
    cost_price: p.cost_price,
    sale_price: p.sale_price,
    min_stock_limit: p.reorder_level,
    reorder_level: p.reorder_level,
  };
}

/**
 * Builds AgentPorts bound to one verified context + a service-role Supabase
 * client (created once per process by the HTTP layer — never per request).
 */
export function supabasePorts(client: SupabaseClient, ctx: AgentContext): AgentPorts {
  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw toRpcError(error);
    return data as T;
  }

  /** Tenant-scoped product lookup by id (string decimals, no float). */
  async function findProduct(id: string): Promise<ProductRow | null> {
    const { data, error } = await client
      .from('products')
      .select(PRODUCT_READ_COLS)
      .eq('tenant_id', ctx.tenantId)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toRpcError(error);
    return (data as ProductRow | null) ?? null;
  }

  /** Resolves an origin party_record_id → fork party_type + party_id. */
  async function resolveParty(
    partyId: string,
  ): Promise<{ party_type: 'customer' | 'supplier'; party_id: string } | null> {
    const c = await client
      .from('customers')
      .select('id, is_active')
      .eq('tenant_id', ctx.tenantId)
      .eq('id', partyId)
      .maybeSingle();
    if (c.error) throw toRpcError(c.error);
    if (c.data) {
      if (!c.data.is_active) toForkError({ code: 'party_inactive', reason: 'customer' });
      return { party_type: 'customer', party_id: String(c.data.id) };
    }
    const s = await client
      .from('suppliers')
      .select('id, is_active')
      .eq('tenant_id', ctx.tenantId)
      .eq('id', partyId)
      .maybeSingle();
    if (s.error) throw toRpcError(s.error);
    if (s.data) {
      if (!s.data.is_active) toForkError({ code: 'party_inactive', reason: 'supplier' });
      return { party_type: 'supplier', party_id: String(s.data.id) };
    }
    return null;
  }

  async function readTool(
    tool: string,
    params: Record<string, unknown>,
  ): Promise<ReadEnvelope> {
    // App tenants keep their inventory in app_records, not the normalized
    // tables. Prefer that source whenever it has products; fall back to SQL.
    const bridged = ctx.appBridge ? await ctx.appBridge.read(tool, params) : null;
    if (bridged) {
      return { ok: true, mode: 'read', tool, result: bridged.result };
    }

    const reportType = REPORT_MAP[tool];
    if (reportType) {
      const res = await rpc<Record<string, unknown>>('agent_report', {
        p_tenant_id: ctx.tenantId,
        p_report_type: reportType,
        p_params: {
          ...(typeof params.within_days === 'number' ? { within_days: params.within_days } : {}),
          ...(typeof params.limit === 'number' ? { limit: params.limit } : {}),
        },
      });
      if (res.ok === false) toForkError(res);
      return { ok: true, mode: 'read', tool, result: res.data };
    }

    if (tool === 'inventory.search_products') {
      const limit = typeof params.limit === 'number' ? Math.min(params.limit, 100) : 20;
      const query = typeof params.query === 'string' ? arFold(params.query) : '';
      const { data, error } = await client
        .from('products')
        .select(PRODUCT_READ_COLS)
        .eq('tenant_id', ctx.tenantId)
        .eq('is_active', true)
        .order('name', { ascending: true })
        .limit(500);
      if (error) throw toRpcError(error);
      let rows = (data as ProductRow[] | null) ?? [];
      if (query) {
        rows = rows.filter((p) => {
          const name = arFold(p.name ?? '');
          const sku = arFold(p.sku ?? '');
          const barcode = arFold(p.barcode ?? '');
          return name.includes(query) || (sku && sku.includes(query)) || (barcode && barcode.includes(query));
        });
      }
      return {
        ok: true,
        mode: 'read',
        tool,
        result: { rows: rows.slice(0, limit).map(productOut), count: rows.length },
      };
    }

    if (tool === 'inventory.get_stock') {
      const ids = Array.isArray(params.item_record_ids)
        ? (params.item_record_ids as string[])
        : typeof params.item_record_id === 'string'
          ? [params.item_record_id]
          : [];
      if (ids.length === 0) {
        throw new AgentRpcError('22023', 'invalid param: item_record_id or item_record_ids required');
      }
      const { data, error } = await client
        .from('products')
        .select(PRODUCT_READ_COLS)
        .eq('tenant_id', ctx.tenantId)
        .in('id', ids.slice(0, 50));
      if (error) throw toRpcError(error);
      const rows = ((data as ProductRow[] | null) ?? []).map(productOut);
      return { ok: true, mode: 'read', tool, result: { rows, count: rows.length } };
    }

    throw new AgentRpcError('45014', `tool_denied: unknown read tool ${tool}`);
  }

  async function writeTier(tool: string, params: Record<string, unknown>): Promise<RiskTier> {
    const meta = getToolMeta(tool);
    const base = meta?.baseTier ?? 1;
    let hint: RiskTier = base;
    if (tool === 'inventory.stock_adjustment' || tool === 'inventory.stock_write_off') {
      const product = await findProduct(String(params.item_record_id));
      hint = classifyTierHint(tool, params, product?.cost_price ?? null);
    } else if (tool === 'sales.record_payment') {
      hint = classifyTierHint(tool, params, null);
    } else if (tool === 'inventory.bulk_price_change') {
      hint = 3;
    }
    // The fork's agent_preview trusts p_risk_tier (its SQL has no classifier),
    // so the stricter of the registry base tier and the dynamic hint wins.
    const tier = (hint > base ? hint : base) as RiskTier;
    if (tier < 0 || tier > 3) throw new AgentRpcError('22023', 'invalid param: risk tier out of range');
    return tier;
  }

  return {
    async preview(
      tool: string,
      params: Record<string, unknown>,
      runId: string | null,
      ttlSeconds: number,
    ): Promise<PreviewResponse> {
      const meta = getToolMeta(tool);
      if (!meta) throw new AgentRpcError('45014', `tool_denied: unknown tool ${tool}`);

      if (meta.mode === 'read') return readTool(tool, params);

      // ---- Native app_records writes (no normalized-table mirroring,
      //      no agent_preview RPC) ----
      if (ctx.appBridge && NATIVE_WRITE_TOOLS.has(tool)) {
        let prepared: { prepared: Record<string, unknown>; syntheticIds: Record<string, string> };
        try {
          prepared = await ctx.appBridge.prepareNativeWrite(tool, params, ctx.userId);
        } catch (e) {
          if (e instanceof AgentRpcError) throw e;
          throw new AgentRpcError('XX000', `prepare_failed: ${e instanceof Error ? e.message : String(e)}`);
        }
        const tier = await writeTier(tool, prepared.prepared);
        const proposalId = `prop-${randomUUID()}`;
        const nonce = randomUUID();
        const expiresAt = new Date(Date.now() + Math.max(30, ttlSeconds) * 1000).toISOString();
        const envelope: ProposalEnvelope = {
          ok: true,
          mode: 'write',
          proposal_id: proposalId,
          status: tier <= 1 ? 'approved' : 'pending_approval',
          risk_tier: tier,
          payload_hash: payloadHash(canonicalJson(prepared.prepared as JsonValue)),
          nonce,
          expires_at: expiresAt,
          preview: {
            kind: 'native',
            tool,
            params: prepared.prepared,
            synthetic_ids: prepared.syntheticIds,
            actor: ctx.userId,
            tier,
            status: tier <= 1 ? 'approved' : 'pending_approval',
          },
        };
        // Store prepared params so execute() can find them by proposalId.
        nativeWriteParams.set(proposalId, {
          tool,
          prepared: prepared.prepared,
          actorId: ctx.userId,
        });
        return envelope;
      }

      const action = TOOL_ACTION[tool];
      if (!action) throw new AgentRpcError('45014', `tool_denied: unmapped write tool ${tool}`);

      // App-data mode: mirror the affected app rows into the normalized tables
      // and swap in deterministic synthetic ids. Pure-SQL deployments get null.
      const prepared = ctx.appBridge ? await ctx.appBridge.prepareWrite(tool, params, ctx.userId) : null;
      const effective = prepared ?? params;
      const tier = await writeTier(tool, effective);

      let payload: Record<string, unknown>;
      if (tool === 'sales.record_payment') {
        const party = await resolveParty(String(effective.party_record_id));
        if (!party) {
          throw new AgentRpcError('45012', `party_not_found: ${String(effective.party_record_id)}`);
        }
        payload = {
          party_type: party.party_type,
          party_id: party.party_id,
          direction: effective.direction === 'OUT' ? 'out' : 'in',
          amount: effective.amount,
          ...(typeof effective.method === 'string' ? { method: effective.method } : {}),
          ...(typeof effective.invoice_record_id === 'string' ? { invoice_id: effective.invoice_record_id } : {}),
          ...(typeof effective.notes === 'string' ? { notes: effective.notes } : {}),
          ...(typeof effective.period_key === 'string' ? { period_key: effective.period_key } : {}),
          ...(typeof effective.app_party_record_id === 'string'
            ? { app_party_record_id: effective.app_party_record_id }
            : {}),
        };
      } else if (tool === 'inventory.bulk_price_change') {
        payload = bulkPayload(effective);
      } else {
        payload = stockPayload(effective);
      }

      const res = await rpc<Record<string, unknown>>('agent_preview', {
        p_tenant_id: ctx.tenantId,
        p_actor_id: ctx.userId,
        p_tool_name: tool,
        p_action_type: action,
        p_payload: payload,
        p_risk_tier: tier,
        p_run_id: runId,
        p_idempotency_key: null,
        p_ttl_seconds: ttlSeconds,
        p_correlation_id: runId,
      });
      if (res.ok === false) toForkError(res);

      // Fork status 'previewed' = tier ≤ 1 auto-approved (origin vocabulary).
      const status = res.status === 'pending_approval' ? 'pending_approval' : 'approved';
      const preview = restoreAppPreviewIds(
        mapForkImpact(res.preview_snapshot, payload),
        effective,
      );
      const envelope: ProposalEnvelope = {
        ok: true,
        mode: 'write',
        proposal_id: String(res.proposal_id),
        status,
        risk_tier: res.risk_tier as RiskTier,
        payload_hash: String(res.payload_hash),
        nonce: String(res.nonce),
        expires_at: String(res.expires_at),
        // Origin UI vocabulary (kind: stock|payment|prices) — pure mapping of
        // the server snapshot, never recomputed (blueprint §5).
        preview,
      };
      return envelope;
    },

    async execute(
      proposalId: string,
      idempotencyKey: string,
      requestHash: string,
      confirmNonce: string | null,
    ): Promise<ExecuteEnvelope> {
      if (!confirmNonce) {
        throw new AgentRpcError('45004', 'binding_mismatch: confirmation nonce missing');
      }

      // ---- Native app_records writes (execute via bridge, not SQL RPC) ----
      if (ctx.appBridge) {
        const stored = nativeWriteParams.get(proposalId);
        if (stored) {
          try {
            const result = await ctx.appBridge.executeNativeWrite(
              stored.tool,
              stored.prepared,
              proposalId,
              stored.actorId,
            );
            nativeWriteParams.delete(proposalId);
            return {
              ok: true,
              status: 'executed',
              proposal_id: proposalId,
              executed_at: new Date().toISOString(),
              rotated_nonce: null,
              result: result ?? {},
              tool: stored.tool,
              risk_tier: undefined,
              audit_seq: undefined,
              saga_id: null,
              undo_token: null,
            };
          } catch (e) {
            nativeWriteParams.delete(proposalId);
            if (e instanceof AgentRpcError) throw e;
            throw new AgentRpcError('XX000', `execute_failed: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }

      const res = await rpc<Record<string, unknown>>('agent_execute_proposal', {
        p_tenant_id: ctx.tenantId,
        p_actor_id: ctx.userId,
        p_proposal_id: proposalId,
        p_nonce: confirmNonce,
        p_payload_hash: requestHash,
        p_idempotency_key: idempotencyKey,
        p_correlation_id: null,
      });
      if (res.ok === false) toForkError(res);
      // Copy the executed quantity/price back into app_records when the write
      // was mirrored from the app store (no-op otherwise).
      if (ctx.appBridge) {
        await ctx.appBridge.syncWriteBack(lineItemIds(res.lines), proposalId);
      }
      const envelope: ExecuteOkEnvelope = {
        ok: true,
        status: 'executed',
        proposal_id: String(res.proposal_id ?? proposalId),
        executed_at: new Date().toISOString(),
        // Fork additions not present in the 0002 envelope:
        rotated_nonce: typeof res.rotated_nonce === 'string' ? res.rotated_nonce : null,
        result: {
          lines: res.lines ?? [],
          ...(res.result_summary !== undefined ? { result_summary: res.result_summary } : {}),
        },
        // Origin-only fields the fork's single-transaction RPC does not return:
        tool: undefined,
        risk_tier: undefined,
        audit_seq: undefined,
        saga_id: null,
        undo_token: null,
      };
      return envelope;
    },

    async recordApproval(
      proposalId: string,
      decision: 'approved' | 'rejected',
      nonce: string,
      changeTicket?: string,
      comment?: string,
    ): Promise<ApprovalEnvelope> {
      if (!nonce) {
        throw new AgentRpcError('45004', 'binding_mismatch: approval nonce missing');
      }
      const fn = decision === 'approved' ? 'agent_api_approve' : 'agent_api_reject';
      const args =
        decision === 'approved'
          ? {
              p_tenant_id: ctx.tenantId,
              p_actor_id: ctx.userId,
              p_proposal_id: proposalId,
              p_nonce: nonce,
              p_change_ticket: changeTicket ?? null,
              p_note: comment ?? null,
            }
          : {
              p_tenant_id: ctx.tenantId,
              p_actor_id: ctx.userId,
              p_proposal_id: proposalId,
              p_nonce: nonce,
              p_note: comment ?? null,
            };
      const res = await rpc<Record<string, unknown>>(fn, args);
      if (res.ok === false) toForkError(res);
      return {
        ok: true,
        proposal_id: String(res.proposal_id ?? proposalId),
        status: decision,
        // The fork's 0004 RPCs do not expose the approval row id / window:
        approval_id: undefined,
        expires_at: undefined,
      };
    },

    async reverse(
      proposalId: string,
      reason: string,
      _undoToken?: string,
      _idempotencyKey?: string,
    ): Promise<ReverseEnvelope> {
      // Fork reversals are role-gated in SQL (viewer denied; requester rules
      // per tier) and execute immediately inside the RPC — there is no undo
      // token in the fork schema, hence the ignored parameters.
      //
      // Native app_records writes have no SQL proposal to reverse; reversal
      // of those operations must use the domain-specific archive/delete tool.
      if (nativeWriteParams.has(proposalId)) {
        throw new AgentRpcError(
          '22023',
          'invalid_payload: native app_records writes cannot be reversed through this endpoint; use the domain archive/delete tool',
        );
      }

      const res = await rpc<Record<string, unknown>>('agent_reverse_proposal', {
        p_tenant_id: ctx.tenantId,
        p_actor_id: ctx.userId,
        p_proposal_id: proposalId,
        p_reason: reason,
        p_correlation_id: null,
      });
      if (res.ok === false) toForkError(res);
      if (ctx.appBridge) {
        await ctx.appBridge.syncWriteBack(lineItemIds(res.lines), proposalId);
      }
      return {
        ok: true,
        status: 'reversed',
        result: {
          reversal_proposal_id: res.reversal_proposal_id,
          reversed_proposal_id: res.reversed_proposal_id,
          lines: res.lines ?? [],
        },
      };
    },

    async report(_since: string, _until: string): Promise<Record<string, unknown>> {
      // The fork's agent_report has no time-window operator report; compose
      // the two summaries it does expose. The HTTP layer adds kill-switch state.
      const [audit, costs] = await Promise.all([
        rpc<Record<string, unknown>>('agent_report', {
          p_tenant_id: ctx.tenantId,
          p_report_type: 'audit_summary',
        }),
        rpc<Record<string, unknown>>('agent_report', {
          p_tenant_id: ctx.tenantId,
          p_report_type: 'cost_summary',
        }),
      ]);
      return { audit: audit.data ?? audit, costs: costs.data ?? costs };
    },
  };
}
