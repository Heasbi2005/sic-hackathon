-- Baseline: existing application schema before app_records and the agent.
-- Existing projects: mark this migration applied; do not replay it.

-- =====================================================================
--  AI Store Operations Manager - Multi-tenant Supabase schema
-- ---------------------------------------------------------------------
--  How to use:
--    Supabase Dashboard -> SQL Editor -> New query -> paste this whole
--    file -> Run.  Run it ONCE on a fresh project (Postgres 15+).
--    Everything runs inside one transaction: if anything fails, nothing
--    is created, so you can fix and re-run.
--
--  Model:
--    * tenants          = one row per store (client).
--    * tenant_members   = which auth user belongs to which store, + role.
--    * every business table has tenant_id and Row Level Security (RLS),
--      so a user only ever sees rows of the stores they are a member of.
--    * Roles: owner > admin > staff > viewer
--        viewer : read only
--        staff  : read + create/edit operations, approve AI actions
--        admin  : + delete, manage members (except owners), settings
--        owner  : everything, incl. owners and deleting the store
--    * pending_actions  = transactions prepared by the AI that wait for a
--      human to approve before the backend executes them.
--    * Stock and money are kept consistent by the database itself
--      (triggers), not by the AI: confirming a sale/purchase/return posts
--      inventory movements, movements update stock, payments update
--      paid amounts, and confirmed documents become read-only.
--
--  Backend note:
--    The service_role key BYPASSES RLS. Any server code that uses it
--    must always filter by tenant_id itself. Prefer calling Supabase
--    with the user's own JWT so RLS protects you automatically.
-- =====================================================================

begin;

create schema if not exists private;

-- ---------------------------------------------------------------------
-- 1. Enum types
-- ---------------------------------------------------------------------
create type public.tenant_role       as enum ('owner', 'admin', 'staff', 'viewer');
create type public.doc_status        as enum ('draft', 'confirmed', 'cancelled');
create type public.entry_source      as enum ('manual', 'chat', 'voice', 'ocr', 'import');
create type public.payment_method    as enum ('cash', 'card', 'bank_transfer', 'wallet', 'cheque', 'other');
create type public.party_type        as enum ('customer', 'supplier');
create type public.payment_direction as enum ('in', 'out');   -- in = money received, out = money paid
create type public.return_type       as enum ('customer_return', 'supplier_return');
create type public.movement_type     as enum (
  'opening', 'purchase', 'sale', 'customer_return', 'supplier_return',
  'adjustment', 'damage', 'expired', 'reversal'
);
create type public.ai_action_type    as enum (
  'record_sale', 'record_purchase', 'record_return', 'record_payment',
  'record_expense', 'create_product', 'update_product', 'update_price',
  'stock_adjustment', 'create_customer', 'create_supplier', 'other'
);
create type public.pending_status    as enum (
  'pending', 'approved', 'rejected', 'executed', 'failed', 'expired'
);

