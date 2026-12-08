# Deterministic Rule Specification

Rule set version: `rules-2026-12-09.3`
Configuration version: `config-2026-12-09.3`
Engine: `engine-1.4.0` · Math: `math-1.4.0`

### Changes in engine-1.4.0

| Area | Change |
| --- | --- |
| R-05 service level | `replenishment.serviceLevelMetric` selects a cycle service level (default) or a **fill rate**, solved via the normal loss function `L(z*) = (1−β)·Q/σ`. Defaults to `cycle`, so no stored plan changes meaning. |
| Reporting | `ProductMetrics.serviceLevelMetric` and `effectiveFillRatePct` state the promise and what it achieves; the evidence row and trace name the metric. Quoting a cycle service level for a fill-rate plan would understate service by a wide margin. |
| Order quantity | `safetyStockMilli` takes `orderQuantityMilli`, because a fill rate is a per-unit promise and therefore depends on how much is ordered. |
| Unreachable targets | A fill rate inside the search bound that cannot be met is a policy fallback, never a quietly under-served buffer. |

### Changes in engine-1.3.0

| Area | Change |
| --- | --- |
| R-06 pricing | The markdown is a **newsvendor decision** maximising expected contribution, using a frozen own-price elasticity when one was fitted. The old "largest discount the margin floor tolerates" search is removed. |
| Elasticity | `generatePlan` fits each product's elasticity from realised weekly `netUnitPrice` history and freezes it into `config.pricing.elasticityByProduct`. Five named rejections are reported; a rejected fit is never replaced by a default. |
| Config validation | Category- and product-level overrides are now validated. Previously only the tenant-resolved config was checked, so `products.P1.replenishment.leadTimeDays = -5` was accepted and used. |
| Observation window | `demand.observationDays` resolves per product and the snapshot now honours it: sales are bucketed per product's own window. Previously every product was measured over the tenant window. |
| Priority score | The weighted score is **display-only** and no longer a tie-break in action ordering. Priority class and condition decide, and the trace says so. |
| Regime value | Regret remains a cross-evaluation; the score is excluded from ordering, so `planHash` changes for any plan with a score-driven tie. |
| Hash stability | `artifactHash` excludes the volatile fields (`createdAt`, `snapshotAt`, `stages`) listed in `VOLATILE_PLAN_FIELDS`, so two runs on identical inputs agree. `canonicalJson` keys sort by `compareIds`, and no `localeCompare` remains anywhere in `src/intelligence`. |

### Changes in engine-1.1.0

| Area | Change |
| --- | --- |
| R-05 replenishment | Reorder point now uses statistical safety stock: `SS = z(α)·σ_d·√L` with `α = 0.95`. Falls back to `D·safetyDays` when variance is unavailable, and says so. |
| Demand mean | Uses the selling-day expected rate `μ_e = Σunits / (N − censoredDays)`. Censored days come from verified zero-stock intervals in the movement ledger only; with no ledger, no correction is applied. |
| Scenario summary | `actionsByCondition` is rebuilt when actions are withheld, so the summary can never contradict the action list. |
| Ordering | Every comparator uses `compareIds` (UTF-16 code-unit order). `localeCompare` is forbidden in the engine because ICU builds differ between runtimes and would change tie-breaking. |
| Margin floor | `minimumPriceCents` uses exact integer arithmetic (`cost·10000/(10000−pct·100)`) instead of floating division + `ceil`. |
| Evidence | Replenishment findings carry σ, CV, XYZ class, safety-stock method and realised service level. |

Each rule is a pure function of the snapshot, metrics and resolved config. Rules
produce findings; they do not choose actions. All thresholds come from
configuration with precedence `product > category > tenant > system`.

## Common finding fields

`ruleCode`, `condition`, `productId`, `batchId`, `priority`, `atRiskQuantity`,
`inventoryValueAtRisk`, `dataQuality`, `evidence[]`, `calculationTrace`.

`priority.class` is set by the rule threshold; `priority.score` is a weighted
ordering aid (see §8).

## R-01 EXPIRED_STOCK

| Field | Value |
| --- | --- |
| Preconditions | batch ledger valid; `H_b < 0`; effective batch quantity > 0 |
| Output | condition `expired_stock`; at risk = effective batch quantity |
| Candidate | `quarantine_disposal` only (execution unsupported) |
| Priority | `critical` (score components: expiry 1, operational 1) |
| Constraints | no sell/price action; excluded from expected demand |
| Data quality | `blocked` if product stock is negative, else `validated` |

## R-02 EXPIRY_RISK

