# V3.0 Agent Architecture — Step 0 Codebase Audit & Integration Plan

## 1. Repository Architecture & Real Database Schema

### 1.1 Dual Persistence Model (`supabase/schema.sql` + `supabase/migrations/002_app_records.sql`)
The repository currently contains two complementary PostgreSQL layers:

1. **Normalized ERP & Tenancy Schema (`supabase/schema.sql`, 1,388 lines)**:
   - **Tenancy & Auth-linked tables**:
     - `public.tenants` (`id uuid PK`, `name`, `slug`, `currency`, `timezone`, `expiry_alert_days`, `plan`, `created_by references auth.users`)
     - `public.tenant_members` (`PK (tenant_id, user_id)`, `role public.tenant_role not null default 'staff'`)
     - `public.tenant_invitations` (`id uuid PK`, `tenant_id`, `email`, `role`, `token`, `invited_by`)
   - **Audit & Legacy AI Staging**:
     - `public.audit_logs` (`id bigint generated always as identity PK`, `tenant_id`, `actor_id`, `action`, `table_name`, `record_id uuid`, `old_data jsonb`, `new_data jsonb`)
     - `public.pending_actions` (`id uuid PK`, `unique (tenant_id, id)`, guarded by `private.guard_pending_action()` so only `private.is_backend()` can transition to `executed`/`failed`)
   - **Normalized Business Tables** (every table uses `id uuid primary key default gen_random_uuid()` and `unique (tenant_id, id)` for cross-tenant composite foreign keys):
     - Parties & Catalog: `public.suppliers`, `public.customers`, `public.product_categories`, `public.products` (`quantity_on_hand numeric(14,3)`, `cost_price numeric(14,4)`, `sale_price numeric(14,2)`, `unit text`), `public.product_batches` (`quantity_remaining numeric(14,3)`, `expiry_date`)
     - Documents & Lines: `public.purchases`, `public.purchase_items`, `public.sales`, `public.sale_items`, `public.returns`, `public.return_items`
     - Ledger & Cash: `public.inventory_movements` (append-only stock ledger driving `private.apply_stock_movement()`), `public.payments`, `public.expenses`
     - Reporting Views (`with (security_invoker = true)`): `public.customer_balances`, `public.supplier_balances`, `public.low_stock_products`, `public.expiring_batches`
   - **Missing `warehouses` Table**: No `warehouses` table exists in `supabase/schema.sql` or `002_app_records.sql`. In `src/types/inventory.ts`, `Product.location` is a free-text `string` and `StockMovement.warehouseId` is optional.

2. **Active Web Runtime Document Store (`supabase/migrations/002_app_records.sql`, 131 lines)**:
   - `public.app_records`: composite primary key `(tenant_id uuid, collection text, record_id text)` storing JSONB snapshots (`data jsonb`, `sort_key double precision`) for `server/supabase/store.ts` (`COLLECTIONS`: `products`, `movements`, `returns`, `suppliers`, `companies`, `delegates`, `purchaseInvoices`, `stockOutInvoices`, `paymentVouchers`, `inventoryAudits`, `auditLogs`, `financialEntries`, plus `files` and `operations`).
   - `public.app_state`: `tenant_id uuid PK`, `version bigint`, updated atomically via `public.app_commit(p_tenant_id, p_expected_version, p_upserts, p_deletes)` (`SECURITY INVOKER`, raising `40001` `APP_VERSION_CONFLICT` on optimistic lock failure).

### 1.2 Primary Key Types Summary
| Table / Store | PK Type | Notes |
|---|---|---|
| `public.tenants`, `products`, `product_batches`, `sales`, `sale_items`, `purchases`, `purchase_items`, `returns`, `return_items`, `inventory_movements`, `payments`, `expenses`, `customers`, `suppliers`, `pending_actions`, `tenant_invitations` | `uuid` | Normalized tables also declare `unique (tenant_id, id)` |
| `public.tenant_members` | `(tenant_id uuid, user_id uuid)` | Composite PK |
| `public.audit_logs` | `bigint generated always as identity` | **Not `uuid`** (`record_id` is `uuid`) |
| `public.app_records` | `(tenant_id uuid, collection text, record_id text)` | Arbitrary string `record_id` (e.g. `PRD-001`, UUIDs, op keys) |
| `public.app_state` | `tenant_id uuid` | Optimistic concurrency version counter |

---

## 2. Roles, Authentication, & Security Claims

