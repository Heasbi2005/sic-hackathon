# README — V-Inventory

AI-native FMCG inventory, sales, purchasing, returns, and finance workspace.

## Stack

- React + Vite + TypeScript
- Node API (`server/supabase/api.ts`) on Vercel / local `npm run dev`
- Supabase Auth + Postgres RLS (`app_records` operational store)

## Quick start

1. Copy `.env.example` to `.env.local` and set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SECRET_KEY`.
2. `npm install`
3. `npm run dev` (user starts the server; agents do not)

## Checks

- `npm run lint`
- `npm run check:tokens`
- `npm test`
- `npm run build`

## SaaS flags

- `PLAN_ENFORCEMENT_ENABLED=true` turns on Node seat + monthly invoice limits. Default off.
- Database seat triggers (Phase 4 migration) use `set app.plan_enforcement = 'on'` and stay unapplied until approved — see `docs/refactor/phase-4-migration-plan.md`.

## Rollback (Phase 4)

1. Revert the git branch / deploy previous Vercel deployment.
2. If the Phase 4 migration was applied, run the SQL rollback block in `docs/refactor/phase-4-migration-plan.md`.
3. Leave `PLAN_ENFORCEMENT_ENABLED` unset/false.

## Docs

- `docs/refactor/phase-4-report.md`
- `docs/CURRENT_ARCHITECTURE.md`
- `docs/DEPLOYMENT.md`
- `docs/metrics-dictionary.md`
