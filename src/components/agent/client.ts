/**
 * src/components/agent/client.ts — thin HTTP client for the agent API.
 *
 * BLUEPRINT RULES (§12): the client holds NO agent logic and NO secrets.
 * It never computes totals, tiers, or eligibility — the server returns all
 * of that. It only:
 *   - sends the user's message (+ optional history) to POST /api/agent/runs,
 *   - opens the resumable SSE channel (EventSource → cookie auth, automatic
 *     Last-Event-ID replay on reconnect),
 *   - forwards confirmation bindings (nonce + payload_hash — confirmation
 *     tokens minted by the server, not credentials) with approvals,
 *   - renders whatever the server returns.
 *
 * Same-origin deployment: the session cookie authenticates every call.
 */

import type { ActiveTask, SuggestedReply } from '../../agent/orchestration/taskState';

export type { ActiveTask, SuggestedReply };

export interface AgentErrorBody {
  readonly code: string;
  readonly sqlstate: string;
  readonly message: string;
  readonly retryable?: boolean;
}

export class AgentApiError extends Error {
  readonly status: number;
  readonly body: AgentErrorBody;
  constructor(status: number, body: AgentErrorBody) {
    super(body?.message ?? `agent api error ${status}`);
    this.name = 'AgentApiError';
    this.status = status;
    this.body = body;
  }
}

/** A proposal row as returned by the approvals inbox / run response. */
export interface ProposalItem {
  readonly id?: string;
  readonly proposal_id?: string;
  readonly run_id?: string | null;
  readonly tool: string;
  readonly params?: Record<string, unknown>;
  readonly payload_hash?: string;
  readonly nonce?: string;
  readonly risk_tier?: number;
  readonly status?: string;
  readonly requester_id?: string | null;
  readonly requester_role?: string | null;
  readonly preview?: Record<string, unknown> | null;
  readonly expires_at?: string | null;
  readonly created_at?: string | null;
  readonly executed_at?: string | null;
  readonly failure_reason?: string | null;
  readonly result?: Record<string, unknown> | null;
  readonly reverses_proposal_id?: string | null;
  readonly approval_decision?: string | null;
  readonly change_ticket?: string | null;
  readonly decided_at?: string | null;
}

/** A read envelope as returned inside a run response. */
export interface ReadEnvelopeItem {
  readonly tool: string;
  readonly result: unknown;
}

/** An execute envelope as returned inside a run response. */
export interface ExecuteEnvelopeItem {
  readonly proposal_id: string;
  readonly tool: string;
  readonly status: string;
  readonly risk_tier: number;
  readonly executed_at?: string;
  readonly audit_seq?: number;
  readonly result?: Record<string, unknown>;
  readonly undo_token?: string | null;
  readonly error?: { code: string; message: string };
}