- **PostgreSQL Enum & Backend Roles**: `public.tenant_role` in `supabase/schema.sql:40` defines `('owner', 'admin', 'staff', 'viewer')`:
  - `viewer`: read-only (`private.can_read`)
  - `staff`: read + operational writes & approvals (`private.can_write`)
  - `admin`: manage members/deletes/settings (`private.can_manage`)
  - `owner`: full store ownership (`private.is_owner`, protected by `private.keep_one_owner()`)
- **API Role Mapping (`server/supabase/api.ts:31, 87-89, 158-174`)**:
  - `resolveTenant()` queries `public.tenant_members` joined with `tenants` for `user.id` and respects the `sb_tenant` `HttpOnly` cookie if the user is a member of that tenant.
  - `toAppRole()` collapses `owner | admin -> 'admin'`, `staff -> 'staff'`, `viewer -> 'viewer'`, while `toAppUser()` exposes both `role` and `tenantRole`.
  - **Important**: `server/supabase/api.ts:147, 164` reads `user.user_metadata?.store_name` and `full_name` for display/onboarding, and `api.ts` does **not** set `app_metadata.tenant_id` in JWTs. Because `user_metadata` is mutable by end users in Supabase Auth, agent RLS and RPCs MUST NEVER trust `user_metadata` for `tenant_id`, `actor_id`, or roles.
- **Frontend Role Type (`src/types/inventory.ts:400`)**:
  - Currently defines `export type UserRole = 'admin' | 'viewer'`. Stage 3 UI/RBAC integration will align `AppUser` / `UserRole` cleanly with `owner | admin | staff | viewer` (or `tenantRole`).

---

## 3. Server Entrypoints & Runtime Topology

| Entrypoint | Role | Runtime / Bundler | Notes |
|---|---|---|---|
| `server/supabase/api.ts` | Primary API handler (`handleApi(request, env, pathOverride?)`) | Web-standard `Request -> Response` | Uses `HttpOnly` cookies (`sb_access_token`, `sb_refresh_token`, `sb_tenant`), same-origin check on mutations, `userClient` (JWT + RLS), and `backendClient` (`SUPABASE_SECRET_KEY`). |
| `server/dev.ts` | Local dev server | Node HTTP + Vite middleware (`tsx server/dev.ts`) | Routes `/api/*`, `/health`, `/ready` through `toWebRequest` / `sendWebResponse` (`server/supabase/node-adapter.ts`). |
| `server/vercel-handler.ts` | Production Vercel serverless handler | Bundled by `scripts/build-vercel.mjs` via `esbuild` (`node22`, ESM) | Rewrites `/api?__path=...` and delegates to `handleApi` via `node-adapter.ts`. |
| `server/main.ts` | Legacy Express + JSON file / Google Workspace server | Express (`npm test` legacy tests) | Exports `{ app, bootstrapServer }`; guarded by `!isTest`. Remain intact for regression tests. |
| `server/worker.ts` | Legacy Cloudflare Worker + Durable Object | `wrangler` / Miniflare (`tsconfig.worker.json`) | Tested via `tests/worker-runtime.test.ts`. Remain intact for regression tests. |

---

## 4. Client / Server Bundle Boundaries

- **Path Alias (`vite.config.ts:10-14`, `tsconfig.json:21-25`)**: `@/*` maps to project root `.` for both Vite and TypeScript.
- **TypeScript Scope (`tsconfig.json:29-39`)**: Checks both `src/` and `server/` (excluding `dist`, `tests`, `**/*.test.ts`, `server/worker.ts`, `server/cloudflare.d.ts`). `tsconfig.worker.json` checks `server/worker.ts`.
- **Bundle Isolation Rules**:
  - Client code in `src/` (including future `src/components/agent/*`) must NEVER import `server/*`, `src/agent/*` (which uses `node:crypto`, `@electric-sql/pglite`, worker/DB code), or `src/api/agent/*`.
  - `@electric-sql/pglite` lives strictly in `devDependencies` and is never statically imported by `src/` or `server/vercel-handler.ts`, keeping both the Vite `dist/` bundle and Vercel `api.func` bundle clean.
  - Frontend routing uses `src/router/Router.tsx` (`RouterProvider`, `pushState`) and `src/App.tsx` (`AppRouter` inside `dir="rtl"` layout). API calls use `src/services/api.ts` (`credentials: 'include'`, `Idempotency-Key`).

