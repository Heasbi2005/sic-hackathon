# Current Architecture

## Request path

Browser → `apiFetch` (`credentials: include`) → Vercel `server/vercel-handler.ts` or local `server/dev.ts` → `handleApi` in `server/supabase/api.ts`.

Authenticated DB calls use the user JWT (`userClient`) so RLS applies. `SUPABASE_SECRET_KEY` is server-only for AI agent RPCs and marking approved pending actions executed.

## Tenancy

- `tenants`, `tenant_members`, `tenant_invitations`
- Cookie `sb_tenant` is a selection hint; membership is verified server-side
- Workspace switch: `POST /api/workspaces/switch` then full client reload

## Operational data

Inventory screens still read/write `public.app_records` via `createInventoryRepository` + `app_commit`. No dual write to relational ERP tables.

## Analytics

`GET /api/analytics/dashboard` → `server/analytics/dashboard.ts` (deterministic, integer piastres).

## SaaS (Phase 4)

- Team: `/api/team`, invitations, accept via `/api/invitations/accept`
- Entitlements: `server/entitlements/entitlements.ts`, gated by `PLAN_ENFORCEMENT_ENABLED`
- Plans: `src/config/plans.ts` (single definition; DB mirror pending approved migration)

## AI (out of scope for Phase 4 code changes)

`src/agent/**`, `/api/agent/*`, pending_actions execution remain owned by the AI track.
