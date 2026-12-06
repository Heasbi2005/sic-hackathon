# Inventory Intelligence Architecture

## 1. Purpose

`Smart Action Plan` turns the current inventory state into a ranked set of
operational actions with mathematical evidence, financial impact and an audit
trail. It is decision-support software, not a chatbot and not a probabilistic
forecast.

Formally, for a snapshot `S`, rule set `R`, parameters `P` and constraints `C`:

```
Decision = f(S, R, P, C)
```

`f` is implemented in TypeScript with fixed-point arithmetic and deterministic
ordering. No randomness, no current-time input inside the engine, no LLM call.

## 2. Layers

```
┌────────────────────────────────────────────────────────────┐
│ Presentation (React)                                       │
│ src/pages/IntelligencePage.tsx, dashboard entry             │
└───────────────▲────────────────────────────────────────────┘
                │ JSON over /api/intelligence
┌───────────────┴────────────────────────────────────────────┐
│ API / authorization                                        │
│ server/supabase/intelligence.ts                            │
│  - tenant-scoped app_records                               │
│  - role checks, CSRF, idempotency                          │
│  - plan persistence, stale revalidation, execution         │
└───────────────▲────────────────────────────────────────────┘
                │ pure functions
┌───────────────┴────────────────────────────────────────────┐
│ Layer A — Inventory State Analyzer                          │
│ snapshot.ts  (source data → validated immutable snapshot)   │
│ metrics.ts   (demand, cover, FEFO, reorder, margin)         │
├────────────────────────────────────────────────────────────┤
│ Layer B — Deterministic Decision Engine                     │
│ rules.ts → actions.ts → priority.ts → plan.ts               │
│  conditions → candidates → constraints → ranking → plan     │
├────────────────────────────────────────────────────────────┤
│ Layer C — Explanation / review                              │
│ evidence, calculation traces, assumptions, stage log        │
│ UI review only; no LLM may override Layer B                 │
└────────────────────────────────────────────────────────────┘
```

The engine has no I/O. Persistence and authorization live in the API layer.

## 3. Execution flow

1. `POST /api/intelligence/plans`
2. Load the tenant's store through the caller's Supabase client (RLS).
3. Resolve configuration (`system → tenant → category → product`).
4. Validate configuration; fail closed on invalid thresholds.
5. Build the snapshot at a fixed `analysisDate`.
6. Compute metrics and evaluate rules.
7. Generate feasible candidate actions per finding.
8. Allocate disjoint quantities across overlapping findings and rank deterministically.
9. Calculate financial impact and summary.
10. Assert invariants; compute `snapshotHash`, `planHash`.
11. Persist the plan in the tenant's `inventoryPlans` collection.
12. Return the plan, including the real stage log and durations.

## 4. Determinism and reproducibility

- **Fixed analysis date.** `analysisDate` is an explicit input (server date in
  the store timezone). The engine never reads the clock for decisions.
- **Fixed-point numbers.** Money = integer cents; quantity = integer milli-units;
  demand rate = integer micro-units/day. See `MATHEMATICAL_MODEL.md`.
- **Stable ordering.** Products are sorted by id; batches by FEFO then id;
  candidates by `(netBenefit, preference, productId, batchId, actionType)`;
  actions by `(priority class, score, condition, product, batch, type)`.
- **Canonical hash.** `stableHash` uses canonical JSON (sorted keys) + FNV-1a 64.
  `snapshotHash` covers validated inventory inputs; `planHash` covers rule/
  config/algorithm versions and all decision content.
- **Stored inputs.** The plan stores the resolved config, config policy, version
  stamps, stage log and every action's evidence/trace. Same inputs replay to the
  same `planHash`.

Timestamps (`createdAt`, `snapshotAt`, stage durations, review/execution times)
are stored for audit but excluded from `planHash`.

## 5. Separation of responsibilities

| Layer | May decide | May not decide |
| --- | --- | --- |
| A snapshot | what the data says, data quality | any recommendation |
| B engine | conditions, quantities, prices, ranks | read/write DB or call AI |
| API | authorization, persistence, execution | change a quantity or price |
| UI/LLM | wording, grouping, explanation | override engine numbers |
| Operator | accept/reject/approve/execute | silently mutate the plan |

The existing agent surface does not receive write access to planning. The API in
`server/supabase/intelligence.ts` is the only mutation path, and supported
executions call the existing repository workflows.

## 6. Security boundaries

- Every query uses the signed-in user's JWT; Postgres RLS scopes `app_records`
  by tenant.
- Plan reads verify `plan.tenantId === ctx.tenant.id` in addition to RLS.
- Creating/recalculating/reviewing requires a non-viewer role.
- Executing requires owner/admin and a fresh snapshot.
- Non-GET requests pass the existing same-origin CSRF check.
- Execution requires an `Idempotency-Key`; the existing `operations` record
  prevents a duplicate inventory mutation.
- Plan and action payloads are bounded (30 plans listed, 100 scenario items).

## 7. Extensibility

- New rules: add an explicit function in `rules.ts`, a condition type, and a
  candidate generator; register priority thresholds in `config.ts`.
- New actions: add the action type, feasibility predicate, financial basis and
  `executionSupported` flag. Never add an unexecutable action as "supported".
- New data (warehouses, reservations, open POs, supplier return windows):
  extend the snapshot input, then enable the corresponding capability. Until
  then the engine reports a data gap and does not generate those actions.
- Multi-warehouse planning: add a warehouse dimension to the snapshot, per-
  warehouse demand allocation, and a min-cost-flow model; the current action
  optimizer is already separable by product/batch.

## 8. Known architectural constraints

The audited backend stores inventory as one JSON document per tenant in
`public.app_records`. Plan records therefore live in the same partition as a
whole JSON plan. This is auditable but not paginated; large catalogs should move
plans to normalized tables (see `DATABASE_DESIGN.md`).
