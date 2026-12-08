# Mathematical Model

## 1. Numeric representation

| Domain | Unit | Scale | Example |
| --- | --- | --- | --- |
| Money | minor unit (cent/piastre) | `1.00 = 100` | `8.00 → 800` |
| Quantity | milli-unit | `1 unit = 1000` | `12.5 → 12500` |
| Demand rate | micro-unit/day | `1 unit/day = 1,000,000` | `20/day → 20,000,000` |
| Percentage | percent, 2 decimals | stored as number | `22.22` |

Rounding: half-up away from zero (`roundHalfUp`). Money is never accumulated as
a float. Ratios used for display only are rounded to 3–6 decimals with explicit
`Math.round` calls.

Notation:

- `i` product, `b` batch, `w` warehouse (not available today).
- `A_i` available quantity, milli-units.
- `C_i` unit cost, cents.
- `P_i` selling price, cents.
- `D_i` deterministic daily demand, micro-units/day.
- `H_b` days remaining before expiry.
- `Q_b` batch quantity, milli-units.

## 2. Demand

### 2.1 Simple mean demand

```
Q_i = Σ net units sold in observation window
N   = observationDays                       (default 30)
D_i = Q_i / N
```

Net units per invoice line:

```
net = max(0, quantity − returnedQuantity)
```

Included: `stockOutInvoices.status === 'confirmed'` inside
`[analysisDate − (N−1), analysisDate]`.
Excluded: `cancelled`, `reversed`, draft/pending invoices.
Customer returns are already reflected in `returnedQuantity`, so they are not
subtracted twice.

### 2.1a Daily demand distribution (engine-1.1.0, per product window since engine-1.3.0)

The same confirmed invoices are also bucketed per day. The series is padded to
exactly `observationDays` entries, so a day with no invoice is a **real zero**,
not missing data. All values are integer milli-units.

**Censoring.** A day on which the ledger *proves* stock was ≤ 0 is not a
zero-demand day: the demand existed and went unserved. Treating those days as
zeros made a product selling a flat 10/day look like 3.33/day with CV 1.44 and
"erratic" (Z) class after a three-week stockout, which distorted both the mean
and the variance the safety stock depends on.

Censored days are taken from the movement ledger, never inferred:

| Evidence | Censoring applied |
| --- | --- |
| Ledger proves stock ≤ 0 for a whole day | that day is dropped from mean and variance |
| No ledger (no movement in or before the window) | **none** — the stockout estimate is a smoke detector, not evidence; demand is never multiplied up on it |
| `demand.treatStockoutAsSuppressed = false` | none |

```
q_t        = net units on day t, t = 0 (oldest) … N−1 (analysisDate)
S          = { t : day t not censored }          selling days
mu_e       = Σ q_t / |S|                        expected rate (expectedDailyRateMicro)
sigma      = sqrt( Σ_{t∈S}(q_t − mu_e)^2 / (|S|−1) )
cv         = sigma / mu_e                       null when mu_e = 0
```

`mu_e = mu` whenever no day is censored, so the ordinary case is unchanged. The
raw window mean `mu` is still reported (`dailyRateMicro`) as evidence, and every
trace prints both the selling-day rate and the number of excluded days.

`sigma` and `cv` are rounded to whole milli-units and 6 decimals respectively
before they are used, so a last-bit difference in `Math.sqrt` between runtimes
cannot leak into a decision.

**XYZ segmentation.** Demand variability class is derived from `cv` using
`demand.variabilityXMax` (default 0.5) and `demand.variabilityYMax` (default 1.0):

| Class | Condition | Meaning |
| --- | --- | --- |
| `X` | `cv < 0.5` | steady, forecastable |
| `Y` | `0.5 ≤ cv < 1.0` | seasonal / irregular |
| `Z` | `cv ≥ 1.0` | erratic, low forecast confidence |

The class is evidence only: it does not by itself change an action. It labels how
much confidence the plan's demand figure deserves.

### 2.2 Deterministic weighted demand (optional)

```
D_i = ( Σ_t w_t · q_t ) / ( Σ_t w_t · 7 )
```

`q_t` = net units in week `t` (most recent = 0). Weights are explicit
configuration values (`demand.weeklyWeights`). Default is `null` (simple mean).
No exponential smoothing, no fitted model.

