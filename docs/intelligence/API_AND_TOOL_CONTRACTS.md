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

**Status:** the HTTP endpoints are implemented and tested through the UI. The
tools are **not yet registered in the agent runtime registry**
(`src/agent/tools/registry.ts`) because that surface requires an approval-tier
and tool-metadata migration; wiring them is a documented remaining step. The LLM
cannot bypass the API regardless, because only this API mutates inventory.

## Error shape

```json
{ "success": false, "code"?: "stale_action", "error": "human readable", "plan"?: { } }
```
