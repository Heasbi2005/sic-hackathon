# Database Design

## 1. Existing storage (audited)

The production Supabase backend stores the whole inventory state as JSON records
in `public.app_records`:

```
app_records(tenant_id, collection, record_id, data jsonb, sort_key, ...)
```

Collections used by the inventory engine: `products`, `movements`, `returns`,
`suppliers`, `companies`, `delegates`, `purchaseInvoices`, `stockOutInvoices`,
`paymentVouchers`, `inventoryAudits`, `auditLogs`, `financialEntries`.

RLS scopes every row by `tenant_id`; commits go through `public.app_commit`
with optimistic versioning (`app_state.version`).

## 2. Plan storage implemented now

Plans live in the tenant's `app_records` partition under a new collection:

```
collection = 'inventoryPlans'
record_id  = plan.id (UUID)
data       = InventoryPlan JSON
sort_key   = Date.now()
```

This avoids a new table/migration and inherits tenant isolation, RLS, backup and
audit behaviour. Plan writes go through `putRecord` (idempotent upsert on
`tenant_id, collection, record_id`).

### InventoryPlan JSON

```jsonc
{
  "id": "uuid",
  "tenantId": "uuid",
  "createdBy": "user name",
  "createdAt": "ISO",
  "analysisDate": "YYYY-MM-DD",
  "timezone": "Africa/Cairo",
  "status": "proposed | partially_reviewed | reviewed | superseded",
  "snapshotAt": "ISO",
  "snapshotHash": "16 hex",
  "planHash": "16 hex",
  "rulesetVersion": "rules-2026-12-05.1",
  "configurationVersion": "config-2026-12-05.1",
  "algorithmVersion": "engine-1.0.0",
  "calculationVersion": "math-1.0.0",
  "numericPrecision": "money:cents;qty:milli;rate:micro;rounding:half_up",
  "config": { /* ResolvedRuleConfig */ },
  "configPolicy": { /* optional explicit overrides */ },
  "summary": { /* counts and totals */ },
  "dataQuality": [ { "code", "message", "severity", "productId?", "batchId?" } ],
  "stages": [ { "stage", "status", "durationMs", "detail" } ],
  "actions": [ InventoryPlanAction ],
  "supersedesPlanId": "uuid?",
  "supersededByPlanId": "uuid?"
}
```

### InventoryPlanAction JSON

```jsonc
{
  "id": "act-<stable hash>",
  "planId": "uuid",
  "productId", "productName", "sku", "category",
  "batchId": "uuid|null", "batchNumber": "string|null",
  "warehouseId": null,
  "condition": "expiry_risk | ...",
  "actionType": "price_reduction | ...",
  "priority": { "class", "score", "expiryRisk", "financialExposure",
                "shortageImpact", "operationalUrgency", "rule" },
  "status": "proposed | accepted | rejected | ... | stale",
  "proposedQuantityMilli": 120000,
  "proposedPriceCents": 7778,
  "financial": { /* FinancialImpact */ },
  "evidence": [ { "label", "value", "source" } ],
  "calculationTrace": { "formula", "inputs", "result", "precision" },
  "assumptions": ["..."],
  "dataQuality": "validated | partially_validated | insufficient_data | blocked",
  "approvalRequired": true,
  "executionSupported": false,
  "executionNote": "...",
  "sourceState": { "productAvailableMilli", "productPriceCents",
                    "productCostCents", "batchRemainingMilli", "batchExpiryDate" },
  "executionPayload": { /* only for supported actions */ },
  "executedAt", "executedBy", "executionResult",
  "reviewedAt", "reviewedBy", "reviewNote", "staleReason"
}
```

`sourceState` is the stale-detection contract. Execution and acceptance compare
it with the current product/batch and refuse stale actions.

## 3. Why not normalized tables now

A normalized `inventory_plans` + `inventory_plan_actions` + `inventory_decision_traces`
schema would be cleaner for querying thousands of plans, but:

- the existing store intentionally keeps one JSON document per tenant;
- RLS, backups, export and optimistic commits already work for collections;
- a migration would duplicate tenant authorization code;
- plan volume is currently low and lists are capped at 30.

This is an acknowledged limitation, not a claim of ideal design.

## 4. Proposed normalized schema (when plan volume grows)

```sql
create table public.inventory_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  snapshot_id text not null,
  status text not null,
  analysis_date date not null,
  ruleset_version text not null,
  configuration_version text not null,
  algorithm_version text not null,
  summary jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table public.inventory_plan_actions (
  id text not null,
  plan_id uuid not null references public.inventory_plans(id) on delete cascade,
  tenant_id uuid not null,
  product_id uuid not null,
  warehouse_id uuid,
  batch_id uuid,
  action_type text not null,
  condition text not null,
  priority text not null,
  priority_score numeric(6,4) not null,
  status text not null,
  proposed_quantity numeric(16,3),
  proposed_price numeric(14,2),
  financial_impact jsonb not null,
  explanation jsonb not null,
  calculation_trace jsonb not null,
  data_quality text not null,
  source_state jsonb not null,
  created_at timestamptz not null default now(),
  primary key (plan_id, id)
);

create table public.inventory_plan_executions (
  id bigint generated always as identity primary key,
  plan_id uuid not null,
  action_id text not null,
  execution_status text not null,
  executed_by uuid,
  idempotency_key text not null,
  execution_result jsonb,
  executed_at timestamptz not null default now(),
  unique (plan_id, action_id, idempotency_key)
);

create index on public.inventory_plans (tenant_id, created_at desc);
create index on public.inventory_plan_actions (tenant_id, product_id, status);
```

Enable RLS on all three with `tenant_id = public.current_tenant_id()` policies.
Executions should additionally require an approval record if a multi-step
approval chain is introduced.

## 5. Indexing and pagination

Current implementation:

- list: fetch the tenant's `inventoryPlans` records, filter by `tenantId`, sort by
  `createdAt` descending, return at most 30 summaries;
- no server-side pagination for actions (a plan is returned whole).

Before large-scale rollout: move to the normalized schema, paginate actions by
priority, and store only summaries in list responses (already done).
