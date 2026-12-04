# Phase 3 Refactor Report — Dashboard & Authenticated Workspace Redesign

> **Branch:** `refactor/phase-3-app-redesign`  
> **Scope:** Read-only server analytics layer (`GET /api/analytics/dashboard`), Dashboard redesign, shared page patterns (`src/components/patterns/`), token & logical-CSS migration across all authenticated pages (Batches A–E), and legacy page cleanup.

---

## 1. Files Created, Changed, and Deleted

### Created
- **Server Analytics (`server/analytics/`):**
  - `server/analytics/types.ts` — Typed dashboard analytics contract (`DashboardAnalyticsResponse`, `SalesActivityMetrics`, `InventorySummaryMetrics`, `ProductDetailsMetrics`, `TopSellingItem`, `PurchasesSummaryMetrics`, `SalesPaymentStatusRow`, `ProfitabilityMetrics`, `AttentionItem`).
  - `server/analytics/dateRange.ts` — Timezone-aware (`Africa/Cairo` default) range resolver (`7d`, `30d`, `90d`, `ytd`, `custom`) and equal-length `previousRange`.
  - `server/analytics/dashboard.ts` — Pure `computeDashboardAnalytics()` summing money in integer piastres, reusing `getInvoicePaymentSnapshot`, `expiryAlerts`, `allocateDiscountProRata`, and `financialSummary`, excluding non-confirmed/cancelled documents, and omitting `profitability` server-side for `viewer`.
- **Shared Page Patterns (`src/components/patterns/`):**
  - `DataTable.tsx`, `DateRangePicker.tsx`, `DateText.tsx`, `EntityDrawer.tsx`, `FormActions.tsx`, `FormSection.tsx`, `MoneyText.tsx`, `PermissionGate.tsx`, `QuantityText.tsx`, `index.ts`.
- **Documentation & Tests:**
  - `docs/metrics-dictionary.md`
  - `docs/refactor/phase-3-screen-matrix.md`
  - `docs/refactor/phase-3-progress.md`
  - `docs/refactor/phase-3-report.md`
  - `tests/analytics-dashboard.test.ts`

### Changed
- `server/supabase/api.ts` — Wired `GET /api/analytics/dashboard` using `authed.db` (user JWT, RLS-enforced), `loadStore(authed.db, authed.tenant)`, and `toAppRole(authed.role)`.
- `src/pages/DashboardPage.tsx` — Rebuilt on Phase 1 tokens and `src/components/patterns/` backed by `GET /api/analytics/dashboard` with loading skeletons, empty state, error/retry state, SVG donut chart, and bilingual `dash.*` copy.
- `src/i18n/dictionary.ts` — Added matching `dash.*` keys in `ar` and `en`.
- `src/pages/*` (Batches A–E: `InventoryPage`, `ProductNewPage`, `ProductDetailPage`, `ProductEditPage`, `MovementsPage`, `InventoryAuditPage`, `QuickSellPage`, `UnifiedInvoicePage`, `InvoicesPage`, `SmartReturnsPage`, `StockInPage`, `SuppliersPage`, `CompaniesHubPage`, `AccountsPage`, `ProfitLossPage`, `SettingsPage`, `AgentPage`) — Migrated from hardcoded hex colors and physical `left`/`right` utilities to semantic CSS tokens and logical properties (`start`/`end`, `ps`/`pe`, `ms`/`me`, `text-start`/`text-end`).
- `scripts/check-tokens.mjs` — Removed all 13 page files from `PHASE_3_DEBT_ALLOWLIST` (leaving only standalone HTML print templates `VisualReportModal.tsx` and `pdfExport.ts`) and added a physical directional CSS utility check across `src/pages/`, `src/components/patterns/`, and `src/components/ui/`.
- `package.json` — Added `tests/analytics-dashboard.test.ts` to `test:supabase`.

### Deleted (Verified Zero References)
- `src/pages/AnalyticsPage.tsx`
- `src/pages/ReportsPage.tsx`
- `src/pages/ReturnsPage.tsx`
- `src/pages/StockOutPage.tsx`

---

## 2. Screen Matrix & Verification Results

