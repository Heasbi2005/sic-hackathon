# Testing and Validation Report

Date: 2026-12-05  
Engine: `engine-1.0.0` · Math: `math-1.0.0` · Rules: `rules-2026-12-05.1`

## Commands executed

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | **pass** (0 errors) |
| Production build | `npm run build` | **pass** |
| Engine tests | `npm run test:intelligence` (`tsx --test tests/intelligence/*.test.ts`) | **20/20 pass** |

The engine test suite is hermetic: fixed `analysisDate`, no network, no database,
no clock dependence.

## Coverage by category

### Mathematical unit tests
- `minimumPriceCents(7000, 10) = 7778` and `maxDiscountPct = 22.22`.
- rate/quantity conversions (`rateFromQuantity`, `quantityForDays`).
- canonical hashing is key-order independent.
- date arithmetic at day precision.

### Allocation and overlap
- a 900-unit expiring batch plus product overstock: the overstock action is
  reduced from 400 to 200 units, and total selected physical quantity equals the
  1,000 available units (no double allocation).
- aggregate product and batch allocation invariants are asserted even when a
  batch-level and a product-level finding target the same stock.

### Inventory state
- net sales subtract line returned quantity; cancelled and reversed invoices
  are excluded.
- zero demand ⇒ `daysOfCover = null`, quality `insufficient_data`, no division.
- stockout days reconstructed from the movement ledger (10 days in fixture).
- FEFO: expired batch expected demand 0; at-risk allocation respects demand
  already assigned to earlier batches.
- missing cost and missing expiry produce warnings, not fabricated values.

### Rules and actions
- expiry example: 200 units, 5 days, 20/day ⇒ 100 at risk, price action,
  critical priority, floor respected.
- zero sales ⇒ no price action, explicit hold review, insufficient data.
- expired batch ⇒ `quarantine_disposal`; no sell action.
- replenishment: D=20, lead 7, safety 7, carton 12 ⇒ 600-unit order, approval
  required, execution unsupported.
- margin floor breach (cost 7.50, price 8.00, 10% floor) ⇒ margin review and no
  markdown.

### Reproducibility and invariants
- same snapshot + config ⇒ identical `planHash` and identical decision content
  across two runs.
- reversing product/sales input order does not change the plan hash.
- price ≥ floor, price ≤ current price, discount ≤ policy maximum, quantity ≤
  available (except order quantity, which is intentionally not stock-bound).
- batch allocation never exceeds availability and never allocates a batch twice.
- stale detection rejects product quantity, batch quantity, price and cost
  changes.
- per-action accept/reject leaves the rest of the plan untouched and does not
  mutate the stored plan in memory.

## What is not covered by automated tests

| Area | Status | Risk |
| --- | --- | --- |
| HTTP routes (`/api/intelligence/*`) | not unit-tested (needs Supabase test doubles) | medium |
| Execution through repository | engine-level only; repository has its own existing tests | medium |
| UI review flow | build/typecheck only; not browser-driven | low–medium |
| Concurrency of two plan reviews | last write wins on plan record | medium |
| Large catalogs (10k+ products) | no performance test | medium |
| Real Supabase RLS integration | relies on existing platform tests | medium |
| Scenario endpoint | engine logic exercised only indirectly | low |

These are honesty constraints, not passes. They are repeated in
`PRODUCTION_READINESS_REPORT.md`.

## Reproducibility contract verification

Stored on every plan:

- resolved configuration and explicit policy overrides,
- rule set / config / engine / calculation versions,
- numeric precision statement,
- analysis date and timezone,
- `snapshotHash` and `planHash`,
- complete evidence and calculation trace per action.

For the same source snapshot and configuration, the test suite confirms
`Plan₁ = Plan₂` for selected actions, quantities, prices, priorities, financial
calculations and hashes.

## How to run

```bash
npm run test:intelligence
npx tsc --noEmit
npm run build
```

## Recommended next tests

1. API route tests with a mocked Supabase client covering role checks, stale
   rejection and idempotent execution.
2. Repository-level execution test for price update and supplier return.
3. Property-based invariants over randomized snapshots.
4. A browser test of accept → execute → recalculate.
5. Load test with a large catalog to validate response time and payload size.
