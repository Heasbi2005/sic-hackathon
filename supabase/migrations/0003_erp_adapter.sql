-- =====================================================================
--  0003_erp_adapter.sql — ERP Schema Adapter (Views & Functions)
--  Maps agent_v_* views and agent_erp_* functions to supabase/schema.sql
--  and supabase/migrations/002_app_records.sql without altering existing tables.
-- =====================================================================

begin;

-- Deterministic default/virtual warehouse UUID per tenant (no warehouses table in schema.sql)
create or replace function public.agent_erp_default_warehouse(p_tenant_id uuid)
returns uuid
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select (
    pg_catalog.substr(
      pg_catalog.encode(
        pg_catalog.sha256(pg_catalog.convert_to('default-warehouse:' || p_tenant_id::text, 'UTF8')),
        'hex'
      ),
      1, 32
    )
  )::uuid;
$$;

-- ---------------------------------------------------------------------
-- 1. Security-Invoker ERP Views (agent_v_*)
-- ---------------------------------------------------------------------

create or replace view public.agent_v_products
with (security_invoker = true) as
select
  p.tenant_id,
  p.id as product_id,
  public.agent_erp_default_warehouse(p.tenant_id) as default_warehouse_id,
  p.category_id,
  p.name,
  public.agent_norm_ar(p.name) as name_norm,
  p.sku,
  p.barcode,
  p.unit,
  p.cost_price,
  p.sale_price,
  p.reorder_level,
  p.quantity_on_hand,
  p.track_expiry,
  p.is_active,
  p.notes,
  p.updated_at
from public.products p;

create or replace view public.agent_v_stock_balances
with (security_invoker = true) as
select
  p.tenant_id,
  public.agent_erp_default_warehouse(p.tenant_id) as warehouse_id,
  p.id as product_id,
  p.name,
  public.agent_norm_ar(p.name) as name_norm,
  p.unit,
  p.cost_price,
  p.sale_price,
  p.reorder_level,
  p.quantity_on_hand,
  coalesce(
    (
      select l.balance_after
        from public.agent_stock_ledger l
       where l.tenant_id    = p.tenant_id
         and l.warehouse_id = public.agent_erp_default_warehouse(p.tenant_id)
         and l.item_id      = p.id
       order by l.id desc
       limit 1
    ),
    p.quantity_on_hand
  ) as ledger_balance
from public.products p;

create or replace view public.agent_v_batches
with (security_invoker = true) as
select
  b.tenant_id,
  b.id as batch_id,
  b.product_id,
  p.name as product_name,
  public.agent_norm_ar(p.name) as product_name_norm,
  b.batch_no,
  b.expiry_date,
  b.unit_cost,
  b.quantity_received,
  b.quantity_remaining,
  b.received_at
from public.product_batches b
join public.products p
  on p.tenant_id = b.tenant_id and p.id = b.product_id;

create or replace view public.agent_v_parties
with (security_invoker = true) as
select
  c.tenant_id,
  'customer'::text as party_type,
  c.id as party_id,
  c.name,
  public.agent_norm_ar(c.name) as name_norm,
  c.phone,
  c.is_active
from public.customers c
union all
select
  s.tenant_id,
  'supplier'::text as party_type,
  s.id as party_id,
  s.name,
  public.agent_norm_ar(s.name) as name_norm,
  s.phone,
  s.is_active
from public.suppliers s;

create or replace view public.agent_v_low_stock
with (security_invoker = true) as
select * from public.low_stock_products;

create or replace view public.agent_v_expiring_batches
with (security_invoker = true) as
select * from public.expiring_batches;

create or replace view public.agent_v_app_products
with (security_invoker = true) as
select
  r.tenant_id,
  r.record_id,
  coalesce(r.data ->> 'name', '') as name,
  public.agent_norm_ar(coalesce(r.data ->> 'name', '')) as name_norm,
  r.data ->> 'code' as code,
  r.data ->> 'barcode' as barcode,
  r.data ->> 'unit' as unit,
  r.data ->> 'location' as location,
  r.data as raw_data,
  r.updated_at
