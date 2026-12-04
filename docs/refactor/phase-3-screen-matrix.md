# Phase 3 Screen Matrix & Behavior Checklists

> **Source of truth:** `src/components/layout/AuthenticatedShell.tsx` + `src/router/Router.tsx`  
> **Branch:** `refactor/phase-3-app-redesign`  
> **MCP Inspection Note:** Connected Supabase MCP project (`yrcgvbitbqpfvksxijly`) hosts a different application schema without `public.app_records`. Payload shapes were verified against `server/supabase/store.ts`, `server/inventoryRepository.ts`, and `src/types/inventory.ts`.

---

## 1. Current Bundle Sizes (Baseline before Phase 3)

Recorded from `npm run build` (`vite build`):
- `AuthenticatedShell`: `220K`
- `BarcodeScanner`: `377K`
- `CompaniesHubPage`: `81K`
- `InventoryAuditPage`: `59K`
- `SettingsPage`: `43K`
- `ProfitLossPage`: `42K`
- `QuickSellPage`: `42K`
- `InventoryPage`: `35K`
- `AgentPage`: `31K`
- `ProductDetailPage`: `30K`
- `InvoiceViewModal`: `29K`
- `ProductNewPage`: `27K`
- `SearchableProductSelect`: `27K`
- `MovementsPage`: `25K`
- `InvoicesPage`: `23K`
- `ProductEditPage`: `23K`
- `AccountsPage`: `17K`
- `DashboardPage`: `15K`
- `MaintenancePage`: `6.1K`
- `index.css`: `139.17 kB` (gzip `22.63 kB`)

---

## 2. Authenticated Route Matrix

