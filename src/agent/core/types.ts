/**
 * src/agent/core/types.ts — the AgentTool & AgentContext contract.
 *
 * One contract under all tools so the LLM never executes anything directly;
 * write tools are always intercepted server-side (pause & preview) and
 * executed only through the typed proposal lifecycle in 0002_agent_rpc.sql.
 *
 * Blueprint: v3.0 §10 (AgentTool & AgentContext contract), §11 (Read vs Write).
 * Integration plan: §3 (AgentContext), §4 (tool contracts).
 */

import { z } from 'zod';

/** The four tenant roles defined by `public.agent_tenant_role`. */
export type TenantRole = 'owner' | 'admin' | 'staff' | 'viewer';

/**
 * Risk tiers for write tools.
 * 0 = read-only · 1 = low-risk inventory · 2 = financial · 3 = bulk/price.
 */
export type RiskTier = 0 | 1 | 2 | 3;

/**
 * Request-scoped identity, constructed server-side only.
 *
 * `tenantId` and `role` come from the server-verified Supabase session
 * (cookie → resolveUser/resolveTenant; never from client input); `userId` is
 * the real Supabase auth uid — the fork's `tenant_members` stores auth uids
 * directly, so no seed-derived ids are involved. The SQL guard
 * (`private.agent_api_guard` / `private.agent_assert_rpc_context`) re-verifies
 * membership and sets the request-scoped GUCs (`app.tenant_id`, `app.actor_id`).
 */
export interface AgentContext {
  /** Verified tenant UUID (derived from membership table, never client input). */
  readonly tenantId: string;
  /** Verified principal — the Supabase auth uid (tenant_members.user_id). */
  readonly userId: string;
  /** Supabase auth uid (same principal; kept for API-shape parity). */
  readonly appUserId: string;
  /** Tenant role verified from `tenant_members` (never user_metadata). */
  readonly role: TenantRole;
  /**
   * Opaque port handle. The HTTP layer (`src/api/agent/`) provides a
   * PostgREST/Supabase-backed implementation; the agent core never touches
   * the database directly — it goes through `AgentPorts`.
   */
  readonly ports: AgentPorts;
  /**
   * Optional bridge to the app's operational store (`public.app_records`).
   *
   * The app persists its real inventory as JSON records, while the hardened
   * agent RPCs operate on the normalized ERP tables. When this bridge is
   * present the adapter serves read tools from app records and mirrors
   * affected products into the normalized tables for writes, then copies the
   * executed result back into app records. Absent → pure normalized-table
   * behaviour (tests, deployments that already use the ERP tables).
   */
  readonly appBridge?: AppDataBridge;
}

/**
 * Server layer contract that connects the agent to the app's `app_records`
 * store. Implemented in `src/api/agent/appBridge.ts`; kept as an interface here
 * so `src/agent/**` never imports the Supabase/server modules directly.
 */
export interface AppDataBridge {
  /**
   * App-backed result for a read tool, or `null` when the tenant has no app
   * records to serve (the adapter then falls back to the SQL path).
   */
  read(tool: string, params: Record<string, unknown>): Promise<{ result: unknown } | null>;

  /**
   * Mirrors the app records a write touches into the normalized tables and
   * returns rewritten params with deterministic synthetic UUIDs (plus the
   * original app ids under `app_*` keys for the UI). Returns `null` when the
   * write has no app-data counterpart.
   */
  prepareWrite(
    tool: string,
    params: Record<string, unknown>,
    actorId?: string,
  ): Promise<Record<string, unknown> | null>;

  /**
   * Copies normalized quantity/price results back into `app_records` after an
   * execute or reversal. `itemIds` are the synthetic UUIDs from the RPC result
   * lines; unknown ids are ignored. `proposalId` is the originating proposal
   * for idempotency: re-syncing the same proposal is a no-op.
   */
  syncWriteBack(itemIds: readonly string[], proposalId?: string): Promise<void>;

  /**
   * Reconciles drift between normalized mirrors and `app_records` for this
   * tenant. Returns a per-item report of what differed and was re-synced.
   * Used by `/api/agent/reconcile` to fix drift after a failed syncWriteBack.
   */
  reconcile(): Promise<{ reconciled: number; items: Array<{ appId: string; mirrorId: string; field: string; from: unknown; to: unknown }> }>;

