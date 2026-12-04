# Phase 3 Progress Tracker

> **Branch:** `refactor/phase-3-app-redesign`  
> **Last Updated:** 2026-12-04

## Step Status

| Step | Description | Status | Notes |
|---|---|---|---|
| Step 0 | Preflight & Audit | **done** | All 4 baseline checks pass (`lint`, `check:tokens`, `build`, `test`). Screen matrix & bundle baseline recorded in `docs/refactor/phase-3-screen-matrix.md`. |
| Step 1 | Server Analytics Layer (`server/analytics/`) | **in_progress** | Next: build pure analytics module + `GET /api/analytics/dashboard` + `docs/metrics-dictionary.md` + unit & tenant-isolation tests. |
| Step 2 | Dashboard Redesign | pending | Match `06-dashboard.png` layout & blocks, bilingual, SVG charts, skeletons/empty/error states. |
| Step 3 | Shared Page Patterns (`src/components/patterns/`) | pending | `DataTable`, `DateRangePicker`, `FormSection`, `FormActions`, `EntityDrawer`, `MoneyText`, `QuantityText`, `DateText`, `PermissionGate`, etc. |
| Step 4A | Batch A — Inventory | pending | `InventoryPage`, `ProductNewPage`, `ProductDetailPage`, `ProductEditPage`, `MovementsPage`, `InventoryAuditPage` |
| Step 4B | Batch B — Sales & Returns | pending | `QuickSellPage`, `UnifiedInvoicePage`, `InvoicesPage`, `SmartReturnsPage` |
| Step 4C | Batch C — Purchasing & Parties | pending | `StockInPage`, `SuppliersPage`, `CompaniesHubPage` |
| Step 4D | Batch D — Finance & Reports | pending | `AccountsPage`, `ProfitLossPage` |
| Step 4E | Batch E — Settings & Remaining | pending | `SettingsPage`, `MaintenancePage`, `AgentPage` (tokens only), 404/ErrorBoundary/PermissionDenied |
| Step 5 | Cleanup & `check:tokens` Hardening | pending | Delete old CSS/unused pages/deps, extend `check:tokens` (logical props + Arabic UI strings), `React.lazy` check. |
| Step 6 | Final Deliverable (`docs/refactor/phase-3-report.md`) | pending | Full verification & report. |

## Open Issues / Notes
- Connected Supabase MCP project (`yrcgvbitbqpfvksxijly`) does not contain `public.app_records`; schema shapes verified from `server/supabase/store.ts`, `server/inventoryRepository.ts`, and `src/types/inventory.ts`.
- Unreferenced legacy pages found: `AnalyticsPage.tsx`, `ReportsPage.tsx`, `ReturnsPage.tsx`, `StockOutPage.tsx` (scheduled for deletion in Step 5).

## Next Action
Implement Step 1: `server/analytics/` pure analytics functions, `GET /api/analytics/dashboard` in `server/supabase/api.ts`, `docs/metrics-dictionary.md`, and unit tests.
