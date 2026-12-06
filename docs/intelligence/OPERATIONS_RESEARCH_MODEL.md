# Operations Research Model

## 1. Decision variables

For product `i`, batch `b`, action type `a`:

- `x_{i,b,a} ∈ {0,1}` — whether the action is selected.
- `q_{i,b,a} ≥ 0` — quantity allocated to the action.
- `p_{i,b,a} ≥ 0` — proposed unit price (price actions only).

The UI shows `q` and `p` as integers in display units; the engine stores
milli-units and cents.

## 2. Objective

Maximize total modeled net benefit subject to feasibility:

```
max Σ_{i,b,a} x_{i,b,a} · NetBenefit_{i,b,a}
```

with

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
| C1 | `q ≤ available` for price/hold/return actions | quantity derived from effective batch/product quantity; invariant assertion |
| C2 | `q ≤ batch remaining` | FEFO effective quantity |
| C3 | expired batch ⇒ no sell/price action | rule R-01, action generator guard, invariant |
| C4 | `proposedPrice ≥ Pmin` | `max(Pmin, discounted)` + invariant |
| C5 | `proposedPrice ≤ currentPrice` for a markdown | invariant |
| C6 | one action per unit | `exclusivityKey = product:batch:units` |
| C7 | transfer ≤ source surplus and destination shortage | not applicable (no warehouse dimension) |
| C8 | supplier return ≤ recorded returnable quantity | `returnableMilli` from purchase line |
| C9 | replenishment order is not limited by on-hand stock | separate exclusivity key, invariant exemption |
| C10 | one action per replenishment need | `product:replenishment` |
| C11 | no duplicate plan action ids | invariant assertion |

## 4. Why no MILP/LP solver

The audited data has **one stock location per product** and actions are
separable by product/batch. The only coupling is the per-unit exclusivity
constraint C6, which makes the problem a set of independent "choose the best
action per exclusive unit pool" decisions.

For that structure, sorting all candidate actions by
`(netBenefit desc, preference, productId, batchId, actionType)` and greedily
taking the first action per exclusivity key is **exact**, not a heuristic:
choosing an action for one pool never changes the benefit or feasibility of a
different pool, and each pool contributes at most one action. Greedy on a
matroid-like partition is optimal.

A MILP would add a solver dependency, numeric tolerances, time limits and
non-determinism risk without changing the selected actions. The specification
explicitly forbids introducing solver complexity without a measurable benefit.
If per-warehouse allocation or shared budget constraints are added, this is the
point where an LP/MILP or min-cost-flow model becomes justified.

## 5. Tie-breaking

Candidates can tie on net benefit. The fixed lexicographic order is:

1. higher `netBenefitCents`
2. action preference:
   `supplier_return < warehouse_transfer < price_reduction < quarantine_disposal
   < replenish < stop_replenishment < promotion_review < margin_review < hold_review`
3. product id (lexicographic, stable)
4. batch id (lexicographic; empty before non-empty)
5. action type (lexicographic)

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
