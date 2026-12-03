/**
 * src/agent/core/errors.ts — the typed SQLSTATE ⇄ HTTP error contract.
 *
 * Every business rule in 0002_agent_rpc.sql raises a custom SQLSTATE; the HTTP
 * layer maps them to status codes exactly as documented in
 * docs/agent-integration-plan.md §5 (blueprint R7). Unknown SQLSTATEs become
 * 500. The agent core never fabricates these codes itself — it parses them
 * from `returned_sqlstate` (or the stored failure envelope) so client and
 * server can never drift.
 */

/** Custom SQLSTATE codes raised by the agent RPCs (0002/0003). */
export const AgentSqlState = {
  /** 45001 idempotency key reused with a different request_hash → 409 */
  IDEMPOTENCY_CONFLICT: '45001',
  /** 45002 optimistic-concurrency / state drift → 409 */
  STATE_CHANGED: '45002',
  /** 45003 execution attempted before HITL approval → 403 */
  APPROVAL_REQUIRED: '45003',
  /** 45004 binding violation (nonce/payload/undo token) → 409 */
  BINDING_MISMATCH: '45004',
  /** 45005 kill switch active → 423 */
  KILL_SWITCH_ACTIVE: '45005',
  /** 45006 accounting period closed → 409 */
  PERIOD_CLOSED: '45006',
  /** 45007 insufficient stock → 409 */
  INSUFFICIENT_STOCK: '45007',
  /** 45008 WORM/audit-chain violation → 500 */
  WORM_VIOLATION: '45008',
  /** 45009 rate/volume cap exceeded → 429 */
  CAP_EXCEEDED: '45009',
  /** 45010 missing/invalid identity context → 401 */
  UNAUTHENTICATED: '45010',
  /** 45011 Four-Eyes / change_ticket / tier violation → 403 */
  TIER_VIOLATION: '45011',
  /** 45012 proposal not found in this tenant → 404 */
  NOT_FOUND: '45012',
  /** 45013 approval window elapsed → 410 */
  EXPIRED: '45013',
  /** 45014 tool denied (role/unknown tool) → 403 */
  TOOL_DENIED: '45014',
  /** 22023 invalid parameter → 400 */
  INVALID_PARAM: '22023',
} as const;

export type AgentSqlStateValue = (typeof AgentSqlState)[keyof typeof AgentSqlState];

/** HTTP status mapping (plan §5). Anything unmapped is 500. */
const SQLSTATE_TO_HTTP: Readonly<Record<string, number>> = {
  '45001': 409,
  '45002': 409,
  '45003': 403,
  '45004': 409,
  '45005': 423,
  '45006': 409,
  '45007': 409,
  '45008': 500,
  '45009': 429,
  '45010': 401,
  '45011': 403,
  '45012': 404,
  '45013': 410,
  '45014': 403,
  '22023': 400,
  '42501': 403, // insufficient privilege (RLS / grant)
  '40001': 409, // serialization failure — retry
};

/** Machine-readable error code (stable for clients; never localised). */
const SQLSTATE_TO_CODE: Readonly<Record<string, string>> = {
  '45001': 'idempotency_conflict',
  '45002': 'state_changed',
  '45003': 'approval_required',
  '45004': 'binding_mismatch',
  '45005': 'kill_switch_active',
  '45006': 'period_closed',
  '45007': 'insufficient_stock',
  '45008': 'worm_violation',
  '45009': 'cap_exceeded',
  '45010': 'unauthenticated',
  '45011': 'tier_violation',
  '45012': 'proposal_not_found',
  '45013': 'expired',
  '45014': 'tool_denied',
  '22023': 'invalid_param',
  '42501': 'privilege_denied',
  '40001': 'serialization_failure',
};

/** The structured error surfaced to HTTP clients (and logged server-side). */
export interface AgentErrorBody {
  readonly code: string;
  readonly sqlstate: string;
  readonly message: string;
  /** True when the client may retry the identical request (idempotency-safe). */
  readonly retryable: boolean;
}

/** Maps a raw SQLSTATE to its HTTP status (unknown → 500). */
export function httpStatusForSqlState(sqlstate: string): number {
  return SQLSTATE_TO_HTTP[sqlstate] ?? 500;
}

/** Maps a raw SQLSTATE to its stable machine code (unknown → `internal_error`). */
export function codeForSqlState(sqlstate: string): string {
  return SQLSTATE_TO_CODE[sqlstate] ?? 'internal_error';
}

/** Builds the structured error body from a SQLSTATE + message. */
export function agentErrorBody(sqlstate: string, message: string): AgentErrorBody {
  const retryable = sqlstate === '45001' || sqlstate === '45002' || sqlstate === '40001';
  return {
    code: codeForSqlState(sqlstate),
    sqlstate,
    message,
    retryable,
  };
}

/**
 * Error thrown by the agent core when an RPC raises a business SQLSTATE.
 * Carries the parsed body so the HTTP layer can serialise it 1:1.
 */
export class AgentRpcError extends Error {
  readonly sqlstate: string;
  readonly body: AgentErrorBody;

  constructor(sqlstate: string, message: string) {
    super(message);
    this.name = 'AgentRpcError';
    this.sqlstate = sqlstate;
    this.body = agentErrorBody(sqlstate, message);
  }
}

/** Parses a pg error-like object into a typed AgentRpcError when possible. */
export function toAgentRpcError(err: unknown): AgentRpcError {
  const e = err as { code?: string; message?: string; sqlstate?: string };
  const sqlstate = e?.sqlstate ?? e?.code ?? 'XX000';
  const message = e?.message ?? 'unknown database error';
  if (SQLSTATE_TO_CODE[sqlstate] !== undefined) {
    return new AgentRpcError(sqlstate, message);
  }
  return new AgentRpcError(sqlstate, message);
}