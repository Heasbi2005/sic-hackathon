# Production Readiness Report

Date: 2026-12-05  
Scope: Inventory Intelligence / Smart Action Plan  
Verdict: **engineering preview — not production-ready for high-stakes automated
execution.** The deterministic core is tested; operational, concurrency and
integration gaps remain.

## 1. Status summary

| Dimension | Status | Evidence / limitation |
| --- | --- | --- |
| Deterministic decisions | ✅ implemented | pure engine, fixed-point math, stable hashing, 19 tests |
| No LLM business decisions | ✅ | engine has no AI dependency; API is the only mutation path |
| Explainability | ✅ | evidence, formula, inputs, result, assumptions on every action |
| Reproducibility | ✅ | `snapshotHash`/`planHash`, stored config/versions, determinism tests |
| Invariant safety | ✅ engine-level | price floor, availability, no expired sell, no duplicate ids |
| Data honesty | ✅ | missing data becomes warning/block; no fabricated expiry/cost/demand |
| HTTP API | ⚠️ implemented, not automated-tested | requires mocked Supabase client |
| Execution | ⚠️ partial | only price update, supplier return (disabled by default) and hold acknowledgement |
| Stale-plan protection | ✅ | `sourceState` revalidation on accept and execute |
| Approval workflow | ⚠️ role-only | owner/admin gate; no multi-step four-eyes chain for plans |
| Tenant isolation | ✅ relies on platform | RLS + tenant check on reads; no dedicated cross-tenant test |
| Concurrency | ⚠️ last write wins on plan JSON | `putRecord` upsert, no optimistic plan version |
| Performance at scale | ⚠️ untested | whole inventory loaded into memory; plan JSON may be large |
| Pagination | ⚠️ list capped, plan returned whole | no action pagination |
| Agent tool registration | ✅ wired (engine-1.1.0) | 4 read-only tools served from `app_records`; `list_data_gaps` works on sparse tenants; stale plans are never served |
| UI | ✅ builds | accept/reject/execute/recalculate/scenario/export; not browser-tested |
| Observability | ⚠️ minimal | stage log + audit entry; no metrics/tracing for plan generation |

## 2. Non-negotiable requirements check

1. Deterministic core — **yes**.
2. No LLM-generated decisions — **yes**.
3. No fabricated inventory data — **yes**.
4. No fabricated expiry dates — **yes** (warning when absent).
5. No invented demand uplift — **yes** (demand impact labeled unknown).
6. No arbitrary discount — **yes** (policy + margin bound).
7. No margin-floor violation — **yes** (invariant).
8. No selling expired inventory — **yes** (rule + invariant).
9. No transferring unavailable stock — **yes** (transfers not generated).
10. No double allocation — **yes** (canonical allocation ledger, aggregate product/batch invariant, overlap regression test).
11. No executing stale plans — **yes** (revalidation).
12. No bypassing approvals — **server role check**; no multi-step chain yet.
13. No cross-tenant access — **RLS + tenantId check**; not separately tested.
14. Calculation trace — **yes**.
15. Explicit evidence — **yes**.
16. Rules independently testable — **yes** for the implemented rules.
17. Reproducible results — **yes** for the same deployment/runtime.
18. Operational actions use existing services — **yes** for supported ones.
19. Scenarios separate from production — **yes** (not persisted).
20. Ability to recommend no action — **yes** (`hold_review`, and clean products
    produce no action).

## 3. Known limitations (must be disclosed to users)

- **No warehouse dimension.** Transfers — usually the best alternative to a
  markdown — cannot be computed. The plan states this.
- **No open purchase orders.** Replenishment may overstate need.
- **No supplier return windows.** Supplier returns are disabled by default.
- **No elasticity model.** Markdown recovery is conditional and labeled.
- **No reserved stock.** Available stock is the recorded product quantity.
- **No plan-level optimistic concurrency.** Two reviewers can overwrite each
  other's decisions; the inventory execution itself is idempotent.
- **Agent tools are read-only.** The assistant can obtain and explain decisions
  but cannot change configuration (proposed as Phase 2b: a
  `intelligence.propose_config_change` proposal envelope).
- **Large catalogs.** Snapshot + plan are computed in memory per request. No
  batching/background job/caching yet.
- **Single currency display.** Amounts use the store currency; no FX.

## 4. Required work before production rollout

### Blockers
1. Automated API/integration tests for role checks, stale rejection, idempotent
   execution and tenant isolation.
2. Plan-level optimistic concurrency (version/updatedAt CAS) for review actions.
3. Browser end-to-end validation of accept → execute → recalculate.
4. Operational sign-off on default thresholds (margin 10%, expiry 30 days,
   target cover 30, lead time 7, safety 7, max discount 25%). These are
   defaults, not validated business policy.
5. Explicit supplier-return policy data before enabling returns.

### High priority
6. Per-warehouse ledger + transfer optimization (largest decision-quality gain).
7. Open purchase orders and expected receipts for replenishment.
8. Server-side pagination of plan actions and plan summaries.
9. Observability: count/duration/failure metrics per stage, structured logs.
10. Background generation for large tenants; plan status tracking.

### Medium priority
11. Normalized plan tables (see `DATABASE_DESIGN.md`).
12. Agent tool registration with read-only tiers.
13. Plan comparison view and scheduled plan generation.
14. Config administration UI with versioned audit trail.
15. Reconciliation warnings for conflicting batch/aggregate stock.

## 5. Operational safety recommendations

- Start with **viewer/staff review only**; keep execution limited to admins and
  require manual confirmation.
- Keep `supplierReturns.enabled = false` until policies are configured.
- Do not enable automatic execution; every action must be human-approved.
- Monitor stale-plan rate; a high rate means the snapshot is too old for the
  inventory velocity.
- Treat the suggested quantities as decision support, not instructions.

## 6. What was actually verified

- `npx tsc --noEmit` — pass.
- `npm run build` — pass.
- `npm run test:intelligence` — 20/20 pass (math, FEFO, rules, actions,
  invariants, determinism, stale detection).
- Not verified: real Supabase requests, RLS enforcement, browser interaction,
  concurrent reviewers, large datasets, execution through the repository in a
  live database.

This report deliberately does not claim production readiness on the basis of a
working UI or a green engine test suite alone.