---

## 5. Concrete Adaptation Decisions

1. **Missing `warehouses` Table -> Deterministic Virtual Warehouse Mapping (`0003_erp_adapter.sql`)**:
   - Rather than altering existing `supabase/schema.sql` tables, `0003_erp_adapter.sql` provides `public.agent_erp_default_warehouse(p_tenant_id uuid)` returning a deterministic UUID (`sha256('default-warehouse:' || tenant_id)` formatted as UUID).
   - All stock ledger entries and `(warehouse_id, item_id)` ascending `FOR UPDATE` lock ordering use this deterministic `warehouse_id` when no explicit warehouse UUID is supplied, guaranteeing deadlock-free lock ordering across both single-warehouse and future multi-warehouse deployments.

2. **Normalized Tables vs `app_records` Dual Store (`0003_erp_adapter.sql`)**:
   - `0003_erp_adapter.sql` provides `security_invoker = true` views (`agent_v_products`, `agent_v_stock_balances`, `agent_v_batches`, `agent_v_parties`, `agent_v_low_stock`, `agent_v_expiring_batches`) and `agent_erp_*` functions anchored on `supabase/schema.sql` (`products`, `product_batches`, `inventory_movements`, `sales`, `purchases`, `returns`, `payments`, `expenses`, `customers`, `suppliers`) while also exposing `app_records` projections (`agent_v_app_products`, period state checks via `app_records` `closedPeriods` / `accountingPeriods`).
   - On first touch of a product in `agent_execute_proposal` / `agent_reverse_proposal`, if `agent_stock_ledger` has no rows for `(tenant_id, warehouse_id, item_id)` while `products.quantity_on_hand <> 0`, an `'opening'` ledger entry is recorded under the `(warehouse_id, item_id)` lock so `SUM(delta) == balance == products.quantity_on_hand` holds unconditionally.

3. **Auth & Tenancy Claims (`0001_agent_core.sql`)**:
   - `public.agent_actor_id()` resolves `auth.uid()`, falling back to `current_setting('app.actor_id', true)` ONLY when `private.is_backend()` is true.
   - `public.agent_tenant_id()` checks `(auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid` (and verifies active membership in `public.tenant_members` whenever `auth.uid()` is non-null so removed users lose access immediately), then falls back to `public.tenant_members` for `auth.uid()`, and finally falls back to `current_setting('app.tenant_id', true)` ONLY when `private.is_backend()` is true. `user_metadata` is strictly ignored.
   - All 12 `agent_*` tables enable `FORCE ROW LEVEL SECURITY`. All 6 RPCs in `0002_agent_rpc.sql` use `SECURITY DEFINER`, `SET search_path = ''`, fully schema-qualified names, `REVOKE ALL FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`, and explicit `tenant_id = public.agent_tenant_id()` checks.

4. **Extension-Free Hashing & Canonical JSON Contract (`0001_agent_core.sql`, `0002_agent_rpc.sql`)**:
   - Uses PostgreSQL 15+ built-in `pg_catalog.sha256` and `pg_catalog.gen_random_uuid()` instead of `pgcrypto`, ensuring identical execution in both Supabase and `@electric-sql/pglite` with `SET search_path = ''`.
   - `public.agent_canonical_json(jsonb)` + `public.agent_payload_hash(jsonb)` sort object keys by RFC 8785 UTF-16 code-unit order (`private.agent_utf16_sort_key(k) COLLATE "C"`), strip whitespace, normalize numeric & decimal strings (`"3.00" === "3.0" === "3"`, `"-0"` / `"-0.00"` -> `"0"`), and preserve non-decimal identifier strings (`"00123"`).
   - **Canonical Decimal-String Rule (Stage 1 <-> Stage 2 Parity)**: Quantities (`qty`), prices (`unit_price`, `unit_cost`, `sale_price`), and monetary amounts (`amount`) MUST always be passed as decimal strings (`^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$`), never raw JS `number` values `< 1e-6` or `>= 1e21` (which JavaScript renders in scientific notation while PostgreSQL `numeric::text` renders in fixed-point notation). Stage 2 `src/agent/core/canonical.ts` MUST reject or expand scientific notation on raw numbers so SHA-256 hashes match PostgreSQL 100% across all inputs (including astral Unicode keys).