-- ---------------------------------------------------------------------
-- 2. Tenancy core
-- ---------------------------------------------------------------------
create table public.tenants (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(trim(name)) > 0),
  slug               text unique,
  currency           text not null default 'EGP',
  timezone           text not null default 'Africa/Cairo',
  expiry_alert_days  integer not null default 60 check (expiry_alert_days >= 0),
  plan               text not null default 'starter'
                       check (plan in ('starter', 'professional', 'business')),
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table public.tenant_members (
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.tenant_role not null default 'staff',
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index tenant_members_user_idx on public.tenant_members (user_id);

create table public.tenant_invitations (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  email        text not null check (position('@' in email) > 1),
  role         public.tenant_role not null default 'staff',
  token        uuid not null unique default gen_random_uuid(),
  invited_by   uuid default auth.uid() references auth.users (id) on delete set null,
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tenant_invitations_tenant_idx on public.tenant_invitations (tenant_id);
create index tenant_invitations_email_idx  on public.tenant_invitations (lower(email));

-- ---------------------------------------------------------------------
-- 3. Helper functions used by RLS policies
--    SECURITY DEFINER so they can read tenant_members without being
--    blocked by (or recursing into) its own RLS policies.
-- ---------------------------------------------------------------------
create or replace function private.user_tenant_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select tm.tenant_id
  from public.tenant_members tm
  where tm.user_id = auth.uid();
$$;

create or replace function private.has_role(p_tenant_id uuid, p_roles public.tenant_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id   = auth.uid()
      and tm.role      = any (p_roles)
  );
$$;

create or replace function private.can_read(p_tenant_id uuid)
returns boolean language sql stable set search_path = ''
as $$ select private.has_role(p_tenant_id, array['owner','admin','staff','viewer']::public.tenant_role[]); $$;

create or replace function private.can_write(p_tenant_id uuid)
returns boolean language sql stable set search_path = ''
as $$ select private.has_role(p_tenant_id, array['owner','admin','staff']::public.tenant_role[]); $$;

create or replace function private.can_manage(p_tenant_id uuid)
returns boolean language sql stable set search_path = ''
as $$ select private.has_role(p_tenant_id, array['owner','admin']::public.tenant_role[]); $$;

create or replace function private.is_owner(p_tenant_id uuid)
returns boolean language sql stable set search_path = ''
as $$ select private.has_role(p_tenant_id, array['owner']::public.tenant_role[]); $$;

-- True when the request comes from the trusted backend (service_role key)
-- or from the SQL editor. Never SECURITY DEFINER (current_user matters).
create or replace function private.is_backend()
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

create or replace function private.tenant_exists(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.tenants t where t.id = p_tenant_id); $$;

-- ---------------------------------------------------------------------
-- 4. Generic trigger functions
-- ---------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- A row can never be moved to another store.
create or replace function private.prevent_tenant_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id cannot be changed';
  end if;
  return new;
end;
$$;

-- Only the backend may change the subscription plan of a store.
create or replace function private.guard_tenant_update()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.plan is distinct from old.plan and not private.is_backend() then
    raise exception 'The subscription plan can only be changed by the billing backend';
  end if;
  return new;
end;
$$;

-- A store must always keep at least one owner.
create or replace function private.keep_one_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not private.tenant_exists(old.tenant_id) then
    return coalesce(new, old);              -- store is being deleted
  end if;
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (
       select 1 from public.tenant_members tm
       where tm.tenant_id = old.tenant_id
         and tm.role = 'owner'
         and tm.user_id <> old.user_id)
  then
    raise exception 'A store must keep at least one owner';
  end if;
  return coalesce(new, old);
end;
$$;

-- Audit log writer (generic, used on important tables).
create or replace function private.log_audit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_tenant uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_row := coalesce(v_new, v_old);
  v_tenant := (v_row ->> 'tenant_id')::uuid;
  if v_tenant is null or not private.tenant_exists(v_tenant) then
    return coalesce(new, old);
  end if;
  insert into public.audit_logs (tenant_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (v_tenant, auth.uid(), lower(tg_op), tg_table_name,
          nullif(v_row ->> 'id', '')::uuid, v_old, v_new);
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Audit log + AI pending actions
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,
  table_name  text not null,
  record_id   uuid,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_tenant_created_idx on public.audit_logs (tenant_id, created_at desc);
create index audit_logs_record_idx         on public.audit_logs (tenant_id, table_name, record_id);

create table public.pending_actions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  action_type      public.ai_action_type not null,
  status           public.pending_status not null default 'pending',
  source           public.entry_source not null default 'chat',
  summary          text not null,                 -- human readable, shown to the user
  payload          jsonb not null,                -- structured action prepared by the AI
  raw_input        text,                          -- original message / transcript / OCR text
  attachment_path  text,                          -- storage path of the uploaded invoice/audio
  ai_model         text,
  confidence       numeric(4,3) check (confidence between 0 and 1),
  requested_by     uuid default auth.uid() references auth.users (id) on delete set null,
  reviewed_by      uuid references auth.users (id) on delete set null,
  reviewed_at      timestamptz,
  review_note      text,
  executed_at      timestamptz,
  result_table     text,                          -- e.g. 'sales'
  result_id        uuid,                          -- id of the created record
  error_message    text,
  expires_at       timestamptz not null default now() + interval '7 days',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id)
);
create index pending_actions_tenant_status_idx on public.pending_actions (tenant_id, status, created_at desc);

-- Users may only approve / reject pending actions. Only the backend may
-- mark them executed / failed / expired or write execution results.
create or replace function private.guard_pending_action()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if private.is_backend() then
    if new.status in ('executed', 'failed') and old.status not in ('executed', 'failed') then
      new.executed_at := coalesce(new.executed_at, now());
    end if;
    return new;
  end if;

  if old.status <> 'pending' then
    raise exception 'This action was already %; it cannot be changed', old.status;
  end if;

  -- fields a normal user is never allowed to touch
  new.requested_by  := old.requested_by;
  new.executed_at   := old.executed_at;
  new.result_table  := old.result_table;
  new.result_id     := old.result_id;
  new.error_message := old.error_message;
  new.ai_model      := old.ai_model;
  new.confidence    := old.confidence;
  new.created_at    := old.created_at;

  if new.status is distinct from old.status then
    if new.status not in ('approved', 'rejected') then
      raise exception 'Users can only approve or reject a pending action';
    end if;
    if old.expires_at < now() then
      raise exception 'This action has expired';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;

create trigger pending_actions_guard
  before update on public.pending_actions
  for each row execute function private.guard_pending_action();

-- ---------------------------------------------------------------------
-- 6. Business tables (every table: tenant_id + unique (tenant_id, id)
--    so children can use composite foreign keys that guarantee a row
--    can only reference rows of the SAME store)
-- ---------------------------------------------------------------------

-- Parties ---------------------------------------------------------------
create table public.suppliers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  name             text not null check (length(trim(name)) > 0),
  phone            text,
  email            text,
  address          text,
  tax_number       text,
  opening_balance  numeric(14,2) not null default 0,   -- + = we owe the supplier
  notes            text,
  is_active        boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id)
);
create index suppliers_tenant_name_idx on public.suppliers (tenant_id, name);

create table public.customers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  name             text not null check (length(trim(name)) > 0),
  phone            text,
  email            text,
  address          text,
  credit_limit     numeric(14,2),
  opening_balance  numeric(14,2) not null default 0,   -- + = customer owes us
  notes            text,
  is_active        boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id)
);
create index customers_tenant_name_idx  on public.customers (tenant_id, name);
create index customers_tenant_phone_idx on public.customers (tenant_id, phone);

-- Catalog & stock -------------------------------------------------------
create table public.product_categories (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name)
);

create table public.products (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  category_id       uuid,
  name              text not null check (length(trim(name)) > 0),
  sku               text,
  barcode           text,
  unit              text not null default 'piece',
  cost_price        numeric(14,4) not null default 0 check (cost_price >= 0),  -- weighted average cost
  sale_price        numeric(14,2) not null default 0 check (sale_price >= 0),
  reorder_level     numeric(14,3) not null default 0 check (reorder_level >= 0),
  quantity_on_hand  numeric(14,3) not null default 0,   -- maintained by inventory_movements
  track_expiry      boolean not null default false,
  is_active         boolean not null default true,
  notes             text,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, category_id)
    references public.product_categories (tenant_id, id) on delete set null (category_id)
);
create unique index products_tenant_barcode_uq on public.products (tenant_id, barcode) where barcode is not null;
create unique index products_tenant_sku_uq     on public.products (tenant_id, sku)     where sku is not null;
create index products_tenant_name_idx          on public.products (tenant_id, name);
create index products_tenant_category_idx      on public.products (tenant_id, category_id);