### 2.3 Stockout suppression

The movement ledger is replayed to derive `stockoutDays`:

- Start from the last movement before the window (`newStock`), else the first
  in-window `previousStock`, else 0.
- For each movement, add days in which the current stock was ≤ 0.
- Add the tail from the last movement to `analysisDate + 1`, capped at `N`.

`velocity_i = netUnitsSold / (N − stockoutDays)` (selling days only).

If `stockoutDays > 0`, demand quality is `partially_validated`; observed sales are
a lower bound, never silently treated as full demand.

### 2.4 Zero demand

If `Q_i = 0`:

- `D_i = 0`, `daysOfCover = null` (no division).
- Demand quality = `insufficient_data`.
- No discount action is generated solely due to zero recorded demand.

**Observation window is per product.** `demand.observationDays` follows the config
precedence chain, so a category or product may measure demand over a different
window from the tenant default (engine-1.3.0). Sales are bucketed against each
product's own window; `snapshot.windowStart` remains the tenant-default window and
is documented as such. A product with a 7-day override therefore reports a 7-entry
series and a 7-day rate, not 7 days of sales divided by 90.

## 3. Coverage and excess

```
DOC_i = A_i / D_i                    (null when D_i = 0)
maximumStock_i = max(reorderLevel_i, target_i)   // target_i per §5.1;
                                                // D_i · targetCoverDays when the
                                                // economic model is off (default)
excess_i = max(0, A_i − maximumStock_i)      (only when D_i > 0)
```

Defaults: `targetCoverDays = 30`. `reorderLevel` is the existing
`products.reorder_level` (minimum stock limit).

## 4. Expiration and FEFO allocation

Batches are sorted by expiry date, then id. Missing expiry dates are excluded and
warned. A product with no batch ledger but a valid product-level `expiryDate` is
treated as one synthetic batch; expiry is never derived from `created_at`.

For each batch in FEFO order, with a shared availability pool `A_i`:

```
effective_b = min(Q_b, remaining availability pool)
pool := pool − effective_b
expired_b   = H_b < 0
expected_b  = 0                                if expired
            = clamp(D_i · H_b − allocated, 0, effective_b)   otherwise
allocated  += expected_b
atRisk_b    = max(0, effective_b − expected_b)
```

Properties:

- `Σ effective_b ≤ A_i` (no double counting).
- `expected_b ≤ Q_b` and `Σ expected_b ≤ Σ effective_b`.
- Expired batches get no expected demand and no sell action.

## 5. Replenishment

```
SS_i           = z(α) · sigma_i · sqrt(leadTimeDays)        (statistical, default)
reorderPoint_i = max( reorderLevel_i,
                      mu_e_i · leadTimeDays + SS_i )
```

`mu_e` is the selling-day expected rate from §2.1a, not the calendar-day mean:
a product that could not sell for three weeks still needs a buffer sized for the
demand it actually has when it *can* sell.

`α = replenishment.cycleServiceLevel` (default **0.95**), `z` from the stored
inverse-normal approximation (`normalQuantile`, |ε| < 1.15e-9, rounded to 6 dp).

**Why `sqrt(L)`.** The buffer covers demand noise accumulated over the exposure
window, not a fixed number of days. Doubling the lead time multiplies the buffer
by only √2, which is why a statistical buffer is usually *smaller* than a flat
"safety days" rule for steady movers and *much larger* for erratic ones.

### 5.0a Two service promises: cycle level or fill rate (engine-1.4.0)

A cycle service level `α` and a fill rate `β` are **different promises** and give
different buffers:

| metric | promise | safety stock |
| --- | --- | --- |
| `cycle` | P(no stockout in a replenishment cycle) = α | `z_α · σ` |
| `fill` | E[units served] / E[units demanded] = β | `z* · σ` where `L(z*) = (1−β)·Q/σ` |

`L(z) = φ(z) − z·(1 − Φ(z))` is the standard normal loss function, so
`σ·L(z)` is the expected units short per cycle. `L` is convex and strictly
decreasing, so `z*` is unique and found by a fixed-count bisection.

**The fill rate depends on the order quantity.** This is not a detail: the same
product at `Q = 100` and `Q = 2 000` needs very different buffers to keep the same
per-unit promise, which is exactly what a cycle service level fails to
distinguish. Worked example (`σ_LT = 100` units):

