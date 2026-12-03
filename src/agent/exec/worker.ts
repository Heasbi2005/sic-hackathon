/**
 * src/agent/exec/worker.ts — outbox worker loop.
 *
 * Claims jobs from `agent_outbox` via `agent_claim_job` (FOR UPDATE SKIP
 * LOCKED), processes them, and marks completion/failure. The janitor
 * (`agent_janitor`) reclaims stuck claims and promotes exhausted jobs to
 * dead-letter; this worker is the happy-path consumer.
 *
 * Job kinds (0001 check constraint): `erp_sync`, `notification`,
 * `reversal_compensation`.
 *
 * The worker is backend-only: it runs inside `agent_service_context(...,
 * 'claim', ...)` / direct RPC with the service role, never under a user
 * identity. All timers are explicitly cleared (no --forceExit leaks).
 */

import type { AgentPorts } from '../core/types.ts';
import { toAgentRpcError } from '../core/errors.ts';

/** One claimed job row (≡ agent_claim_job returns table). */
export interface ClaimedJob {
  readonly id: string;
  readonly tenant_id: string;
  readonly kind: 'erp_sync' | 'notification' | 'reversal_compensation';
  readonly payload: Record<string, unknown>;
  readonly attempts: number;
  readonly max_attempts: number;
}

/** Handler registry: kind → processor. Throws ⇒ job marked failed. */
export type JobHandler = (job: ClaimedJob, ports: WorkerPorts) => Promise<void>;

/**
 * Ports the worker needs. Kept structural so the worker is testable against
 * a fake and usable over either the PGlite or REST adapter.
 */
export interface WorkerPorts {
  /** Claims up to `limit` jobs for `workerId` (lease `leaseSeconds`). */
  claim(workerId: string, kinds: string[] | null, leaseSeconds: number, limit: number): Promise<ClaimedJob[]>;
  /** Marks a job completed (outbox row → completed). */
  complete(jobId: string): Promise<void>;
  /** Marks a job failed with an error message (attempts incremented by SQL). */
  fail(jobId: string, error: string): Promise<void>;
  /** Runs the janitor sweep (expired proposals, stuck claims, dead letters). */
  janitor(): Promise<{ expired_proposals: number; requeued_jobs: number; dead_jobs: number }>;
  /** ERP sync handler payload dispatch (delegates to agent_erp_sync_snapshot). */
  erpSync(tenantId: string, snapshot: Record<string, unknown>): Promise<void>;
}

export interface WorkerOptions {
  /** Poll interval in ms (default 5 000). */
  pollMs?: number;
  /** Lease duration in seconds (default 30; SQL clamps ≥ 5). */
  leaseSeconds?: number;
  /** Jobs per claim (default 10; SQL clamps 1..100). */
  limit?: number;
  /** Worker identity written to `locked_by` (default 'agent-worker'). */
  workerId?: string;
  /** Janitor sweep interval in ms (default 60 000). */
  janitorMs?: number;
}

/**
 * Starts the worker loop. Returns a handle with `stop()` (clears all timers)
 * and `runOnce()` (one claim/process cycle — used by tests and by the
 * on-demand drain in the HTTP layer).
 *
 * All timers are owned by the returned handle; `stop()` is idempotent and
 * guarantees a clean exit without --forceExit.
 */
export function startWorker(
  ports: WorkerPorts,
  handlers: Record<string, JobHandler>,
  options: WorkerOptions = {},
): { stop(): void; runOnce(): Promise<number> } {
  const {
    pollMs = 5000,
    leaseSeconds = 30,
    limit = 10,
    workerId = 'agent-worker',
    janitorMs = 60000,
  } = options;

  let stopped = false;
  const timers: ReturnType<typeof setInterval>[] = [];

  async function runOnce(): Promise<number> {
    if (stopped) return 0;
    let processed = 0;
    let jobs: ClaimedJob[];
    try {
      jobs = await ports.claim(workerId, null, leaseSeconds, limit);
    } catch (e) {
      // Claim failures (e.g. tenant context missing) are not fatal: log & retry.
      void toAgentRpcError(e);
      return 0;
    }
    for (const job of jobs) {
      if (stopped) break;
      const handler = handlers[job.kind];
      try {
        if (!handler) {
          throw new Error(`no handler for job kind ${job.kind}`);
        }
        await handler(job, ports);
        await ports.complete(job.id);
        processed++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        try {
          await ports.fail(job.id, msg.slice(0, 500));
        } catch {
          // failing to record the failure is itself non-fatal; the janitor
          // will reclaim the claim when the lease elapses.
        }
      }
    }
    return processed;
  }

  async function sweep(): Promise<void> {
    if (stopped) return;
    try {
      await ports.janitor();
    } catch {
      // janitor failures are non-fatal; next sweep retries.
    }
  }

  const pollTimer = setInterval(() => void runOnce(), pollMs);
  const janitorTimer = setInterval(() => void sweep(), janitorMs);
  timers.push(pollTimer, janitorTimer);

  // Kick an immediate cycle so a fresh worker drains backlog without waiting.
  void runOnce();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      for (const t of timers) clearInterval(t);
      timers.length = 0;
    },
    runOnce,
  };
}

/**
 * Default handler for `erp_sync` jobs.
 *
 * NOTE: `agent_execute_proposal` already updates the ERP mirror inside the
 * same transaction; the outbox job propagates the effect to the DOCUMENT
 * STORE (post-commit, plan §5.2). The handler is therefore a no-op marker
 * unless a document-store route is wired — production replaces it via the
 * `handlers` argument. The payload carries {proposal_id, tool, saga_id,
 * effect} for idempotent replay.
 */
export const erpSyncHandler: JobHandler = async (job) => {
  const effect = job.payload.effect;
  if (!effect || typeof effect !== 'object') {
    throw new Error('erp_sync job payload missing effect');
  }
  // Document-store propagation is wired in Stage 3 (src/api/agent routes).
  // Until then the job is acknowledged so the queue drains.
  void job.tenant_id;
};

/** Default handler for `reversal_compensation` jobs (document-store undo). */
export const reversalCompensationHandler: JobHandler = async (job) => {
  const { original_id, reversal_id, tool } = job.payload as Record<string, string>;
  if (!original_id || !reversal_id || !tool) {
    throw new Error('reversal_compensation job payload incomplete');
  }
  // Compensation target: re-apply the pre-reversal document-store state.
  // Wired in Stage 3 together with the document-store routes.
};