create table public.product_batches (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  product_id          uuid not null,
  batch_no            text,
  expiry_date         date,
  unit_cost           numeric(14,4) not null default 0 check (unit_cost >= 0),
  quantity_received   numeric(14,3) not null default 0,
  quantity_remaining  numeric(14,3) not null default 0 check (quantity_remaining >= 0),
  received_at         timestamptz not null default now(),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, product_id) references public.products (tenant_id, id) on delete cascade
);
create index product_batches_product_idx on public.product_batches (tenant_id, product_id);
create index product_batches_expiry_idx  on public.product_batches (tenant_id, expiry_date)
  where quantity_remaining > 0;

-- Purchases -------------------------------------------------------------
create table public.purchases (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  supplier_id        uuid,
  invoice_no         text,
  invoice_date       date not null default current_date,
  status             public.doc_status not null default 'draft',
  subtotal           numeric(14,2) not null default 0,   -- maintained from items
  discount           numeric(14,2) not null default 0 check (discount >= 0),
  tax                numeric(14,2) not null default 0 check (tax >= 0),
  total              numeric(14,2) generated always as (subtotal - discount + tax) stored,
  paid_amount        numeric(14,2) not null default 0,   -- maintained from payments
  source             public.entry_source not null default 'manual',
  attachment_path    text,
  pending_action_id  uuid,
  notes              text,
  confirmed_at       timestamptz,
  cancelled_at       timestamptz,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, supplier_id) references public.suppliers (tenant_id, id),
  foreign key (tenant_id, pending_action_id)
    references public.pending_actions (tenant_id, id) on delete set null (pending_action_id)
);
create index purchases_tenant_date_idx     on public.purchases (tenant_id, invoice_date desc);
create index purchases_tenant_supplier_idx on public.purchases (tenant_id, supplier_id);
-- blocks entering the same supplier invoice twice
create unique index purchases_supplier_invoice_uq
  on public.purchases (tenant_id, supplier_id, invoice_no)
  where invoice_no is not null and status <> 'cancelled';

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  purchase_id  uuid not null,
  product_id   uuid not null,
  batch_id     uuid,
  batch_no     text,
  expiry_date  date,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_cost    numeric(14,4) not null check (unit_cost >= 0),
  discount     numeric(14,2) not null default 0,
  line_total   numeric(14,2) generated always as (round(quantity * unit_cost - discount, 2)) stored,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, id),
  check (discount >= 0 and discount <= quantity * unit_cost),
  foreign key (tenant_id, purchase_id) references public.purchases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id)  references public.products (tenant_id, id),
  foreign key (tenant_id, batch_id)    references public.product_batches (tenant_id, id) on delete set null (batch_id)
);
create index purchase_items_purchase_idx on public.purchase_items (tenant_id, purchase_id);
create index purchase_items_product_idx  on public.purchase_items (tenant_id, product_id);

-- Sales -----------------------------------------------------------------
create table public.sales (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  customer_id        uuid,                               -- null = walk-in customer
  invoice_no         text,
  sale_date          timestamptz not null default now(),
  status             public.doc_status not null default 'draft',
  subtotal           numeric(14,2) not null default 0,
  discount           numeric(14,2) not null default 0 check (discount >= 0),
  tax                numeric(14,2) not null default 0 check (tax >= 0),
  total              numeric(14,2) generated always as (subtotal - discount + tax) stored,
  paid_amount        numeric(14,2) not null default 0,
  source             public.entry_source not null default 'manual',
  pending_action_id  uuid,
  notes              text,
  confirmed_at       timestamptz,
  cancelled_at       timestamptz,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references public.customers (tenant_id, id),
  foreign key (tenant_id, pending_action_id)
    references public.pending_actions (tenant_id, id) on delete set null (pending_action_id)
);
create index sales_tenant_date_idx     on public.sales (tenant_id, sale_date desc);
create index sales_tenant_customer_idx on public.sales (tenant_id, customer_id);
create unique index sales_tenant_invoice_uq on public.sales (tenant_id, invoice_no) where invoice_no is not null;

create table public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  sale_id     uuid not null,
  product_id  uuid not null,
  batch_id    uuid,
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_price  numeric(14,2) not null check (unit_price >= 0),
  unit_cost   numeric(14,4),          -- cost snapshot, filled automatically from the product
  discount    numeric(14,2) not null default 0,
  line_total  numeric(14,2) generated always as (round(quantity * unit_price - discount, 2)) stored,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  check (discount >= 0 and discount <= quantity * unit_price),
  foreign key (tenant_id, sale_id)    references public.sales (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references public.products (tenant_id, id),
  foreign key (tenant_id, batch_id)   references public.product_batches (tenant_id, id) on delete set null (batch_id)
);
create index sale_items_sale_idx    on public.sale_items (tenant_id, sale_id);
create index sale_items_product_idx on public.sale_items (tenant_id, product_id);

-- Returns (customer -> us, or us -> supplier) ---------------------------
create table public.returns (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  return_type   public.return_type not null,
  sale_id       uuid,
  purchase_id   uuid,
  customer_id   uuid,
  supplier_id   uuid,
  return_date   timestamptz not null default now(),
  status        public.doc_status not null default 'draft',
  subtotal      numeric(14,2) not null default 0,
  discount      numeric(14,2) not null default 0 check (discount >= 0),
  tax           numeric(14,2) not null default 0 check (tax >= 0),
  total         numeric(14,2) generated always as (subtotal - discount + tax) stored,
  paid_amount   numeric(14,2) not null default 0,
  reason        text,
  notes         text,
  confirmed_at  timestamptz,
  cancelled_at  timestamptz,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  check (
    (return_type = 'customer_return' and purchase_id is null and supplier_id is null)
    or
    (return_type = 'supplier_return' and sale_id is null and customer_id is null)
  ),
  foreign key (tenant_id, sale_id)     references public.sales (tenant_id, id),
  foreign key (tenant_id, purchase_id) references public.purchases (tenant_id, id),
  foreign key (tenant_id, customer_id) references public.customers (tenant_id, id),
  foreign key (tenant_id, supplier_id) references public.suppliers (tenant_id, id)
);
create index returns_tenant_date_idx on public.returns (tenant_id, return_date desc);
create index returns_sale_idx        on public.returns (tenant_id, sale_id);
create index returns_purchase_idx    on public.returns (tenant_id, purchase_id);

