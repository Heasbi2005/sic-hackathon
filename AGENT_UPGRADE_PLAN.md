# Agent Upgrade Implementation Plan

**Objective:** Production-grade AI inventory agent that operates on the user's real `app_records` data with full read/write coverage, multi-turn conversation resilience, monitoring, and observability.

**Status:** Phase 1 complete (reads + writes bridge + empty-text fix). All 58 tests pass. Live probe verified end-to-end on `try1` tenant.

---

## Current State (Phase 1 — Done)

| Capability | Status | Notes |
|---|---|---|
| Read from `app_records` | ✅ | `stock_summary`, `low_stock`, `expiring_batches`, `search_products`, `get_stock` |
| Write mirror → SQL proposal → sync back | ✅ | `stock_adjustment`, `stock_write_off`, `bulk_price_change` |
| `record_payment` party bridge | ⚠️ | Supplier-side only; customer-side not yet verified |
| Gemini empty-text fix | ✅ | `summarizeReads` second completion + deterministic fallback |
| Follow-up (entity → write) | ✅ | `followUp()` for one-step models |
| App IDs in approval cards | ✅ | `restoreAppPreviewIds` / `restoreAppIds` |
| Tests (58) | ✅ | All green |
| Lint / TypeScript | ✅ | Clean |
| Live probe | ✅ | Verified on `try1` (321d609f...): create → read → adjust → sync |

---

## Phase 2: Write Coverage Expansion & Hardening

**Goal:** Every write tool in the registry works end-to-end on app data with correct role/tier gating and audit trail.

### 2.1 Customer-side `record_payment` bridge
- **Problem:** `prepareWrite` for `sales.record_payment` only resolves suppliers; customers are not bridged to normalized `customers` table.
- **Tasks:**
  - Load `app_records` collection `customers` into the bridge cache.
  - Add `mirrorCustomer(customer, mirrorId)` → upsert into `public.customers` (synthetic `uuidFromSeed('agent-app-customer:<tenant>:<id>')`).
  - In `prepareWrite`, resolve `party_record_id` → customer mirror; reject inactive customers (`party_inactive` 45012).
  - Add `syncWriteBack` no-op for payments (no quantity to copy back) but log via `agent_tool_usage`.
- **Success criteria:** `سداد 100 لـ عميل X` creates a tier-2 proposal with real customer name in preview; approval executes to `public.payments`.

### 2.2 Bulk price change verification
- **Problem:** `bulk_price_change` mirrors products but price write-back path needs validation against app record `salePrice`/`costPrice`.
- **Tasks:**
  - In `applyToApp`, confirm price updates are committed via `repo.updateProduct` and persisted through `diffStore`/`commitStore`.
  - Add a guard: reject bulk price changes where any mirrored product is archived (`item_inactive` 22023).
- **Success criteria:** `تغيير أسعار [قائمة]` produces tier-3 proposal requiring change ticket; after approval, app records reflect new prices.

### 2.3 Idempotency & retry hardening
- **Problem:** Network blips between preview/execute/sync can leave partial state (mirror updated, app not synced).
- **Tasks:**
  - Wrap `preview → execute → syncWriteBack` in a logical transaction marker: store `p_idempotency_key` derived from `runId:proposalId` (already done in `runs.ts`).
  - Add a reconciliation endpoint `/api/agent/reconcile` that compares mirror `quantity_on_hand`/`sale_price` vs app record and re-syncs mismatches.
  - Add idempotency-key deduplication in `syncWriteBack` (skip if already synced for the same proposal id).
- **Success criteria:** Replaying the same run twice does not double-adjust stock; `/api/agent/reconcile` fixes drift.

### 2.4 Deletion / archiving guard
- **Problem:** Agent can adjust stock on archived products if the mirror is active but app record is archived.
- **Tasks:**
  - In `prepareWrite`, reject if `product.isArchived` → `item_inactive` (22023).
  - In reads, exclude archived products from `stock_summary`/`low_stock` (already done) but surface count in summary text.
- **Success criteria:** No agent action touches archived inventory.

---

## Phase 3: Multi-Turn Conversation & Context

