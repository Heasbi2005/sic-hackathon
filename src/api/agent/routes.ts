/**
 * src/api/agent/routes.ts — mounts the whole agent API surface.
 *
 * Rewritten from the origin's Express router to a single web-standard
 * dispatcher that the fork's `handleApi` (server/supabase/api.ts) calls for
 * every `/api/agent/*` request — so `server/dev.ts` (single-port tsx) and
 * `server/vercel-handler.ts` (esbuild bundle → Vercel function) both pick the
 * agent surface up with NO extra plumbing.
 *
 *   POST   /api/agent/runs                  start an orchestrated run (SSE
 *                                           events stream from /runs/:id/events)
 *   GET    /api/agent/runs/:runId           non-streaming event replay
 *   GET    /api/agent/runs/:runId/events    resumable SSE (Last-Event-ID)
 *   GET    /api/agent/approvals             HITL inbox
 *   POST   /api/agent/approvals/:id/approve
 *   POST   /api/agent/approvals/:id/reject
 *   POST   /api/agent/proposals/:id/execute
 *   POST   /api/agent/proposals/:id/reverse
 *   GET    /api/agent/kill-switch
 *   POST   /api/agent/kill-switch             (admin)
 *   POST   /api/agent/kill-switch/:id/deactivate (admin)
 *
 * The origin's POST /api/agent/sync is retired (410): the fork's Supabase is
 * the ERP itself — there is no document-store mirror to re-sync.
 *
 * EVERY route requires a resolved session; identity is derived server-side
 * only — no identity headers are ever read (plan §2.3).
 */

import type { AgentSession } from './context.ts';
import { handleRunCreate, handleRunReplay } from './runs.ts';
import { handleRunEvents } from './sse.ts';
import {
  handleApprove,
  handleInboxGet,
  handleKillSwitchDeactivate,
  handleKillSwitchGet,
  handleKillSwitchPost,
  handleReject,
  handleReverse,
  handleExecute,
} from './approvals.ts';
import { handleReconcile } from './reconcile.ts';
import { agentJson, respondNotFound, respondUnauthenticated } from './errors.ts';

const AGENT_PREFIX = '/api/agent';

function methodNotAllowed(allowed: string): Response {
  return agentJson(405, {
    success: false,
    error: {
      code: 'method_not_allowed',
      sqlstate: 'XX000',
      message: `allowed methods: ${allowed}`,
      retryable: false,
    },
  });
}

/**
 * Routes one `/api/agent/*` request. Returns null when the path does not
 * belong to the agent surface (the caller continues its own routing).
 */
export async function handleAgentRoute(
  req: Request,
  url: URL,
  path: string,
  session: AgentSession | null,
): Promise<Response | null> {
  if (path !== AGENT_PREFIX && !path.startsWith(`${AGENT_PREFIX}/`)) return null;

  if (!session || !session.userId || !session.tenantId) return respondUnauthenticated();

  const method = req.method.toUpperCase();
  const sub = path.slice(AGENT_PREFIX.length) || '/';
  const segments = sub.split('/').filter((s) => s.length > 0);

  try {
    // ------------------------------------------------------------- /runs
    if (segments[0] === 'runs') {
      if (segments.length === 1) {
        if (method !== 'POST') return methodNotAllowed('POST');
        return await handleRunCreate(req, session);
      }
      if (segments.length === 2 && method === 'GET') {
        return await handleRunReplay(segments[1], session, url);
      }
      if (segments.length === 3 && segments[2] === 'events' && method === 'GET') {
        return await handleRunEvents(req, segments[1], session, url);
      }
    }

    // -------------------------------------------------------- /approvals
    if (segments[0] === 'approvals') {
      if (segments.length === 1 && method === 'GET') {
        return await handleInboxGet(session, url);
      }
      if (segments.length === 3 && method === 'POST' && segments[2] === 'approve') {
        return await handleApprove(req, session, segments[1]);
      }
      if (segments.length === 3 && method === 'POST' && segments[2] === 'reject') {
        return await handleReject(req, session, segments[1]);
      }
    }

    // -------------------------------------------------------- /proposals
    if (segments[0] === 'proposals' && segments.length === 3 && method === 'POST') {
      if (segments[2] === 'execute') return await handleExecute(req, session, segments[1]);
      if (segments[2] === 'reverse') return await handleReverse(req, session, segments[1]);
    }

    // ------------------------------------------------------ /kill-switch
    if (segments[0] === 'kill-switch') {
      if (segments.length === 1 && method === 'GET') {
        return await handleKillSwitchGet(session);
      }
      if (segments.length === 1 && method === 'POST') {
        return await handleKillSwitchPost(req, session);
      }
      if (segments.length === 3 && segments[2] === 'deactivate' && method === 'POST') {
        return await handleKillSwitchDeactivate(session, segments[1]);
      }
    }

    // ------------------------------------------------------------ /sync
    if (segments[0] === 'sync' && method === 'POST') {
      return agentJson(410, {
        success: false,
        error: {
          code: 'sync_retired',
          sqlstate: 'XX000',
          message: 'مزامنة المستودع غير مطلوبة: Supabase هو نظام ERP نفسه في هذا النشر.',
          retryable: false,
        },
      });
    }

    // -------------------------------------------------------- /reconcile
    if (segments[0] === 'reconcile' && segments.length === 1 && method === 'POST') {
      return await handleReconcile(req, session);
    }

    return respondNotFound(`unknown agent route: ${method} ${path}`);
  } catch (e) {
    // Defensive: handlers map their own errors; anything escaping here is a
    // genuine server fault (never leak internals to the client).
    console.error('[agent] route failure:', e);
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
}