All 19 active authenticated routes in `src/components/layout/AuthenticatedShell.tsx` are code-split via `React.lazy` and pass `tsc --noEmit`, `check:tokens`, and `vite build`:
- **Dashboard (`/`, `/dashboard`):** `DashboardPage.tsx` (`21.66 kB`) — Rebuilt on `/api/analytics/dashboard`.
- **Batch A (Inventory):** `InventoryPage`, `ProductNewPage`, `ProductDetailPage`, `ProductEditPage`, `MovementsPage`, `InventoryAuditPage` — Tokenized & logical CSS.
- **Batch B (Sales & Returns):** `QuickSellPage`, `UnifiedInvoicePage`, `InvoicesPage`, `SmartReturnsPage` — Tokenized & logical CSS; keyboard/scanner/double-submit flows preserved.
- **Batch C (Purchasing & Parties):** `StockInPage`, `SuppliersPage`, `CompaniesHubPage` — Tokenized & logical CSS.
- **Batch D (Finance & Reports):** `AccountsPage`, `ProfitLossPage` — Tokenized & logical CSS.
- **Batch E (Settings & Remaining):** `SettingsPage`, `MaintenancePage`, `AgentPage` — Tokenized & logical CSS.

---

## 3. Metrics Dictionary Summary & Dropped Metrics

- **Implemented (`docs/metrics-dictionary.md`):** `salesActivity` (`invoicesCount`, `netSales`, `outstandingInvoices`, `customerReturns`), `inventorySummary` (`quantityInHand`, `damagedAndQuarantinedQuantity`), `productDetails` (`allItems`, `lowStockItems`, `outOfStockItems`, `expiringBatches`, `expiredBatches`, `aboveThresholdPct`), `topSellingItems`, `purchasesSummary`, `salesByPaymentStatus`, `needsAttention`, and role-gated `profitability` (omitted for `viewer`).
- **Dropped for lack of data / workflow:** Packing, shipping, and delivery statuses from `06-dashboard.png` (no packing/shipping workflow exists in V-Inventory); product `imageUrl` (no image field on `Product` schema; `null` returned and icon fallback rendered).

---

## 4. Bugs / Constraints Found (Not Modified per Rule 1)

- `UserRole` in `src/types/inventory.ts` is typed as `'admin' | 'viewer'` while `server/supabase/auth.ts` `toAppRole()` can return `'staff'`. `PermissionGate` accepts `AppUser['role'] | 'staff'` without modifying `src/types/inventory.ts`.
- Connected Supabase MCP project (`yrcgvbitbqpfvksxijly`) hosts a different schema without `public.app_records`, so payload shapes were verified from `server/supabase/store.ts`, `server/inventoryRepository.ts`, and `src/types/inventory.ts`.

---

## 5. Verification Summary (Automated vs Manual)

- **Verified by automated tests & build:**
  - `npm run lint` (`tsc --noEmit`): 0 errors.
  - `npm run check:tokens`: 0 forbidden brand refs, 0 hardcoded fonts, 0 shared-layer hex colors, 0 physical directional CSS utilities in pages/patterns/ui; 0 page-level hex debt remaining.
  - `npm run build` (`vite build`): Passed; all authenticated pages remain lazy-split.
  - `npm test`: Full suite (`test-isolated.mjs`, `test:supabase` including 5 new analytics & tenant-isolation tests, `test:agent`).
- **Not verified in live browser (requires live Supabase project + visual viewport run):**
  - Live visual inspection at `1440`, `992`, `768`, `390` px in both `ar` and `en`, and live `html2pdf.js` Arabic ligature rendering.

---

## 6. Assumptions & Leftovers for Phase 4

- `AgentPage` and `src/components/agent/*` were kept to tokens/primitives alignment only; full AI workspace redesign is deferred to Phase 4.
- `VisualReportModal.tsx` and `pdfExport.ts` remain in `PHASE_3_DEBT_ALLOWLIST` as standalone HTML print templates rendered outside the React CSS root.

---

## 7. Summary (10 Lines)

1. Implemented a read-only server analytics engine in `server/analytics/` with `GET /api/analytics/dashboard`.
2. Enforced `Africa/Cairo` day boundaries, integer-piastre math, cancelled-doc exclusion, and `viewer` profit omission.
3. Documented every metric and dropped reference-only metrics in `docs/metrics-dictionary.md`.
4. Built reusable shared page patterns in `src/components/patterns/` (`DataTable`, `DateRangePicker`, `EntityDrawer`, etc.).
5. Redesigned `DashboardPage.tsx` to match `06-dashboard.png` blocks with skeletons, empty/error states, and SVG donut.
6. Migrated all 17 active authenticated pages (Batches A–E) to semantic CSS tokens and logical directional utilities.
7. Deleted 4 unreferenced legacy pages (`AnalyticsPage`, `ReportsPage`, `ReturnsPage`, `StockOutPage`).
8. Extended `scripts/check-tokens.mjs` to enforce logical CSS utilities and cleared all page-level hex debt.
9. Added 5 unit and tenant-isolation tests in `tests/analytics-dashboard.test.ts`.
10. Verified `lint`, `check:tokens`, `build`, and `npm test` all pass on branch `refactor/phase-3-app-redesign`.
