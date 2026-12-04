# Phase 4 Migration Plan — Workspaces, Team, Plan Limits

**Status:** AWAITING EXPLICIT APPROVAL — do not apply until the product owner replies.  
**Branch:** `refactor/phase-4-quality-saas`  
**File:** `prisma/migrations/20261204000000_phase4_saas_hardening/migration.sql`

## Pre-flight security inspection (schema + RLS)

Inspected from `supabase/schema.sql` / `prisma/migrations/20261203000000_existing_app/migration.sql` (MCP auth was skipped by the user, so live `pg_policies` proof was not queried).

| Action via publishable key + user JWT | Possible today? | Proof | Fix in this migration |
|---|---|---|---|
| Change `tenants.plan` | **Blocked** by `private.guard_tenant_update()` unless `private.is_backend()` | Trigger raises on plan change for authenticated JWT | Keep; document operator SQL |
| Change another member's role | **Yes** for owner/admin via `tenant_members_update` | RLS `can_manage` + owner rules | Keep for Team page |
| Raise **own** role | **Yes (gap)** — UPDATE policy does not forbid `user_id = auth.uid()` | `tenant_members_update` USING/WITH CHECK only check `can_manage` | `private.guard_member_role_change` |
| Add members via insert | **Yes** for managers; invites via insert | Policies allow manage | Seat-limit trigger when enforcement on |
| Bypass Node and invite unlimited seats | **Yes (gap)** when enforcement is only in Node | No DB seat check today | `enforce_member_seat_limit` + advisory lock |

`PLAN_ENFORCEMENT_ENABLED` stays **off by default** in the Node API. DB enforcement uses session GUC `app.plan_enforcement = 'on'` so operators can enable it independently after reporting over-limit tenants.

## SQL summary

1. Trigger: block self role changes.
2. `private.tenant_seat_count(tenant_id)`.
3. Table `public.plan_limit_mirror` with GRANT + RLS (select for authenticated, all for service_role).
4. BEFORE INSERT seat limit on `tenant_members` and `tenant_invitations` when GUC is on, with `pg_advisory_xact_lock`.
5. No payment / trial / discount tables.

## Risk

- Medium: seat trigger can block legitimate invites if mirror drifts from `src/config/plans.ts` — unit test must fail on drift.
- Low: self-role trigger may surprise clients that previously relied on the gap.
- Existing tenants already above limits are **not** deleted; only new seats are blocked when enforcement is on.

## Rollback

```sql
drop trigger if exists tenant_members_guard_self_role on public.tenant_members;
drop function if exists private.guard_member_role_change();
drop trigger if exists tenant_invitations_seat_limit on public.tenant_invitations;
drop trigger if exists tenant_members_seat_limit on public.tenant_members;
drop function if exists private.enforce_member_seat_limit();
drop function if exists private.plan_enforcement_on();
drop function if exists private.tenant_seat_count(uuid);
drop table if exists public.plan_limit_mirror;
```

Then `prisma migrate resolve --rolled-back 20261204000000_phase4_saas_hardening` if the history row was recorded.

## Verification queries (after approval + apply)

```sql
-- Advisors / policies
select tablename, policyname, cmd, roles from pg_policies
where tablename in ('tenants','tenant_members','tenant_invitations','plan_limit_mirror');

-- Plan cannot be changed as authenticated (expect exception)
-- (run as a store admin JWT in SQL editor with role authenticated if available)

-- Self role change blocked
-- update tenant_members set role = 'owner' where user_id = auth.uid();

-- Seat count
select private.tenant_seat_count('<tenant-uuid>');

-- Over-limit report (read-only, safe anytime)
select t.id, t.name, t.plan, private.tenant_seat_count(t.id) as seats, m.users_limit
from public.tenants t
join public.plan_limit_mirror m on m.plan = t.plan
where private.tenant_seat_count(t.id) > coalesce(m.users_limit, 1000000);
```

## Operator plan change (no app UI)

```sql
-- As postgres / service_role:
update public.tenants set plan = 'professional' where id = '<tenant-uuid>';
```

## Approval gate

Reply with **approve phase-4 migration** (or request edits) before any `db:migrate` / MCP apply.