create table public.return_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  return_id    uuid not null,
  product_id   uuid not null,
  batch_id     uuid,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_amount  numeric(14,4) not null check (unit_amount >= 0),
  line_total   numeric(14,2) generated always as (round(quantity * unit_amount, 2)) stored,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, return_id)  references public.returns (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references public.products (tenant_id, id),
  foreign key (tenant_id, batch_id)   references public.product_batches (tenant_id, id) on delete set null (batch_id)
);
create index return_items_return_idx on public.return_items (tenant_id, return_id);

-- Inventory movements (the stock ledger) --------------------------------
--   quantity is signed: + stock in, - stock out
create table public.inventory_movements (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  product_id      uuid not null,
  batch_id        uuid,
  movement_type   public.movement_type not null,
  quantity        numeric(14,3) not null check (quantity <> 0),
  unit_cost       numeric(14,4),
  reference_type  text,          -- 'sales' | 'purchases' | 'returns' | null for manual
  reference_id    uuid,
  note            text,
  occurred_at     timestamptz not null default now(),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, product_id) references public.products (tenant_id, id),
  foreign key (tenant_id, batch_id)   references public.product_batches (tenant_id, id) on delete set null (batch_id)
);
create index inventory_movements_product_idx on public.inventory_movements (tenant_id, product_id, occurred_at desc);
create index inventory_movements_ref_idx     on public.inventory_movements (tenant_id, reference_type, reference_id);
create index inventory_movements_date_idx    on public.inventory_movements (tenant_id, occurred_at desc);

-- Payments (receipts from customers, payments to suppliers, refunds) ----
create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  party_type         public.party_type not null,
  customer_id        uuid,
  supplier_id        uuid,
  direction          public.payment_direction not null,
  amount             numeric(14,2) not null check (amount > 0),
  method             public.payment_method not null default 'cash',
  paid_at            timestamptz not null default now(),
  sale_id            uuid,
  purchase_id        uuid,
  return_id          uuid,
  reference          text,
  notes              text,
  pending_action_id  uuid,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  check (
    (party_type = 'customer' and customer_id is not null and supplier_id is null and purchase_id is null)
    or
    (party_type = 'supplier' and supplier_id is not null and customer_id is null and sale_id is null)
  ),
  foreign key (tenant_id, customer_id) references public.customers (tenant_id, id),
  foreign key (tenant_id, supplier_id) references public.suppliers (tenant_id, id),
  foreign key (tenant_id, sale_id)     references public.sales (tenant_id, id),
  foreign key (tenant_id, purchase_id) references public.purchases (tenant_id, id),
  foreign key (tenant_id, return_id)   references public.returns (tenant_id, id),
  foreign key (tenant_id, pending_action_id)
    references public.pending_actions (tenant_id, id) on delete set null (pending_action_id)
);
create index payments_tenant_date_idx     on public.payments (tenant_id, paid_at desc);
create index payments_tenant_customer_idx on public.payments (tenant_id, customer_id);
create index payments_tenant_supplier_idx on public.payments (tenant_id, supplier_id);
create index payments_sale_idx            on public.payments (tenant_id, sale_id);
create index payments_purchase_idx        on public.payments (tenant_id, purchase_id);
create index payments_return_idx          on public.payments (tenant_id, return_id);

-- Expenses --------------------------------------------------------------
create table public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  category           text not null default 'general',   -- rent, salaries, electricity, ...
  amount             numeric(14,2) not null check (amount > 0),
  expense_date       date not null default current_date,
  method             public.payment_method not null default 'cash',
  supplier_id        uuid,
  description        text,
  attachment_path    text,
  source             public.entry_source not null default 'manual',
  pending_action_id  uuid,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, supplier_id) references public.suppliers (tenant_id, id),
  foreign key (tenant_id, pending_action_id)
    references public.pending_actions (tenant_id, id) on delete set null (pending_action_id)
);
create index expenses_tenant_date_idx     on public.expenses (tenant_id, expense_date desc);
create index expenses_tenant_category_idx on public.expenses (tenant_id, category);

-- ---------------------------------------------------------------------
-- 7. Business-logic triggers (deterministic, not AI)
-- ---------------------------------------------------------------------

-- 7a. Movements update stock on products and batches.
create or replace function private.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r public.inventory_movements;
  v_sign integer;
begin
  if tg_op = 'INSERT' then r := new; v_sign := 1; else r := old; v_sign := -1; end if;
  if not private.tenant_exists(r.tenant_id) then return null; end if;

  update public.products
     set quantity_on_hand = quantity_on_hand + v_sign * r.quantity
   where tenant_id = r.tenant_id and id = r.product_id;

  if r.batch_id is not null then
    update public.product_batches
       set quantity_remaining = quantity_remaining + v_sign * r.quantity
     where tenant_id = r.tenant_id and id = r.batch_id;
  end if;
  return null;
end;
$$;

create trigger inventory_movements_apply
  after insert or delete on public.inventory_movements
  for each row execute function private.apply_stock_movement();

-- 7b. Sale lines get a cost snapshot (for profit) if none was given.
create or replace function private.fill_sale_item_cost()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.unit_cost is null then
    if new.batch_id is not null then
      select b.unit_cost into new.unit_cost
      from public.product_batches b
      where b.tenant_id = new.tenant_id and b.id = new.batch_id;
    end if;
    if new.unit_cost is null then
      select p.cost_price into new.unit_cost
      from public.products p
      where p.tenant_id = new.tenant_id and p.id = new.product_id;
    end if;
  end if;
  return new;
end;
$$;

create trigger sale_items_fill_cost
  before insert on public.sale_items
  for each row execute function private.fill_sale_item_cost();

