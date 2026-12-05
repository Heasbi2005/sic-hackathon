/**
 * src/api/agent/approvals.ts — HITL decision endpoints + proposal lifecycle
 * + kill-switch console. Rewritten from Express to the fork's web-standard
 * handler shape; every check here is a PRE-FLIGHT for a friendly message —
 * the SQL layer (0002/0004) re-verifies all of it inside the proposal
 * transaction (blueprint §5).
 *
 *   GET    /api/agent/approvals                 inbox (status-filtered)
 *   POST   /api/agent/approvals/:id/approve     nonce binding verified,
 *                                               Four-Eyes + change_ticket
 *                                               enforced by agent_api_approve,
 *                                               then the approved proposal is
 *                                               executed in-request.
 *   POST   /api/agent/approvals/:id/reject      same binding verification.
 *   POST   /api/agent/proposals/:id/execute     re-drive an approved proposal
 *                                               (idempotency-key safe).
 *   POST   /api/agent/proposals/:id/reverse     Undo (role-gated in SQL; the
 *                                               fork executes reversals
 *                                               immediately — no undo token).
 *   GET    /api/agent/kill-switch               effective state (UI banner)
 *   POST   /api/agent/kill-switch               admin arms a kill switch
 *   POST   /api/agent/kill-switch/:id/deactivate admin releases one row
 *
 * The origin's POST /api/agent/sync is GONE: the fork's Supabase IS the ERP
 * (no document-store mirror to re-sync).
 */

import type { AgentContext } from '../../agent/core/types.ts';
import { mapForkImpact } from '../../agent/core/impact.ts';
import { canApprove, canWrite } from '../../agent/gate/rbac.ts';
import {
  agentBackendConfigured,
  fetchInbox,
  fetchKillSwitch,
  fetchProposal,
  rpcAgent,
  type KillSwitchRow,
} from './db.ts';
import { buildAgentContext, type AgentSession } from './context.ts';
import {
  agentJson,
  respondAgentError,
  respondBackendMissing,
  respondBadRequest,
  respondNotFound,
  respondRoleDenied,
} from './errors.ts';
import { UUID_RE } from './runs.ts';

/** Proposal nonces are uuids in the fork; origin 48-hex accepted for parity. */
const NONCE_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{48})$/i;
/** payload_hash = sha256 hex = 64 chars. */
const HEX64_RE = /^[0-9a-f]{64}$/;

const INBOX_STATUSES = new Set([
  'draft',
  'previewed',
  'pending_approval',
  'approved',
  'rejected',
  'expired',
  'executed',
  'failed',
  'reversed',
]);

/**
 * App-mode writes execute against synthetic mirror UUIDs but carry the real
 * app record ids under `app_*` keys. Rewrite the display-only preview so the
 * approval card never shows an internal id.
 */
function restoreAppIds(
  preview: Record<string, unknown>,
  params: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!params) return preview;
  const mapping = new Map<string, string>();
  if (typeof params.item_id === 'string' && typeof params.app_item_record_id === 'string') {
    mapping.set(params.item_id, params.app_item_record_id);
  }
  if (Array.isArray(params.updates)) {
    for (const raw of params.updates) {
      const row = (raw ?? {}) as Record<string, unknown>;
      if (typeof row.item_id === 'string' && typeof row.app_item_record_id === 'string') {
        mapping.set(row.item_id, row.app_item_record_id);
      }
      if (typeof row.item_record_id === 'string' && typeof row.app_item_record_id === 'string') {
        mapping.set(row.item_record_id, row.app_item_record_id);
      }
    }
  }
  const restore = (value: unknown): unknown =>
    typeof value === 'string' ? (mapping.get(value) ?? value) : value;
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
  if (typeof params.app_party_record_id === 'string') {
    preview.party_record_id = params.app_party_record_id;
  }
  return preview;
}

