# Expiry management and barcode workflow

Branch: `codex/expiry-barcode-workflow`. Earlier financial implementation changes were preserved in the working tree. No production records, credentials, deployment settings, or deployments were touched. Domain tests run against in-memory repositories; the full suite copies source into a temporary workspace with empty local data. Browser tests intercept all API calls with isolated fixtures.

## Implemented

- Shared Cairo-calendar expiry calculations distinguish expired stock from stock expiring within the configured window (30 days by default). Stable product/batch IDs deduplicate notifications. Remaining batches are authoritative; depleted lots never fall back to stale product-level dates.
- Expiry notifications coexist with low-stock notifications in the header, dashboard and inventory filters. Product detail uses the earliest remaining dated lot. The existing quick-sale 90-day informational tier remains, while expiry radar and notification eligibility use the configured alert window.
- Administrators configure the alert window in General Settings (0–3650 days). It persists through existing settings storage and Google Sheets synchronization; JSON backups include it. Alerts recalculate when stock/configuration changes and when the Cairo day changes, checked every 30 seconds while the app is open.
- Product creation accepts actual expiry and batch information without seeded dates, quantities, companies or financial figures. Existing supported fields remain editable. Primary/alias/GTIN-equivalent duplicate codes are validated on the server for both create and edit/link operations.
- Receiving and company purchase invoice forms expose expiry and lot fields. GS1 scans prefill only encoded data. Expiry-only receipts receive an internal tracking ID, not an invented external lot number. Conflicting expiry dates on the same received lot are rejected atomically.
- Opening dated stock is tracked in its original lot. Direct stock issues, adjustments and audit confirmations update remaining batch quantities. Customer returns restore recorded original batch allocations and expiry; uncertain legacy returns remain quarantined rather than receiving a guessed expiry.
- Unknown scans open `/products/new` directly with the barcode and supported GS1 metadata. The old `/inventory/new` route also resolves to Add Product. Router paths and query parameters are handled consistently.
- Camera/manual-modal scans and direct keyboard/USB scans share product lookup. Basic EAN/UPC codes never acquire prices or dates. A generic URL with a date-like query is not treated as GS1 without the required GTIN path.
- Invoice/receiving/audit/return drafts are saved only when leaving for scanned-product creation. Save returns to the original workflow and selects the created product; Cancel restores the draft. A selected zero-stock product remains visible, while stock validation prevents overselling. Explicit barcode-link screens retain their original linking behavior.
- Lookup failures remain errors, rather than being mistaken for unknown products.

## Verification

Final results: **193 isolated tests passed plus the Worker integration test**, both TypeScript checks passed, production build passed, and the fixture-only desktop/mobile browser verification passed. `git diff --check` passed.

- Seven focused unit tests: batch alert deduplication/depletion, configurable ranges, Cairo boundaries and missing/invalid dates, basic versus GS1 metadata, safe return paths, cross-alias barcode duplicates, receiving conflicts, stock issues, returns and adjustments.
- Full isolated test suite and Worker integration test, including persisted expiry setting validation.
- Both TypeScript checks and production build.
- `scripts/verify-expiry-barcode-ui.mjs`: known and unknown hardware input, manual scanner modal with GS1, Add Product metadata, actual entered prices, no invented dates/quantity, saved-product selection, invoice customer/row draft restoration, cancelled receiving draft restoration, Arabic RTL at desktop/390px mobile widths, and expiry/low-stock notifications together. API responses are fixtures; no production network mutations are possible.

## Changed modules for this mission

- `src/utils/expiry.ts`, `src/utils/barcodeWorkflow.ts`, `src/utils/useScannerWorkflow.ts`: shared calculations, route building and draft restoration.
- `src/utils/barcodeParser.ts`, `src/utils/dashboard.ts`, `src/utils/financialEngine.ts`: supported metadata parsing, consistent expiry flags and Cairo sellability cutoff.
- `server/inventoryRepository.ts`, `server/main.ts`, `server/worker.ts`: duplicate/date validation, batch synchronization and validated expiry settings.
- `src/router/Router.tsx`, `src/App.tsx`: query-aware routing and Add Product route compatibility.
- `src/context/InventoryContext.tsx`, `src/components/layout/Header.tsx`: shared expiry configuration/alerts, lookup error handling and backup configuration.
- `src/components/scanner/BarcodeScanner.tsx`, `src/components/common/ReceiptExpiryFields.tsx`: raw supported scan metadata, explicit link mode and expiry entry controls.
- `src/pages/ProductNewPage.tsx`, `src/pages/ProductEditPage.tsx`, `src/pages/ProductDetailPage.tsx`: accurate defaults, scanned-product return flow and batch-aware expiry display.
- `src/pages/StockInPage.tsx`, `src/pages/CompaniesHubPage.tsx`, `src/pages/QuickSellPage.tsx`, `src/pages/StockOutPage.tsx`, `src/pages/InventoryAuditPage.tsx`, `src/pages/ReturnsPage.tsx`: receipt metadata and preserved scanning workflows.
- `src/pages/InventoryPage.tsx`, `src/pages/DashboardPage.tsx`, `src/pages/SettingsPage.tsx`: consistent filtering, counts and configurable window.
- `tests/unit/expiry_barcode_workflow.test.ts`, `tests/worker-runtime.test.ts`, `scripts/verify-expiry-barcode-ui.mjs`: regression and browser evidence.

## Limits

Physical camera hardware and live Google accounts were not exercised; camera decoding still uses the existing html5-qrcode library, and its manual modal path was exercised locally. Legacy missing expiry dates remain unknown and cannot be inferred from basic barcodes. Notifications are in-app; no background/push notification service is introduced. Scanner drafts use session storage in the same browser tab. The build retains the existing PDF/XLSX chunk-size warning.
