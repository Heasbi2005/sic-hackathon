# Agent Upgrade Implementation Plan

**Objective:** Production-grade AI inventory agent that operates on the user's real `app_records` data with full read/write coverage, multi-turn conversation resilience, monitoring, and observability.

**Status:** Phases 1-5 complete. 36 agent tools across 9 domains. All 58 tests pass. TypeScript clean. Pushed to `main`.

---

## Current State (Phases 1-5 — Done)

| Capability | Status | Notes |
|---|---|---|
| Read from `app_records` | ✅ | `stock_summary`, `low_stock`, `expiring_batches`, `search_products`, `get_stock` |
| Write mirror → SQL proposal → sync back | ✅ | `stock_adjustment`, `stock_write_off`, `bulk_price_change` |
| Native app_records reads | ✅ | `customers.list/get/search`, `suppliers.list/get/search`, `companies.list/get/search`, `purchase_invoices.list/get`, `sales_invoices.list/get`, `payment_vouchers.list/get`, `inventory_audits.list/get` |
| Native app_records writes | ✅ | `customers.create/update/archive`, `suppliers.create/update/archive`, `companies.create/update/archive`, `purchase_invoices.create`, `sales_invoices.create`, `payment_vouchers.create/void`, `customer_returns.create`, `supplier_returns.create`, `inventory_audits.create/confirm`, `stock_in.create`, `stock_out.create` |
| Gemini empty-text fix | ✅ | `summarizeReads` second completion + deterministic fallback |
| Follow-up (entity → write) | ✅ | `followUp()` for one-step models |
| App IDs in approval cards | ✅ | `restoreAppPreviewIds` / `restoreAppIds` |
| Idempotency + retry | ✅ | `syncedKeys` set, version conflict retry in `applyToApp` |
| Reconcile endpoint | ✅ | `POST /api/agent/reconcile` fixes mirror drift |
| Tier-1 auto-execute flag | ✅ | `AGENT_AUTO_EXECUTE_TIER1` env var |
| History window | ✅ | `AGENT_MAX_HISTORY_TURNS` env var (default 10) |
| Anaphora resolution | ✅ | "ذلك", "هذا الصنف" resolved to last read result |
| Enhanced Arabic responses | ✅ | Emojis, per-product pricing, deficit/expiry calculations |
| Tests (58) | ✅ | All green |
| Lint / TypeScript | ✅ | Clean |
| Eval corpus (36 tools) | ✅ | All registry tools have corpus cases |

**Total agent tools: 36** (9 original + 27 new)
**Domains: 9** (inventory, sales, reports, customers, suppliers, companies, purchasing, finance, audit)

---

## Remaining Phases

### Phase 6: Dynamic Tool Discovery
The registry already supports runtime tool addition. Potential enhancements:
- Per-tenant tool enablement/disablement
- Feature-flagged tool exposure based on user subscription plan

### Phase 7: Multi-Step Autonomous Workflows
The `followUp()` mechanism exists for entity→write. Could expand to:
- Workflow state persistence for long-running operations
- Multi-turn confirmation flows for tier 3 operations

### Phase 8: Proactive Alerts & Notifications
- Serverless cron for low-stock/expiry watches per tenant
- `GET /api/agent/alerts` endpoint
- In-app notification integration via `app_records` OPERATIONS collection

### Phase 9: Performance & Streaming
- True SSE streaming (replace `arrayBuffer()` buffering)
- In-memory TTL cache for read-only reports (30s TTL)

### Phase 10: Observability & Cost Tracking
- Wire `agent_cost_tracking` with token counts
- Structured JSON logs per run (tenant, tool, tier, status, latency)
- `GET /api/agent/health` endpoint

### Phase 11: UI/UX Polish
- ResultTable links for app records (`/products/:id` accepts `PRD-<uuid>`)
- "Synced to app record ✅" badge on approval cards
- Approval card tier badges for new domains

---

## Release Checklist

- [x] Phase 1: Core app_records bridge (reads + writes)
- [x] Phase 2: Write coverage hardening + reconcile
- [x] Phase 3: Tool contracts + registry (36 tools, 9 domains)
- [x] Phase 4: Native write execution in adapter
- [x] Phase 5: Reverse guard + system prompt
- [ ] Phase 6-11: Remaining enhancements (optional, based on demand)
- [ ] Update `AGENT_UPGRADE_PLAN.md` with final capability matrix
- [ ] Cut release tag `v1.0.0-agent`

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Mirror drift (app ≠ normalized) | High | `/api/agent/reconcile` endpoint + cache bust on writes |
| Version conflict on `commitStore` | Medium | 4-attempt retry already in `runMutation` and `applyToApp` |
| Gemini empty text persists | Medium | Deterministic fallback already implemented |
| Cross-tenant data access | Critical | Tenant context resolved server-side only, never from client input |
| Unauthorized tool execution | Critical | SQL layer re-verifies all permissions; RBAC enforced |

---

## Rollback Plan

1. Arm kill switch: `POST /api/agent/kill-switch` scope=`all` → all agent writes blocked
2. Disable bridge: remove `AGENT_APP_BRIDGE_ENABLED` (or revert commit)
3. Revert to previous Vercel build

---

**Owner:** Agent team  
**Next review:** After Phase 6-11 implementation (optional)
