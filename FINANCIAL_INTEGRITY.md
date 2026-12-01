# Financial integrity implementation

Branch: `codex/financial-inventory-integrity`. No deployment, credentials, production records, or deployment settings were changed. Existing JSON/Google Sheets architecture is retained; new record fields and the V2_financialEntries worksheet are additive. No existing rows or tables are destructively migrated.

## Changes

- Purchase line and invoice discounts now flow into recorded inventory WAC, sale cost snapshots, supplier credits, and cancellation values. Net invoice discount allocation conserves cents.
- New sales snapshot WAC and final discounted line revenue. Subsequent catalog price changes cannot rewrite historical gross profit. Losses remain negative. Legacy sales without historical cost show profit as unavailable.
- Customer/supplier partial refunds use cumulative rounding of original discounted line totals; all partial refunds together equal the original line amount.
- Return links validate both the invoice and the exact product/item. Fractional quantities and invalid links are rejected without mutations.
- Sale cancellations restore recorded batch allocations and inventory value and remove associated sale movements. Invoices with returns cannot be cancelled until their returns are reversed. Return cancellation restores return eligibility and reverses batch allocations.
- Purchase cancellation rejects insufficient stock and reverses batch balances. Purchase cost edits with sales history are blocked to preserve recorded financial history.
- Domain operations defer nested audit writes and save once. Validation failures and persistence exceptions restore the complete transaction snapshot. The existing Worker queue, operation-key deduplication and journaled atomic Sheets writes remain in place.
- Receipt entry defaults to cartons. Dispatch already defaulted to cartons; guessed 24-piece packs and invented sale-price fallbacks were removed. Quick-sale product selection starts at one actual carton when a pack is recorded; piece controls remain available.
- Gross-profit reporting uses actual invoice totals, recorded costs, and refunds. Dashboard sales reverse customer refunds on the refund date. Product valuation, sales revenue, and profit remain separate.
- Paid supplier invoices are no longer reported as outstanding debt. Partial-payment balances without actual amounts display as unavailable.
- Unlinked stock returns do not create an assumed financial refund using current catalog prices.

## Verification

Run `npm run lint`, `npm test`, and `npm run build`. `npm test` copies the source into a temporary workspace with an empty data directory and runs serial suites; the Worker suite uses local fixtures. The new `tests/unit/financial_integrity.test.ts` uses in-memory repositories only.

New regression coverage includes discounted carton receipt/sale/partial return reconciliation, historical profit after price changes, supplier return reversal, invalid links, cent conservation, negative and unavailable profit, dashboard refunds, persistence rollback, unlinked stock-only returns, and purchase discount edits/cancellation.

## Actual payment and cash ledger

The Financial Summary page now accepts actual dated customer/supplier payments, historical payment receipts, cash refunds, operating expenses, and a confirmed opening cash balance. Entries have immutable operation IDs and persist in JSON or the new additive V2_financialEntries Google worksheet. Worker requests retain durable idempotency and local API requests deduplicate financial entries by operation ID. Overpayments, excess refunds, conflicting retries, invalid amounts and future entries are rejected atomically. Customer/supplier return credits change outstanding balances; actual refunds change cash only when explicitly recorded.

Cash movement, cash balance, revenue, COGS, gross profit, operating expenses and net profit are shown separately. Cash balance remains unavailable until opening cash is recorded. Net profit remains unavailable until the user explicitly confirms all operating expenses for the full displayed reporting period have been recorded; later sales/returns/expenses invalidate that confirmation. Company detail/list balances use the same accounting calculation, including partial payments and negative balances for credits/refunds. The existing company invoice form now persists the actual partial paid amount it previously collected without saving.

The invoice paid status is the legacy record of full payment; its cash movement uses the invoice date. If exact historical cash timing differs, reconstruct the actual receipts before relying on a dated cash balance. Legacy partial status without an amount stays unavailable until actual historical payments are entered. Financial entries block destructive invoice edits/deletions; use the original invoice return and actual cash-refund flow to reverse settled transactions.

## Verification results and remaining risks

The isolated suite passed 186 tests plus the Worker test. Thirteen new in-memory regression tests cover financial/inventory reconciliation. Type checks, the production build and the isolated desktop/mobile browser checks passed. Worker coverage includes concurrent duplicate payment requests, persisted ledger rows and overpayment rejection. `scripts/verify-financial-ui.mjs` checks an isolated expense form, operation ID, no browser errors and desktop/mobile overflow using installed Microsoft Edge; all API responses are local fixtures.

Legacy invoices cannot acquire missing historical COGS automatically. Historical cost must be recovered from trustworthy source records. Unlinked returns retain stock workflows without inventing financial refunds. Returned batches without historical allocation are quarantined for verification. Real expenses and opening cash must be entered by the user. The ledger represents one aggregate cash account; bank/cash account reconciliation and multiple currencies are outside this implementation.

Existing Google/print/auth tests use local fixtures; no live production browser or Google account validation was performed. The production Worker persists new ledger/snapshot fields generically. The older Express Workspace export still uses its pre-existing report worksheets; its JSON backup retains full data, including new financial entries. Build reports existing large PDF/XLSX chunks.

## Changed files

- `server/inventoryRepository.ts`: authoritative costs, stock/return reversal, atomic persistence, local retry journal, financial entry validation.
- `server/google.ts`, `server/worker.ts`, `server/main.ts`: additive financial storage and authenticated accounting endpoints, request idempotency.
- `src/utils/invoice.ts`, `src/utils/financialSummary.ts`, `src/utils/accounting.ts`, `src/utils/dashboard.ts`: conserved discounts/refunds, historical gross profit, losses, cash and balances.
- `src/types/inventory.ts`, `src/context/InventoryContext.tsx`: additive cost, batch, payment and ledger models/state.
- `src/components/FinancialLedger.tsx`: actual payments, cash refunds, expenses, opening cash and completeness confirmation.
- `src/pages/CompaniesHubPage.tsx`, `src/pages/ProfitLossPage.tsx`, `src/pages/DashboardPage.tsx`: consistent balances/profit/refunds; actual partial payment persistence; removal of guessed financial defaults.
- `src/pages/StockInPage.tsx`, `src/pages/StockOutPage.tsx`, `src/pages/QuickSellPage.tsx`: carton entry, recorded packs/costs and user-defined prices.
- `tests/unit/financial_integrity.test.ts`, `tests/worker-runtime.test.ts`, `scripts/verify-financial-ui.mjs`: reconciliation, persistence/concurrency and browser verification.
- `FINANCIAL_INTEGRITY.md`: delivery details, verification and historical-data limitations.
