# Phase 3 Progress Tracker

> **Branch:** `refactor/phase-3-app-redesign`  
> **Last Updated:** 2026-12-04

## Step Status

| Step | Description | Status | Notes |
|---|---|---|---|
| Step 0 | Preflight & Audit | **done** | All 4 baseline checks pass (`lint`, `check:tokens`, `build`, `test`). Screen matrix & bundle baseline recorded in `docs/refactor/phase-3-screen-matrix.md`. |
| Step 1 | Server Analytics Layer (`server/analytics/`) | **done** | Pure analytics module, `GET /api/analytics/dashboard`, `docs/metrics-dictionary.md`, and 5 unit/tenant-isolation tests passing. |
| Step 2 | Dashboard Redesign | **done** | `DashboardPage.tsx` rebuilt on `06-dashboard.png` blocks, backed by `/api/analytics/dashboard`, bilingual, SVG donut, skeletons/empty/error states, removed from `check:tokens` debt allowlist. |
| Step 3 | Shared Page Patterns (`src/components/patterns/`) | **done** | Built `DataTable`, `DateRangePicker`, `FormSection`, `FormActions`, `EntityDrawer`, `MoneyText`, `QuantityText`, `DateText`, `PermissionGate` + UI re-exports. |
| Step 4A | Batch A — Inventory | **done** | Removed hex debt & physical CSS from `InventoryPage`, `ProductNewPage`, `ProductDetailPage`, `ProductEditPage`, `MovementsPage`, `InventoryAuditPage`; removed from `check:tokens` debt allowlist. |
| Step 4B | Batch B — Sales & Returns | **done** | Migrated `QuickSellPage`, `UnifiedInvoicePage`, `InvoicesPage`, `SmartReturnsPage` to tokens and logical CSS; removed from `check:tokens` debt allowlist. |
| Step 4C | Batch C — Purchasing & Parties | **done** | Migrated `StockInPage`, `SuppliersPage`, `CompaniesHubPage` to tokens and logical CSS; removed from `check:tokens` debt allowlist. |
| Step 4D | Batch D — Finance & Reports | **done** | Migrated `AccountsPage` and `ProfitLossPage` to tokens and logical CSS; removed `AccountsPage` from `check:tokens` debt allowlist. |
| Step 4E | Batch E — Settings & Remaining | **done** | Migrated `SettingsPage` and `AgentPage` to tokens and logical CSS; removed `SettingsPage` from `check:tokens` debt allowlist. |
| Step 5 | Cleanup & `check:tokens` Hardening | **in_progress** | Next: delete unused pages (`AnalyticsPage`, `ReportsPage`, `ReturnsPage`, `StockOutPage`), extend `check:tokens` for physical left/right utilities, verify `React.lazy`. |
| Step 6 | Final Deliverable (`docs/refactor/phase-3-report.md`) | pending | Full verification & report. |

## Open Issues / Notes
- Connected Supabase MCP project (`yrcgvbitbqpfvksxijly`) does not contain `public.app_records`; schema shapes verified from `server/supabase/store.ts`, `server/inventoryRepository.ts`, and `src/types/inventory.ts`.
- Unreferenced legacy pages found: `AnalyticsPage.tsx`, `ReportsPage.tsx`, `ReturnsPage.tsx`, `StockOutPage.tsx` (scheduled for deletion in Step 5).

## Next Action
Execute Step 5 Cleanup: delete unreferenced legacy pages, extend `check:tokens`, and run full verification (`lint`, `check:tokens`, `build`, `test`).