  /**
   * Prepares a native app_records write (customers, suppliers, invoices,
   * payments, returns, audits, stock in/out). Validates the request, assigns
   * deterministic synthetic IDs where needed, and returns the prepared params
   * ready for execution. Does NOT mirror to normalized tables — these entities
   * live entirely in app_records.
   */
  prepareNativeWrite(
    tool: string,
    params: Record<string, unknown>,
    actorId: string,
  ): Promise<{ prepared: Record<string, unknown>; syntheticIds: Record<string, string> }>;

  /**
   * Executes a native app_records write through the inventory repository,
   * persists changes via diffStore/commitStore, and returns the result.
   */
  executeNativeWrite(
    tool: string,
    preparedParams: Record<string, unknown>,
    proposalId: string,
    actorId: string,
  ): Promise<Record<string, unknown>>;
}

/**
 * Port interface the agent core depends on. Keeps `src/agent/**` free of any
 * `@supabase/supabase-js` / PostgREST import so the browser bundle stays clean
 * and the core is unit-testable against a fake port.
 */
export interface AgentPorts {
  /**
   * Fork: read tools resolve via `agent_report` / tenant-scoped SELECTs;
   * write tools call `agent_preview(p_tenant_id, p_actor_id, p_tool_name,
   * p_action_type, p_payload, p_risk_tier, p_run_id, p_ttl_seconds, ...)`.
   * The adapter maps fork envelopes onto this contract.
   */
  preview(
    tool: string,
    params: Record<string, unknown>,
    runId: string | null,
    ttlSeconds: number,
  ): Promise<PreviewResponse>;

  /**
   * Fork: `agent_execute_proposal(p_tenant_id, p_actor_id, p_proposal_id,
   * p_nonce, p_payload_hash, p_idempotency_key, ...)`. `requestHash` is the
   * proposal payload_hash issued at preview time; `confirmNonce` the proposal
   * nonce (uuid in the fork).
   */
  execute(
    proposalId: string,
    idempotencyKey: string,
    requestHash: string,
    confirmNonce: string | null,
  ): Promise<ExecuteEnvelope>;

  /**
   * Fork: `agent_api_approve` / `agent_api_reject` (0004_agent_api.sql).
   * The nonce binding material issued at preview time is REQUIRED — the SQL
   * re-verifies Four-Eyes, expiry and (tier 3) the change ticket, and audits
   * the decision through the WORM hash chain.
   */
  recordApproval(
    proposalId: string,
    decision: 'approved' | 'rejected',
    nonce: string,
    changeTicket?: string,
    comment?: string,
  ): Promise<ApprovalEnvelope>;

  /**
   * Fork: `agent_reverse_proposal(p_tenant_id, p_actor_id, p_proposal_id,
   * p_reason, ...)` — executes the compensating movement immediately inside
   * the RPC and inserts an `executed` reversal proposal (no undo token in the
   * fork schema; role rules are enforced in SQL).
   */
  reverse(
    proposalId: string,
    reason: string,
    undoToken?: string,
    idempotencyKey?: string,
  ): Promise<ReverseEnvelope>;

  /**
   * Fork: composes `agent_report('audit_summary')` + `agent_report('cost_summary')`;
   * the HTTP layer adds kill-switch state (the fork's report has no operator
   * window, hence the unused since/until parameters).
   */
  report(since: string, until: string): Promise<Record<string, unknown>>;
}

/** The envelope returned by `agent_api_approve` / `agent_api_reject` (0004). */
export interface ApprovalEnvelope {
  readonly ok: true;
  readonly proposal_id: string;
  readonly status: 'approved' | 'rejected';
  /** Fork 0004 does not expose the approval row id / window. */
  readonly approval_id?: string;
  readonly expires_at?: string;
}

/** The envelope returned by `agent_reverse_proposal`. */
export interface ReverseEnvelope {
  readonly ok: true;
  readonly status: 'reversed';
  readonly result: Record<string, unknown>;
}

