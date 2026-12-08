# Operations Research Model

> **Status.** §1–§8 describe `engine-1.0.0`. Section 9 records what
> `engine-1.1.0` changed (demand distribution + statistical safety stock) and
> which of the gaps in `OR_UPGRADE_PLAN.md` remain open.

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

## 9. What engine-1.1.0 changed, and what is still open

### Implemented (Phase 0 + Phase 1 of `OR_UPGRADE_PLAN.md`)

1. **Demand is now a distribution, not a scalar.** `snapshot.ts` buckets the same
   confirmed invoices into a per-day integer series on
   `demand.dailySeriesMilli`, and derives `stdDevDailyMilli`,
   `coefficientOfVariation` and an XYZ `variabilityClass`. This is the missing
   *Learn* input for every stochastic policy downstream.
2. **Safety stock is statistical.** `metrics.ts::safetyStockMilli` implements
   `SS = z(α)·σ_d·√L` with an explicit cycle service level (default 95%) and a
   documented policy fallback when variance is unavailable. The reorder point is
   `max(reorderLevel, μ_d·L + SS)`.
3. **Ordering is locale-free.** All comparators use `compareIds` (UTF-16 code-unit
   order). `localeCompare` previously made tie-breaking — and therefore
   `planHash` — depend on the runtime's ICU build.
4. **The margin floor is exact.** `minimumPriceCents` uses integer arithmetic
   instead of `Math.ceil(cost / (1 − m))`.
5. **Explanations carry the model.** Replenishment evidence and traces state σ,
   CV/XYZ class, which safety-stock method ran, the z value and the realised
   cycle service level — so a reviewer can see whether a number is statistical
   or a policy constant.

### Still open (unchanged by this phase)

| Gap | Where it is addressed |
| --- | --- |
| EOQ / `(s,S)` — ordering and holding cost are still absent | `OR_UPGRADE_PLAN.md` §2.4 |
| Newsvendor / elasticity pricing; markdown is still a policy search | §2.3, needs the price event log (§6.1) |
| Robust quantile scenarios (minimax regret) | §2.5 |
| `decisionHash` vs `artifactHash` split, SHA-256 audit hash | §4.2–4.3 |
| Priority score is displayed but does not decide | §2.6 |
| Assistant has no intelligence tools | §5, Phase 2 |
| Walk-forward backtest of decision *quality* | §7, Phase 3 |

The separability argument in §4 still holds: no shared budget, no warehouse
dimension, no freight tiers. **No LP/MILP solver is warranted yet.** The
statistical changes above alter the *parameters* of each independent decision
pool, not the structure of the selection problem, so lexicographic selection per
pool remains exact for the generated candidate set.