| Route(s) | Page File | Modals / Drawers | Role Restrictions | Data Used (`InventoryContext` / API) | Print / Export / Scan | Hex Debt (`check:tokens`) | Target Batch |
|---|---|---|---|---|---|---|---|
| `/`, `/dashboard` | `DashboardPage.tsx` | None | `viewer`, `staff`, `admin` (profit/cost hidden if viewer? Currently uses `dashboardAnalytics`) | `GET /api/analytics/dashboard` (new) + `products`, `stockOutInvoices`, `movements`, `returns` | None | Yes (allowlisted) | **Step 2 (Dashboard)** |
| `/inventory` | `InventoryPage.tsx` | `ConfirmDeleteModal`, Quick batch/expiry detail | `viewer` read-only; `staff`/`admin` edit/add; `admin` delete/archive | `products`, `companies`, `suppliers`, `expiryAlertDays` | PDF export/print, Excel export, Barcode search | Yes (allowlisted) | **Batch A** |
| `/products/new`, `/inventory/new` | `ProductNewPage.tsx` | `BarcodeScanner` modal | Blocked for `viewer` (permission denied); `staff`/`admin` create | `products`, `companies`, `suppliers`, `POST /api/inventory/products` | Barcode scanner (`html5-qrcode` + keyboard) | No | **Batch A** |
| `/products/:id` | `ProductDetailPage.tsx` | Adjust stock modal, Batch detail, `ConfirmDeleteModal` | `viewer` read-only; `staff` adjust/edit; `admin` delete | `products`, `movements`, `batches`, `purchaseInvoices`, `stockOutInvoices` | Barcode label/view | No | **Batch A** |
| `/products/:id/edit` | `ProductEditPage.tsx` | `BarcodeScanner` modal | Blocked for `viewer`; `staff`/`admin` update | `products`, `companies`, `suppliers`, `PUT /api/inventory/products/:id` | Barcode scanner | No | **Batch A** |
| `/movements` | `MovementsPage.tsx` | `InvoiceViewModal` | `viewer`, `staff`, `admin` (read-only ledger) | `movements`, `products`, `purchaseInvoices`, `stockOutInvoices`, `returns` | PDF export/print | Yes (allowlisted) | **Batch A** |
| `/inventory-audit`, `/audit` | `InventoryAuditPage.tsx` | Audit Detail Modal, Confirm Warning Modal, `BarcodeScanner` | `viewer` read-only; `staff`/`admin` create/confirm audit | `inventoryAudits`, `products`, `POST /api/inventory/audits` | Barcode scanner, PDF/Print | Yes (allowlisted) | **Batch A** |
| `/quick-sell` | `QuickSellPage.tsx` | `BarcodeScanner`, `InvoiceViewModal` | Blocked for `viewer`; `staff`/`admin` create sale | `products`, `stockOutInvoices`, `POST /api/inventory/stock-out` | Barcode scanner, Thermal/PDF print | No | **Batch B** |
| `/invoices/new`, `/invoices/create`, `/stock-out` | `UnifiedInvoicePage.tsx` | `BarcodeScanner`, `QuickAddCompanyCard`, `QuickProductModal`, `InvoiceViewModal` | Blocked for `viewer` on `/stock-out`; `staff`/`admin` create purchase or stock-out | `products`, `suppliers`, `companies`, `delegates`, `purchaseInvoices`, `stockOutInvoices` | Barcode scanner, PDF print | No | **Batch B** |
| `/invoices` | `InvoicesPage.tsx` | `InvoiceViewModal`, `ConfirmDeleteModal` | `viewer` read-only; `admin` delete | `purchaseInvoices`, `stockOutInvoices`, `paymentVouchers`, `returns` | PDF export/print, Excel export | Yes (allowlisted) | **Batch B** |
| `/smart-returns`, `/returns` | `SmartReturnsPage.tsx` | `InvoiceViewModal`, `BarcodeScanner` | Blocked for `viewer`; `staff`/`admin` create return | `returns`, `products`, `purchaseInvoices`, `stockOutInvoices`, `eligible-invoices` | Barcode scanner, PDF print | No | **Batch B** |
| `/stock-in` | `StockInPage.tsx` | `BarcodeScanner`, `QuickProductModal`, `QuickAddCompanyCard`, `InvoiceViewModal` | Blocked for `viewer`; `staff`/`admin` receive stock | `products`, `suppliers`, `companies`, `purchaseInvoices`, `POST /api/inventory/stock-in` | Barcode scanner, PDF print | Yes (allowlisted) | **Batch C** |
| `/suppliers` | `SuppliersPage.tsx` | Add/Edit Supplier Modal, `ConfirmDeleteModal`, Supplier ledger | `viewer` read-only; `staff`/`admin` add/edit; `admin` delete | `suppliers`, `purchaseInvoices`, `paymentVouchers` | None | Yes (allowlisted) | **Batch C** |
| `/companies`, `/company`, `/companies/:id` | `CompaniesHubPage.tsx` | Edit Company Modal, View/Edit Invoice Modal, New Purchase Invoice Drawer, `QuickAddCompanyCard`, `ConfirmDeleteModal` | `viewer` read-only; `staff`/`admin` add/edit; `admin` delete | `companies`, `products`, `purchaseInvoices`, `delegates`, `suppliers` | PDF print | Yes (allowlisted) | **Batch C** |
| `/accounts`, `/payments` | `AccountsPage.tsx` | New Payment Voucher Modal, Ledger Detail | `viewer` read-only; `staff`/`admin` record voucher | `paymentVouchers`, `suppliers`, `stockOutInvoices`, `purchaseInvoices`, `returns` | PDF export/print | Yes (allowlisted) | **Batch D** |
| `/profit-loss`, `/reports`, `/analytics` | `ProfitLossPage.tsx` | `VisualReportModal` | `viewer` read-only (no cost/profit? check existing); `staff`/`admin` view | `stockOutInvoices`, `purchaseInvoices`, `returns`, `products`, `financialEntries` | PDF export/print, Excel export | No | **Batch D** |
| `/settings` | `SettingsPage.tsx` | `ConfirmDeleteModal`, Reset/Import modals | `viewer` read-only; `admin` update settings/import/export | `storeName`, `currency`, `expiryAlertDays`, `PUT /api/inventory/settings` | Excel import/export, JSON backup | Yes (allowlisted) | **Batch E** |
| `/owner/production-maintenance` | `MaintenancePage.tsx` | Clean-slate confirmation | `admin` only (permission denied for `viewer`/`staff`) | `GET /api/maintenance/summary`, `POST /api/maintenance/clean-slate` | None | No | **Batch E** |
| `/agent`, `/agent/approvals` | `AgentPage.tsx` | Approval detail | `viewer` read-only; `staff`/`admin` approve; `admin` kill-switch | Agent API `/api/agent/*` | None | No | **Batch E (tokens/primitives only)** |

### Unreferenced / Legacy Pages (Candidates for Step 5 Deletion)
- `src/pages/AnalyticsPage.tsx` (0 imports)
- `src/pages/ReportsPage.tsx` (0 imports, in allowlist)
- `src/pages/ReturnsPage.tsx` (0 imports)
- `src/pages/StockOutPage.tsx` (0 imports, in allowlist)

---

## 3. Per-Screen Behavior Checklists (per Role)

### Dashboard (`/`, `/dashboard`)
- **All roles (`viewer`, `staff`, `admin`):**
  - Switch date range (`7d`, `30d`, `90d`, `ytd`, `custom`) and see comparison vs previous equal period (percentage hidden when previous = 0).
  - View Sales Activity (invoices count, net sales, outstanding invoices, customer returns), Inventory Summary (in-hand qty, damaged+quarantined qty), Product Details (low stock, expiring, out of stock, all items + donut), Top Selling Items (with period select), Purchase Summary, Sales by Payment Status table, Needs Attention list.
  - Click any KPI card / alert link to navigate to the corresponding filtered list (`/inventory?status=low`, `/invoices`, etc.).
  - See loading skeleton, empty state, error state with retry, and last-updated timestamp.
- **`staff`, `admin`:** Also see gross profit & margin where allowed.
- **`viewer`:** Cost/profit figures omitted server-side.

