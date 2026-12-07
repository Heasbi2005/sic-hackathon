-- Phase 3: Additive schema for expense categories, treasury-linked expenses, and tenant settings (opening balance, print, catalog).
-- Follows existing multi-tenant RLS conventions from supabase/schema.sql.

begin;

-- 1. Expense Categories ------------------------------------------------------
create table if not exists public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  is_active   boolean not null default true,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id)
);

create unique index if not exists expense_categories_tenant_name_uidx
  on public.expense_categories (tenant_id, lower(trim(name)));

create index if not exists expense_categories_tenant_active_idx
  on public.expense_categories (tenant_id, is_active);

alter table public.expense_categories enable row level security;

drop policy if exists expense_categories_select on public.expense_categories;
create policy expense_categories_select on public.expense_categories
  for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));

drop policy if exists expense_categories_insert on public.expense_categories;
create policy expense_categories_insert on public.expense_categories
  for insert to authenticated
  with check (private.can_write(tenant_id));

drop policy if exists expense_categories_update on public.expense_categories;
create policy expense_categories_update on public.expense_categories
  for update to authenticated
  using (private.can_write(tenant_id))
  with check (private.can_write(tenant_id));

drop policy if exists expense_categories_delete on public.expense_categories;
create policy expense_categories_delete on public.expense_categories
  for delete to authenticated
  using (private.can_manage(tenant_id));

drop trigger if exists expense_categories_updated_at on public.expense_categories;
create trigger expense_categories_updated_at
  before update on public.expense_categories
  for each row execute function private.set_updated_at();

drop trigger if exists expense_categories_tenant_lock on public.expense_categories;
create trigger expense_categories_tenant_lock
  before update on public.expense_categories
  for each row execute function private.prevent_tenant_change();

revoke all on public.expense_categories from anon;
grant select, insert, update, delete on public.expense_categories to authenticated;
grant all on public.expense_categories to service_role;

-- 2. Expenses extensions (category_id + payment_source = treasury) -----------
alter table public.expenses
  add column if not exists category_id uuid;

alter table public.expenses
  add column if not exists payment_source text not null default 'treasury';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'expenses_payment_source_check'
       and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_payment_source_check
      check (payment_source in ('treasury'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'expenses_tenant_category_id_fkey'
       and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_tenant_category_id_fkey
      foreign key (tenant_id, category_id)
      references public.expense_categories (tenant_id, id)
      on delete set null (category_id);
  end if;
end $$;

create index if not exists expenses_tenant_category_id_idx
  on public.expenses (tenant_id, category_id);

-- 3. Tenant Settings (opening treasury balance + print/catalog preferences) ---
create table if not exists public.tenant_settings (
  tenant_id               uuid primary key references public.tenants (id) on delete cascade,
  opening_cash_balance    numeric(14,2) check (opening_cash_balance is null or opening_cash_balance >= 0),
  opening_cash_date       date,
  business_phone          text,
  business_address        text,
  commercial_reg          text,
  tax_id                  text,
  default_print_profile   text not null default 'A4'
                            check (default_print_profile in ('A4', 'THERMAL_80', 'THERMAL_58', 'STANDARD_WIDE')),
  thermal_width_mm        integer not null default 80 check (thermal_width_mm in (58, 80)),
  invoice_footer_note     text,
  product_categories      jsonb not null default '[]'::jsonb,
  product_units           jsonb not null default '[]'::jsonb,
  preferences             jsonb not null default '{}'::jsonb,
  updated_by              uuid default auth.uid() references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.tenant_settings enable row level security;

drop policy if exists tenant_settings_select on public.tenant_settings;
create policy tenant_settings_select on public.tenant_settings
  for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));

drop policy if exists tenant_settings_insert on public.tenant_settings;
create policy tenant_settings_insert on public.tenant_settings
  for insert to authenticated
  with check (private.can_manage(tenant_id));

drop policy if exists tenant_settings_update on public.tenant_settings;
create policy tenant_settings_update on public.tenant_settings
  for update to authenticated
  using (private.can_manage(tenant_id))
  with check (private.can_manage(tenant_id));

drop policy if exists tenant_settings_delete on public.tenant_settings;
create policy tenant_settings_delete on public.tenant_settings
  for delete to authenticated
  using (private.can_manage(tenant_id));

drop trigger if exists tenant_settings_updated_at on public.tenant_settings;
create trigger tenant_settings_updated_at
  before update on public.tenant_settings
  for each row execute function private.set_updated_at();

drop trigger if exists tenant_settings_tenant_lock on public.tenant_settings;
create trigger tenant_settings_tenant_lock
  before update on public.tenant_settings
  for each row execute function private.prevent_tenant_change();

revoke all on public.tenant_settings from anon;
grant select, insert, update, delete on public.tenant_settings to authenticated;
grant all on public.tenant_settings to service_role;

commit;

-- Reversible rollback (run manually if needed):
-- begin;
-- drop table if exists public.tenant_settings;
-- alter table public.expenses drop constraint if exists expenses_tenant_category_id_fkey;
-- alter table public.expenses drop constraint if exists expenses_payment_source_check;
-- drop index if exists public.expenses_tenant_category_id_idx;
-- alter table public.expenses drop column if exists category_id;
-- alter table public.expenses drop column if exists payment_source;
-- drop table if exists public.expense_categories;
-- commit;
