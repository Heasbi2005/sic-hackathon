# Action Generation Specification

The generator never jumps from a condition to one predetermined solution. It
creates every feasible candidate for a finding, computes the financial basis,
then the optimizer selects one action per exclusive unit pool.

## Action taxonomy

| `actionType` | Purpose | Execution | Requires approval |
| --- | --- | --- | --- |
| `price_reduction` | markdown at-risk/excess stock | product sale-price update | if exposure ≥ threshold |
| `supplier_return` | return excess to supplier for credit | existing supplier-return workflow | always |
| `warehouse_transfer` | rebalance between warehouses | **not generated** (no warehouse ledger) | — |
| `replenish` | order against a shortfall | manual purchasing screen | if cost unknown or ≥ threshold |
| `stop_replenishment` | withhold a planned order | **not generated** (no open POs) | — |
| `quarantine_disposal` | expired stock compliance path | manual compliance workflow | always |
| `promotion_review` | dead stock promotion assessment | manual | always |
| `margin_review` | price below margin floor | manual | always |
| `hold_review` | explicit "no action" decision | acknowledgement only | no |

## Candidate rules by condition

### expired_stock
- One `quarantine_disposal` candidate.
- No `price_reduction`, ever.
- Book value is exposure; no recovery is claimed.

### expiry_risk
1. `supplier_return` if `supplierReturns.enabled` and the batch has a recorded
   returnable purchase line and net benefit > 0.
2. `price_reduction` if:
   - demand > 0,
   - cost and price known,
   - `maxFeasibleDiscount > 0`,
   - proposed price < current price and ≥ floor.
3. `hold_review` if nothing else is feasible.

Proposed markdown quantity = measured at-risk batch quantity. Discount is the
smaller of the policy maximum and the margin-feasible maximum. No sales uplift is
assumed.

### overstock
- Same price/supplier-return/hold candidates.
- Quantity = excess above `max(reorderLevel, D · targetCoverDays)`.

### slow_moving
- Same candidates; quantity = available quantity.
- Constant month-long discounts are avoided by the priority class and margin
  floor, not by inventing demand.

### dead_stock
- `promotion_review` only.
- Zero sales are insufficient evidence for an automatic markdown.

### replenishment_shortage
- One `replenish` candidate with carton-rounded target quantity.
- `approvalRequired` when cost is missing or estimated cost exceeds
  `approvals.financialThresholdCents` (default 1,000.00).
- Execution unsupported: the backend has no purchase-order draft workflow.

### margin_floor_breach
- `margin_review` only; no markdown.

## Allocation and exclusivity

Before candidates are generated, findings are sorted by decision priority and
claim disjoint quantities from a canonical allocation ledger:

- expired and expiring findings claim their own batch pool first;
- product-level overstock/slow-moving/dead-stock findings draw FEFO from the
  remaining non-expired batch pools, then from unbatched stock;
- a product-level finding never consumes expired units;
- replenishment and pricing-review findings are non-physical and do not consume
  units.

Candidates then carry `exclusivityKey`:

- unit actions: `productId:batchId|"product":units`
- replenishment: `productId:replenishment`
- pricing review: `productId:pricing`

Only the first candidate per key (after lexicographic policy sorting) is
selected. Allocation makes batch-level and product-level actions share the same
physical stock, so the same units are never discounted and returned, or counted
in two overlapping findings. Aggregate product and batch limits are asserted by
`assertPlanInvariants`.

## Preference order (tie-break)

`supplier_return` → `warehouse_transfer` → `price_reduction` →
`quarantine_disposal` → `replenish` → `stop_replenishment` →
`promotion_review` → `margin_review` → `hold_review`.

Rationale: concrete recovery/removal before price intervention; price before
write-off; explicit review last.

## Action payload

Every action contains:

- product/sku/category/batch identifiers (warehouse is `null` today),
- condition and action type,
- priority class + score components,
- status (`proposed` by default),
- proposed quantity/price (integer units),
- financial impact with basis and notes,
- evidence list with source labels,
- calculation trace (formula, inputs, result, precision),
- assumptions,
- data-quality status,
- approval requirement,
- execution support flag and human-readable note,
- `sourceState` used for stale detection,
- prepared execution payload only for supported actions.

## Status lifecycle

```
proposed ──accept──▶ accepted ──execute──▶ executed
   │                   │                    └── failed
   └──reject──▶ rejected
proposed/accepted ──state changed──▶ stale ──recalculate──▶ (new plan)
```

- Accepting does not execute.
- Execution requires owner/admin, a fresh snapshot and an idempotency key.
- Recalculation supersedes the whole plan; the old plan is preserved read-only.

## Guarantees checked by `assertPlanInvariants`

- no duplicate action ids,
- no negative quantity,
- unit actions do not exceed available stock,
- price actions do not exceed current price and do not go below the floor,
- expired stock never gets a sell action.