**Goal:** The agent remembers context across turns and handles disambiguation naturally.

### 3.1 History-aware resolution
- **Problem:** Each run is stateless; "زود 5 على ذلك الصنف" fails because there's no antecedent.
- **Tasks:**
  - Extend `ModelTurn` history to carry the last read results (sanitized) into the model prompt.
  - In `followUp()`, if the user message contains anaphora ("ذلك", "هذا", "الصنف السابق", "the previous"), resolve to the last `search_products`/`get_stock` result row.
  - If multiple candidates, ask: "أي الصنفان تقصد؟" with a numbered list (already supported by ambiguous path).
- **Success criteria:** Turn 1: "ابحث عن صابون لوكس" → results. Turn 2: "زود 5 على ذلك" → adjustment on the resolved product.

### 3.2 Confirmation flow for tier ≤1 writes
- **Problem:** Tier-1 writes auto-execute immediately; the user gets no chance to cancel.
- **Tasks:**
  - Add optional `AGENT_AUTO_EXECUTE_TIER1=false` env flag. When off, tier-1 proposals return `status: 'pending_approval'` and wait for `/api/agent/approvals/:id/approve`.
  - UI: ApprovalCard already renders tier-1 as approvable; wire the "approve" button to execute.
- **Success criteria:** With flag off, no stock changes without explicit user approval.

### 3.3 Conversation summarization window
- **Problem:** Long histories blow the context window.
- **Tasks:**
  - Truncate `history` in `runs.ts` to the last N turns (configurable `AGENT_MAX_HISTORY_TURNS`, default 10).
  - Compress older turns into a one-line summary using `summarize()`.
- **Success criteria:** Runs with >10 history turns still complete within timeout.

---

## Phase 4: Proactive Alerts & Notifications

**Goal:** The agent surfaces problems before the user asks.

### 4.1 Low-stock & expiry watch (scheduled)
- **Tasks:**
  - Add a serverless cron (Vercel Cron or `server/cron.ts`) that runs `reports.low_stock` and `reports.expiring_batches` per tenant.
  - Store results in `agent_cost_tracking` or a new `agent_alerts` table.
  - Expose `GET /api/agent/alerts` for the dashboard banner.
- **Success criteria:** Dashboard shows "3 أصناف تحت حد الطلب" and "دفعتان تنتهي خلال 7 أيام".

### 4.2 Push to in-app notification
- **Tasks:**
  - Integrate with existing notification/operations collection in `app_records` (`OPERATIONS`).
  - Write alert records via `putRecord` so they appear in the app's notification center.
- **Success criteria:** Agent-detected low stock appears as an app notification.

---

## Phase 5: Performance & Streaming

**Goal:** Reduce perceived latency; true SSE streaming.

### 5.1 True SSE streaming
- **Problem:** `server/supabase/node-adapter.ts:29` buffers with `arrayBuffer()`, so SSE does not stream locally.
- **Tasks:**
  - Replace `arrayBuffer()` with `ReadableStream` pipe-through in the dev/Vercel handler.
  - Stream `run.started`, `tool.read`, `proposal.previewed`, `run.completed` as they happen.
- **Success criteria:** Chat UI shows tool results incrementally instead of waiting for full completion.

### 5.2 Read-model caching
- **Problem:** Every `stock_summary` reloads all app products.
- **Tasks:**
  - Add an in-memory TTL cache (e.g. 30s) keyed by `tenantId + tool` for read-only reports.
  - Bust cache on any write `syncWriteBack` for that tenant.
- **Success criteria:** Repeated "ملخص المخزون" within 30s served from cache; post-write reads reflect fresh data.

---

## Phase 6: Observability, Cost & Audit

**Goal:** Know what the agent costs, what it did, and be able to debug failures.

### 6.1 Agent cost tracking
- **Tasks:**
  - Wire `agent_cost_tracking` (already exists in 0002) with token counts from provider responses (`result.usage`).
  - Expose `GET /api/agent/cost-summary` (already in `agent_report('cost_summary')`).
- **Success criteria:** Cost dashboard shows per-tenant token spend.