### Batch A — Inventory (`InventoryPage`, `ProductNewPage`, `ProductDetailPage`, `ProductEditPage`, `MovementsPage`, `InventoryAuditPage`)
- **InventoryPage (`/inventory`):**
  - Search by name/code/barcode; filter by stock status (`all`, `available`, `low`, `out`, `expiring`, `expired`, `archived`), category, company.
  - Sort & paginate; view stock in cartons + pieces; view expiry badges.
  - `viewer`: read-only. `staff`/`admin`: navigate to `/products/new`, `/products/:id`, `/products/:id/edit`. `admin`: delete/archive product via `ConfirmDeleteModal`.
  - Export Excel / Export PDF / Print.
- **ProductNewPage (`/products/new`) & ProductEditPage (`/products/:id/edit`):**
  - `viewer`: Permission denied screen.
  - `staff`/`admin`: Fill all product fields (code, barcode, additionalBarcodes, name, brand, category, unit, piecesPerCarton, minStockLimit, costPrice, salePrice, wholesalePrice, location, supplier, expiryDate, batchNumber), scan barcode via camera or keyboard wedge, submit with Idempotency-Key.
- **ProductDetailPage (`/products/:id`):**
  - View product KPIs, batch/expiry breakdown, movement history, linked invoices.
  - `staff`/`admin`: adjust stock quantity, edit product. `admin`: delete product.
- **MovementsPage (`/movements`):**
  - Filter by movement type, date range, search; paginate; click reference to open `InvoiceViewModal`; export/print PDF.
- **InventoryAuditPage (`/inventory-audit`):**
  - View historical audits & open Audit Detail Modal.
  - `staff`/`admin`: start new audit, scan barcodes, enter counted quantities, confirm audit with warning modal (generates adjustment movements).

### Batch B — Sales & Returns (`QuickSellPage`, `UnifiedInvoicePage`, `InvoicesPage`, `SmartReturnsPage`)
- **QuickSellPage (`/quick-sell`):**
  - `viewer`: Permission denied.
  - `staff`/`admin`: keyboard-first & barcode-scanner POS flow, unit conversion (carton/piece), discount, payment status/method, double-submit protection, print thermal/A4 invoice.
- **UnifiedInvoicePage (`/invoices/new`, `/stock-out`):**
  - `viewer`: Permission denied on `/stock-out`.
  - `staff`/`admin`: create purchase or sales invoice, searchable product & company select, quick-add product/company, FEFO batch selection, discount allocation, payment status/method, print PDF.
- **InvoicesPage (`/invoices`):**
  - Filter by type (purchase / stock-out), payment status, date, search; view invoice in `InvoiceViewModal`; export Excel/PDF; `admin` delete invoice with `ConfirmDeleteModal`.
- **SmartReturnsPage (`/smart-returns`, `/returns`):**
  - `viewer`: Permission denied.
  - `staff`/`admin`: select customer or supplier return, check invoice eligibility, select disposition (`resaleable`, `damaged`, `quarantine`), refund/credit settlement, print return PDF.

### Batch C — Purchasing & Parties (`StockInPage`, `SuppliersPage`, `CompaniesHubPage`)
- **StockInPage (`/stock-in`):**
  - `viewer`: Permission denied.
  - `staff`/`admin`: receive goods with carton/piece conversion, batch & expiry fields, quick-add product/company, discount, payment, print receipt.
- **SuppliersPage (`/suppliers`):**
  - Search/list suppliers, balances, invoice counts. `staff`/`admin`: add/edit supplier. `admin`: delete supplier.
- **CompaniesHubPage (`/companies`, `/company/:id`):**
  - Browse companies/brands, view company detail hub (products, purchase invoices, delegates, ledger). `staff`/`admin`: quick-add/edit company, create purchase invoice drawer. `admin`: delete company/invoice.

### Batch D — Finance & Reports (`AccountsPage`, `ProfitLossPage`)
- **AccountsPage (`/accounts`, `/payments`):**
  - View party accounts (customers, suppliers, delegates) & payment vouchers; filter by direction/method; export/print PDF. `staff`/`admin`: create payment voucher with invoice allocation.
- **ProfitLossPage (`/profit-loss`, `/reports`, `/analytics`):**
  - View P&L summary, revenue, COGS, returns, expenses, margin, visual report modal, export PDF/Excel.

### Batch E — Settings & Remaining (`SettingsPage`, `MaintenancePage`, `AgentPage`, Shell)
- **SettingsPage (`/settings`):**
  - View store name, currency, expiryAlertDays. `admin`: update settings, import/export Excel & JSON backup, reset/clear operations.
- **MaintenancePage (`/owner/production-maintenance`):**
  - `admin` only: view DB summary, execute clean-slate reset with confirmation.
- **AgentPage (`/agent`, `/agent/approvals`):**
  - Tokens and primitives alignment only (redesign out of scope / Phase 4).