5. **`server/supabase/node-adapter.ts` SSE Buffering Gap (Stage 3)**:
   - `sendWebResponse` at `server/supabase/node-adapter.ts:29` currently runs `Buffer.from(await response.arrayBuffer())`, which buffers entire responses in memory and blocks streaming SSE. In Stage 3 (M4), this will be upgraded to pipe `response.body` (`ReadableStream`) chunks to `res` and wire `req.on('close', ...)` cancellation without buffering.

6. **`scripts/test-isolated.mjs` `supabase/` Copy Gap (Stage 1)**:
   - `scripts/test-isolated.mjs:8` copies only `['server', 'src', 'tests', 'scripts']`, omitting `supabase/`. Stage 1 updates `scripts/test-isolated.mjs` to also copy `'supabase'` (if present) and accept `'agent'` as a valid suite, and wires `"test:agent": "tsx --test tests/agent/*.test.ts"` into `package.json` `"test"` with deterministic `db.close()` cleanup so all suites exit cleanly without `--forceExit`.

---

## 6. Stage 1–3 Sequencing Plan

1. **Stage 1 (M1 — Current)**: Audit (`docs/agent-integration-plan.md`), dependencies (`zod`, `@electric-sql/pglite`), SQL migrations (`0001_agent_core.sql`, `0002_agent_rpc.sql`, `0003_erp_adapter.sql`), PGlite harness (`tests/agent/helpers/pglite.ts`), Stage 1 exit gate tests (`isolation`, `toctou`, `audit-worm`), test runner integration.
2. **Stage 2 (M2–M3)**: Agent runtime (`src/agent/{core,contracts,tools,gate,orchestration,exec,adapters,evals}/*`) with strict Proposal/Executor separation, zero floating-point math on qty/price, RFC 8785 JCS parity with SQL, chaos/ledger/RBAC/injection/binding/evals exit gates.
3. **Stage 3 (M4–M6)**: Hardened `/api/agent/*` routes + streaming `node-adapter.ts` + resumable SSE + React RTL UI components (`src/components/agent/*`) + bundle isolation verification (`dist/` scan) + full E2E exit gate.

---

## 7. Stage-3 Port — Implementation Notes (agent-vercel-port branch)

The full agent runtime from the reference implementation was ported onto THIS
repo's SQL contract and serverless handler. Key adaptation decisions:

### 7.1 SQL surface
- `0001–0003` (team migrations) are used **unchanged**. Their RPCs
  (`agent_preview`, `agent_execute_proposal`, `agent_reverse_proposal`,
  `agent_claim_job`, `agent_janitor`, `agent_report`) already implement the
  hardened write path: single transaction, advisory locks, TOCTOU re-checks,
  WORM audit chain, Four-Eyes + tier-3 change_ticket checks at execute time.
- **New `0004_agent_api.sql`** adds the service-role RPCs the HTTP layer
  needs but 0002 does not expose: `agent_api_append_event` / `agent_api_events`
  (WORM run-event stream for SSE + replay), `agent_api_kill_switch_list` /
  `agent_api_kill_switch_set` (kill-switch console over the 0001
  `scope/mode/tool_name` shape), `agent_api_inbox`, `agent_api_proposal`, and
  proper `agent_api_approve` / `agent_api_reject` decision RPCs (0002 had
  none — its tests flip rows directly). All are `security definer`,
  `service_role`-only, guarded by `private.agent_api_guard` (membership +
  optional admin, sets the request-scoped GUCs). Business failures return
  `{ok:false, code, reason}` like 0002; context errors raise 45010/42501/22023.
- Identity: the fork's agent tables reference the APP's `tenants` /
  `tenant_members` with **real Supabase auth uids** — the origin's derived
  `agent_uuid_from_seed` ids, `agent_tenants`, and bootstrap/sync machinery
  are gone (Supabase IS the ERP; there is nothing to re-sync).

### 7.2 Runtime (`src/agent/**`)
- Ported as-is where SQL-agnostic: `core/{types,agent,canonical,confirmation,
  decimal,errors,ids,prompts}`, `contracts/*`, `gate/*`, `tools/registry`,
  `orchestration/run`, `evals/*`, `exec/*`. Decimal-string discipline intact
  (no `Number`/`parseFloat`/`Math.round` under `src/agent/`).
