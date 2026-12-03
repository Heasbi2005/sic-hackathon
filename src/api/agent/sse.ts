/**
 * src/api/agent/sse.ts — GET /api/agent/runs/:runId/events (resumable SSE).
 *
 * Rewritten from Express `res.write` polling to a web `ReadableStream`
 * Response (the fork's handleApi is `(Request) => Response`; Vercel's node
 * runtime streams it). Blueprint §11.5 contract preserved:
 *  - events live in `agent_run_events` (WORM, monotonic bigint id per tenant),
 *  - clients resume with `Last-Event-ID` (header) or `?last_event_id=`,
 *  - replay is STRICTLY `id > lastEventId` (the last acknowledged event is
 *    never resent),
 *  - the server dedupes by id within the stream,
 *  - heartbeats (`: ping`) keep proxies from closing idle streams; idle
 *    streams with no events end cleanly (`event: stream.end`), and the stream
 *    ends before the platform's function limit (maxDuration 30s) so the
 *    browser EventSource reconnects natively with Last-Event-ID.
 *
 * Teardown: `req.signal` abort (client disconnect / proxy cut) cancels the
 * ReadableStream → the poll interval is cleared (no timer leaks).
 *
 * Note: the subscriber cap is per serverless isolate (each warm instance
 * counts its own streams) — the origin's process-global map cannot exist on
 * Vercel; the cap remains as a per-isolate safety valve.
 */

import { agentBackendConfigured, fetchRunEvents } from './db.ts';
import { buildAgentContext, type AgentSession } from './context.ts';
import { agentJson, respondAgentError, respondBadRequest, respondBackendMissing } from './errors.ts';
import { UUID_RE } from './runs.ts';

const POLL_MS = 400;
const HEARTBEAT_MS = 15_000;
/** End before Vercel's 30s maxDuration cuts the function; client reconnects. */
const MAX_LIFETIME_MS = 25_000;
const IDLE_END_MS = 60_000;
const MAX_SUBSCRIBERS_PER_RUN = 16;

/** Live subscriber count per run, per isolate (teardown on cancel drains it). */
const subscribers = new Map<string, number>();

/** Test hook: current subscriber counts (must drain to zero after tests). */
export function sseSubscriberCounts(): Record<string, number> {
  return Object.fromEntries(subscribers);
}

/** Writes one SSE frame. */
function writeFrame(id: number, type: string, data: unknown): string {
  return `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data ?? null)}\n\n`;
}

/** GET /api/agent/runs/:runId/events — resumable SSE stream. */
export async function handleRunEvents(
  req: Request,
  runId: string,
  session: AgentSession,
  url: URL,
): Promise<Response> {
  let started = false;
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!UUID_RE.test(runId)) return respondBadRequest('run_id must be a uuid');

    const headerVal = req.headers.get('last-event-id');
    const rawLast =
      (typeof headerVal === 'string' && headerVal) ||
      url.searchParams.get('last_event_id') ||
      '0';
    const parsedLast = Number.parseInt(rawLast, 10);
    let lastId = Number.isFinite(parsedLast) && parsedLast > 0 ? parsedLast : 0;

    // Per-isolate subscriber cap.
    const current = subscribers.get(runId) ?? 0;
    if (current >= MAX_SUBSCRIBERS_PER_RUN) {
      return agentJson(429, {
        success: false,
        error: { code: '45009', sqlstate: '45009', message: 'too many SSE subscribers for this run', retryable: true },
      });
    }
    subscribers.set(runId, current + 1);
    started = true;

    const ctx = await buildAgentContext(session);

    // Verify the run belongs to this tenant before streaming: an unknown
    // run_id would stream forever, so idle streams with no rows end early.
    const existing = await fetchRunEvents(ctx.tenantId, ctx.userId, runId, 0, 1);
    let sawAnyEvent = existing.length > 0;

    /** Set inside start(); cancel()/abort route through it. */
    let cleanup: (() => void) | null = null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        let closed = false;
        let inFlight = false;
        let lastHeartbeat = Date.now();
        const startedAt = Date.now();

        const teardown = (): void => {
          if (closed) return;
          closed = true;
          clearInterval(pollTimer);
          const count = (subscribers.get(runId) ?? 1) - 1;
          if (count <= 0) subscribers.delete(runId);
          else subscribers.set(runId, count);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };

        const push = (text: string): void => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            teardown();
          }
        };

        // Initial greeting frame so clients observe an open stream immediately.
        push(`: open run_id=${runId} last_event_id=${lastId}\n\n`);

        const pollTimer = setInterval(async () => {
          if (closed || inFlight) return;
          inFlight = true;
          try {
            if (Date.now() - startedAt > MAX_LIFETIME_MS) {
              push(`event: stream.end\ndata: ${JSON.stringify({ run_id: runId, reason: 'lifetime' })}\n\n`);
              teardown();
              return;
            }
            // Strict replay: only rows with id > lastId (never the last acked).
            const rows = await fetchRunEvents(ctx.tenantId, ctx.userId, runId, lastId, 200);
            if (rows.length > 0) sawAnyEvent = true;
            else if (!sawAnyEvent && Date.now() - startedAt > IDLE_END_MS) {
              push(`event: stream.end\ndata: ${JSON.stringify({ run_id: runId, reason: 'no_events' })}\n\n`);
              teardown();
              return;
            }
            for (const row of rows) {
              if (row.id <= lastId) continue; // dedupe guard (defensive)
              lastId = row.id;
              push(writeFrame(row.id, row.event_type, row.data));
            }
            if (Date.now() - lastHeartbeat >= HEARTBEAT_MS) {
              push(`: ping ${new Date().toISOString()}\n\n`);
              lastHeartbeat = Date.now();
            }
          } catch {
            // Transient DB errors end the stream; the client reconnects with
            // Last-Event-ID and replays exactly where it left off.
            push(`event: stream.error\ndata: ${JSON.stringify({ message: 'stream interrupted; reconnect' })}\n\n`);
            teardown();
          } finally {
            inFlight = false;
          }
        }, POLL_MS);

        // Client disconnect / proxy cut → abort → clear the timer; the
        // platform's cancel() path (consumer gone) routes through cleanup too.
        const onAbort = (): void => {
          req.signal.removeEventListener('abort', onAbort);
          teardown();
        };
        req.signal.addEventListener('abort', onAbort, { once: true });
        cleanup = () => {
          req.signal.removeEventListener('abort', onAbort);
          teardown();
        };
      },
      cancel() {
        cleanup?.();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  } catch (e) {
    if (started) {
      const count = (subscribers.get(runId) ?? 1) - 1;
      if (count <= 0) subscribers.delete(runId);
      else subscribers.set(runId, count);
    }
    return respondAgentError(e);
  }
}
