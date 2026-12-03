# V-Inventory — Intelligent Inventory & Distribution Management System

> **Version:** V2.0 · **Owner/Manager:** Eng. Wael Bahansi · **Built by:** AI Village (all rights reserved, 2026) · **Grade:** FMCG Enterprise  
> **Production:** https://v-inventory-sys-v2.sayedtag01000.workers.dev

V-Inventory is an advanced, full-stack inventory, supply-chain, point-of-sale and profitability platform built for **FMCG (Fast-Moving Consumer Goods)** wholesalers and distributors in the Egyptian/Arab market. It combines a fast, RTL Arabic React interface with a strict financial/math engine (penny-precise), FEFO batch tracking, an anti-loss sales guardrail, discount-locked returns, and a hybrid storage layer (local JSON/Excel + Google Sheets/Drive).

---

## Run on Supabase (branch `supabase-migration`)

The app now uses **Supabase** for login (email + password), data (Postgres, one store per tenant with RLS) and files (Storage bucket `documents`). Google Sheets/Drive and Google login are no longer used by this version.

**Database setup from code (Prisma)**: set `DIRECT_URL` to your Postgres session
connection in `.env` or `.env.local`. If `supabase/schema.sql` is already installed, run
`npm run db:baseline` once. Then run `npm run db:migrate` to apply the agent SQL
migrations, and `npm run db:generate` for client types. For a fresh Supabase
project, skip the baseline command. See [prisma/README.md](prisma/README.md) for
connection settings, models and migration commands.

**Run locally**
```bash
npm install
cp .env.example .env.local   # then fill in the 3 values from Supabase → Project Settings → API Keys
npm run dev                  # http://localhost:3000
```
Open the app, choose **حساب ومتجر جديد**, enter a store name, email and password. The first login creates the store and makes you its owner. For quick local testing you can turn off email confirmation in Supabase → Authentication → Sign In / Providers → Email → "Confirm email".

