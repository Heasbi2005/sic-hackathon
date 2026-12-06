# Financial Impact Model

Every action carries a `financial` block in integer cents. The block explicitly
separates book value, revenue, recovery, avoided loss and projected benefit.

## Fields

| Field | Meaning |
| --- | --- |
| `inventoryValueAtRiskCents` | `quantity × unitCost` — book value exposed, not cash |
| `potentialRecoveryCents` | recovery **if** the proposed quantity sells at the proposed price; for supplier return, supplier credit at cost |
| `netBenefitCents` | ranking value: recovery − book value − operating cost (price/replenish: conditional) |
| `benefitBasis` | `modeled` or `conditional_unknown_demand` |
| `operatingCostCents` | return/transfer/operating costs known to configuration |
| `avoidedLossCents` | book value protected if the action succeeds; not realized savings |
| `currentPriceCents` / `unitCostCents` | inputs |
| `minimumPriceCents` | policy margin floor |
| `proposedPriceCents` / `proposedDiscountPct` | price action outputs |
| `requiredUnitsToRecoverCost` | units that must sell to recover book cost at the proposed price |
| `demandImpact` | `unknown` unless demand-based (replenishment) |
| `notes[]` | explicit caveats shown in the UI |

## Formulas

```
inventoryValueAtRisk = qty · unitCost
potentialRecovery    = qty · proposedPrice         (price action)
                     = qty · unitCost              (supplier return credit)
operatingCost        = returnCost + qty · transferCostPerUnit
netBenefit           = potentialRecovery − inventoryValueAtRisk − operatingCost
avoidedLoss          = inventoryValueAtRisk
Pmin                 = ceil(unitCost / (1 − minimumMargin))
maxFeasibleDiscount  = floor((currentPrice − Pmin) · 10000 / currentPrice) / 100
unitsToRecoverCost   = ceil(qty · unitCost / proposedPrice)   (≤ qty)
```

## Basis semantics

### `modeled`
Supplier return: the supplier credit at recorded cost minus return cost. Still a
projection until the supplier accepts, but no demand assumption is involved.

### `conditional_unknown_demand`
Discount and replenishment: there is no price-elasticity or uplift model in the
source data. The recovery figure assumes the full proposed quantity sells at the
proposed price or that historical demand continues. The UI labels it
"استرداد مشروط" and demand impact "غير معروف". It must never be read as
guaranteed cash.

## Worked example

Product: cost 70.00, price 100.00, 100 at risk, margin floor 10%.

```
Pmin = 77.78
maxFeasibleDiscount = 22.22%
policyMaxDiscount   = 25%   → selected discount = 22.22%
proposedPrice       = max(77.78, round(100 × 0.7778)) = 77.78
inventoryValueAtRisk = 100 × 70.00 = 7,000.00
potentialRecovery    = 100 × 77.78 = 7,778.00
netBenefit           = 7,778.00 − 7,000.00 − 0 = 778.00   (conditional)
unitsToRecoverCost   = ceil(7000 / 77.78) = 90 units
```

If the policy margin were 40%, `Pmin = 116.67 > 100`, which is a
`margin_floor_breach`; no discount is generated.

## What the system refuses to do

- Present inventory book value as guaranteed cash.
- Present a theoretical recovery as realized revenue.
- Invent demand uplift from a discount.
- Use a selling price below the configured margin floor.
- Calculate a margin when the purchase cost is missing.
- Include disposal costs that are not recorded.