from public.app_records r
where r.collection = 'products';

-- ---------------------------------------------------------------------
-- 2. ERP Adapter Functions (agent_erp_*)
-- ---------------------------------------------------------------------

-- Checks if the accounting period for p_ts is open.
-- Reads app_records('closedPeriods' / 'accountingPeriods') if present; defaults to true.
create or replace function public.agent_erp_is_period_open(
  p_tenant_id uuid,
  p_ts        timestamptz default now()
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_period text := pg_catalog.to_char(p_ts at time zone 'UTC', 'YYYY-MM');
  v_closed boolean := false;
begin
  select exists (
    select 1
      from public.app_records r
     where r.tenant_id  = p_tenant_id
       and r.collection in ('closedPeriods', 'accountingPeriods')
       and (
         r.record_id = v_period
         or coalesce(r.data ->> 'period', '') = v_period
       )
       and (
         coalesce((r.data ->> 'closed')::boolean, false) = true
         or coalesce(r.data ->> 'status', '') = 'closed'
       )
  )
    into v_closed;

  return not v_closed;
end;
$$;

create or replace function public.agent_erp_get_item_snapshot(
  p_tenant_id    uuid,
  p_product_id   uuid,
  p_warehouse_id uuid default null
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'product_id', p.id::text,
    'warehouse_id', coalesce(p_warehouse_id, public.agent_erp_default_warehouse(p.tenant_id))::text,
    'name', p.name,
    'unit', p.unit,
    'cost_price', p.cost_price::text,
    'sale_price', p.sale_price::text,
    'quantity_on_hand', p.quantity_on_hand::text,
    'is_active', p.is_active
  )
  from public.products p
  where p.tenant_id = p_tenant_id
    and p.id        = p_product_id;
$$;

create or replace function public.agent_erp_apply_stock_movement(
  p_tenant_id     uuid,
  p_product_id    uuid,
  p_warehouse_id  uuid,
  p_movement_type public.movement_type,
  p_quantity      numeric,
  p_unit_cost     numeric default null,
  p_reference_id  uuid default null,
  p_actor_id      uuid default null,
  p_note          text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_mov_id     uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.inventory_movements (
    tenant_id, product_id, movement_type, quantity, unit_cost,
    reference_type, reference_id, note, created_by
  )
  values (
    p_tenant_id, p_product_id, p_movement_type, p_quantity, p_unit_cost,
    'agent_proposals', p_reference_id, p_note, p_actor_id
  )
  returning id into v_mov_id;

  return v_mov_id;
end;
$$;

create or replace function public.agent_erp_update_price(
  p_tenant_id  uuid,
  p_product_id uuid,
  p_sale_price numeric default null,
  p_cost_price numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  update public.products
     set sale_price = coalesce(p_sale_price, sale_price),
         cost_price = coalesce(p_cost_price, cost_price)
   where tenant_id = p_tenant_id
     and id        = p_product_id;
end;
$$;

create or replace function public.agent_erp_record_sale(
  p_tenant_id   uuid,
  p_customer_id uuid,
  p_actor_id    uuid,
  p_subtotal    numeric,
  p_notes       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_id         uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.sales (tenant_id, customer_id, status, subtotal, source, notes, created_by, confirmed_at)
  values (p_tenant_id, p_customer_id, 'confirmed', p_subtotal, 'chat', p_notes, p_actor_id, now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.agent_erp_record_purchase(
  p_tenant_id   uuid,
  p_supplier_id uuid,
  p_actor_id    uuid,
  p_subtotal    numeric,
  p_notes       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_id         uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.purchases (tenant_id, supplier_id, status, subtotal, source, notes, created_by, confirmed_at)
  values (p_tenant_id, p_supplier_id, 'confirmed', p_subtotal, 'chat', p_notes, p_actor_id, now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.agent_erp_record_return(
  p_tenant_id   uuid,
  p_return_type public.return_type,
  p_actor_id    uuid,
  p_subtotal    numeric,
  p_reason      text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_id         uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.returns (tenant_id, return_type, status, subtotal, reason, created_by, confirmed_at)
  values (p_tenant_id, p_return_type, 'confirmed', p_subtotal, p_reason, p_actor_id, now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.agent_erp_record_payment(
  p_tenant_id   uuid,
  p_party_type  public.party_type,
  p_party_id    uuid,
  p_direction   public.payment_direction,
  p_amount      numeric,
  p_actor_id    uuid,
  p_notes       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_id         uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.payments (
    tenant_id, party_type, customer_id, supplier_id, direction, amount, notes, created_by
  )
  values (
    p_tenant_id,
    p_party_type,
    case when p_party_type = 'customer' then p_party_id else null end,
    case when p_party_type = 'supplier' then p_party_id else null end,
    p_direction,
    p_amount,
    p_notes,
    p_actor_id
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.agent_erp_record_expense(
  p_tenant_id uuid,
  p_category  text,
  p_amount    numeric,
  p_actor_id  uuid,
  p_desc      text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_id         uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  insert into public.expenses (tenant_id, category, amount, description, source, created_by)
  values (p_tenant_id, coalesce(nullif(p_category, ''), 'general'), p_amount, p_desc, 'chat', p_actor_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.agent_erp_reverse_expense(
  p_tenant_id  uuid,
  p_expense_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_deleted_id uuid;
begin
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_ERP_CALL' using errcode = '42501';
  end if;

  delete from public.expenses
   where tenant_id = p_tenant_id
     and id        = p_expense_id
   returning id into v_deleted_id;

  return v_deleted_id is not null;
end;
$$;

-- Privileges on views & adapter functions
revoke all on
  public.agent_v_products,
  public.agent_v_stock_balances,
  public.agent_v_batches,
  public.agent_v_parties,
  public.agent_v_low_stock,
  public.agent_v_expiring_batches,
  public.agent_v_app_products
  from public, anon;

grant select on
  public.agent_v_products,
  public.agent_v_stock_balances,
  public.agent_v_batches,
  public.agent_v_parties,
  public.agent_v_low_stock,
  public.agent_v_expiring_batches,
  public.agent_v_app_products
  to authenticated, service_role;

grant execute on function public.agent_erp_default_warehouse(uuid) to authenticated, service_role;
grant execute on function public.agent_erp_is_period_open(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.agent_erp_get_item_snapshot(uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.agent_erp_apply_stock_movement(uuid, uuid, uuid, public.movement_type, numeric, numeric, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_erp_apply_stock_movement(uuid, uuid, uuid, public.movement_type, numeric, numeric, uuid, uuid, text) to service_role;

revoke all on function public.agent_erp_update_price(uuid, uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.agent_erp_update_price(uuid, uuid, numeric, numeric) to service_role;

revoke all on function public.agent_erp_record_sale(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.agent_erp_record_sale(uuid, uuid, uuid, numeric, text) to service_role;

revoke all on function public.agent_erp_record_purchase(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.agent_erp_record_purchase(uuid, uuid, uuid, numeric, text) to service_role;

revoke all on function public.agent_erp_record_return(uuid, public.return_type, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.agent_erp_record_return(uuid, public.return_type, uuid, numeric, text) to service_role;

revoke all on function public.agent_erp_record_payment(uuid, public.party_type, uuid, public.payment_direction, numeric, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_erp_record_payment(uuid, public.party_type, uuid, public.payment_direction, numeric, uuid, text) to service_role;

revoke all on function public.agent_erp_record_expense(uuid, text, numeric, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_erp_record_expense(uuid, text, numeric, uuid, text) to service_role;

revoke all on function public.agent_erp_reverse_expense(uuid, uuid) from public, anon, authenticated;
grant execute on function public.agent_erp_reverse_expense(uuid, uuid) to service_role;

commit;
