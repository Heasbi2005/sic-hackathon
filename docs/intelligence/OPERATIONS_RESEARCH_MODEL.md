# Operations Research Model

## 1. Decision variables

For product `i`, batch `b`, action type `a`:

- `x_{i,b,a} ∈ {0,1}` — whether the action is selected.
- `q_{i,b,a} ≥ 0` — quantity allocated to the action.
- `p_{i,b,a} ≥ 0` — proposed unit price (price actions only).

The UI shows `q` and `p` as integers in display units; the engine stores
milli-units and cents.

## 2. Objective

Selection is a lexicographic policy, not a single monetary objective:

1. hard feasibility and compliance (expired stock, price floor, data quality);
2. priority class (critical → high → medium → low);
3. evidence quality (validated → partial → insufficient → blocked);
4. action-family preference (return before markdown, hold last);
5. modeled economic value, used as a tie-break only;
6. stable product/batch/action identifiers.

A conditional markdown cannot outrank a modeled supplier credit merely
because its optimistic scenario value is larger. The objective is therefore
"best policy-compliant action per decision pool", not "maximize a mixed-basis
benefit total".

```
NetBenefit =
    potentialRecovery
  − inventoryValueAtRisk          (cost basis, not sale value)
  − operatingCost                 (return costs, transfer costs)
```

For `supplier_return`, `potentialRecovery` is the supplier credit at recorded
cost, so the benefit is modeled, not conditional.

For `price_reduction` and `replenish`, demand impact is not modeled
(no elasticity data). Their `benefitBasis` is
`conditional_unknown_demand`, and the UI labels recovery as conditional.

## 3. Constraints

| ID | Constraint | Implementation |
| --- | --- | --- |
| C1 | `Σq ≤ available` per product | canonical allocation ledger + aggregate invariant assertion |
| C2 | `Σq ≤ batch remaining` per batch | canonical allocation ledger + batch invariant |
| C3 | expired batch ⇒ no sell/price action | rule R-01, action generator guard, invariant |
| C4 | `proposedPrice ≥ Pmin` | `max(Pmin, discounted)` + invariant |
| C5 | `proposedPrice ≤ currentPrice` for a markdown | invariant |
| C6 | one action per unit | quantities are reserved per finding before candidates are generated; batch keys and product keys draw from the same pool |
| C7 | transfer ≤ source surplus and destination shortage | not applicable (no warehouse dimension) |
| C8 | supplier return ≤ recorded returnable quantity | `returnableMilli` from purchase line |
| C9 | replenishment order is not limited by on-hand stock | non-physical action, excluded from allocation |
| C10 | one action per replenishment need | `product:replenishment` decision key |
| C11 | no duplicate plan action ids | invariant assertion |

## 4. Why no MILP/LP solver

The audited data has **one stock location per product**. Batch-level and
product-level findings can nevertheless describe the same physical units, so the
engine first reserves disjoint quantities in a canonical allocation ledger:

- expired and expiring findings claim their own batch pool first;
- product-level overstock/slow-moving/dead-stock findings draw FEFO from the
  remaining non-expired batch pools and then from any unbatched balance;
- expired units are never consumed by a sell action;
- replenishment and pricing-review actions are non-physical and do not consume
  units.

After allocation, each decision pool (batch or product) has at most one selected
action. Because the remaining problem is separable by product and there are no
shared budgets, warehouse capacities, supplier capacities or transfer lanes,
lexicographic selection per pool is exact **for the generated candidate set**.
It is not a global optimum over every possible discount/quantity combination.

A MILP would add a solver dependency, numeric tolerances, time limits and
non-determinism risk without changing the selected actions. If per-warehouse
allocation, shared budgets or multi-period decisions are added, this is the
point where an LP/MILP or min-cost-flow model becomes justified.

## 5. Tie-breaking

Candidates are ordered lexicographically:

1. priority class: critical → high → medium → low
2. condition: expired → expiry → replenishment → overstock → slow-moving →
   dead stock → margin floor
3. evidence quality: validated → partial → insufficient → blocked
4. action preference:
   `supplier_return < warehouse_transfer < price_reduction < quarantine_disposal
   < replenish < stop_replenishment < promotion_review < margin_review < hold_review`
5. higher `netBenefitCents` (only within the same family/class)
6. product id, batch id, action type (lexicographic, stable)

No random tie-breaking and no dependence on input array order (verified by test).

## 6. Infeasibility handling

| Situation | Behaviour |
| --- | --- |
| No feasible candidate | explicit `hold_review` with reason; not silently dropped |
| Missing cost/price | price actions not generated; data-quality warning |
| Zero demand | no markdown candidate; hold / review |
| Expired stock | quarantine/disposal candidate only |
| Supplier returns disabled or no returnable line | no supplier-return candidate |
| Stale plan at execution | 409, action marked `stale`, no mutation |
| Invalid configuration | plan generation fails closed with a descriptive error |

## 7. Determinism of the optimizer

- Inputs sorted before selection.
- Financial values are integers.
- No time, randomness, locale formatting or object-key order in comparisons.
- The same snapshot/config produces the same selected actions and the same
  `planHash` (tested).

## 8. Scenario model

`POST /api/intelligence/scenarios` applies explicit hypothetical inputs to a
**cloned** snapshot:

- `priceChangePct` per product,
- `additionalOrderUnits` per product (treated as on-hand, documented),
- `stopReplenishmentFor` product ids.

It reruns the same engine and returns deltas. Scenarios are never persisted and
never modify inventory. No sales uplift is assumed for price changes.