- New `adapters/supabase.ts` replaces the origin's `pglite.ts`/`rest.ts`:
  `@supabase/supabase-js` is a **type-only** import (bundle rule §4); the
  client is injected. Read tools resolve via `agent_report` or tenant-scoped
  SELECTs with `numeric::text` casts; write tools translate origin params →
  fork payload (`item_record_id→item_id`, `updates→lines`, party resolution,
  `IN/OUT→in/out`) and compute `p_risk_tier` via `classifyTierHint` (the fork
  SQL trusts the caller's tier, so TS classification is authoritative and the
  stricter of registry-base vs dynamic-hint wins). Fork `{ok:false, code}`
  failures are mapped onto the origin SQLSTATE vocabulary, so the whole
  error/SSE/UI machinery is unchanged.
- `core/impact.ts` (new, pure) maps fork `preview_snapshot` (`lines[]`,
  `payment{}`) onto the origin UI impact vocabulary (`kind: stock|payment|
  prices`) — no client-side recomputation.
- Tier gates preserved: tier 0 reads inline; tier 1 auto-approved + executed
  in-request; tier ≥ 2 pending_approval + Four-Eyes; tier 3 + change_ticket.

### 7.3 HTTP layer (`src/api/agent/**`) — web-standard, serverless
- Rewritten from Express to `(Request) => Response` dispatchers mounted inside
  the fork's `handleApi` (`server/supabase/api.ts`), so `server/dev.ts` and
  `server/vercel-handler.ts` both serve `/api/agent/*` with no extra plumbing.
  The agent branch runs AFTER `authenticate()` (cookie session + tenant +
  role) and BEFORE generic body parsing; the origin same-origin check covers
  agent mutations.
- `db.ts`: one lazily-created service-role client (`configureAgentBackend`,
  idempotent per credentials); `persistRunEvent`/`fetchRunEvents`/
  `fetchKillSwitch`/`fetchInbox`/`fetchProposal` are thin RPC wrappers.
  NOTE: the fork's RPCs never write `agent_run_events`, so the HTTP layer
  persists EVERY orchestrator event (origin relied on SQL for some).
- `sse.ts`: resumable SSE as a web `ReadableStream` (Last-Event-ID, strict
  `id >` replay, dedupe, heartbeat, idle-end, abort teardown). The stream
  self-ends at 25s — under Vercel's 30s `maxDuration` — and the browser
  EventSource reconnects natively. The subscriber cap is per-isolate.
- Retired vs origin: `POST /api/agent/sync` (410 — no document store), undo
  tokens (fork reversals are role-gated in SQL and execute immediately),
  `bootstrap.ts` tenant/membership ensure (app tenants already exist).
- Kill-switch console: origin body `{scope: all|writes|tool, minutes}` maps to
  fork `mode` vocabulary (`global/tenant/tool` + `disabled`); auto-expiry is
  not in the fork schema — the response carries an explicit note.

### 7.4 UI
- `src/pages/AgentPage.tsx`, `src/components/agent/*` ported unchanged
  (relative `/api/agent/*` fetches, cookie auth, EventSource, RTL/Arabic).
  Route `/agent` (+ `/agent/approvals`) wired in `src/App.tsx`; sidebar entry
  «المساعد الذكي» in `src/components/layout/Sidebar.tsx`. The AI SDK never
  enters the browser bundle (verified by `npm run build` chunking).

### 7.5 Model providers (`src/api/agent/model.ts`)
- Ported unchanged: `AGENT_MODEL_PROVIDER` ∈ `gemini|grok|deterministic`
  (auto: Gemini → Grok → deterministic), opt-in network-failure fallback with
  a visible «⚠️» notice, 401/403/429 always surfaced, 30s provider timeout,
  keyless deterministic Arabic/English keyword mode (entity resolution +
  deduction-sign regression suite ported: `tests/agent/deterministic-port.test.ts`).
- Env vars documented in `.env.example`; on Vercel set them as function env
  vars together with `SUPABASE_URL` / `SUPABASE_SECRET_KEY`.

### 7.6 Test evidence (branch `agent-vercel-port`)
- `tsc --noEmit`: 0 errors · `npm run build`: ✓ · `npm run build:vercel`: ✓
  (single-file `api.func`, 2.8 MB incl. AI SDK).
- `npm test`: isolated 262/262 · worker ✓ · supabase 1/1 · agent 50/50
  (incl. `api-surface.test.ts` 8/8 for 0004, ported `deterministic-port`,
  `evals`, `run-orchestrator`).
- `tests/e2e_v3/f01_06_sql_backbone.test.ts`: 60/60 with `0004` in the
  migration list.