### 6.2 Audit log enrichment
- **Tasks:**
  - Every agent action writes to `app_records` collection `auditLogs` via `repo.recordAuditLog`.
  - Include `run_id`, `proposal_id`, `tool_name`, `actor_id` in audit details.
- **Success criteria:** `GET /api/inventory/audit-logs` shows agent actions alongside manual ones.

### 6.3 Health & kill-switch diagnostics
- **Tasks:**
  - `GET /api/agent/kill-switch` already exists; add `GET /api/agent/health` reporting backend configured, DB reachable, model provider reachable.
  - Add structured logs (JSON) for every run: tenant, tool, tier, status, latency, error code.
- **Success criteria:** On-call can answer "is the agent working for tenant X?" in one endpoint.

---

## Phase 7: UI / UX Polish

**Goal:** The chat surface feels native to the app.

### 7.1 ResultTable for app data
- **Problem:** `ResultTable.tsx` links rows to `/products/:id` using `record_id`; app IDs are `PRD-<uuid>` strings which already work as routes.
- **Tasks:**
  - Confirm `/products/:record_id` route accepts app IDs (non-UUID). If not, add a redirect route `/agent/products/:id`.
  - Add " open in app" button on ResultTable rows.
- **Success criteria:** Clicking a row in agent results opens the product card in the main app.

### 7.2 Approval card improvements
- **Tasks:**
  - Show "synced to app record ✅" badge after `syncWriteBack` completes.
  - Show "executed at" timestamp from `result.executed_at`.
- **Success criteria:** Users see that the agent's action landed in their app data.

---

## Phase 8: Testing & Release

**Goal:** Confidence before production rollout.

| Test type | Target | Tooling |
|---|---|---|
| Unit (agent core) | 100% pass | `tests/agent/run-orchestrator.test.ts` |
| HTTP routes (fake Supabase) | 100% pass | `tests/agent/http-routes.test.ts` |
| E2E (live project) | 5 scenarios | `agent_http_probe.mjs` pattern |
| Load (concurrent runs) | 10 runs/tenant | k6 or artillery |
| Regression (existing app flows) | 0 breakage | `npm test` full suite |

### Release checklist
- [ ] Phase 1 code merged to `main` (done)
- [ ] Phase 2 customer bridge + idempotency
- [ ] Phase 3 history + tier-1 flag
- [ ] Phase 4 alerts cron
- [ ] Phase 5 SSE streaming + cache
- [ ] Phase 6 cost + audit + health endpoints
- [ ] Phase 7 UI links
- [ ] E2E probe on live `try1` + `eret` tenants
- [ ] Update `.env.local` with `AGENT_AUTO_EXECUTE_TIER1`, `AGENT_MAX_HISTORY_TURNS`
- [ ] Document runbook: `docs/AGENT_RUNBOOK.md` (kill switch, reconciliation, alert on-call)
- [ ] Cut release tag `v1.0.0-agent`

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Mirror drift (app ≠ normalized) | High | `/api/agent/reconcile` endpoint + cache bust on writes |
| Version conflict on `commitStore` | Medium | 4-attempt retry already in `runMutation`; add retry in `applyToApp` |
| Gemini empty text persists | Medium | Deterministic fallback already implemented; log when triggered |
| One-step model misses follow-up | Medium | `followUp()` best-effort; fallback summary still shows read results |
| App record schema changes | High | Bridge reads `data` JSON defensively; default unknown fields to `''`/`0` |

---

## Rollback Plan

If the agent causes data issues in production:

1. Arm kill switch: `POST /api/agent/kill-switch` scope=`all` mode=`disabled` → all agent writes blocked, reads still work.
2. Disable bridge: set `AGENT_APP_BRIDGE_ENABLED=false` (add env guard in `context.ts`) → agent falls back to empty normalized tables (reads return `[]`).
3. Revert commit `077616b` and redeploy previous Vercel build.

---

**Owner:** Agent team  
**Next review:** After Phase 2 completion  
**Related files:** `src/api/agent/appBridge.ts`, `src/agent/adapters/supabase.ts`, `src/agent/orchestration/run.ts`, `src/api/agent/model.ts`, `src/api/agent/context.ts`, `src/api/agent/approvals.ts`
