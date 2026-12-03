/**
 * src/agent/exec/janitor.ts — janitor loop wrapper.
 *
 * Thin TypeScript wrapper around `public.agent_janitor()` (0002): sweeps
 * expired proposals, reclaims stuck outbox claims (lease elapsed), and
 * promotes exhausted jobs to dead-letter. The SQL function is the authority;
 * this module owns the TIMER lifecycle only, so every interval is explicitly
 * cleared and `npm test` exits without --forceExit (blueprint checklist).
 *
 * Production deployment runs one janitor per tenant context; the HTTP layer
 * may also trigger `sweepOnce()` on demand (e.g. after a worker crash).
 */

import type { AgentPorts } from '../core/types.ts';

/** Result envelope of `agent_janitor()` (≡ SQL jsonb). */
export interface JanitorResult {
  readonly ok: true;
  readonly expired_proposals: number;
  readonly requeued_jobs: number;
  readonly dead_jobs: number;
}

export interface JanitorOptions {
  /** Sweep interval in ms (default 60 000). */
  intervalMs?: number;
}

/**
 * Starts the janitor loop. Returns a handle with `stop()` (idempotent, clears
 * the timer) and `sweepOnce()` (single sweep — used by tests and on-demand).
 */
export function startJanitor(
  ports: Pick<AgentPorts, 'report'> & {
    janitor?(): Promise<JanitorResult>;
  },
  options: JanitorOptions = {},
): { stop(): void; sweepOnce(): Promise<JanitorResult | null> } {
  const { intervalMs = 60000 } = options;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  async function sweepOnce(): Promise<JanitorResult | null> {
    if (stopped) return null;
    try {
      if (ports.janitor) {
        return await ports.janitor();
      }
      // Fallback: the worker ports expose the janitor through WorkerPorts in
      // exec/worker.ts; when only AgentPorts is available we skip (the SQL
      // janitor is idempotent, so a missed sweep is never corrupting).
      return null;
    } catch {
      // Janitor failures are non-fatal; the next sweep retries.
      return null;
    }
  }

  timer = setInterval(() => void sweepOnce(), intervalMs);

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
    },
    sweepOnce,
  };
}