**Deploy on Vercel**: import the repo, keep the defaults (`vercel.json` runs `npm run build:vercel`), and set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` in Project → Settings → Environment Variables. The build puts the Vite site and one Node function for `/api/*` into `.vercel/output`.

**AI actions** wait for a person: `POST /api/ai/pending-actions` stores an action prepared by the AI, `POST /api/ai/pending-actions/:id/approve` runs it through the same deterministic engine as the screens, `/reject` discards it.

Code: `server/supabase/api.ts` (all routes), `server/supabase/store.ts` (load/save per store), `server/dev.ts` (local), `server/vercel-handler.ts` + `scripts/build-vercel.mjs` (Vercel). The older Cloudflare Worker (`npm run dev:worker`) is kept untouched for reference.

---

## Table of contents

1. [Overview](#overview)
2. [Tech stack](#tech-stack)
3. [Architecture](#architecture)
4. [Features](#features)
5. [Pages & routes](#pages--routes)
6. [Roles & permissions (RBAC)](#roles--permissions-rbac)
7. [Design system](#design-system)
   - [Color palette](#color-palette)
   - [Typography](#typography)
   - [Radius, elevation & motion](#radius-elevation--motion)
8. [Business logic](#business-logic)
   - [Precision money (cents)](#precision-money-cents)
   - [Unit & pack conversion](#unit--pack-conversion)
   - [Purchase invoices & pro-rata discount distribution](#purchase-invoices--pro-rata-discount-distribution)
   - [Weighted Average Cost (WAC)](#weighted-average-cost-wac)
   - [Sales & anti-loss guardrail](#sales--anti-loss-guardrail)
   - [Discount-locked returns](#discount-locked-returns)
   - [FEFO batch expiration](#fefo-batch-expiration)
   - [Reorder alerts](#reorder-alerts)
   - [Stock status & metrics](#stock-status--metrics)
   - [Inventory audits](#inventory-audits)
   - [Commercial margin simulator](#commercial-margin-simulator)
9. [Data model](#data-model)
10. [Runtime & data](#runtime--data)
11. [Google resources](#google-resources)
12. [Commands](#commands)
13. [Migration & backup](#migration--backup)
14. [Operational notes](#operational-notes)
15. [Testing](#testing)

---

## Overview

- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4, RTL Arabic-first (`dir="rtl"`), lazy-loaded pages with skeletons.
- **Backend:** Cloudflare Worker (`server/worker.ts`) in production; legacy Express adapter retained for regression tests.
- **Storage:** Google Sheets (authoritative, `V2_` prefixed tabs) + Google Drive (private uploads/backups) + Durable Object serialization; local JSON for dev/tests.
- **Auth:** Google authorization-code login with PKCE, nonce/state verification, verified Google JWTs, opaque 7-day HttpOnly/Secure/SameSite cookie; strict single-owner access.
- **Financial integrity:** cent-based money, WAC, pro-rata invoice discount distribution, penny adjustment to the largest line, FEFO, anti-loss guardrail, discount-locked returns.

---

## Tech stack

**Frontend**
- React 19.0.1 + TypeScript 7
- Tailwind CSS v4.3.3 (`@tailwindcss/vite`)
- Vite 8.3.0
- Lucide React 0.546 (icons), Motion 12 (animations)
- `html2pdf.js` 0.14 (PDF export), `xlsx` 0.18.5 (Excel export)
- `html5-qrcode` 2.3.8 (barcode/QR scanner)

**Backend / runtime**
- Cloudflare Workers + Wrangler 4
- Node.js ≥ 22 (`.node-version` / `.nvmrc`)
- TypeScript (`tsx`, `esbuild`)
- `jose` 6.2.15 (JWT verification)
- `cookie-parser`, `dotenv`

**Testing**
- Node built-in test runner via `tsx`, Playwright 1.64.1
- Miniflare 4 (Worker runtime under workerd)

---

## Architecture

```
Client (React 19 + Tailwind v4 + Vite)
  └─ Router (client-side, history API)
       └─ InventoryContext (global state)
            └─ API client (src/services/api.ts)
                 └─ Worker (server/worker.ts) — same origin /api
                      ├─ Auth middleware (Google PKCE, owner check, cookie)
                      ├─ RBAC (admin / viewer)
                      ├─ Financial engine (src/utils/financialEngine.ts)
                      └─ Storage layer
                           ├─ Durable Object (serialization, journal, idempotency)
                           ├─ Google Sheets (authoritative tables, V2_ prefix)
                           └─ Google Drive (private uploads & backups)
```

- One Durable Object serializes all application operations; each stock operation writes its related rows + idempotency record in a single Sheets batch.
- A temporary durable journal recovers ambiguous Google write failures before processing another request.
- Durable Object storage holds hashed session IDs and the server Google refresh token; the OAuth client secret is a Cloudflare secret and never reaches the frontend.

---

## Features

### Core pillars

1. **Companies & Stock Hub**
   - Suppliers/companies management (brands, manufacturers, distributors) with contact, phone, city, categories.
   - Sales delegates with company link, route, vehicle plate, phone.
   - Dual unit system: carton vs. piece, `piecesPerCarton`, input in either unit with automatic conversion.
   - Batch tracking (FEFO): batch number, production date, expiry date, supplier, purchase invoice link, received/remaining quantity, unit cost, status.
   - Quarantine/damaged isolation: `damagedQuantity` fully separated from sellable stock.

2. **Quick Sell & Anti-Loss Guardrail**
   - Fast cashier POS: add products by barcode or smart search, sell by piece or carton, wholesale/retail prices.
   - Hard block on selling below true net cost (`C_net`); attempts to discount beyond margin stop the operation and require admin approval.
   - Advanced discounts: percentage or fixed per line + additional invoice-level discount.

3. **Smart Returns Engine**
   - Customer returns (back to stock or damaged) and supplier returns (deduct stock, record credit).
   - Discount-locked returns: refund rate locked to the historical net selling/buying rate, preventing invisible losses.
   - Disposition routing: resaleable → active stock; damaged → damaged store; quarantine → held.

4. **Financial Engine & P&L**
   - Cent-based (penny) arithmetic to avoid JS float drift.
   - Weighted Average Cost (WAC) on new receipts.
   - Pro-rata invoice discount distribution across lines.
   - Floating commercial-margin simulator widget (break-even analysis).

### Additional modules

- **Inventory Audit:** daily/weekly/monthly/custom cycles, compares book vs. counted stock, surplus/shortage reports, auto-update balances on approval.
- **Reorder alerts:** smart deficit calculation in pieces and cartons with estimated reorder cost.
- **Stock movements log:** every inbound/outbound/audit/return with reference, performer, timestamp (seconds).
- **Printing & invoices:** professional invoices for thermal printers and A4, commercial/tax compliant.
- **Dashboard & analytics:** financial KPIs, stock value, top movers, top suppliers; confirmed-invoice sales, actual inventory cost value, real movements; period filters (today/7d/30d/month).
- **Settings:** JSON/Excel exports, private Drive attachments, Drive backups, Google Workspace connection, user management.
- **Barcode scanner:** camera-based EAN-13/UPC/QR reading.
- **Companies hub:** brands, manufacturers, distributors, delegates in one place.

---

## Pages & routes

| Route | Page | Access |
|---|---|---|
| `/login` | Login | Public |
| `/` , `/dashboard` | Dashboard | All |
| `/companies` | Companies hub | All |
| `/stock-in` | Receive goods (stock in) | Admin |
| `/quick-sell`, `/stock-out` | Quick sell / stock out | Admin |
| `/invoices` | Invoices | All |
| `/inventory-audit`, `/audit` | Inventory audit | All (write admin) |
| `/smart-returns`, `/returns` | Smart returns | Admin |
| `/inventory` | Products & stock | All |
| `/products/new` | New product | Admin |
| `/products/:id` | Product detail | All |
| `/products/:id/edit` | Edit product | Admin |
| `/movements` | Stock movements | All |
| `/suppliers` | Suppliers | All |
| `/profit-loss`, `/reports`, `/analytics` | Financial summary | All |
| `/settings` | Settings | All (admin actions) |

Viewers are blocked from write routes (`/products/new`, `/products/:id/edit`, `/stock-in`, `/stock-out`, `/quick-sell`, `/smart-returns`, `/returns`) and see a "read-only permission" screen.

---

## Roles & permissions (RBAC)

- **Admin:** full control over purchasing, issuing, pricing, audit, users.
- **Viewer:** read-only browsing and reports; no mutations.
- Session protection, rate limiting & lockout against brute force.
- Single-owner Google auth: only the verified owner email can authenticate; every protected route re-verifies server-side; other accounts get HTTP 403 with no session or Google resource creation.

---

## Design system

The UI is Arabic-first RTL with a single indigo brand and semantic status colors. Raw Tailwind color scales (slate/indigo/emerald/rose/amber/blue/purple/red) are remapped onto the brand palette in `src/index.css`, so no screen can drift off-palette.

### Color palette

**Semantic tokens**

| Token | Hex | Usage |
|---|---|---|
| `--color-app-bg` | `#F5F6FA` | Page background |
| `--color-app-surface` | `#FFFFFF` | Cards/surfaces |
| `--color-app-text` | `#151D3B` | Primary text |
| `--color-app-muted` | `#69738D` | Secondary text |
| `--color-app-border` | `#DDE3F0` | Borders |
| `--color-brand` | `#5148D8` | Brand primary (indigo) |
| `--color-brand-hover` | `#433BBF` | Brand hover |
| `--color-brand-subtle` | `#EEF0FF` | Brand subtle background |
| `--color-status-success` | `#159B62` | Success |
| `--color-status-success-bg` | `#EAF7EE` | Success background |
| `--color-status-warning` | `#D99A35` | Warning |
| `--color-status-warning-bg` | `#FDF6E9` | Warning background |
| `--color-status-error` | `#DC5252` | Error |
| `--color-status-error-bg` | `#FDF0F0` | Error background |
| `--color-status-info` | `#5148D8` | Info (= brand) |
| `--color-status-info-bg` | `#EEF0FF` | Info background |

**Slate scale (neutrals)**

| Step | Hex |
|---|---|
| 50 | `#F7F8FC` |
| 100 | `#F0F2F8` |
| 200 | `#DDE3F0` |
| 300 | `#C6CEE0` |
| 400 | `#8690A8` |
| 500 | `#69738D` |
| 600 | `#4F5873` |
| 700 | `#363E5A` |
| 800 | `#232B48` |
| 900 | `#151D3B` |
| 950 | `#0E1430` |

**Indigo/Blue/Purple scale (brand)**

| Step | Hex |
|---|---|
| 50 | `#EEF0FF` |
| 100 | `#E1E4FF` |
| 200 | `#C9CDFA` |
| 300 | `#A9AEF4` |
| 400 | `#8379E8` |
| 500 | `#6A62E0` |
| 600 | `#5148D8` |
| 700 | `#433BBF` |
| 800 | `#372F9C` |
| 900 | `#2B2679` |
| 950 | `#1D1A52` |

**Emerald scale (success)**

| Step | Hex |
|---|---|
| 50 | `#EAF7EE` |
| 100 | `#D5EFDF` |
| 200 | `#AEE0C4` |
| 300 | `#7DCBA3` |
| 400 | `#45B484` |
| 500 | `#159B62` |
| 600 | `#128A56` |
| 700 | `#0F7048` |
| 800 | `#0C5A3A` |
| 900 | `#094830` |
| 950 | `#052B1D` |

**Amber scale (warning)**

| Step | Hex |
|---|---|
| 50 | `#FDF6E9` |
| 100 | `#FAEACB` |
| 200 | `#F3D6A0` |
| 300 | `#EBBF70` |
| 400 | `#E2AA4D` |
| 500 | `#D99A35` |
| 600 | `#B97F22` |
| 700 | `#946619` |
| 800 | `#735014` |
| 900 | `#5C4010` |

**Rose/Red scale (error)**

| Step | Hex |
|---|---|
| 50 | `#FDF0F0` |
| 100 | `#FAE1E1` |
| 200 | `#F4C2C2` |
| 300 | `#EC9C9C` |
| 400 | `#E57777` |
| 500 | `#DC5252` |
| 600 | `#C94242` |
| 700 | `#A83535` |
| 800 | `#862C2C` |
| 900 | `#6B2424` |

### Typography

- **Sans:** `IBM Plex Sans Arabic`, `Cairo`, system-ui, sans-serif (`--font-sans`).
- **Mono (tabular):** `IBM Plex Sans Arabic`/`Cairo` (Arabic glyphs + tabular figures) (`--font-mono`).
- Base font size: `15px` root, body `0.925rem`; line-height `1.5`; letter-spacing `-0.01em`.
- Tabular numerals (`font-variant-numeric: tabular-nums`) on `td`, `th`, `.tabular-nums`, `.font-mono`.
- Identifiers (invoice/movement numbers, SKUs, barcodes) use `.ltr-id` (LTR isolated, right-aligned) inside RTL text.
- Numbers formatted as Western/English digits (`en-US` locale with `u-nu-latn`).

### Radius, elevation & motion

- Radius: controls `8px`, surfaces `12px` (`--radius-xl/2xl/3xl = 0.75rem`). Nothing rounder.
- Elevation: borders do the work; subtle shadows `--shadow-2xs … --shadow-2xl` (slate-900 based, low opacity).
- Focus ring: `2px solid #5148D8`, offset `2px` on `:focus-visible`.
- Reduced motion respected (`prefers-reduced-motion`).
- Scrollbars: 6px, slate-200/300 thumb.

---

## Business logic

### Precision money (cents)

- All money converted to integer cents via `decimalToCents` (supports numbers, strings, Arabic-Indic digits `٠-٩`, Persian `۰-۹`, Arabic decimal separators `٫،`, thousands separators).
- `centsToMoney` converts back; `multiplyMoneyByQuantity` for exact multiplication; `calculateDiscountCents` for discount in cents.
- Rounding: `roundMoney` (2 decimals), `roundRate` (4 decimals for unit costs).
- Money is never accumulated as floats.

### Unit & pack conversion

- `toTotalPieces(cartons, loosePieces, piecesPerCarton) = cartons × pack + loosePieces`.
- `toCartonsAndPieces(totalPieces, pack)` splits into `{ cartons, loosePieces }`.
- `calculatePackagePurchase` resolves a line in carton mode or piece mode; auto-falls back to pieces when carton data is incomplete. No default pack size is ever assumed.

### Purchase invoices & pro-rata discount distribution

- Each line: `grossLineTotal = pieces × baseUnitPrice`; line discount (percent or fixed) → `subTotalAfterLineDiscount`.
- Invoice discount (percent or fixed) distributed **pro-rata** across lines by their share of `subTotalBeforeInvoiceDiscount`.
- Penny discrepancy allocated to the **highest-value line** so totals match exactly.
- Final per-line: `finalNetLineTotal`, `finalNetUnitPrice` (= `C_net`, the true net cost per piece), `effectiveTotalDiscountPercent`.
- `C_net` is the cost basis used by the sales guardrail.

### Weighted Average Cost (WAC)

```
WAC_updated = ((Q_old × WAC_old) + (Q_new × C_net,new)) / (Q_old + Q_new)
```
Implemented in `calculateWeightedAverageCost`. Applied when receiving new inventory.

### Sales & anti-loss guardrail

- Per line: gross, line discount, invoice discount → `finalNetUnitPrice` (= `P_net_sell`).
- Profit: `unitProfit = P_net_sell − unitCostWAC`; `lineProfit = unitProfit × pieces`; `profitMarginPercent = lineProfit / finalNetLineTotal`.
- Guardrail:
  - If `P_net_sell < unitCostWAC` → status `loss`, hard block (admin approval required): "⚠️ تحذير خسارة! صافي البيع بعد الخصم ... أقل من صافي تكلفتك الفعلية ...".
  - Else if `P_net_sell < baseBuyPrice` → status `supplier_discount_dependent`: selling below supplier base price, relying on supplier discount only.
  - Else `profitable`.
- Server also validates aggregate quantities across repeated product lines and rejects fractional/non-finite pieces before changing inventory.

### Discount-locked returns

**Customer return** (`calculateDiscountLockedCustomerReturn`):
- Eligible pieces capped by `originalSoldPieces − alreadyReturnedPieces`.
- Refund locked to historical `originalNetUnitPrice` (`P_net_sell,orig`), never base price: `totalRefundAmount = eligiblePieces × lockedNetUnitPrice`.
- `profitAdjustmentAmount = −eligiblePieces × originalUnitProfit` (reverses originally earned profit).
- If disposition `DAMAGED_LOSS`: `damagedLossAmount = eligiblePieces × costAtSale`.

**Supplier return** (`calculateDiscountLockedSupplierReturn`):
- Credit locked to original net buy cost: `totalSupplierCredit = pieces × lockedNetUnitCost`.
- `reversedDamagedLossAmount = totalSupplierCredit` if returned from damaged quarantine (cancels prior damaged loss).

### FEFO batch expiration

- `calculateShelfLifeStatus` tiers: `expired` (past date), `critical` (≤30 days), `warning` (≤90 days), `safe` (>90 or undetermined).
- `isBatchSellable`: remaining > 0, status not depleted/quarantine/expired, expiry date ≥ today (or no expiry).
- `findBestFEFOBatch`: filters sellable batches, sorts by expiry ascending (batches with expiry first).
- FEFO excludes expired, quarantined, depleted and invalid-date batches; explicit batch reservations preserved when mixed with automatic selection.

### Reorder alerts

- Triggered when `currentQuantity ≤ minStockLimit` (or ≤ 0).
- Urgency: `out_of_stock` (qty ≤ 0), `critical` (qty ≤ 35% of limit), otherwise `warning`.
- `deficitPieces = max(0, limit − qty)`; `deficitCartons = ceil(deficitPieces / pack)`.
- Suggested order: target `max(limit×2, limit + pack)`; `neededPieces = max(pack, target − qty)`; `suggestedOrderCartons = max(1, ceil(neededPieces / pack))`; `suggestedOrderPieces = cartons × pack`.
- `estimatedReorderCost = suggestedOrderPieces × costPrice`.
- Sorted: out-of-stock first, then critical, then warning; ties broken by lowest ratio.

### Stock status & metrics

- `determineStockStatus`: `out_of_stock` if qty ≤ 0; `low_stock` if qty ≤ minStockLimit; else `available`.
- `calculateStockMetrics`: totals, low/out counts, valuation (qty × costPrice), damaged count.
- Customer return disposition updates saleable/damaged stock accordingly; quarantine holds without adding to either.

### Inventory audits

- Period types: daily/weekly/monthly/custom with start/end dates.
- Per item: expected (book) vs. counted quantity, difference, valuation difference (diff × costPrice), status matched/surplus/shortage.
- Totals: expected pieces, counted pieces, surplus/shortage pieces, net difference, surplus/shortage valuation, net valuation.
- Status: draft / confirmed (applied to balances) / cancelled. Confirmed updates balances; deletion of drafts supported.

### Commercial margin simulator

- `simulateMarginAndBreakEven` (floating widget): net cost per piece/carton after item + invoice supplier discounts; net sell after customer discount; profit per piece/carton; margin %; max allowed customer discount before break-even; status profitable/supplier_discount_dependent/loss.

---

## Data model

Key entities (see `src/types/inventory.ts`):

- **Product** + **ProductBatch** (id, code, barcode, additionalBarcodes, name, brand, category, unit, inventoryBaseUnit, purchaseUnit, sellingUnit, piecesPerCarton, quantity, damagedQuantity, minStockLimit/reorderPoint, costPrice, defaultDiscountPercent, salePrice, wholesalePrice, location, supplier, expiry, batches, status, timestamps).
- **StockMovement** (type: stock_in/stock_out/initial/adjustment/customer_return/supplier_return, product, qty, previousStock, newStock, unitCost, reference, party, batch, notes, performedBy, timestamp).
- **InventoryReturn** (direction customer/supplier, disposition resaleable/damaged/quarantine, original invoice/item/price/discount refs, net refund rate, total refund, status confirmed/pending).
- **PurchaseInvoice** + **PurchaseInvoiceItem** (supplier, delegate, date, items with carton/piece modes, prices, discounts, batch/expiry, payment status, status).
- **StockOutInvoice** + **StockOutInvoiceItem** (customer, items, subtotal, discounts, invoice discount, additional charges, final total, payment status, status).
- **Supplier**, **CompanyRecord**, **SalesDelegate**.
- **InventoryAuditRecord** + **InventoryAuditItem**.
- **AppUser** (role admin/viewer, status active/deactivated/invited).
- **GoogleWorkspaceStatus**, **SheetsHealthStatus**.

Identifiers: products `PRD-xxx`, batches `BATCH-xxx`, audits `AUD-xxx`; new identifiers use UUIDs; existing identifiers preserved during migration.

---

## Runtime & data

- `server/worker.ts` is the deployed backend; static assets and `/api` share the same origin.
- Google authorization-code login uses PKCE, nonce/state verification, verified Google JWTs, opaque 7-day HttpOnly/Secure/SameSite cookie.
- Strict single-owner access: only the verified email in `AUTHORIZED_OWNER_EMAIL` (fallback `AUTHORIZED_EMAILS`) can authenticate. Every protected route re-verifies the owner server-side. No sign-up/invite/second account; other Google accounts receive HTTP 403 without session or Google resource creation.
- First owner login without a stored refresh token auto-requests offline access, creates/reuses required Sheets tabs and Drive folders, stores refresh token in encrypted Durable Object storage.
- Google Sheets authoritative for inventory, invoices, movements, returns, suppliers, companies, delegates, audits, user authorization, file metadata. Invoice/audit items and product batches have separate worksheets and stable IDs.
- Google Drive stores private uploads and backups; files stay private; links require the appropriate Google account. Uploads limited to 5 MB and supported document/image types.
- One Durable Object serializes application operations; each stock operation writes related rows + idempotency record in one Sheets batch; temporary durable journal recovers ambiguous Google write failures.
- Durable Object storage holds hashed session IDs and server Google refresh token; OAuth client secret is a Cloudflare secret; Google credentials never returned to frontend.
- Perform inventory changes through the application; its serialization cannot lock out independent manual edits in Google Sheets.
- Legacy Express/filesystem adapter remains for regression tests; excluded from Worker import graph and production build; browser no longer uses password/Firebase auth paths.

---

## Google resources

- Spreadsheet: `1O7PxfTppw-uXlPEhkbh3jVyTQ2o-s8vh3z3fMYOtIsY`
- Drive root: `113R2V0kMKz5F8ChYRzDDwVqCUcnV3ZxV`
- Google project: `v-inventory-72e21`
- OAuth client: **V-Inventory Cloudflare Production**
- Callback: `https://v-inventory-sys-v2.sayedtag01000.workers.dev/api/auth/callback`
- Authorized owner: `vinventorywael@gmail.com`

Resource IDs are configuration, not credentials. Existing workbook tabs and Drive folders preserved. Application tables use `V2_` prefix. Project published as **In production**; sensitive Sheets scope unverified, so Google may show a warning during the owner's one-time integration-consent flow. Later logins request only identity scopes because the refresh token is stored server-side.

---

## Commands

Node.js 22+ required (Wrangler 4). Cloudflare Workers Builds reads `.node-version`/`.nvmrc`.

```sh
npm ci
npm run lint
npm test
npm run build
npm run deploy -- --keep-vars
npm run verify:production
```

- `npm test` runs legacy regression suites in a disposable directory, then runs the Worker under workerd with controlled Google API responses. Never resets workspace data files. Worker suite covers OAuth signatures/audience/state/replay/authorization, cookie logout, CSRF, concurrent stock deductions, retry idempotency, ambiguous-write recovery, normalized purchase/sale items, uploads, page-route fallback.
- `npm run verify:production` checks the real deployment's HTTP boundaries without credentials.
- Cloudflare connected to repository `main`; Wrangler config deploys Worker + frontend together; GitHub Actions verifies the application.
- Local dev: copy `.env.example` to `.dev.vars`, configure a dev Google OAuth client with localhost callback, use separate dev Sheets/Drive resources. Run `npm run dev` for the same Worker runtime locally.

---

## Migration & backup

```sh
npx tsx scripts/prepare-google-migration.ts
```

Validates existing JSON data and produces ignored `data/migration-inventory.json` without changing source. Administrator imports it from Settings into an empty production database. Repeated migration cannot overwrite active inventory. Existing identifiers preserved; new identifiers use UUIDs.

Initial migration preserved: 16 products, 13 movements, 6 returns, 5 suppliers, 10 companies, 5 delegates, 4 purchase invoices. Subsequent production verification used separately marked temporary records.

Settings supports current-data JSON/Excel exports, private Drive attachments, and Drive backups. Old workbook retained under `data/`, not exposed as unauthenticated static download. Moving an uploaded attachment to Drive Trash preserves its metadata history.

---

## Operational notes

- After deployment, verify real Google login, data load, and an inventory operation. A successful frontend build does not prove Google credentials/permissions.
- If Google authorization is revoked, reconnect via `/api/auth/google?setup=1`. Refresh token remains server-side.
- Runtime failures log a bounded operation code rather than Google response bodies, secrets, or user-facing stack traces.
- Initial legacy unit-test run reset local-only user/session files before test isolation was added; original inventory snapshot restored before migration. Production Google sessions use independent Cloudflare storage.
- Existing SheetJS dependency used for export generation, not parsing uploaded workbooks; published npm package has outstanding read-path advisories; no blanket dependency upgrade applied.

Reference: [Cloudflare SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) and [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

---

## Testing

- Full automated suite: 157 tests passed across 58 suites (per final hardening report).
- Includes explicit/expired-batch sale hardening, database corruption fail-closed protection, session revocation tests.
- `npm run lint`: TypeScript `--noEmit` for app and worker configs.
- `npm run build`: Vite production build (optional html2pdf size warning remains).
- Browser regression: 51 route/tab/viewport checks at 1440/768/375 px, no overflow/console errors/failed requests.
- Targeted browser tests: confirmed totals, pending-invoice exclusion, period filtering, tooltips, alert navigation with disposable fixtures.

---

*This documentation is the comprehensive reference for developers and managers to understand all details of the V-Inventory platform.*

---

## رابط صيانة الإنتاج للمالك

صفحة الصيانة الخاصة غير ظاهرة داخل قوائم المنصة، وتعمل فقط بعد تسجيل الدخول بحساب Google المصرح له كمالك:

`https://v-inventory-sys-v2.sayedtag01000.workers.dev/owner/production-maintenance`

الصفحة تنشئ نسخة احتياطية على Google Drive قبل تصفير بيانات التشغيل، وتحافظ على حساب المالك وربط Google وإعدادات النظام. لا تعتمد على سرية الرابط وحدها كوسيلة حماية.