export interface RunResponse {
  readonly success: true;
  readonly run_id: string;
  readonly text: string;
  readonly reads: readonly ReadEnvelopeItem[];
  readonly proposals: readonly ProposalItem[];
  readonly executed: readonly ExecuteEnvelopeItem[];
  readonly execution_errors: ReadonlyArray<{ proposal_id: string; code: string; message: string }>;
  readonly events: ReadonlyArray<{ seq: number; type: string; data: Record<string, unknown> }>;
  readonly error: AgentErrorBody | null;
  readonly active_task?: ActiveTask | null;
  readonly suggested_replies?: readonly SuggestedReply[];
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function parseError(res: Response): Promise<AgentApiError> {
  let body: { error?: AgentErrorBody } | null = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  return new AgentApiError(res.status, body?.error ?? {
    code: 'internal_error',
    sqlstate: 'XX000',
    message: 'تعذّر التواصل مع الخادم.',
  });
}

/** POST /api/agent/runs — one orchestrated turn. */
export async function postRun(
  message: string,
  history: ReadonlyArray<{ role: 'user' | 'assistant'; text: string; toolSummary?: string }> = [],
  signal?: AbortSignal,
  activeTask?: ActiveTask | null,
): Promise<RunResponse> {
  const res = await fetch('/api/agent/runs', {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify({
      message,
      history,
      ...(activeTask ? { active_task: activeTask } : {}),
    }),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as RunResponse;
}

/** GET /api/agent/runs/:runId — non-streaming event replay. */
export async function getRunEvents(
  runId: string,
  lastEventId = 0,
): Promise<Array<{ id: number; event_type: string; data: unknown; created_at: string }>> {
  const res = await fetch(`/api/agent/runs/${encodeURIComponent(runId)}?last_event_id=${lastEventId}`, {
    headers: JSON_HEADERS,
    credentials: 'same-origin',
  });
  if (!res.ok) throw await parseError(res);
  const body = (await res.json()) as { events?: Array<{ id: number; event_type: string; data: unknown; created_at: string }> };
  return body.events ?? [];
}

/**
 * Opens the resumable SSE channel for a run. EventSource sends the session
 * cookie automatically and replays `Last-Event-ID` natively on reconnect —
 * the refresh-resilience contract of blueprint §11.5.
 */
export function openRunEventStream(runId: string): EventSource {
  return new EventSource(`/api/agent/runs/${encodeURIComponent(runId)}/events`, {
    withCredentials: true,
  });
}

export interface ApprovalsResponse {
  readonly success: true;
  readonly items: readonly ProposalItem[];
  readonly viewer: { appUserId: string; role: string; canApprove: boolean };
}

/** GET /api/agent/approvals — the HITL inbox. */
export async function fetchApprovals(status = 'all'): Promise<ApprovalsResponse> {
  const res = await fetch(`/api/agent/approvals?status=${encodeURIComponent(status)}&limit=100`, {
    headers: JSON_HEADERS,
    credentials: 'same-origin',
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as ApprovalsResponse;
}

export interface DecisionPayload {
  readonly nonce: string;
  readonly payload_hash: string;
  readonly change_ticket?: string;
  readonly comment?: string;
}

export interface DecisionResponse {
  readonly success: true;
  readonly approval: { proposal_id: string; status: string; approval_id: string; expires_at: string };
  readonly execution?: ExecuteEnvelopeItem;
}

/** POST /api/agent/approvals/:id/approve — sends nonce + payload_hash. */
export async function approveProposal(id: string, payload: DecisionPayload): Promise<DecisionResponse> {
  const res = await fetch(`/api/agent/approvals/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as DecisionResponse;
}

/** POST /api/agent/approvals/:id/reject — sends nonce + payload_hash. */
export async function rejectProposal(id: string, payload: DecisionPayload): Promise<DecisionResponse> {
  const res = await fetch(`/api/agent/approvals/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as DecisionResponse;
}

/** POST /api/agent/proposals/:id/execute — re-drive an approved proposal. */
export async function executeProposal(
  id: string,
  payload: { nonce: string; payload_hash: string; idempotency_key?: string },
): Promise<{ success: true; execution: ExecuteEnvelopeItem }> {
  const res = await fetch(`/api/agent/proposals/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as { success: true; execution: ExecuteEnvelopeItem };
}

/** POST /api/agent/proposals/:id/reverse — Undo (tier ≤ 1). */
export async function reverseProposal(
  id: string,
  reason: string,
  undoToken?: string,
): Promise<{ success: true; status: string; result?: Record<string, unknown> }> {
  const res = await fetch(`/api/agent/proposals/${encodeURIComponent(id)}/reverse`, {
    method: 'POST',
    headers: JSON_HEADERS,
    credentials: 'same-origin',
    body: JSON.stringify({ reason, ...(undoToken ? { undo_token: undoToken } : {}) }),
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as { success: true; status: string; result?: Record<string, unknown> };
}

export interface KillSwitchState {
  readonly success: true;
  readonly effective_scope: 'none' | 'all' | 'writes' | 'tool';
  readonly switches: Array<{ id: string; scope: string; tool: string | null; reason: string; expires_at: string | null }>;
}

/** GET /api/agent/kill-switch — UI banner state. */
export async function fetchKillSwitch(): Promise<KillSwitchState> {
  const res = await fetch('/api/agent/kill-switch', {
    headers: JSON_HEADERS,
    credentials: 'same-origin',
  });
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as KillSwitchState;
}

/** Friendly message per SQLSTATE in the active UI locale (display only — never logic). */
export function errorText(err: unknown, locale: 'ar' | 'en' = 'ar'): string {
  if (locale === 'en') {
    const e = err instanceof AgentApiError ? err.body : null;
    if (!e) return err instanceof Error ? err.message : 'Unexpected error.';
    switch (e.sqlstate) {
      case '45005': return 'Agent writes are paused (kill switch) — contact your system admin.';
      case '45014': return 'You are not allowed to use or approve this tool.';
      case '45011': return 'Approval rules not met (Four-Eyes / change ticket).';
      case '45013': return 'The request expired — create a new one.';
      case '45004': return 'Confirmation binding mismatch — refresh the page and try again.';
      case '45002': return 'Request state conflict — it may have been executed already.';
      case '45001': return 'Idempotency key conflict.';
      case '45009': return 'Rate limit exceeded — try again later.';
      case '45012': return 'The requested record was not found.';
      case '45007': return 'The operation would make the balance negative — rejected.';
      case '45006': return 'The accounting period is closed.';
      case '22023': return 'Invalid data — check the required fields.';
      case '45010': return 'Session expired — sign in again.';
      default: return e.message || 'Unexpected error.';
    }
  }
  return arabicErrorText(err);
}

/** Friendly Arabic message per SQLSTATE (display only — never logic). */
export function arabicErrorText(err: unknown): string {
  const e = err instanceof AgentApiError ? err.body : null;
  if (!e) return err instanceof Error ? err.message : 'خطأ غير متوقع.';
  switch (e.sqlstate) {
    case '45005': return 'عمليات الوكيل موقوفة مؤقتاً (مفتاح الإيقاف) — راجع مسؤول النظام.';
    case '45014': return 'لا تملك صلاحية استخدام هذه الأداة أو الموافقة عليها.';
    case '45011': return 'تعذر استيفاء قواعد الموافقة (Four-Eyes / رقم أمر التغيير).';
    case '45013': return 'انتهت صلاحية الطلب — أنشئ طلباً جديداً.';
    case '45004': return 'ربط التأكيد غير مطابق — حدّث الصفحة وحاول مرة أخرى.';
    case '45002': return 'تعارض في حالة الطلب — ربما نُفّذ من قبل.';
    case '45001': return 'تعارض في مفتاح التكرار (idempotency).';
    case '45009': return 'تجاوزت الحد المسموح — حاول لاحقاً.';
    case '45012': return 'العنصر المطلوب غير موجود.';
    case '45007': return 'العملية ستجعل الرصيد سالباً — مرفوضة.';
    case '45006': return 'الفترة المحاسبية مغلقة.';
    case '22023': return 'بيانات غير صالحة — راجع الحقول المطلوبة.';
    case '45010': return 'انتهت الجلسة — سجل الدخول من جديد.';
    default: return e.message || 'خطأ غير متوقع.';
  }
}