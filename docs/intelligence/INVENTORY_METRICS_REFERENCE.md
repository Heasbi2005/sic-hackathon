# Inventory Metrics Reference

All metrics are computed per product inside `src/intelligence/metrics.ts` and
`snapshot.ts`. Sources refer to the existing store schema.

| Metric | Symbol | Formula | Source | Edge case |
| --- | --- | --- | --- | --- |
| Available quantity | `A_i` | recorded available stock | `products.quantity` | negative ⇒ `blocked` warning |
| Damaged quantity | — | recorded separately | `products.damaged_quantity` | never treated as sellable |
| Net units sold | `Q_i` | `Σ max(0, qty − returnedQty)` confirmed invoices | `stockOutInvoices[].items` | cancelled/reversed excluded |
| Observation window | `N` | config `demand.observationDays` | config | 1–365 validated |
| Daily demand | `D_i` | `Q_i / N` or weighted weekly mean | sales + config | zero ⇒ no division |
| Selling days | — | `N − stockoutDays` | movements | min 1 |
| Velocity | `v_i` | `Q_i / sellingDays` | sales | used for slow-moving |
| Stockout days | — | ledger replay of zero-stock periods | `movements` | capped at `N` |
| Days of cover | `DOC_i` | `A_i / D_i` | derived | `null` when demand 0 |
| Expected demand before expiry | `E_b` | `clamp(D_i·H_b − allocated, 0, effective_b)` | demand + batch expiry | expired ⇒ 0 |
| At-risk batch quantity | `atRisk_b` | `max(0, effective_b − E_b)` | derived | capped by availability |
| Maximum stock | — | `max(reorderLevel, D_i·targetCoverDays)` | config | only meaningful with demand |
| Excess stock | — | `max(0, A_i − maximumStock)` | derived | 0 when demand 0 |
| Reorder point | — | `max(reorderLevel, D_i·(lead+safety))` | config + product | 0 demand ⇒ no replenishment |
| Usable position | — | `max(0, A_i − expiringRiskInsideHorizon)` | derived | avoids ordering while stock expires |
| Shortfall | — | `max(0, reorderPoint − usablePosition)` | derived | |
| Order quantity | — | carton-rounded `target − position` | derived | not bounded by stock |
| Turnover | — | `COGS / averageInventoryValue` | sales + movements | `null` if no cost/value |
| Age since last stock-in | — | `analysisDate − last stock_in/initial date` | movements | `null` if unknown |
| Margin floor | `Pmin` | `ceil(cost / (1 − M))` | product + config | missing cost ⇒ `null` |
| Max feasible discount | — | `floor((P−Pmin)·10000/P)/100` | derived | 0 if price ≤ floor |
| Inventory value at risk | — | `qty · unitCost` | product | book value, not cash |
| Conditional recovery | — | `qty · proposedPrice` | derived | labeled conditional |
| Gross margin % | — | `(P−C)/P·100` | product | missing values ⇒ unavailable |

## Units and display

- Engine values: cents, milli-units, micro-units/day.
- API returns these integers with `Cents`/`Milli` suffixes.
- UI divides by 100 for currency and 1000 for quantity; it does not recompute
  business logic.

## Data quality mapping

| Situation | Quality |
| --- | --- |
| Sales + cost + consistent stock | `validated` |
| Sales but stockout-suppressed or missing cost/price | `partially_validated` |
| No observed sales | `insufficient_data` |
| Negative stock | `blocked` |

Warnings are emitted for: missing cost, missing price, zero observed sales,
stockout suppression, batch quantity above available, missing batch expiry,
negative stock, and plan-level capability gaps.

## What is intentionally not computed

- Reserved/blocked stock: not stored.
- Per-warehouse availability/demand: not stored.
- Incoming purchase orders: not stored.
- Supplier return windows: not stored.
- Price elasticity / sales uplift: no model or data.
- Probabilistic forecasts, confidence intervals, simulations: out of scope.

These are returned as warnings or capability flags, never fabricated.
