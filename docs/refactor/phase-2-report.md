# Phase 2 Refactor Report — Authentication on Supabase + Public Website

> **Branch:** `refactor/phase-2-auth-and-website`  
> **Status:** In progress (Step 1 schema inspection recorded; updated through Step 9)

---

## 1. Supabase Inspection (Step 1)

### Runtime Availability Note
- Supabase MCP (`Hesabi-Mcp` configured in `.cursor/mcp.json`) is not exposed in this Antigravity agent runtime, and `.env.local` is not present.
- Therefore, all schema definitions, CHECK constraints, and RLS policies below were verified read-only from the repository's authoritative SQL schema ([supabase/schema.sql](file:///Users/u/Documents/sic-hackathon/supabase/schema.sql) and [prisma/migrations/20261203000000_existing_app/migration.sql](file:///Users/u/Documents/sic-hackathon/prisma/migrations/20261203000000_existing_app/migration.sql)).
- Live-project Security Advisor checks could not be executed automatically without MCP access; the exact read-only queries and advisor checks to run in Supabase Dashboard are listed in `docs/auth/supabase-setup-checklist.md`.

### Inspected Functions (`supabase/schema.sql`)
1. **`public.create_tenant(p_name text, p_currency text default 'EGP') -> uuid`** (`SECURITY DEFINER`, `set search_path = ''`, granted to `authenticated, service_role`, revoked from `public, anon`):
   - Requires `auth.uid() IS NOT NULL`.
   - Rejects empty `trim(p_name)`.
   - Inserts into `public.tenants (name, currency, created_by)` (default currency `'EGP'`).
   - Inserts `(tenant_id, user_id, role)` into `public.tenant_members` with `role = 'owner'`.
2. **`public.accept_invitation(p_token uuid) -> uuid`** (`SECURITY DEFINER`, `set search_path = ''`, granted to `authenticated, service_role`):
   - Requires `auth.uid() IS NOT NULL`.
   - Locks matching unaccepted, non-expired row in `public.tenant_invitations` and verifies `lower(v_inv.email) = lower(auth.jwt() ->> 'email')`.
   - Inserts into `public.tenant_members` (`on conflict do nothing`) and stamps `accepted_at = now()`.
3. **`public.list_tenant_members(p_tenant_id uuid) -> table (user_id uuid, email text, role public.tenant_role, joined_at timestamptz)`** (`SECURITY DEFINER`, `set search_path = ''`, granted to `authenticated, service_role`):
   - Joins `public.tenant_members` with `auth.users` guarded by `private.can_read(p_tenant_id)`.

### `public.tenants` Columns & CHECK Constraints
- `id` `uuid primary key default gen_random_uuid()`
- `name` `text not null check (length(trim(name)) > 0)`
- `slug` `text unique`
- `currency` `text not null default 'EGP'`
- `timezone` `text not null default 'Africa/Cairo'`
- `expiry_alert_days` `integer not null default 60 check (expiry_alert_days >= 0)`
- `plan` `text not null default 'starter' check (plan in ('starter', 'professional', 'business'))`
- `created_by` `uuid references auth.users (id) on delete set null`
- `created_at` `timestamptz not null default now()`
- `updated_at` `timestamptz not null default now()`

**Plan key finding:** The database `CHECK` constraint allows `('starter', 'professional', 'business')`. Accordingly, `src/config/plans.ts` uses `'starter'`, `'professional'` (marketing display name: Growth), `'business'` (featured), and `'enterprise'` (contact-only CTA, not written to `tenants.plan`; adding self-serve `'enterprise'` in the future would require an `ALTER TABLE public.tenants DROP CONSTRAINT ... ADD CONSTRAINT ...` migration).

### RLS Policies on `public.tenants` and `public.tenant_members`
- **`public.tenants` (RLS enabled):**
  - `tenants_select` (`SELECT` for `authenticated`): `id in (select private.user_tenant_ids())`
  - `tenants_update` (`UPDATE` for `authenticated`): `private.can_manage(id)` (`owner` or `admin`), protected by `private.guard_tenant_update()` trigger blocking client changes to `plan` unless `private.is_backend()`.
  - `tenants_delete` (`DELETE` for `authenticated`): `private.is_owner(id)`
  - No `INSERT` policy (`INSERT` revoked from `authenticated`; creation only via `public.create_tenant`).
- **`public.tenant_members` (RLS enabled):**
  - `tenant_members_select` (`SELECT` for `authenticated`): `tenant_id in (select private.user_tenant_ids())`
  - `tenant_members_insert` (`INSERT` for `authenticated`): `private.can_manage(tenant_id) and (role <> 'owner' or private.is_owner(tenant_id))`
  - `tenant_members_update` (`UPDATE` for `authenticated`): same guard + triggers `prevent_tenant_change` and `keep_one_owner`.
  - `tenant_members_delete` (`DELETE` for `authenticated`): `user_id = (select auth.uid())` or `private.can_manage(tenant_id)` (non-owner guard + `keep_one_owner`).