| Field | Value |
| --- | --- |
| Preconditions | `0 ≤ H_b ≤ warningDays(category)`; `atRisk_b > 0` |
| Output | condition `expiry_risk`; at risk = `max(0, effective_b − expected_b)` |
| Candidate | price reduction (if demand > 0 and margin feasible), supplier return (if enabled), else hold review |
| Priority | `critical` if `H_b ≤ criticalDays` (7), else `high` |
| Defaults | warning 30 days, category override supported |
| Evidence | batch qty, remaining days, expected demand, at-risk math |

## R-03 OVERSTOCK

| Field | Value |
| --- | --- |
| Preconditions | `D_i > 0`; `A_i > max(reorderLevel, D_i · targetCoverDays)` |
| Output | condition `overstock`; at risk = excess quantity |
| Candidate | price reduction / supplier return / hold review |
| Priority | `high` if exposure ≥ `highExposureCents` (default 500.00), else `medium` |
| Note | zero-demand stock is never classified as overstock |

## R-04 SLOW_MOVING

| Field | Value |
| --- | --- |
| Preconditions | velocity > 0; `DOC > slowMovingCoverDays`; `velocity ≤ slowMovingVelocityThreshold` |
| Output | condition `slow_moving`; at risk = available quantity |
| Candidate | price reduction if margin feasible; supplier return if enabled; hold |
| Priority | `medium` |
| Defaults | cover 60 days, velocity 0.5 units/selling day |

## R-05 DEAD_STOCK

| Field | Value |
| --- | --- |
| Preconditions | available > 0; net units sold = 0; age since last stock-in ≥ `deadStockDays` |
| Output | condition `dead_stock`; at risk = available quantity |
| Candidate | `promotion_review` (execution unsupported) — **no automatic discount** |
| Priority | `medium` |
| Defaults | age 90 days |
| Note | no age evidence ⇒ no dead-stock finding |

## R-06 REPLENISHMENT

| Field | Value |
| --- | --- |
| Preconditions | `D_i > 0`; `shortfall > 0`; `order quantity > 0` |
| Output | condition `replenishment_shortage`; at risk = shortfall |
| Candidate | `replenish` with carton-rounded order quantity |
| Priority | `high` if position ≤ 0 or shortfall ≥ reorder point / 2, else `medium` |
| Reorder point | `max(reorderLevel, mu_d·L + SS)`, `SS = z(0.95)·σ_d·√L` (see MATHEMATICAL_MODEL §5) |
| Evidence | demand, σ_d, CV/XYZ class, safety-stock basis + z, realised service level, lead time, position, reorder point, missing-PO warning |
| Execution | unsupported (no purchase-order draft workflow) |
| Coverage | 20 new unit tests in `tests/intelligence/phase1-statistical.test.ts` |

## R-07 MARGIN_FLOOR

| Field | Value |
| --- | --- |
| Preconditions | cost and price known; `price < ceil(cost/(1−M))` |
| Output | condition `margin_floor_breach` |
| Candidate | `margin_review` (execution unsupported) |
| Priority | `high` |
| Constraint | no further discount may be proposed for this product |

## R-08 WAREHOUSE_IMBALANCE — not evaluable

The audited schema stores stock per product (`products.quantity` + `location`
text), not per warehouse. The engine emits the plan-level warning
`no_warehouse_dimension` and generates **no** transfer candidates. When a
per-warehouse ledger exists, add the rule and a transfer action with the
constraint `transfer ≤ source surplus` and `transfer ≤ destination shortage`.

## Exclusion and combination rules

1. Expired batches are excluded from expected demand and price actions.
2. Physical quantity is allocated once per product/batch pool before candidate
   generation. Batch-level and product-level findings cannot claim the same
   units; `exclusivityKey` then allows at most one action per decision pool.
3. Replenishment quantity is not bounded by current stock (it is an order).
4. Replenishment uses a usable position net of stock expected to expire inside
   the lead-time + safety horizon.
5. No action is created just to make a plan look useful; a finding with no
   feasible action yields an explicit hold review, and a clean product yields no
   action.
6. Candidate generation requires `D_i > 0` for any markdown (zero-sales rule).

## Priority scoring

```
score = 0.40 · expiryRisk
      + 0.30 · financialExposure
      + 0.20 · shortageImpact
      + 0.10 · operationalUrgency
```

- `expiryRisk = clamp(1 − H_b / warningDays, 0, 1)`
- `financialExposure = clamp(exposure / (4 · highExposureCents), 0, 1)`
- `shortageImpact = clamp(shortfall / reorderPoint, 0, 1)`
- `operationalUrgency`: rule-specific constant (expired 1, critical expiry 0.9,
  out-of-stock 0.95, overstock 0.35, etc.)

The class (critical/high/medium/low) is **not** derived from the score; it comes
from the rule table above. The score only orders within/across classes in a
transparent way.

## Extending a rule

Add: rule code, description, preconditions, input variables, formulas,
thresholds, output condition, candidate actions, priority class, exclusions,
version/effective date. Add independent tests before enabling it.
