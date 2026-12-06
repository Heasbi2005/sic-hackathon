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

## 3. Coverage and excess

```
DOC_i = A_i / D_i                    (null when D_i = 0)
maximumStock_i = max(reorderLevel_i, D_i · targetCoverDays)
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
reorderPoint_i = max( reorderLevel_i,
                      D_i · leadTimeDays + D_i · safetyDays )
```

Defaults: `leadTimeDays = 7`, `safetyDays = 7`.

Expiring stock inside the reorder horizon is removed from the usable position:

```
atRiskHorizon_i = Σ atRisk_b  for batches with 0 ≤ H_b ≤ leadTimeDays + safetyDays
position_i = max(0, A_i − atRiskHorizon_i)
shortfall_i = max(0, reorderPoint_i − position_i)     (only when D_i > 0)
target_i = max(reorderPoint_i, D_i · targetCoverDays)
order_i  = max(0, target_i − position_i)
order_i  = ceil(order_i / cartonSize) · cartonSize    (when roundToCarton)
```

No incoming purchase orders are stored, so they are not netted.

## 6. Pricing and margin

```
M = minimumGrossMarginPct / 100                 (default 0.10)
Pmin = ceil( C / (1 − M) )                      cents, rounded UP
maxFeasibleDiscount = floor( (P − Pmin) · 10000 / P ) / 100
discount = min(policyMaxDiscountPct, maxFeasibleDiscount)
proposedPrice = max( Pmin, roundHalfUp(P · (1 − discount/100)) )
```

If `P < Pmin`, the product is flagged `margin_floor_breach`; no discount action is
generated.

**Worked example** (documented, verified by test):

```
C = 70.00, P = 100.00, M = 10%
Pmin = 70 / 0.9 = 77.777… → 77.78
maxFeasibleDiscount = floor((100 − 77.78)·10000/100)/100 = 22.22%
```

Discount recovery is conditional. There is no elasticity model:

```
conditionalRecovery = atRiskQty · proposedPrice
unitsToRecoverCost  = ceil(atRiskQty · C / proposedPrice)   (≤ atRiskQty)
```

The UI labels demand impact as **unknown** and shows the units required.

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