-- 7c. Document totals follow their lines.
--     TG_ARGV[0] = parent table, TG_ARGV[1] = foreign key column
create or replace function private.recalc_document_subtotal()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_tenant uuid := (v_row ->> 'tenant_id')::uuid;
  v_parent uuid := (v_row ->> tg_argv[1])::uuid;
begin
  execute format(
    'update public.%I d
        set subtotal = coalesce((select sum(i.line_total) from public.%I i
                                  where i.tenant_id = $1 and i.%I = $2), 0)
      where d.tenant_id = $1 and d.id = $2',
    tg_argv[0], tg_table_name, tg_argv[1])
  using v_tenant, v_parent;

  -- the line moved to another document: refresh the old one too
  if tg_op = 'UPDATE' and (to_jsonb(old) ->> tg_argv[1]) is distinct from (v_row ->> tg_argv[1]) then
    execute format(
      'update public.%I d
          set subtotal = coalesce((select sum(i.line_total) from public.%I i
                                    where i.tenant_id = $1 and i.%I = $2), 0)
        where d.tenant_id = $1 and d.id = $2',
      tg_argv[0], tg_table_name, tg_argv[1])
    using v_tenant, (to_jsonb(old) ->> tg_argv[1])::uuid;
  end if;
  return null;
end;
$$;

create trigger purchase_items_recalc after insert or update or delete on public.purchase_items
  for each row execute function private.recalc_document_subtotal('purchases', 'purchase_id');
create trigger sale_items_recalc after insert or update or delete on public.sale_items
  for each row execute function private.recalc_document_subtotal('sales', 'sale_id');
create trigger return_items_recalc after insert or update or delete on public.return_items
  for each row execute function private.recalc_document_subtotal('returns', 'return_id');

