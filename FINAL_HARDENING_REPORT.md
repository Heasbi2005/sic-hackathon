# Final hardening report — 3 November 2026

## Dashboard UX

Replaced the prior dashboard's fabricated samples, sales extrapolation, guessed profits and fabricated popularity with confirmed-invoice sales, actual inventory cost value and recorded stock movements. Five compact KPIs; working today/7-day/30-day/month filters; sales columns; category-value donut; inbound/outbound comparison; keyboard/touch-readable chart details; empty states; and stock alerts linking to filtered inventory. Arabic RTL and Cairo calendar boundaries are used. Historical cost is not stored on sales invoice items, so the dashboard deliberately does not claim an exact profit metric.

UI/UX Pro Max guidance was used for contrast, announced errors, responsive layout and accessible chart alternatives. No chart dependency was added. Stock expiry selection is shared between dashboard alerts and inventory filters.

## Reliability and data integrity

Resolved committed conflict markers in shared dialogs, navigation and inventory/audit pages. Local repository mutations now complete atomic file persistence before returning success, utilizing a Windows-resilient atomic file writer with retry-backoff and copy fallback to eliminate `EPERM` concurrency locks during rapid operations. Failed writes invalidate mutated memory, so subsequent reads use the saved snapshot. Corrupt database files fail closed rather than being replaced with seed data. API errors receive Arabic JSON feedback.

FEFO excludes expired, quarantined, depleted and invalid-date batches. Server validation checks eligible quantities and explicit batch capacity. Explicit batch reservations are preserved when mixed with automatic selection. Regression tests verify a rejected sale does not consume expired stock. Test user isolation was resolved in `user_service.test.ts` by ensuring clean state initialization across runs.

Prior phase fixes remain: repeated-line overselling rejection, fractional/non-finite quantity rejection, and stable invoice-modal hook ordering.

## Google Workspace

Kept the existing real Firebase authorization and persisted folder architecture. Prior live verification successfully connected the account, recognized existing folders, synchronized Sheets, and created both spreadsheet and JSON backup files. Sync writes now use one atomic Google Sheets batch and serialize cloud writes. Bursts of local changes coalesce into one background sync. Sync state/errors are exposed without blocking local refresh; visible sessions refresh status every 30 seconds. Detailed backend error logging remains on the server.

The updated cloud implementation was tested using mocked Google responses. A fresh live Google run during this final phase could not be completed because the signed-in browser-control tool repeatedly failed to initialize. Do not treat prior live success as verification of every later cloud change. Live attachment upload and disconnect/reconnect remain acceptance checks.

## PDF

The prior phase reproduced blank PDFs, corrected html2pdf clone positioning, reset inherited letter spacing for Arabic shaping, and separated download errors from the print action. Short and 100-row/four-page PDFs downloaded and were rendered for visual review, including first/final pages. The PDF dependency remains a large optional lazy-loaded chunk.

## Performance

- Main application JavaScript: about 1,625 KB before splitting, 431 KB after splitting (about 73% smaller, uncompressed).
- Pages load on demand with scoped skeletons; barcode, spreadsheet and PDF code are deferred.
- Product card/table views paginate at 24 items. Existing movement pagination remains.
- Dashboard aggregations are memoized; date formatting is reused; chart point count is capped by the selected period (at most 31).
- Synthetic selector profile: 10,000 products plus 20,000 invoices aggregated in 214 ms on this machine, producing 30 points. This measures aggregation, not complete browser rendering.
- Removed demo sign-in shortcuts and fake decorative barcode patterns. Production initial admin setup requires ADMIN_PASSWORD; newly seeded production viewers no longer receive a known default password. Existing accounts were not rotated.

## Verification

- Full automated suite: 157 tests passed across 58 suites, zero failures. Includes the explicit/expired-batch sale hardening, database corruption fail-closed protection, and session revocation tests.
- `npm run lint`: passed.
- `npm run build`: passed. Optional html2pdf size warning remains.
- Browser regression: 51 route/tab/viewport checks at 1440/768/375 px, with no overflow, console errors or failed requests. Admin and viewer restrictions, confirmation focus, mobile navigation and alerts were checked.
- Targeted browser test: confirmed totals, pending-invoice exclusion, period filtering, tooltips and alert navigation passed using disposable fixtures; fixtures were not persisted to the live application.
- Existing integration/production journey suites cover product writes, purchase/WAC, sales, returns, damage isolation, audit approval, RBAC, concurrency and duplicate invoice protection. These are automated API/business workflow checks; they are not an assertion that every UI workflow was manually exercised against live client data.

Reproduction: scripts/phase1-qa.mjs and scripts/phase3-dashboard-qa.mjs. Browser screenshots: %TEMP%/v-inventory-phase1-qa. Prior PDF samples: %TEMP%/v-inventory-phase2-pdf. Destructive regression tests ran in disposable data directories. Changes remain uncommitted.

## Remaining release acceptance

Recheck the new atomic sync, attachment upload and disconnect/reconnect with the signed-in Google account once browser control is available. Rotate existing demonstration credentials through the normal administrator flow before client delivery. Production JSON storage now favors durable acknowledgement over asynchronous writes; very large installations should measure write latency before scaling further. This report does not declare unconditional production sign-off while those acceptance checks remain open.
