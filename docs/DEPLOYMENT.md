# Deployment

## Vercel

- Build: `npm run build:vercel`
- Security headers: `vercel.json` (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, CSP)
- Env: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `APP_URL`, optional `AUTH_GOOGLE_ENABLED`, optional `PLAN_ENFORCEMENT_ENABLED`

## Database

- Authoritative migrations: `prisma/migrations/`
- Deploy: `npm run db:migrate` (only after explicit approval for new Phase 4 SQL)
- Never `migrate reset` / `db push` against shared projects

## Rollback

1. Promote the previous Vercel deployment.
2. If Phase 4 SQL was applied, execute the rollback SQL in `docs/refactor/phase-4-migration-plan.md` and resolve the Prisma history row.
3. Disable `PLAN_ENFORCEMENT_ENABLED`.

## Smoke checklist

Signup → onboarding → add item → purchase → sale → return → invite staff → dashboard figures update.
