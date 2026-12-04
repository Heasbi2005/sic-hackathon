-- Phase 4 SaaS hardening (NOT APPLIED until explicit approval).
-- See docs/refactor/phase-4-migration-plan.md.

-- 1) Prevent self role elevation / self demotion via Data API.
create or replace function private.guard_member_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.role is distinct from old.role
     and new.user_id = auth.uid()
     and not private.is_backend()
  then
    raise exception 'Users cannot change their own role';
  end if;
  return new;
end;
$$;

drop trigger if exists tenant_members_guard_self_role on public.tenant_members;
create trigger tenant_members_guard_self_role
  before update on public.tenant_members
  for each row execute function private.guard_member_role_change();

-- 2) Seat counting: members + pending (non-expired, unaccepted) invitations.
create or replace function private.tenant_seat_count(p_tenant_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.tenant_members tm where tm.tenant_id = p_tenant_id)
    +
    (select count(*)::integer
       from public.tenant_invitations ti
      where ti.tenant_id = p_tenant_id
        and ti.accepted_at is null
        and ti.expires_at > now());
$$;

revoke all on function private.tenant_seat_count(uuid) from public, anon;
grant execute on function private.tenant_seat_count(uuid) to authenticated, service_role;

-- 3) Soft plan limits mirrored for DB enforcement when app.plan_enforcement = 'on'.
-- Limits stay defined in src/config/plans.ts; this table is a mirror checked by tests.
create table if not exists public.plan_limit_mirror (
  plan text primary key check (plan in ('starter', 'professional', 'business')),
  users_limit integer,
  invoices_per_month_limit integer,
  updated_at timestamptz not null default now()
);

grant select on public.plan_limit_mirror to authenticated;
grant all on public.plan_limit_mirror to service_role;
alter table public.plan_limit_mirror enable row level security;

drop policy if exists plan_limit_mirror_select on public.plan_limit_mirror;
create policy plan_limit_mirror_select on public.plan_limit_mirror
  for select to authenticated using (true);

insert into public.plan_limit_mirror (plan, users_limit, invoices_per_month_limit) values
  ('starter', 2, 300),
  ('professional', 5, 1500),
  ('business', 15, 10000)
on conflict (plan) do update
set users_limit = excluded.users_limit,
    invoices_per_month_limit = excluded.invoices_per_month_limit,
    updated_at = now();

create or replace function private.plan_enforcement_on()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('app.plan_enforcement', true), 'off') = 'on';
$$;

create or replace function private.enforce_member_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan text;
  v_limit integer;
  v_seats integer;
begin
  if not private.plan_enforcement_on() then
    return new;
  end if;
  select t.plan into v_plan from public.tenants t where t.id = new.tenant_id;
  select m.users_limit into v_limit from public.plan_limit_mirror m where m.plan = v_plan;
  if v_limit is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext(new.tenant_id::text));
  v_seats := private.tenant_seat_count(new.tenant_id);
  -- INSERT already counted in seat_count after row exists for invitations?
  -- For BEFORE INSERT, pending invite is not yet present; members same.
  if tg_table_name = 'tenant_invitations' and v_seats >= v_limit then
    raise exception 'plan_limit_reached:users';
  end if;
  if tg_table_name = 'tenant_members' and v_seats >= v_limit then
    raise exception 'plan_limit_reached:users';
  end if;
  return new;
end;
$$;

drop trigger if exists tenant_invitations_seat_limit on public.tenant_invitations;
create trigger tenant_invitations_seat_limit
  before insert on public.tenant_invitations
  for each row execute function private.enforce_member_seat_limit();

drop trigger if exists tenant_members_seat_limit on public.tenant_members;
create trigger tenant_members_seat_limit
  before insert on public.tenant_members
  for each row execute function private.enforce_member_seat_limit();

-- 4) Operator-only plan change documentation helper (service_role / SQL editor).
-- Example (do not run from the app):
--   update public.tenants set plan = 'professional' where id = '<tenant-uuid>';
-- Requires private.is_backend() via guard_tenant_update.
