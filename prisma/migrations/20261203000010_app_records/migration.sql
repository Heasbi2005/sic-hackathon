-- =====================================================================
--  002 - App records store (run AFTER supabase/schema.sql)
-- ---------------------------------------------------------------------
--  How to use:
--    Supabase Dashboard -> SQL Editor -> New query -> paste this whole
--    file -> Run.  Safe to run more than once.
--
--  Why this table exists:
--    The current web app (V-Inventory screens + server/inventoryRepository.ts)
--    keeps its own rich records: products with batches, invoices with
--    items, payment vouchers, companies, delegates, financial entries...
--    Those records were stored in Google Sheets. They now live here, one
--    row per record, as JSON, isolated per store (tenant) with RLS.
--
--    The normalized business tables from schema.sql (products, sales,
--    purchases, payments ...) and pending_actions stay as they are for the
--    AI layer. Moving the screens onto them is a later step.
-- =====================================================================

begin;

create table if not exists public.app_records (
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  collection  text not null check (collection ~ '^[a-zA-Z][a-zA-Z0-9_]{0,63}$'),
  record_id   text not null check (length(record_id) between 1 and 300),
  data        jsonb not null,
  sort_key    double precision not null default 0,
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, collection, record_id)
);

create index if not exists app_records_tenant_collection_idx
  on public.app_records (tenant_id, collection, sort_key);

alter table public.app_records enable row level security;

drop policy if exists app_records_select on public.app_records;
drop policy if exists app_records_insert on public.app_records;
drop policy if exists app_records_update on public.app_records;
drop policy if exists app_records_delete on public.app_records;

-- viewer+ read | staff+ write. The API decides which operations need admin.
create policy app_records_select on public.app_records for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy app_records_insert on public.app_records for insert to authenticated
  with check (private.can_write(tenant_id));
create policy app_records_update on public.app_records for update to authenticated
  using (private.can_write(tenant_id)) with check (private.can_write(tenant_id));
create policy app_records_delete on public.app_records for delete to authenticated
  using (private.can_write(tenant_id));

drop trigger if exists app_records_updated_at on public.app_records;
create trigger app_records_updated_at before update on public.app_records
  for each row execute function private.set_updated_at();

drop trigger if exists app_records_tenant_lock on public.app_records;
create trigger app_records_tenant_lock before update on public.app_records
  for each row execute function private.prevent_tenant_change();

-- One row per store: a version number bumped by every save, so two
-- people saving at the same moment can never overwrite each other.
create table if not exists public.app_state (
  tenant_id   uuid primary key references public.tenants (id) on delete cascade,
  version     bigint not null default 0,
  updated_at  timestamptz not null default now()
);
alter table public.app_state enable row level security;
drop policy if exists app_state_select on public.app_state;
drop policy if exists app_state_insert on public.app_state;
drop policy if exists app_state_update on public.app_state;
create policy app_state_select on public.app_state for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy app_state_insert on public.app_state for insert to authenticated
  with check (private.can_write(tenant_id));
create policy app_state_update on public.app_state for update to authenticated
  using (private.can_write(tenant_id)) with check (private.can_write(tenant_id));

-- Atomic save used by the API: checks the version, then applies all
-- inserts/updates/deletes of one operation in a single transaction.
-- SECURITY INVOKER: the caller's RLS rules still apply to every row.
create or replace function public.app_commit(
  p_tenant_id uuid,
  p_expected_version bigint,
  p_upserts jsonb default '[]'::jsonb,
  p_deletes jsonb default '[]'::jsonb
)
returns bigint
language plpgsql security invoker set search_path = ''
as $$
declare
  v_version bigint;
begin
  insert into public.app_state (tenant_id) values (p_tenant_id)
  on conflict (tenant_id) do nothing;

  update public.app_state
     set version = version + 1, updated_at = now()
   where tenant_id = p_tenant_id and version = p_expected_version
  returning version into v_version;
  if not found then
    raise exception 'APP_VERSION_CONFLICT' using errcode = '40001';
  end if;

  insert into public.app_records (tenant_id, collection, record_id, data, sort_key)
  select p_tenant_id, x.collection, x.record_id, x.data, coalesce(x.sort_key, 0)
    from jsonb_to_recordset(coalesce(p_upserts, '[]'::jsonb))
         as x(collection text, record_id text, data jsonb, sort_key double precision)
  on conflict (tenant_id, collection, record_id)
  do update set data = excluded.data, sort_key = excluded.sort_key, updated_by = auth.uid();

  delete from public.app_records r
   using jsonb_to_recordset(coalesce(p_deletes, '[]'::jsonb)) as d(collection text, record_id text)
   where r.tenant_id = p_tenant_id and r.collection = d.collection and r.record_id = d.record_id;

  return v_version;
end;
$$;

revoke all on public.app_state from anon;
grant select, insert, update on public.app_state to authenticated;
grant all on public.app_state to service_role;
revoke all on function public.app_commit(uuid, bigint, jsonb, jsonb) from public, anon;
grant execute on function public.app_commit(uuid, bigint, jsonb, jsonb) to authenticated, service_role;

revoke all on public.app_records from anon;
grant select, insert, update, delete on public.app_records to authenticated;
grant all on public.app_records to service_role;

commit;