/** Maps a fork proposals⋈approvals row onto the origin UI row shape. */
function toUiRow(row: Record<string, unknown>): Record<string, unknown> {
  const snapshot = (row.preview_snapshot ?? null) as Record<string, unknown> | null;
  const payload = (row.payload ?? null) as Record<string, unknown> | null;
  return {
    id: row.id,
    run_id: row.run_id,
    tool: row.tool_name,
    params: row.payload,
    payload_hash: row.payload_hash,
    nonce: row.nonce,
    risk_tier: row.risk_tier,
    status: row.status,
    requester_id: row.actor_id,
    requester_role: snapshot?.actor_role ?? null,
    // Origin UI vocabulary (kind: stock|payment|prices) — pure mapping.
    preview: restoreAppIds(mapForkImpact(snapshot, payload), payload),
    expires_at: row.expires_at,
    created_at: row.created_at,
    executed_at: row.executed_at,
    failed_at: null,
    failure_reason: row.error_message,
    result: row.result_summary,
    reverses_proposal_id: row.reverses_proposal_id,
    approval_decision: row.approval_decision ?? null,
    approver_id: row.approver_id ?? null,
    change_ticket: row.change_ticket ?? null,
    approval_comment: row.note ?? null,
    decided_at: row.decided_at ?? null,
    // Fork extras (harmless for the origin UI):
    action_type: row.action_type,
    four_eyes_required: row.four_eyes_required ?? null,
  };
}

/** Maps a fork kill-switch row onto the origin UI shape. */
function toUiSwitch(row: KillSwitchRow): Record<string, unknown> {
  return {
    id: row.id,
    scope: row.scope === 'global' ? 'all' : row.scope === 'tenant' ? 'writes' : 'tool',
    tool: row.tool_name === '*' ? null : row.tool_name,
    reason: row.reason,
    created_by: row.updated_by,
    active: row.mode !== 'active',
    mode: row.mode,
    created_at: row.created_at,
    expires_at: null,
  };
}

/** Verifies the confirmation binding (nonce + payload_hash) from the client. */
function verifyBinding(
  proposal: Record<string, unknown>,
  body: { nonce?: unknown; payload_hash?: unknown },
): { ok: true } | { ok: false; response: Response } {
  const nonce = typeof body.nonce === 'string' ? body.nonce : '';
  const hash = typeof body.payload_hash === 'string' ? body.payload_hash : '';
  if (!NONCE_RE.test(nonce) || !HEX64_RE.test(hash)) {
    return {
      ok: false,
      response: respondBadRequest('nonce (uuid or 48 hex) and payload_hash (64 hex) are required'),
    };
  }
  if (nonce !== String(proposal.nonce) || hash !== String(proposal.payload_hash)) {
    return {
      ok: false,
      response: agentJson(403, {
        success: false,
        error: {
          code: 'confirmation_binding_mismatch',
          sqlstate: '45004',
          message: 'confirmation binding mismatch: nonce/payload_hash do not match the proposal',
          retryable: false,
        },
      }),
    };
  }
  return { ok: true };
}

/** Shared approve/reject implementation. */
async function decide(
  req: Request,
  session: AgentSession,
  proposalId: string,
  decision: 'approved' | 'rejected',
): Promise<Response> {
  if (!agentBackendConfigured()) return respondBackendMissing();
  if (!UUID_RE.test(proposalId)) return respondBadRequest('proposal id must be a uuid');

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const ctx: AgentContext = await buildAgentContext(session);
  const proposal = await fetchProposal(ctx.tenantId, ctx.userId, proposalId);
  if (!proposal) return respondNotFound(`proposal ${proposalId} not found`);

  const binding = verifyBinding(proposal, {
    nonce: body.nonce,
    payload_hash: body.payload_hash,
  });
  if (!binding.ok) return binding.response;

  const status = String(proposal.status);
  if (status !== 'pending_approval') {
    return agentJson(409, {
      success: false,
      error: {
        code: 'proposal_not_pending',
        sqlstate: '45002',
        message: `proposal is ${status}, not pending_approval`,
        retryable: true,
      },
    });
  }
  if (new Date(String(proposal.expires_at)).getTime() <= Date.now()) {
    return agentJson(410, {
      success: false,
      error: { code: 'proposal_expired', sqlstate: '45013', message: 'proposal expired', retryable: false },
    });
  }
  // Role pre-flight (SQL re-checks: viewers denied, Four-Eyes still applies).
  if (!canApprove(ctx.role)) return respondRoleDenied(ctx.role, 'approvals');

  const tier = proposal.risk_tier as number;
  const changeTicket = typeof body.change_ticket === 'string' ? body.change_ticket.trim() : '';
  const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 500) : undefined;
  if (decision === 'approved' && tier >= 3 && changeTicket.length === 0) {
    return respondBadRequest('change_ticket is required for tier 3 (bulk/price) approvals');
  }
  if (changeTicket.length > 120) {
    return respondBadRequest('change_ticket too long (max 120)');
  }

  const approval = await ctx.ports.recordApproval(
    proposalId,
    decision,
    String(proposal.nonce),
    decision === 'approved' && changeTicket ? changeTicket : undefined,
    comment,
  );

  // Approved tier ≥ 2 proposals execute immediately in-request (the approver
  // drives execution; idempotency key is deterministic per proposal).
  if (decision === 'approved') {
    try {
      const execution = await ctx.ports.execute(
        proposalId,
        `approval:${proposalId}`,
        String(proposal.payload_hash),
        String(proposal.nonce),
      );
      return agentJson(200, { success: true, approval, execution });
    } catch (e) {
      const err = e as { sqlstate?: string; message?: string; body?: unknown };
      return agentJson(409, {
        success: false,
        approval,
        error:
          err.body ??
          ({
            code: 'execution_failed',
            sqlstate: err.sqlstate ?? 'XX000',
            message: err.message ?? 'execution failed',
            retryable: true,
          } as const),
      });
    }
  }

  return agentJson(200, { success: true, approval });
}

