# API and Tool Contracts

Base path: `/api/intelligence`  
Auth: existing Supabase cookie session; every request is tenant-scoped by RLS.  
Non-GET requests pass the existing same-origin CSRF check.  
`Idempotency-Key` is required for `execute` (and is sent automatically by
`src/services/api.ts` for mutations).

## Roles

| Action | viewer | staff | admin/owner |
| --- | --- | --- | --- |
| list/read plan, config | ✅ | ✅ | ✅ |
| create plan / recalculate / scenario | ❌ | ✅ | ✅ |
| accept/reject action | ❌ | ✅ | ✅ |
| execute action | ❌ | ❌ | ✅ |

## Endpoints

### `GET /api/intelligence/config`

Returns the system rule configuration and version stamps.

```json
{ "success": true, "rulesetVersion": "rules-2026-12-05.1", "algorithmVersion": "engine-1.0.0",
  "configurationVersion": "config-2026-12-05.1", "config": { } }
```

### `GET /api/intelligence/plans`

Returns up to 30 plan summaries, newest first.

```json
{ "success": true, "plans": [ { "id", "createdAt", "analysisDate", "snapshotHash",
  "planHash", "status", "summary" } ] }
```

### `POST /api/intelligence/plans`

Creates a plan from the current inventory snapshot. No client-supplied
thresholds are accepted (configuration changes must be explicit and versioned).
Returns `201`.

```json
{ "success": true, "plan": { /* InventoryPlan */ } }
```

### `GET /api/intelligence/plans/:id`

Returns one plan. `404` if missing or owned by another tenant.

### `POST /api/intelligence/plans/:id/recalculate`

Generates a new plan from current data, marks the previous plan `superseded`
(preserved read-only) and links both.

```json
{ "success": true, "plan": { }, "supersededPlanId": "uuid" }
```

### `POST /api/intelligence/plans/:id/actions/:actionId/decision`

Body: `{ "decision": "accept" | "reject", "note"?: string }`

- `accept` first revalidates `sourceState`. If stock, price, cost, batch quantity
  or batch expiry changed, the action is persisted as `stale` and the response is
  `409 { code: "stale_action", plan }`.
- Accepting never executes inventory changes.

```json
{ "success": true, "plan": { }, "action": { } }
```

### `POST /api/intelligence/plans/:id/actions/:actionId/execute`

Requirements:

- owner/admin,
- action status `accepted` or `approved`,
- fresh `sourceState`,
- supported action type (`price_reduction`, `supplier_return`, `hold_review`),
- `Idempotency-Key` header.

Supported behaviour:

| Action | Execution |
| --- | --- |
| `price_reduction` | `updateProduct(productId, { salePrice })` through the repository |
| `supplier_return` | `recordSupplierReturn(payload)` through the repository |
| `hold_review` | acknowledgment only; no inventory mutation |

Unsupported actions return `409` with `executionNote`; they are never marked
executed.

```json
{ "success": true, "plan": { }, "action": { }, "result": { /* repository result */ } }
```

Errors: `400` missing key, `403` role, `409` not accepted / stale / unsupported,
`404` plan or action missing.

### `GET /api/intelligence/daily-brief`

Returns the deterministic Daily Brief synthesized from the tenant's latest stored
plan (or a non-persisted live preview if no plan exists yet) plus operational
record freshness (`latestSalesAt`, `latestPurchaseAt`, `latestStockMovementAt`,
`staleSources`), top prioritized open decisions, factual highlights with source
references, and waiting/ready/stale/data-blocker counts. Never mutates store data.

```json
{ "success": true, "brief": { "generatedAt": "...", "analysisWindow": {}, "freshness": {}, "planMeta": {}, "highlights": [], "topDecisions": [], "counts": {} } }
```

### `POST /api/intelligence/scenarios`

Body:

```json
{
  "base": "latest | plan-uuid",
  "priceChangePct": [ { "productId": "P1", "pct": -10 } ],
  "additionalOrderUnits": [ { "productId": "P1", "units": 100 } ],
  "stopReplenishmentFor": [ "P1" ]
}
```

Runs the same engine on a cloned snapshot and returns
`{ success, scenarioPlan, basePlanId, deltas, assumptions, persisted: false }`.
It never writes inventory or a plan.

## Agent / LLM contract

The planning engine is available to the assistant as **read-only tools** over
the same HTTP surface. No tool may:

- change a recommended quantity, price, discount, priority or financial figure,
- generate a plan without calling the engine,
- execute an action without an authorized human approval.

The intended tool names are:

| Tool | Endpoint | Access |
| --- | --- | --- |
| `inventory_plan_start` | `POST /plans` | staff+ |
| `inventory_plan_get` | `GET /plans/:id` | authenticated |
| `inventory_plan_list` | `GET /plans` | authenticated |
| `inventory_plan_recalculate` | `POST /plans/:id/recalculate` | staff+ |
| `inventory_plan_action_details` | `GET /plans/:id` (action subset) | authenticated |
| `inventory_plan_action_accept` | `POST .../decision` | staff+ |
| `inventory_plan_action_reject` | `POST .../decision` | staff+ |
| `inventory_plan_action_execute` | `POST .../execute` | admin/owner |

**Status:** the HTTP endpoints are implemented and tested through the UI, and the
read-only intelligence tools (`intelligence.get_plan`, `intelligence.get_action`,
`intelligence.list_data_gaps`, `intelligence.simulate_scenario`,
`intelligence.backtest`, `intelligence.assess_risk`,
`intelligence.price_elasticity`, and `business.daily_brief`) are registered in
`src/agent/tools/registry.ts` with Zod input contracts in
`src/agent/contracts/tools.ts` and tenant-scoped handlers in
`src/api/agent/appBridge.ts`. Write actions remain gated behind the existing
human-approved HTTP/proposal workflows — the LLM cannot bypass approval or
mutate inventory directly.

## Error shape

```json
{ "success": false, "code"?: "stale_action", "error": "human readable", "plan"?: { } }
```

## Agent tools (Phase 2, engine-1.1.0)

The assistant can now reach the planner. All four tools are **read** (tier 0,
all roles) — the model can obtain decisions, never create them.

| Tool | Returns | Notes |
| --- | --- | --- |
| `intelligence.get_plan` | plan summary + `planHash` + version stamps + up to 100 actions with quantity, price, priority, evidence, formula | `source: 'latest'` (default) or `'generate'` |
| `intelligence.get_action` | one action or one product's actions with `calculation_trace`, `calculation_steps`, `why`, `source_state` | requires `action_id` XOR `product_record_id` |
| `intelligence.list_data_gaps` | capability warnings + non-info `dataQuality` warnings + blocking count | the honest "I cannot know this" surface |
| `intelligence.simulate_scenario` | scenario deltas + assumptions, `persisted: false` | price %, extra units, stop replenishment |
| `intelligence.backtest` | walk-forward metrics + per-origin rows + caveat notes | answers "is this accurate?" with measurements |
| `intelligence.assess_risk` | low/base/high regime plans + per-product minimax regret + assumptions | answers "how risky is this plan?" |
| `intelligence.price_elasticity` | own-price elasticity fits + rejection reasons from realised weekly prices | answers "will a markdown work?" |
| `business.daily_brief` | deterministic daily brief: top prioritized decisions, data freshness, stale sources, highlights | answers "what needs my attention today?" |

### Staleness rule

`source: 'latest'` re-computes the plan from current data and only returns a
stored plan when **both `snapshotHash` and `planHash` match** the freshly
computed one. Reporting order:

- `generated_live` — no equivalent stored plan; the numbers are current.
- `stored_fresh` — a stored plan reproduces exactly from current data.

An out-of-date stored plan is never served, because numbers that no longer
describe the inventory are worse than no numbers.

### Numeric grounding gate

Every run now ends with a check (`src/agent/gate/numericGuard.ts`): each
quantity, price, amount, percentage or day-count in the answer must appear in a
tool result from that turn (display rounding is tolerated). Failures emit
`answer.ungrounded_numbers` with the offending values and set
`RunResult.numericGrounding.ok = false`. The gate detects and reports; it never
rewrites the answer.

### Backtest semantics (`intelligence.backtest`)

Origins form a fixed lattice ending at the store's analysis date; each origin
re-plans using only data dated on or before it. Metrics:

| Metric | Meaning | Null when |
| --- | --- | --- |
| `expiryRecall` | share of units that expired which the plan flagged at risk | nothing expired |
| `expiryPrecision` | share of flagged units that did expire | nothing was flagged |
| `atRiskOverstatement` | flagged ÷ actually-expired (1.0 is unbiased) | nothing expired |
| `replenishmentHitRate` | origins with an order where sales then occurred | no orders |
| `replenishmentOverOrder` | ordered units ÷ units sold | no sales |
| `planStability` | Jaccard of action ids between consecutive origins | fewer than 2 origins |

`null` is a first-class answer: an undefined metric is reported as `null` with a
note, never as a perfect score.

### Regime analysis (`intelligence.assess_risk`)

Each product is re-planned under three demand regimes taken from its own
observed selling-day series: p10, the expected rate, and p90. The report returns
per-regime plan hashes, action counts, and per-product regret.

**Regret definition.** For each product, the worst-case shortfall between the
best achievable value for that regime and what the held plan achieves under it.
This requires a 3×3 cross-evaluation — a plan is scored under every regime, not
just its own. A diagonal-only comparison measures value dispersion, not regret,
and produces false alarms.

