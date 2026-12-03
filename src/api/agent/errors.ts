/**
 * src/api/agent/errors.ts — agent error → web Response mapping.
 *
 * Rewritten from the origin's Express helpers to the fork's web-standard
 * `(Request) => Response` handler shape (server/supabase/api.ts). The
 * SQLSTATE → HTTP table lives in src/agent/core/errors.ts and is unchanged
 * (45005→423, 45013→410, 22023→400, 45010→401, 45012→404,
 * 45003/45011/45014/42501→403, 45001/45002/45004/45006/45007/40001→409,
 * 45009→429, everything else→500).
 */

import { AgentRpcError, agentErrorBody, httpStatusForSqlState } from '../../agent/core/errors.ts';

/** True when the error is a typed agent SQL error. */
function asAgentError(err: unknown): AgentRpcError | null {
  return err instanceof AgentRpcError ? err : null;
}

/** JSON Response helper (the agent surface speaks {success, ...} everywhere). */
export function agentJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * Maps any thrown error to its Response. Arabic-first message (the UI is
 * RTL); the machine-readable code travels in `error.code` / `error.sqlstate`.
 */
export function respondAgentError(err: unknown): Response {
  const agentErr = asAgentError(err);
  if (agentErr) {
    return agentJson(httpStatusForSqlState(agentErr.sqlstate), {
      success: false,
      error: agentErr.body,
    });
  }
  console.error('[agent] unhandled error:', err);
  return agentJson(500, {
    success: false,
    error: {
      code: 'internal_error',
      sqlstate: 'XX000',
      message: 'تعذّر إتمام العملية. أعد المحاولة أو تواصل مع مسؤول النظام.',
      retryable: false,
    },
  });
}

/** 400 helper for malformed request bodies / params. */
export function respondBadRequest(detail: string): Response {
  return agentJson(400, {
    success: false,
    error: {
      code: 'invalid_param',
      sqlstate: '22023',
      message: `invalid param: ${detail}`,
      retryable: false,
    },
  });
}

/** 401 helper for missing/invalid sessions. */
export function respondUnauthenticated(): Response {
  return agentJson(401, {
    success: false,
    error: {
      code: 'unauthenticated',
      sqlstate: '45010',
      message: 'يلزم تسجيل الدخول',
      retryable: false,
    },
  });
}

/** 403 helper for role gates that failed client-side pre-flight. */
export function respondRoleDenied(role: string, action: string): Response {
  return agentJson(403, {
    success: false,
    error: {
      code: 'role_denied',
      sqlstate: '45014',
      message: `مسموح فقط للمدراء: ${action} (دورك ${role})`,
      retryable: false,
    },
  });
}

/** 404 helper for unknown proposals/runs. */
export function respondNotFound(detail: string): Response {
  return agentJson(404, {
    success: false,
    error: { code: 'not_found', sqlstate: '45012', message: detail, retryable: false },
  });
}

/** 503 helper when Supabase credentials are absent on the host. */
export function respondBackendMissing(): Response {
  return agentJson(503, {
    success: false,
    error: {
      code: 'backend_not_configured',
      sqlstate: 'XX000',
      message: 'خدمة الوكيل غير مهيأة: أضف SUPABASE_URL و SUPABASE_SECRET_KEY إلى متغيرات البيئة.',
      retryable: false,
    },
  });
}

export { agentErrorBody };