/** A single tool definition (registry entry; validation + routing metadata only). */
export interface AgentTool<TInput extends z.ZodTypeAny = z.ZodTypeAny> {
  /** Dotted name, e.g. `inventory.stock_adjustment`. */
  readonly name: string;
  /** Top-level domain grouping. */
  readonly domain:
    | 'inventory'
    | 'sales'
    | 'reports'
    | 'customers'
    | 'suppliers'
    | 'companies'
    | 'purchasing'
    | 'finance'
    | 'audit';
  /** Short English description for the LLM system prompt. */
  readonly description: string;
  /** `read` tools execute immediately; `write` tools are always intercepted. */
  readonly mode: 'read' | 'write';
  /** Base risk tier (0 for reads). */
  readonly baseTier: RiskTier;
  /** Tenant roles allowed to invoke this tool. */
  readonly allowedRoles: readonly TenantRole[];
  /** Zod schema for the input params. Must use `.strict()` on outer & nested objects. */
  readonly inputSchema: TInput;
  /**
   * There is deliberately NO client-side preview/execute function here.
   *
   * The blueprint's reference contract had `preview?`/`execute` on the tool;
   * in this repo BOTH are server-side SQL concerns:
   *  - the before/after snapshot is built by `private.agent_preview_impact`
   *    inside `agent_preview` (same transaction as the proposal row),
   *  - writes execute only inside `agent_execute_proposal` under row locks.
   * Keeping them out of the TS tool object makes it structurally impossible
   * for the LLM-facing layer to execute anything (blueprint §10).
   */
}

/** The envelope returned by `agent_preview` for read tools (executed inline). */
export interface ReadEnvelope {
  readonly ok: true;
  readonly mode: 'read';
  readonly tool: string;
  readonly result: unknown;
}

/** The envelope returned by `agent_preview` for write tools (proposal created). */
export interface ProposalEnvelope {
  readonly ok: true;
  readonly mode: 'write';
  readonly proposal_id: string;
  /** `approved` for tier ≤ 1 (auto-approved, undo-able), `pending_approval` above. */
  readonly status: 'approved' | 'pending_approval';
  readonly risk_tier: RiskTier;
  readonly payload_hash: string;
  readonly nonce: string;
  readonly expires_at: string;
  /**
   * Impact snapshot produced by `private.agent_preview_impact` (SQL):
   * stock tools → {kind:'stock', item_record_id, warehouse_id,
   * expected_balance, erp_quantity, cost_price, sale_price, unit};
   * bulk_price_change → {kind:'prices', items:[…]};
   * sales.record_payment → {kind:'payment', party_record_id, party_name};
   * plus an optional `period: {period_key, status}` sub-object.
   * The UI renders before/after diffs from this snapshot.
   */
  readonly preview: Record<string, unknown>;
}

/** Discriminated union of the two `agent_preview` envelopes. */
export type PreviewResponse = ReadEnvelope | ProposalEnvelope;

/**
 * The success envelope returned by `agent_execute_proposal`.
 * Fork note: the 0002 RPC returns {ok, status, proposal_id, rotated_nonce,
 * lines} — tool/risk_tier/audit_seq/saga_id are NOT part of it (single
 * transaction, no saga); they stay optional so the origin UI machinery keeps
 * compiling, and the HTTP layer enriches responses where it has the context.
 */
export interface ExecuteOkEnvelope {
  readonly ok: true;
  readonly status: 'executed';
  readonly proposal_id: string;
  readonly tool?: string;
  readonly risk_tier?: RiskTier;
  readonly executed_at: string;
  readonly audit_seq?: number;
  readonly saga_id?: string | null;
  readonly result: Record<string, unknown>;
  /** Fork: the post-execute nonce rotation (reversal binding material). */
  readonly rotated_nonce?: string | null;
  /** Origin-only (returned once for tier ≤ 1); always null in the fork. */
  readonly undo_token: string | null;
}

/** The failure envelope returned by `agent_execute_proposal` (non-fatal path). */
export interface ExecuteFailedEnvelope {
  readonly ok: false;
  readonly status: 'failed';
  readonly proposal_id: string;
  readonly tool: string;
  readonly error: { readonly code: string; readonly message: string };
}

/** The two `agent_execute_proposal` envelopes (business conflicts RAISE instead). */
export type ExecuteEnvelope = ExecuteOkEnvelope | ExecuteFailedEnvelope;
