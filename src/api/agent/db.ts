/**
 * src/api/agent/db.ts — Supabase backend access for the agent HTTP layer.
 *
 * Serverless shape: one lazily-created supabase-js client holding the SECRET
 * key (service_role), used exclusively for the agent RPCs of 0002/0004. The
 * client is created ONCE per process (Vercel isolates reuse it) and every
 * call passes tenant/actor explicitly — identity always originates from the
 * server-verified session, never from request bodies or headers (plan §2.3).
 *
 * This module is server-only: it is imported by the agent route handlers,
 * which the Vercel function bundles via esbuild; it is never part of the
 * browser graph (the UI talks to /api/agent/* through components/agent/client).
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { AgentRpcError } from '../../agent/core/errors.ts';

export interface AgentBackendConfig {
  url: string;
  secretKey: string;
  /** Injectable fetch (tests point this at a fake Supabase HTTP API). */
  fetchImpl?: typeof fetch;
}

let configured: AgentBackendConfig | null = null;
let clientPromise: Promise<SupabaseClient> | null = null;

/** True when the backend has the credentials it needs (503 vs 500 upstream). */
export function agentBackendConfigured(): boolean {
  const cfg = configured ?? readEnvConfig();
  return Boolean(cfg.url && cfg.secretKey);
}

function readEnvConfig(): AgentBackendConfig {
  return {
    url: process.env.SUPABASE_URL ?? '',
    secretKey: process.env.SUPABASE_SECRET_KEY ?? '',
  };
}

/** Wires the backend explicitly (tests / non-Vercel hosts). Idempotent:
 *  re-configuring with the same credentials keeps the cached client. */
export function configureAgentBackend(cfg: AgentBackendConfig): void {
  if (configured && configured.url === cfg.url && configured.secretKey === cfg.secretKey) return;
  configured = cfg;
  clientPromise = null;
}

/** Test hook: drop the singleton so the next call re-creates the client. */
export function resetAgentBackendForTests(): void {
  configured = null;
  clientPromise = null;
}

/** The process-wide service-role client (created on first use). */
export function agentBackend(): Promise<SupabaseClient> {
  if (!clientPromise) {
    const cfg = configured ?? readEnvConfig();
    if (!cfg.url || !cfg.secretKey) {
      throw new AgentRpcError(
        'XX000',
        'agent backend not configured: SUPABASE_URL and SUPABASE_SECRET_KEY are required',
      );
    }
    clientPromise = Promise.resolve(
      createClient(
        cfg.url,
        cfg.secretKey,
        cfg.fetchImpl ? { global: { fetch: cfg.fetchImpl } } : undefined,
      ),
    );
  }
  return clientPromise;
}

/** Calls one agent RPC and unwraps `data`; PostgREST errors become AgentRpcError. */
export async function rpcAgent<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const client = await agentBackend();
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const code = error.code ?? '';
    // PostgREST carries the raised SQLSTATE in error.code for plpgsql raises.
    const sqlstate = /^[0-9A-Z]{5}$/.test(code) ? code : 'XX000';
    throw new AgentRpcError(
      sqlstate,
      code && sqlstate === 'XX000' ? `${error.message} [${code}]` : error.message,
    );
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Run-event stream (WORM; the fork's RPCs never write it — the HTTP layer
// persists every orchestrator event itself).
// ---------------------------------------------------------------------------

/** One agent_run_events row (SSE frame source). */
export interface RunEventRow {
  readonly id: number;
  readonly run_id: string;
  readonly event_type: string;
  readonly data: unknown;
  readonly created_at: string;
}

/** Persists one orchestrator event (run.started / tool.* / run.completed ...). */
export async function persistRunEvent(
  tenantId: string,
  runId: string,
  actorId: string,
  event: { type: string; data: Record<string, unknown> },
): Promise<number> {
  return rpcAgent<number>('agent_api_append_event', {
    p_tenant_id: tenantId,
    p_actor_id: actorId,
    p_run_id: runId,
    p_event_type: event.type,
    p_payload: event.data,
  });
}

/**
 * Fetches run events for the resumable SSE channel / replay.
 * `afterId` is exclusive (strict `>` — the last acknowledged event is never
 * resent). Numeric ids arrive as strings from PostgREST; rendered here.
 */
export async function fetchRunEvents(
  tenantId: string,
  actorId: string,
  runId: string | null,
  afterId: number,
  limit = 200,
): Promise<RunEventRow[]> {
  const rows = await rpcAgent<Array<Record<string, unknown>>>('agent_api_events', {
    p_tenant_id: tenantId,
    p_actor_id: actorId,
    p_run_id: runId,
    p_after_id: afterId,
    p_limit: limit,
  });
  return (rows ?? []).map((row) => ({
    id: parseInt(String(row.id), 10),
    run_id: String(row.run_id),
    event_type: String(row.event_type),
    data: row.payload ?? row.data ?? null,
    created_at: String(row.created_at),
  }));
}

// ---------------------------------------------------------------------------
// Kill switch / inbox / proposal reads
// ---------------------------------------------------------------------------

export interface KillSwitchRow {
  readonly id: string;
  readonly tenant_id: string | null;
  readonly scope: 'global' | 'tenant' | 'tool';
  readonly tool_name: string;
  readonly mode: 'active' | 'read_only' | 'disabled';
  readonly reason: string | null;
  readonly updated_by: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface KillSwitchState {
  readonly effective_mode: 'active' | 'read_only' | 'disabled';
  readonly switches: readonly KillSwitchRow[];
}

/** Effective kill-switch state for the tenant console + pre-model check. */
export async function fetchKillSwitch(tenantId: string, actorId: string): Promise<KillSwitchState> {
  const res = await rpcAgent<{ effective_mode: string; switches: Array<Record<string, unknown>> }>(
    'agent_api_kill_switch_list',
    { p_tenant_id: tenantId, p_actor_id: actorId },
  );
  return {
    effective_mode: (res?.effective_mode as KillSwitchState['effective_mode']) ?? 'active',
    switches: (res?.switches ?? []) as unknown as KillSwitchRow[],
  };
}

/** Inbox rows (agent_api_inbox projection — already UI-shaped by the SQL). */
export async function fetchInbox(
  tenantId: string,
  actorId: string,
  status: string,
  runId: string | null,
  limit: number,
): Promise<Array<Record<string, unknown>>> {
  const rows = await rpcAgent<Array<Record<string, unknown>>>('agent_api_inbox', {
    p_tenant_id: tenantId,
    p_actor_id: actorId,
    p_status: status,
    p_run_id: runId,
    p_limit: limit,
  });
  return rows ?? [];
}

/** One proposal row (binding pre-flight) or null. */
export async function fetchProposal(
  tenantId: string,
  actorId: string,
  proposalId: string,
): Promise<Record<string, unknown> | null> {
  const row = await rpcAgent<Record<string, unknown> | null>('agent_api_proposal', {
    p_tenant_id: tenantId,
    p_actor_id: actorId,
    p_proposal_id: proposalId,
  });
  return row ?? null;
}