**Honesty rules baked into the code:**

- no variance evidence ⇒ no low/high regime (no invented upside);
- regret is reported per product and never summed across products;
- the three regimes are equal-weighted as a stated convention, not as a
  probability estimate;
- scenario value is `netBenefit + potentialRecovery` over the chosen actions —
  an action-ranking scale, explicitly not a profit forecast.


### Replenishment policy in the plan payloads (engine-1.2.0)

`intelligence.get_plan` → `config` gained two fields:

| field | meaning |
| --- | --- |
| `ordering_cost_cents` | fixed cost per order `K`. **0 = economic model off** (default). |
| `holding_cost_pct_per_year` | annual holding cost as a fraction of unit cost `h = unitCost · pct`. |

Every replenishment action's evidence also carries an `Order-up-to target` row
and a `Replenishment policy` row. They state one of:

- `EOQ = sqrt(2 × K × D/h)` with the actual `K`, `D`, `h` — `(s, S)` applied;
- `coverage convention: <reason>` — the economic model was **not** applied, with
  the reason (`no fixed ordering cost configured`, `unit cost unknown`,
  `holding cost is zero`, `no expected demand`);
- `coverage floor above the economic target` — both applied, and the coverage
  requirement was the binding constraint.

A coverage target and an economic target can coincidentally be equal, so the
policy row — not the number — is what the assistant must cite when asked *why*
the order quantity is what it is.

### Price elasticity (`intelligence.price_elasticity`, engine-1.3.0)

Read-only, tier 0, all roles. Fits each product's own-price elasticity from the
realised weekly `netUnitPrice` of confirmed invoices.

Input: `{ minimum_buckets?: 2–520, minimum_r2?: 0–1 }`.

Output:

| field | meaning |
| --- | --- |
| `price_buckets` | weekly price/quantity buckets found in the window |
| `products_with_fitted_elasticity` | products with an accepted fit |
| `products_rejected` | products with price history but no credible fit |
| `capability_available` | `fitted > 0`. **When false, every markdown the app proposes is an assumption.** |
| `products[]` | per product: `elasticity`, `r2`, `observations`, `rejection`, `reason` |

`elasticity` is `null` — never `0`, never `-1` — when no fit was accepted. Null
means "no evidence", and the assistant must say so rather than imply price does
not matter. `rejection` is one of `too_few_buckets`, `no_price_variation`,
`degenerate_fit`, `low_r2`, `implausible_elasticity`.

### Markdown basis in plan actions (engine-1.3.0)

`price_reduction` actions now come from a newsvendor optimisation, and the
financial block states which kind of evidence produced them:

| field | value | meaning |
| --- | --- | --- |
| `benefitBasis` | `modeled` | an elasticity was fitted; the expected contribution is modelled |
| `benefitBasis` | `conditional_unknown_demand` | no elasticity; the discount is an assumption |
| `demandImpact` | `modeled` / `unknown` | same distinction, as its own field |
| `notes[]` | | includes the newsvendor notes, expected units sold/leftover, and the margin floor |

The trace carries `elasticity`, `horizonDays`, `criticalRatio`,
`expectedUnitsSold` and `sellThroughProbability`, so a reviewer can reconstruct
the decision. `sellThroughProbability` is below 1 whenever demand is finite —
a discount never "guarantees" clearing the stock.

### Plan identity fields in summaries (engine-1.3.0)

`GET /api/intelligence/plans` summaries carry `snapshotHash`, `planHash`,
`decisionHash` and `artifactHash`.

| hash | algorithm | covers | use |
| --- | --- | --- | --- |
| `planHash` | FNV-1a 64 (16 hex) | decisions + evidence + traces, synchronous | in-run identity and cheap comparison |
| `decisionHash` | SHA-256 (64 hex) | decisions only — no evidence, trace or assumptions; actions sorted by id | "is this the same decision?" |
| `artifactHash` | SHA-256 (64 hex) | the derived artifact including presentation, **excluding** `createdAt`, `snapshotAt`, `stages` | tamper-evidence and recomputation checks |

`artifactHash` must be stable across runs on identical inputs; that is what makes
it verifiable. Editing an evidence row or a trace changes `artifactHash` but not
`decisionHash`.

### Service-level metric in plan config (engine-1.4.0)

`intelligence.get_plan` → `config` gained:

| field | meaning |
| --- | --- |
| `service_level_metric` | `cycle` (default) or `fill` |
| `fill_rate_target` | target fill rate in (0, 1), used when the metric is `fill` |

`cycle_service_level` remains. Both are exposed because they are different
promises that produce different reorder points: a 95% cycle service level is not a
95% fill rate, and a client must be able to tell which one a plan keeps. Per
product, `serviceLevelMetric` and `effectiveFillRatePct` report the metric and the
achieved service.