/** GET /api/agent/approvals — HITL inbox. */
export async function handleInboxGet(session: AgentSession, url: URL): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    const ctx = await buildAgentContext(session);

    const statusFilter = url.searchParams.get('status') ?? 'all';
    if (statusFilter !== 'all' && !INBOX_STATUSES.has(statusFilter)) {
      return respondBadRequest(`status must be one of: ${[...INBOX_STATUSES].join(', ')} or 'all'`);
    }
    const limitRaw = Number(url.searchParams.get('limit') ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;

    const rows = await fetchInbox(ctx.tenantId, ctx.userId, statusFilter, null, limit);
    return agentJson(200, {
      success: true,
      items: rows.map(toUiRow),
      viewer: { appUserId: ctx.appUserId, role: ctx.role, canApprove: canApprove(ctx.role) },
    });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/approvals/:id/approve */
export async function handleApprove(req: Request, session: AgentSession, proposalId: string): Promise<Response> {
  try {
    return await decide(req, session, proposalId, 'approved');
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/approvals/:id/reject */
export async function handleReject(req: Request, session: AgentSession, proposalId: string): Promise<Response> {
  try {
    return await decide(req, session, proposalId, 'rejected');
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/proposals/:id/execute — re-drive an approved proposal. */
export async function handleExecute(req: Request, session: AgentSession, proposalId: string): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!UUID_RE.test(proposalId)) return respondBadRequest('proposal id must be a uuid');

    const ctx = await buildAgentContext(session);
    if (!canWrite(ctx.role)) return respondRoleDenied(ctx.role, 'execution');

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const proposal = await fetchProposal(ctx.tenantId, ctx.userId, proposalId);
    if (!proposal) return respondNotFound(`proposal ${proposalId} not found`);

    const binding = verifyBinding(proposal, { nonce: body.nonce, payload_hash: body.payload_hash });
    if (!binding.ok) return binding.response;
    if (String(proposal.status) !== 'approved') {
      return agentJson(409, {
        success: false,
        error: {
          code: 'proposal_not_executable',
          sqlstate: '45002',
          message: `proposal is ${String(proposal.status)}, not approved`,
          retryable: true,
        },
      });
    }

    let key = typeof body.idempotency_key === 'string' ? body.idempotency_key.trim() : '';
    if (key.length === 0) key = `manual:${crypto.randomUUID()}`;
    else if (key.length < 8 || key.length > 120 || !/^[A-Za-z0-9:_.-]+$/.test(key)) {
      return respondBadRequest('idempotency_key must be 8..120 chars of [A-Za-z0-9:_.-]');
    }

    const execution = await ctx.ports.execute(
      proposalId,
      key,
      String(proposal.payload_hash),
      String(proposal.nonce),
    );
    return agentJson(200, { success: true, execution });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/proposals/:id/reverse — Undo (SQL role-gated). */
export async function handleReverse(req: Request, session: AgentSession, proposalId: string): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!UUID_RE.test(proposalId)) return respondBadRequest('proposal id must be a uuid');

    const ctx = await buildAgentContext(session);
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 1 || reason.length > 500) {
      return respondBadRequest('reason is required (1..500 chars)');
    }

    // The fork's reversals are role-gated in SQL and execute immediately;
    // undo tokens do not exist in the fork schema (field accepted, ignored).
    const reversed = await ctx.ports.reverse(proposalId, reason, undefined, `reverse:${proposalId}`);
    return agentJson(200, { success: true, ...reversed });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** GET /api/agent/kill-switch — effective state (UI banner). */
export async function handleKillSwitchGet(session: AgentSession): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    const ctx = await buildAgentContext(session);
    const state = await fetchKillSwitch(ctx.tenantId, ctx.userId);

    const active = state.switches.filter((s) => s.mode !== 'active');
    const effective =
      state.effective_mode === 'active'
        ? 'none'
        : active.some((s) => s.scope === 'global')
          ? 'all'
          : active.some((s) => s.scope === 'tenant')
            ? 'writes'
            : 'tool';
    return agentJson(200, {
      success: true,
      effective_scope: effective,
      effective_mode: state.effective_mode,
      switches: state.switches.map(toUiSwitch),
    });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/kill-switch — admin arms (origin body → fork mode shape). */
export async function handleKillSwitchPost(req: Request, session: AgentSession): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!session.isAdmin) return respondRoleDenied(session.role, 'kill-switch');
    const ctx = await buildAgentContext(session);

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const scope = String(body.scope ?? '');
    if (!['all', 'writes', 'tool'].includes(scope)) {
      return respondBadRequest("scope must be 'all' | 'writes' | 'tool'");
    }
    const tool = typeof body.tool === 'string' ? body.tool.trim() : '';
    if (scope === 'tool' && !tool) return respondBadRequest('tool is required for scope=tool');
    if (scope !== 'tool' && tool) return respondBadRequest('tool is only allowed for scope=tool');
    const reason =
      typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 500) : 'armed via API';

    // Origin body → fork vocabulary: all→global, writes→tenant, tool→tool;
    // arming always means mode 'disabled' (read_only stays a SQL-side option).
    const forkScope = scope === 'all' ? 'global' : scope === 'writes' ? 'tenant' : 'tool';
    const res = await rpcAgent<Record<string, unknown>>('agent_api_kill_switch_set', {
      p_tenant_id: ctx.tenantId,
      p_actor_id: ctx.userId,
      p_scope: forkScope,
      p_tool_name: scope === 'tool' ? tool : null,
      p_mode: 'disabled',
      p_reason: reason,
    });
    if (res.ok === false) {
      return agentJson(400, { success: false, error: { code: String(res.code), message: String(res.reason ?? '') } });
    }
    const killSwitch = toUiSwitch(res.switch as KillSwitchRow);
    return agentJson(201, {
      success: true,
      kill_switch: killSwitch,
      note: 'auto-expiry (minutes) is not supported by the fork kill-switch schema; release manually',
    });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** POST /api/agent/kill-switch/:id/deactivate — admin releases one row. */
export async function handleKillSwitchDeactivate(session: AgentSession, id: string): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!session.isAdmin) return respondRoleDenied(session.role, 'kill-switch');
    if (!UUID_RE.test(id)) return respondBadRequest('kill switch id must be a uuid');

    const ctx = await buildAgentContext(session);
    const state = await fetchKillSwitch(ctx.tenantId, ctx.userId);
    const row = state.switches.find((s) => s.id === id);
    if (!row) return respondNotFound(`kill switch ${id} not found`);

    await rpcAgent('agent_api_kill_switch_set', {
      p_tenant_id: ctx.tenantId,
      p_actor_id: ctx.userId,
      p_scope: row.scope,
      p_tool_name: row.tool_name === '*' ? null : row.tool_name,
      p_mode: 'active',
      p_reason: 'released via API',
    });
    return agentJson(200, {
      success: true,
      kill_switch: { id: row.id, scope: row.scope, active: false, mode: 'active' },
    });
  } catch (e) {
    return respondAgentError(e);
  }
}
