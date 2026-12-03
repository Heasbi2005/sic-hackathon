/**
 * src/agent/exec/saga.ts — Saga orchestration for multi-step writes.
 *
 * The SQL layer already guarantees atomicity INSIDE one transaction (all
 * effects of `agent_execute_proposal` commit or roll back together). The Saga
 * layer exists for the effects that live OUTSIDE that transaction:
 *
 *   1. `erp_sync`        — post-commit propagation to the document store
 *                         (agent_outbox → worker → idempotent routes),
 *   2. `reversal_compensation` — emitted by `agent_reverse_proposal` when a
 *                         reversal must compensate the document store,
 *   3. cross-proposal compensation chains (future: multi-tenant transfers).
 *
 * Design rules (plan §5.2, blueprint §13):
 *  - every saga step is recorded in `agent_saga_steps` (unique per
 *    (tenant, saga_id, step)) so replays are idempotent,
 *  - compensation is ALWAYS possible: a failed step triggers the registered
 *    compensator for each completed step in REVERSE order,
 *  - the worker (exec/worker.ts) drives retries; this module is the
 *    pure state machine + step ledger (testable without a database),
 *  - dead letters surface through `agent_report().queue.dead`.
 */

/** Saga step states (≡ agent_saga_steps.status check). */
export type SagaStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'failed'
  | 'compensating'
  | 'compensated'
  | 'dead';

/** One step definition: an action and its compensator. */
export interface SagaStepDefinition<TCtx> {
  /** Unique step name within the saga (≡ agent_saga_steps.step). */
  readonly name: string;
  /** Forward action. Must be idempotent (replay-safe). */
  readonly run: (ctx: TCtx) => Promise<void>;
  /**
   * Compensation for this step. Must also be idempotent. Omit only for
   * steps that are truly irreversible-by-design (then `compensable` must
   * be false and the saga must not contain later compensatable steps).
   */
  readonly compensate?: (ctx: TCtx) => Promise<void>;
  /** Max attempts before the step is marked dead (default 5). */
  readonly maxAttempts?: number;
}

/** A saga instance: ordered steps + shared context. */
export interface SagaDefinition<TCtx> {
  readonly sagaId: string;
  readonly steps: readonly SagaStepDefinition<TCtx>[];
}

/** Ledger entry as persisted in agent_saga_steps. */
export interface SagaStepRecord {
  readonly saga_id: string;
  readonly step: string;
  readonly status: SagaStepStatus;
  readonly attempts: number;
  readonly last_error?: string;
}

export type SagaOutcome<TCtx> =
  | { readonly status: 'done'; readonly completed: string[] }
  | {
      readonly status: 'compensated';
      readonly completed: string[];
      readonly compensated: string[];
      readonly failedStep: string;
      readonly error: string;
    }
  | {
      readonly status: 'dead';
      readonly completed: string[];
      readonly failedStep: string;
      readonly error: string;
      readonly reason: 'max_attempts';
    };

/**
 * Runs a saga against a step ledger.
 *
 * `ledger` provides persistence-aware get/set (the production implementation
 * writes agent_saga_steps; tests use an in-memory map). Steps already `done`
 * in the ledger are SKIPPED (idempotent replay); `running` steps are retried.
 *
 * On failure of step k: steps k-1..0 that declare a compensator are
 * compensated in reverse order; a compensator failure marks the saga `dead`
 * (manual review) but never loses the ledger — every transition is recorded.
 */
export async function runSaga<TCtx>(
  saga: SagaDefinition<TCtx>,
  ctx: TCtx,
  ledger: SagaLedger,
): Promise<SagaOutcome<TCtx>> {
  const completed: string[] = [];

  for (const step of saga.steps) {
    const existing = await ledger.get(saga.sagaId, step.name);
    if (existing?.status === 'done') {
      completed.push(step.name);
      continue; // idempotent replay
    }
    if (existing?.status === 'dead') {
      return {
        status: 'dead',
        completed,
        failedStep: step.name,
        error: existing.last_error ?? 'step previously failed',
        reason: 'max_attempts',
      };
    }

    const maxAttempts = step.maxAttempts ?? 5;
    let attempts = (existing?.attempts ?? 0) + 1;
    await ledger.set(saga.sagaId, step.name, {
      saga_id: saga.sagaId,
      step: step.name,
      status: 'running',
      attempts,
    });

    try {
      await step.run(ctx);
      await ledger.set(saga.sagaId, step.name, {
        saga_id: saga.sagaId,
        step: step.name,
        status: 'done',
        attempts,
      });
      completed.push(step.name);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      if (attempts >= maxAttempts) {
        await ledger.set(saga.sagaId, step.name, {
          saga_id: saga.sagaId,
          step: step.name,
          status: 'dead',
          attempts,
          last_error: error,
        });
        // Compensate completed steps (reverse order).
        const compensated = await compensateAll(saga, ctx, completed, ledger);
        if (compensated.failed) {
          return {
            status: 'dead',
            completed,
            failedStep: step.name,
            error: `${error} (compensation also failed: ${compensated.error})`,
            reason: 'max_attempts',
          };
        }
        return {
          status: 'dead',
          completed,
          failedStep: step.name,
          error,
          reason: 'max_attempts',
        };
      }
      await ledger.set(saga.sagaId, step.name, {
        saga_id: saga.sagaId,
        step: step.name,
        status: 'failed',
        attempts,
        last_error: error,
      });
      // Transient failure: compensate and report (the worker may retry the saga).
      const compensated = await compensateAll(saga, ctx, completed, ledger);
      return {
        status: 'compensated',
        completed,
        compensated: compensated.names,
        failedStep: step.name,
        error,
      };
    }
  }

  return { status: 'done', completed };
}

/** Compensates completed steps in reverse order. */
async function compensateAll<TCtx>(
  saga: SagaDefinition<TCtx>,
  ctx: TCtx,
  completed: readonly string[],
  ledger: SagaLedger,
): Promise<{ failed: boolean; error?: string; names: string[] }> {
  const names: string[] = [];
  for (const name of [...completed].reverse()) {
    const step = saga.steps.find((s) => s.name === name);
    if (!step?.compensate) continue; // irreversible-by-design or read-only
    await ledger.set(saga.sagaId, name, {
      saga_id: saga.sagaId,
      step: name,
      status: 'compensating',
      attempts: 1,
    });
    try {
      await step.compensate(ctx);
      await ledger.set(saga.sagaId, name, {
        saga_id: saga.sagaId,
        step: name,
        status: 'compensated',
        attempts: 1,
      });
      names.push(name);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await ledger.set(saga.sagaId, name, {
        saga_id: saga.sagaId,
        step: name,
        status: 'dead',
        attempts: 1,
        last_error: error,
      });
      return { failed: true, error, names };
    }
  }
  return { failed: false, names };
}

/** Persistence-aware step ledger (production → agent_saga_steps). */
export interface SagaLedger {
  get(sagaId: string, step: string): Promise<SagaStepRecord | null>;
  set(sagaId: string, step: string, record: SagaStepRecord): Promise<void>;
}

/** In-memory ledger (tests + single-process runs). */
export function memoryLedger(): SagaLedger & {
  records(): SagaStepRecord[];
} {
  const map = new Map<string, SagaStepRecord>();
  const key = (sagaId: string, step: string) => `${sagaId}\u0000${step}`;
  return {
    async get(sagaId, step) {
      return map.get(key(sagaId, step)) ?? null;
    },
    async set(sagaId, step, record) {
      map.set(key(sagaId, step), record);
    },
    records() {
      return [...map.values()];
    },
  };
}