-- 7d. Confirmed / cancelled documents are read-only.
--     draft -> confirmed -> cancelled. Only drafts can be deleted.
create or replace function private.protect_financial_document()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_allowed text[] := array['status', 'paid_amount', 'notes', 'updated_at',
                            'confirmed_at', 'cancelled_at', 'total'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and private.tenant_exists(old.tenant_id) then
      raise exception 'Only draft documents can be deleted. Cancel it instead.';
    end if;
    return old;
  end if;

  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'A cancelled document cannot be reopened';
  end if;
  if old.status = 'confirmed' and new.status = 'draft' then
    raise exception 'A confirmed document cannot go back to draft. Cancel it instead.';
  end if;
  if old.status <> 'draft'
     and (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
    raise exception 'A % document cannot be edited. Cancel it and create a new one.', old.status;
  end if;

  if old.status = 'draft' and new.status = 'confirmed' then
    new.confirmed_at := now();
  end if;
  if old.status <> 'cancelled' and new.status = 'cancelled' then
    new.cancelled_at := now();
  end if;
  return new;
end;
$$;

create trigger purchases_protect before update or delete on public.purchases
  for each row execute function private.protect_financial_document();
create trigger sales_protect before update or delete on public.sales
  for each row execute function private.protect_financial_document();
create trigger returns_protect before update or delete on public.returns
  for each row execute function private.protect_financial_document();

-- Lines of a confirmed / cancelled document cannot be changed either.
--   TG_ARGV[0] = parent table, TG_ARGV[1] = foreign key column
create or replace function private.protect_document_items()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_row    jsonb := to_jsonb(coalesce(new, old));
  v_status public.doc_status;
  v_ignore text[] := array['batch_id', 'updated_at', 'line_total'];
begin
  if not private.tenant_exists((v_row ->> 'tenant_id')::uuid) then
    return coalesce(new, old);
  end if;

  execute format('select status from public.%I where tenant_id = $1 and id = $2', tg_argv[0])
    into v_status
    using (v_row ->> 'tenant_id')::uuid, (v_row ->> tg_argv[1])::uuid;

  if v_status is not null and v_status <> 'draft' then
    -- the system itself may attach a batch to a line while posting stock
    if tg_op = 'UPDATE' and (to_jsonb(new) - v_ignore) = (to_jsonb(old) - v_ignore) then
      return new;
    end if;
    raise exception 'Lines of a % document cannot be changed', v_status;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger purchase_items_protect before insert or update or delete on public.purchase_items
  for each row execute function private.protect_document_items('purchases', 'purchase_id');
create trigger sale_items_protect before insert or update or delete on public.sale_items
  for each row execute function private.protect_document_items('sales', 'sale_id');
create trigger return_items_protect before insert or update or delete on public.return_items
  for each row execute function private.protect_document_items('returns', 'return_id');

-- 7e. Confirming a document posts stock; cancelling reverses it.
--     Purchases also create batches (when batch/expiry is given) and
--     update the product's weighted average cost.
create or replace function private.post_document_stock()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_dir   integer;        -- 1 = post, -1 = reverse
  v_type  public.movement_type;
  v_sign  integer;
  it      record;
  v_batch uuid;
  v_unit  numeric;
begin
  if new.status = old.status then return null; end if;

  if old.status = 'draft' and new.status = 'confirmed' then
    v_dir := 1;
  elsif old.status = 'confirmed' and new.status = 'cancelled' then
    v_dir := -1;
  else
    return null;          -- draft -> cancelled: nothing was posted
  end if;

  if tg_table_name = 'sales' then
    v_sign := -1; v_type := 'sale';
  elsif tg_table_name = 'purchases' then
    v_sign := 1;  v_type := 'purchase';
  elsif new.return_type = 'customer_return' then
    v_sign := 1;  v_type := 'customer_return';
  else
    v_sign := -1; v_type := 'supplier_return';
  end if;

  -- reversal: undo exactly what was posted for this document
  if v_dir = -1 then
    insert into public.inventory_movements
      (tenant_id, product_id, batch_id, movement_type, quantity, unit_cost,
       reference_type, reference_id, note)
    select m.tenant_id, m.product_id, m.batch_id, 'reversal', -m.quantity, m.unit_cost,
           m.reference_type, m.reference_id, 'Cancellation of ' || tg_table_name
      from public.inventory_movements m
     where m.tenant_id = new.tenant_id
       and m.reference_type = tg_table_name
       and m.reference_id = new.id
       and m.movement_type <> 'reversal';
    return null;
  end if;

  if tg_table_name = 'sales' then
    insert into public.inventory_movements
      (tenant_id, product_id, batch_id, movement_type, quantity, unit_cost, reference_type, reference_id)
    select i.tenant_id, i.product_id, i.batch_id, v_type, v_sign * i.quantity, i.unit_cost, 'sales', new.id
      from public.sale_items i
     where i.tenant_id = new.tenant_id and i.sale_id = new.id;

  elsif tg_table_name = 'returns' then
    insert into public.inventory_movements
      (tenant_id, product_id, batch_id, movement_type, quantity, unit_cost, reference_type, reference_id)
    select i.tenant_id, i.product_id, i.batch_id, v_type, v_sign * i.quantity, i.unit_amount, 'returns', new.id
      from public.return_items i
     where i.tenant_id = new.tenant_id and i.return_id = new.id;

  else  -- purchases
    for it in
      select * from public.purchase_items i
       where i.tenant_id = new.tenant_id and i.purchase_id = new.id
       order by i.created_at, i.id
    loop
      v_unit  := it.line_total / it.quantity;       -- net unit cost after line discount
      v_batch := it.batch_id;

      if v_batch is null and (it.batch_no is not null or it.expiry_date is not null) then
        insert into public.product_batches
          (tenant_id, product_id, batch_no, expiry_date, unit_cost, quantity_received, quantity_remaining)
        values (it.tenant_id, it.product_id, it.batch_no, it.expiry_date, v_unit, it.quantity, 0)
        returning id into v_batch;
        update public.purchase_items set batch_id = v_batch
         where tenant_id = it.tenant_id and id = it.id;
      end if;

      -- weighted average cost
      update public.products p
         set cost_price = case
               when p.quantity_on_hand > 0
                 then (p.quantity_on_hand * p.cost_price + it.quantity * v_unit)
                      / (p.quantity_on_hand + it.quantity)
               else v_unit end
       where p.tenant_id = it.tenant_id and p.id = it.product_id;

      insert into public.inventory_movements
        (tenant_id, product_id, batch_id, movement_type, quantity, unit_cost, reference_type, reference_id)
      values (it.tenant_id, it.product_id, v_batch, 'purchase', it.quantity, v_unit, 'purchases', new.id);
    end loop;
  end if;

  return null;
end;
$$;

create trigger purchases_post_stock after update of status on public.purchases
  for each row execute function private.post_document_stock();
create trigger sales_post_stock after update of status on public.sales
  for each row execute function private.post_document_stock();
create trigger returns_post_stock after update of status on public.returns
  for each row execute function private.post_document_stock();

-- 7f. paid_amount on sales / purchases / returns follows the payments table.
create or replace function private.refresh_paid_amount(p_tenant uuid, p_table text, p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_fk   text;
  v_plus public.payment_direction;   -- direction that increases paid_amount
begin
  if p_id is null then return; end if;
  if p_table = 'sales' then
    v_fk := 'sale_id';     v_plus := 'in';
  elsif p_table = 'purchases' then
    v_fk := 'purchase_id'; v_plus := 'out';
  else
    v_fk := 'return_id';   v_plus := null;   -- refunds: any direction counts
  end if;

  execute format(
    'update public.%I d
        set paid_amount = coalesce((
              select sum(case when $3 is null or p.direction = $3 then p.amount else -p.amount end)
                from public.payments p
               where p.tenant_id = $1 and p.%I = $2), 0)
      where d.tenant_id = $1 and d.id = $2',
    p_table, v_fk)
  using p_tenant, p_id, v_plus;
end;
$$;

create or replace function private.sync_paid_amounts()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform private.refresh_paid_amount(new.tenant_id, 'sales',     new.sale_id);
    perform private.refresh_paid_amount(new.tenant_id, 'purchases', new.purchase_id);
    perform private.refresh_paid_amount(new.tenant_id, 'returns',   new.return_id);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and private.tenant_exists(old.tenant_id) then
    perform private.refresh_paid_amount(old.tenant_id, 'sales',     old.sale_id);
    perform private.refresh_paid_amount(old.tenant_id, 'purchases', old.purchase_id);
    perform private.refresh_paid_amount(old.tenant_id, 'returns',   old.return_id);
  end if;
  return null;
end;
$$;

create trigger payments_sync_paid
  after insert or update or delete on public.payments
  for each row execute function private.sync_paid_amounts();

-- ---------------------------------------------------------------------
-- 8. Common triggers, Row Level Security and policies
-- ---------------------------------------------------------------------

-- 8a. Standard business tables:
--     viewer+ read | staff+ insert/update | admin+ delete
do $$
declare
  t text;
begin
  foreach t in array array[
    'suppliers', 'customers', 'product_categories', 'products', 'product_batches',
    'purchases', 'purchase_items', 'sales', 'sale_items', 'returns', 'return_items',
    'payments', 'expenses'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format(
      'create policy %I on public.%I for select to authenticated
         using (tenant_id in (select private.user_tenant_ids()))',
      t || '_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check (private.can_write(tenant_id))',
      t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (private.can_write(tenant_id)) with check (private.can_write(tenant_id))',
      t || '_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated
         using (private.can_manage(tenant_id))',
      t || '_delete', t);

    execute format(
      'create trigger %I before update on public.%I
         for each row execute function private.set_updated_at()',
      t || '_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I
         for each row execute function private.prevent_tenant_change()',
      t || '_tenant_lock', t);
  end loop;
end;
$$;

-- 8b. inventory_movements: append-only ledger (no updates).
--     Admins may delete a manual movement to undo it (stock is reversed).
alter table public.inventory_movements enable row level security;
create policy inventory_movements_select on public.inventory_movements for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy inventory_movements_insert on public.inventory_movements for insert to authenticated
  with check (private.can_write(tenant_id) and reference_type is null);
create policy inventory_movements_delete on public.inventory_movements for delete to authenticated
  using (private.can_manage(tenant_id) and reference_type is null);

-- 8c. pending_actions: viewer+ read | staff+ create & approve/reject |
--     admin+ delete. Execution is done by the backend (service_role).
alter table public.pending_actions enable row level security;
create policy pending_actions_select on public.pending_actions for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy pending_actions_insert on public.pending_actions for insert to authenticated
  with check (private.can_write(tenant_id) and status = 'pending'
              and reviewed_by is null and executed_at is null and result_id is null);
create policy pending_actions_update on public.pending_actions for update to authenticated
  using (private.can_write(tenant_id)) with check (private.can_write(tenant_id));
create policy pending_actions_delete on public.pending_actions for delete to authenticated
  using (private.can_manage(tenant_id) and status in ('pending', 'rejected', 'expired'));
create trigger pending_actions_updated_at before update on public.pending_actions
  for each row execute function private.set_updated_at();
create trigger pending_actions_tenant_lock before update on public.pending_actions
  for each row execute function private.prevent_tenant_change();

-- 8d. audit_logs: read by owner/admin only, written only by triggers.
alter table public.audit_logs enable row level security;
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (private.can_manage(tenant_id));

-- 8e. tenants
alter table public.tenants enable row level security;
create policy tenants_select on public.tenants for select to authenticated
  using (id in (select private.user_tenant_ids()));
create policy tenants_update on public.tenants for update to authenticated
  using (private.can_manage(id)) with check (private.can_manage(id));
create policy tenants_delete on public.tenants for delete to authenticated
  using (private.is_owner(id));
-- no insert policy: stores are created through public.create_tenant()
create trigger tenants_updated_at before update on public.tenants
  for each row execute function private.set_updated_at();
create trigger tenants_guard before update on public.tenants
  for each row execute function private.guard_tenant_update();

-- 8f. tenant_members
--     admins manage staff/viewer/admin; only owners can grant or remove owners.
--     any member can leave a store (delete own row), except the last owner.
alter table public.tenant_members enable row level security;
create policy tenant_members_select on public.tenant_members for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy tenant_members_insert on public.tenant_members for insert to authenticated
  with check (private.can_manage(tenant_id)
              and (role <> 'owner' or private.is_owner(tenant_id)));
create policy tenant_members_update on public.tenant_members for update to authenticated
  using (private.can_manage(tenant_id)
         and (role <> 'owner' or private.is_owner(tenant_id)))
  with check (private.can_manage(tenant_id)
              and (role <> 'owner' or private.is_owner(tenant_id)));
create policy tenant_members_delete on public.tenant_members for delete to authenticated
  using (user_id = (select auth.uid())
         or (private.can_manage(tenant_id)
             and (role <> 'owner' or private.is_owner(tenant_id))));
create trigger tenant_members_updated_at before update on public.tenant_members
  for each row execute function private.set_updated_at();
create trigger tenant_members_tenant_lock before update on public.tenant_members
  for each row execute function private.prevent_tenant_change();
create trigger tenant_members_keep_owner before update or delete on public.tenant_members
  for each row execute function private.keep_one_owner();

-- 8g. tenant_invitations (owner/admin only)
alter table public.tenant_invitations enable row level security;
create policy tenant_invitations_select on public.tenant_invitations for select to authenticated
  using (private.can_manage(tenant_id));
create policy tenant_invitations_insert on public.tenant_invitations for insert to authenticated
  with check (private.can_manage(tenant_id)
              and (role <> 'owner' or private.is_owner(tenant_id)));
create policy tenant_invitations_delete on public.tenant_invitations for delete to authenticated
  using (private.can_manage(tenant_id));
create trigger tenant_invitations_updated_at before update on public.tenant_invitations
  for each row execute function private.set_updated_at();

-- 8h. Audit important tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'products', 'purchases', 'sales', 'returns', 'payments', 'expenses',
    'inventory_movements', 'pending_actions', 'tenant_members', 'customers', 'suppliers'
  ]
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function private.log_audit()',
      t || '_audit', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Reporting views (security_invoker = RLS of the caller applies)
-- ---------------------------------------------------------------------

-- Customer balance (+ = customer owes the store)
--   opening + confirmed sales - confirmed customer returns
--   - money received + money refunded to the customer
create view public.customer_balances with (security_invoker = true) as
select
  c.tenant_id,
  c.id   as customer_id,
  c.name,
  c.phone,
  c.opening_balance
  + coalesce((select sum(s.total) from public.sales s
               where s.tenant_id = c.tenant_id and s.customer_id = c.id and s.status = 'confirmed'), 0)
  - coalesce((select sum(r.total) from public.returns r
               where r.tenant_id = c.tenant_id and r.customer_id = c.id and r.status = 'confirmed'), 0)
  - coalesce((select sum(p.amount) from public.payments p
               where p.tenant_id = c.tenant_id and p.customer_id = c.id and p.direction = 'in'), 0)
  + coalesce((select sum(p.amount) from public.payments p
               where p.tenant_id = c.tenant_id and p.customer_id = c.id and p.direction = 'out'), 0)
  as balance
from public.customers c;

-- Supplier balance (+ = the store owes the supplier)
create view public.supplier_balances with (security_invoker = true) as
select
  s.tenant_id,
  s.id   as supplier_id,
  s.name,
  s.phone,
  s.opening_balance
  + coalesce((select sum(pu.total) from public.purchases pu
               where pu.tenant_id = s.tenant_id and pu.supplier_id = s.id and pu.status = 'confirmed'), 0)
  - coalesce((select sum(r.total) from public.returns r
               where r.tenant_id = s.tenant_id and r.supplier_id = s.id and r.status = 'confirmed'), 0)
  - coalesce((select sum(p.amount) from public.payments p
               where p.tenant_id = s.tenant_id and p.supplier_id = s.id and p.direction = 'out'), 0)
  + coalesce((select sum(p.amount) from public.payments p
               where p.tenant_id = s.tenant_id and p.supplier_id = s.id and p.direction = 'in'), 0)
  as balance
from public.suppliers s;

-- Products at or below their reorder level
create view public.low_stock_products with (security_invoker = true) as
select p.tenant_id, p.id as product_id, p.name, p.barcode, p.unit,
       p.quantity_on_hand, p.reorder_level
from public.products p
where p.is_active and p.quantity_on_hand <= p.reorder_level;

-- Batches that expire soon (uses each store's expiry_alert_days)
create view public.expiring_batches with (security_invoker = true) as
select b.tenant_id, b.id as batch_id, b.product_id, p.name as product_name,
       b.batch_no, b.expiry_date, b.quantity_remaining,
       (b.expiry_date - current_date) as days_left
from public.product_batches b
join public.products p on p.tenant_id = b.tenant_id and p.id = b.product_id
join public.tenants  t on t.id = b.tenant_id
where b.quantity_remaining > 0
  and b.expiry_date is not null
  and b.expiry_date <= current_date + t.expiry_alert_days;

-- ---------------------------------------------------------------------
-- 10. RPC functions the app calls (supabase.rpc('...'))
-- ---------------------------------------------------------------------

-- Create a new store; the caller becomes its owner. Returns the tenant id.
create or replace function public.create_tenant(p_name text, p_currency text default 'EGP')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Store name is required';
  end if;
  insert into public.tenants (name, currency, created_by)
  values (trim(p_name), coalesce(nullif(trim(p_currency), ''), 'EGP'), v_uid)
  returning id into v_id;
  insert into public.tenant_members (tenant_id, user_id, role)
  values (v_id, v_uid, 'owner');
  return v_id;
end;
$$;

-- Accept an invitation sent to the signed-in user's email.
create or replace function public.accept_invitation(p_token uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_inv   public.tenant_invitations;
begin
  if v_uid is null then
    raise exception 'You must be signed in';
  end if;
  select * into v_inv
    from public.tenant_invitations i
   where i.token = p_token
     and i.accepted_at is null
     and i.expires_at > now()
   for update;
  if not found or lower(v_inv.email) <> v_email then
    raise exception 'Invitation not found, expired, or sent to another email';
  end if;
  insert into public.tenant_members (tenant_id, user_id, role, invited_by)
  values (v_inv.tenant_id, v_uid, v_inv.role, v_inv.invited_by)
  on conflict (tenant_id, user_id) do nothing;
  update public.tenant_invitations set accepted_at = now() where id = v_inv.id;
  return v_inv.tenant_id;
end;
$$;

-- Members of a store with their emails (auth.users is not exposed directly).
create or replace function public.list_tenant_members(p_tenant_id uuid)
returns table (user_id uuid, email text, role public.tenant_role, joined_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select tm.user_id, u.email::text, tm.role, tm.created_at
    from public.tenant_members tm
    join auth.users u on u.id = tm.user_id
   where tm.tenant_id = p_tenant_id
     and private.can_read(p_tenant_id)
   order by tm.created_at;
$$;

-- ---------------------------------------------------------------------
-- 11. Storage bucket for invoices, receipts and voice notes
--     Path convention:  <tenant_id>/<anything>   e.g.  <tenant_id>/invoices/abc.jpg
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

create policy documents_select on storage.objects for select to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (select t::text from private.user_tenant_ids() t));
create policy documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents'
              and (storage.foldername(name))[1] in (
                    select t::text from private.user_tenant_ids() t where private.can_write(t)));
create policy documents_update on storage.objects for update to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (
               select t::text from private.user_tenant_ids() t where private.can_write(t)));
create policy documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (
               select t::text from private.user_tenant_ids() t where private.can_manage(t)));

-- ---------------------------------------------------------------------
-- 12. Privileges
--     anon (not signed in) gets nothing. Policies above decide the rest.
-- ---------------------------------------------------------------------
grant usage on schema private to authenticated, service_role;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

revoke all on function public.create_tenant(text, text)        from public, anon;
revoke all on function public.accept_invitation(uuid)          from public, anon;
revoke all on function public.list_tenant_members(uuid)        from public, anon;
grant execute on function public.create_tenant(text, text)     to authenticated, service_role;
grant execute on function public.accept_invitation(uuid)       to authenticated, service_role;
grant execute on function public.list_tenant_members(uuid)     to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'tenants', 'tenant_members', 'tenant_invitations', 'audit_logs', 'pending_actions',
    'suppliers', 'customers', 'product_categories', 'products', 'product_batches',
    'purchases', 'purchase_items', 'sales', 'sale_items', 'returns', 'return_items',
    'inventory_movements', 'payments', 'expenses',
    'customer_balances', 'supplier_balances', 'low_stock_products', 'expiring_batches'
  ]
  loop
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

-- write access for signed-in users (RLS still filters every row)
grant insert, update, delete on
  public.tenant_members, public.tenant_invitations, public.pending_actions,
  public.suppliers, public.customers, public.product_categories, public.products,
  public.product_batches, public.purchases, public.purchase_items, public.sales,
  public.sale_items, public.returns, public.return_items, public.payments, public.expenses
  to authenticated;
grant update, delete on public.tenants to authenticated;
grant insert, delete on public.inventory_movements to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;
revoke insert on public.tenants from authenticated;
revoke update on public.inventory_movements from authenticated;

commit;

-- =====================================================================
--  Quick test (run separately, after signing up a user in the app):
--    select public.create_tenant('My Store');      -- needs a signed-in JWT
--  From the app:
--    const { data: tenantId } = await supabase.rpc('create_tenant', { p_name: 'My Store' })
--    await supabase.from('products').insert({ tenant_id: tenantId, name: 'Pepsi 1L', sale_price: 25 })
-- =====================================================================