```
β = 0.95, Q =  100  ->  L(z*) = 0.05   ->  z* = 1.2556  ->  SS = 126 units
β = 0.95, Q =  500  ->  L(z*) = 0.25   ->  z* = 0.3449  ->  SS =  34 units
β = 0.95, Q = 2000  ->  L(z*) = 1.00   ->  z* = -0.8995 ->  SS =   0 units
```

The last row is legitimate: two thousand units per order against a 100-unit
demand deviation already meets a 95% fill rate with no buffer, while a 95% cycle
service level would still demand 165 units.

`β = 1` is unreachable for any finite buffer, so targets that cannot be met
inside `z ∈ [−12, 12]` return `null` and the engine falls back to the policy
buffer while reporting `safetyStockMethod: 'policy_fallback'`.

`replenishment.serviceLevelMetric` defaults to `'cycle'`, so enabling the fill
metric is an explicit decision. `ProductMetrics.serviceLevelMetric` and
`effectiveFillRatePct` state which promise a plan keeps and what it achieves —
quoting a cycle service level for a fill-rate plan would misreport the service by
a wide margin.

**Fallback (explicit, never silent).** If `sigma = 0` (fewer than two
observation days, or genuinely constant demand),
`replenishment.safetyStockMethod = 'policy'`, or a fill-rate target cannot be
reached, the engine uses `SS_i = D_i · safetyDays` and records
`safetyStockMethod: 'policy_fallback'`. Every action trace prints which method was
used, which metric was targeted, the z value, and the realised service level.

Defaults: `leadTimeDays = 7`, `safetyDays = 7` (fallback only),
`safetyStockMethod = 'statistical'`, `cycleServiceLevel = 0.95`.

**Worked example.** `D = 20/day`, `sigma = 109.54/day`, `L = 7`:

```
z(0.95)      = 1.644854
SS           = 1.644854 × 109.54 × sqrt(7) = 476.7 → 477 units
reorderPoint = 20 × 7 + 477 = 617 units
```

The same product under the old flat rule had a reorder point of 280. The
increase is the model reacting to genuinely erratic demand: 600 units sold on a
single day is not 20/day of predictable demand.

### 5.1 Order-up-to level: coverage or `(s, S)` (engine-1.2.0)

Reordering has two costs that pull in opposite directions: every order costs a
fixed amount (`K`, freight + receiving + admin) and every unit held costs money
(`h` per unit per year). The classical trade-off is

```
TC(Q) = K·D/Q + h·Q/2
Q*    = sqrt(2·K·D/h)          (the Q where the two terms are equal)
S     = s + Q*
```

with `D` the expected annual demand (`mu_e · 365`), `h =
unitCost · inventory.holdingCostPctPerYear` (default **0.20**), and `K =
replenishment.orderingCostCents`.

**`S = s + Q*`, not `max(s, Q*)`.** Under `max`, the order size is `Q* − s`,
which is not the economic quantity — the formula would compute `Q*` and then
never order it. `S = s + Q*` is the continuous-review `(Q, R)` policy written as
a fill-up-to rule.

The coverage convention survives as a **floor**: `S ≥ max(s, D·targetCoverDays)`.
Turning the economic model on must never *reduce* target stock, because that
would trade service level for cost without anyone deciding to. When the floor
binds, the result says so (`coverageFloorBinding = true`) rather than passing a
coverage number off as an economic one.

The reorder point `s` itself is **not** changed by this model: `(s, S)` decides
how much to order, not when, and the trigger is a service-level decision.

**Opt-in.** `replenishment.orderingCostCents` defaults to **0**, which disables
the model and keeps the coverage target exactly as before. With `K = 0` there is
no trade-off (order as rarely as possible) and with `h = 0` none either (order
constantly); both are artefacts, not policies. Those cases, plus zero demand and
an unknown unit cost, keep the coverage target and record the reason in the
evidence (`replenishmentTarget().notApplicableReason`). An uncomputed EOQ must
never be presented as a computed one.

**Worked example.** `mu_e = 10/day` (`D = 3650/yr`), unit cost 500¢,
`K = 2000¢`, `h = 100¢/yr`:

```
Q* = sqrt(2 × 2000 × 3650 / 100) = 382.099 units
s  = 140 units  (statistical reorder point for this fixture)
S  = 140 + 382.099 = 522.099 → 528 with a 12-piece carton
```

The same product on coverage (`targetCoverDays = 30`) had `S = 300`.

Expiring stock inside the reorder horizon is removed from the usable position:

```
atRiskHorizon_i = Σ atRisk_b  for batches with 0 ≤ H_b ≤ leadTimeDays + safetyDays
position_i = max(0, A_i − atRiskHorizon_i)
shortfall_i = max(0, reorderPoint_i − position_i)     (only when D_i > 0)
target_i = S_i (see 5.1) if the economic model applies,
           else max(reorderPoint_i, D_i · targetCoverDays)
maximumStock_i = max(reorderLevel_i, target_i)        (overstock baseline)
order_i  = max(0, target_i − position_i)
order_i  = ceil(order_i / cartonSize) · cartonSize    (when roundToCarton)
```

The overstock baseline uses the *active* policy's target, so a product sitting at
its economic target is not reported as excess.

No incoming purchase orders are stored, so they are not netted.

## 6. Pricing and margin

```
M = minimumGrossMarginPct / 100                 (default 0.10)
Pmin = ceil( C / (1 − M) )                      cents, rounded UP
maxFeasibleDiscount = floor( (P − Pmin) · 10000 / P ) / 100
```

If `P < Pmin`, the product is flagged `margin_floor_breach`; no discount action is
generated. `Pmin` and `maxFeasibleDiscount` are **constraints**. The discount
itself is chosen by §6.1, not by taking the largest value they permit.

**Worked example** (documented, verified by test):

```
C = 70.00, P = 100.00, M = 10%
Pmin = 70 / 0.9 = 77.777… → 77.78
maxFeasibleDiscount = floor((100 − 77.78)·10000/100)/100 = 22.22%
```

### 6.1 Markdown as a newsvendor decision (engine-1.3.0)

```
CR      = (P − C) / (P − v)                     critical ratio, clamped to [0, 1]
v       = salvage (the margin floor; below that we would rather not sell)
F       = empirical CDF of demand over the batch horizon H
O*      = F⁻¹(CR)                               nearest rank, no sampling
```

A markdown moves the **level** of demand along the frozen elasticity `b` (§6.2):

```
multiplier(P) = (P / P0)^b
E[sold | S, P] = Σ_d min(S, d · multiplier(P) · H) · P(d)
E[contribution | P] = E[sold | S, P] · (P − C)
P* = argmax E[contribution | P],  P ∈ [max(Pmin, P0·(1 − cap)), P0]
```

Ties keep the **higher** price, so a discount must strictly beat keeping the price.
The search is a thinned integer-cent scan (≤ 100 points) followed by a
cent-by-cent refinement around the coarse winner — without the refinement the
reported price can sit a few cents off the true optimum, which is indefensible in
an audit.

**The distribution is not touched.** Only the deterministic level `d` is scaled.
A discount that also shrank the spread would look like it removed risk, which is
the classic way a markdown plan lies.

**Horizon.** A batch with `H` days left faces the sum of `H` daily demands:
`E = H·μ`, `Var = H·σ²`. Each observed deviation is scaled by `√H` about the new
mean:

```
d_h = max(0, H·μ + √H·(d_i − μ))
```

Multiplying every observation by `H` instead would give `Var = H²·σ²`, collapse
`E[min(S, d)]`, and make every markdown look worthless. This is a test, not a
comment.

**When no elasticity was fitted**, the model can never justify a cut, so the
engine offers the deepest permitted discount and labels it explicitly:

| field | value |
| --- | --- |
| `basis` | `assumption` |
| `benefitBasis` | `conditional_unknown_demand` |
| `demandImpact` | `unknown` |

It is offered only when expected leftover at the current price is positive; a
discount with nothing to clear is an unforced margin sacrifice.

### 6.2 Frozen own-price elasticity (engine-1.3.0)

Fit on **realised** weekly prices — every confirmed invoice line stores
`netUnitPrice`, so price variation is already in the data:

```
week bucket: revenue-weighted mean price  P_w = Σ(lineRevenue) / Σ(units)
model:       ln Q_w = a + b · ln P_w
weights:     w_w = P_w · Q_w                (revenue; an almost-empty week
                                             must not dominate the slope)
b = Σw(x−x̄)(y−ȳ) / Σw(x−x̄)²
r² = [Σw(x−x̄)(y−ȳ)]² / [Σw(x−x̄)² · Σw(y−ȳ)²]
```

Buckets are sorted by `(weekKey, productId, priceCents)` before summation, so the
coefficient does not depend on collection order. The fit freezes `b` (6 dp), `r²`,
the observation count and a `dataHash`.

Rejected, with the reason surfaced to the user — never replaced by a default:

| rejection | condition |
| --- | --- |
| `too_few_buckets` | fewer than `pricing.minimumBuckets` (default 8) buckets |
| `no_price_variation` | fewer than 2 distinct prices |
| `degenerate_fit` | zero price or quantity variance |
| `implausible_elasticity` | `b ≥ 0` (seasonality/supply, not price response) or outside `[−10, 1]` |
| `low_r2` | `r² < pricing.minimumR2` (default 0.30) |

A positive slope is rejected deliberately: for an ordinary SKU, demand rising with
price means the variation is confounded, and reporting it as an elasticity would
justify "raise the price to sell more".

**Where the fit lives.** `generatePlan` runs a `Fit price elasticities (frozen)`
stage and writes the coefficients into `config.pricing.elasticityByProduct`. The
decide path only reads frozen numbers, so the plan stays
`decision = f(snapshot, frozen coefficients, config)`.

Units to recover cost remain reported:

```
unitsToRecoverCost = ceil(atRiskQty · C / proposedPrice)   (≤ atRiskQty)
```

## 7. Overstock / slow-moving / dead stock

```
overstock      = D_i > 0 ∧ A_i > maximumStock_i
slowMoving     = velocity_i > 0
                 ∧ DOC_i > slowMovingCoverDays             (default 60)
                 ∧ velocity_i ≤ slowMovingVelocityThreshold (default 0.5/day)
deadStock      = A_i > 0 ∧ netUnitsSold_i = 0
                 ∧ ageSinceLastStockIn ≥ deadStockDays      (default 90)
```

Dead stock requires age evidence. Zero sales without age data is
`insufficient_data`, not dead stock.

## 8. Turnover (diagnostic only)

```
COGS_i = Σ netUnits · unitCostAtSale          (window)
averageInventoryValue_i ≈ cost · time-weighted average stock from movements
turnover_i = COGS_i / averageInventoryValue_i   (null if denominator unusable)
```

Turnover is displayed for context; it is not used to select actions in v1.

## 9. Financial accounting identities

```
inventoryValueAtRisk = qty · unitCost          (book value, not cash)
grossMargin% = (P − C) / P · 100
grossProfit  = (P − C) · qty
netBenefit   = potentialRecovery − inventoryValueAtRisk − operatingCost
              (for supplier return: refund − operatingCost)
```

`netBenefit` is always accompanied by `benefitBasis`:
`modeled` (supplier return at cost) or `conditional_unknown_demand`
(discount / replenishment projection).

## 10. Precision and tie-breaking

- Sorting never relies on object key order.
- Equal scores: `(class rank, score desc, condition order, productId, batchId,
  actionType)`.
- Hash: canonical JSON → FNV-1a 64 (hex).
- Timezone: date-only arithmetic at **12:00 UTC**, no DST/clock dependence.
- Empty/zero denominators return `null` or 0 by the documented rule above; no
  `NaN` or `Infinity` enters a decision.

## 11. Verified examples

| Case | Input | Expected | Test |
| --- | --- | --- | --- |
| Expiry excess | 200 units, 5 days, 20/day | 100 at risk | `engine.test.ts` |
| Min price | cost 70, price 100, margin 10% | 77.78, 22.22% | `engine.test.ts` |
| FEFO | expired 50, soon 200, later 50, D=20 | expired 0 demand, soon 100 at risk | `engine.test.ts` |
| Reorder | qty 5, D=20, lead 7, safety 7, carton 12 | order 600 → rounded | `engine.test.ts` |
| Determinism | same snapshot twice | identical `planHash` | `engine.test.ts` |
