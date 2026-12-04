# Phase 4 Report — Design Conformance, SaaS Layer & Hardening

Branch: `refactor/phase-4-quality-saas`

## Visual QA summary

Dashboard presentation was aligned to the reference structure (shared tint band, centered sales stats, inventory rows, top-selling columns, purchases/sales proportions, English-only uppercase). **Workstream A is not marked passed:** live after-screenshots were not captured because agents must not boot the local server. Open items + manual checklist: `docs/design/dashboard-visual-qa.md`. Before images already exist under `docs/design/screenshots/`.

## Component exceptions

See `docs/design/component-inventory.md`. Notable exceptions: print/PDF hex templates; DateRangePicker raw date inputs; many operational screens still use raw HTML controls (warnings in `check:tokens`); AI components untouched.

## Changes

- Design tokens: `--color-surface-topbar`; StatCard center variant; dashboard layout; sidebar active radius; topbar background.
- SaaS: workspace switcher, `/team`, Settings users→TeamPanel + plan tab, invite accept flow with safe next preservation, entitlements module, plan enforcement flag.
- Pricing page: removed locations limit row (no multi-location model).
- Locale: `DEFAULT_LOCALE` constant (Arabic today; English noted as product-doc default).
- Security headers in `vercel.json`; CSRF already on writes; invitation rate limit (10/hour/actor) in API.
- Docs: README, CURRENT_ARCHITECTURE, DEPLOYMENT, migration plan, progress, this report.
- Dev gallery `/dev/ui` (dev-only).
- `check:tokens` extended (arbitrary colors + inline styles errors; size/raw-control warnings). AI folders skipped for raw-control deletion pressure.

## Migrations

- File prepared: `prisma/migrations/20261204000000_phase4_saas_hardening/migration.sql`
- **Not applied.** Awaiting approval in `docs/refactor/phase-4-migration-plan.md`.
- Rollback SQL documented there.
- Findings: plan changes already blocked by trigger; **self role elevation** and **seat limits** are gaps fixed only after apply.

## Security findings

| Finding | Severity | Action |
|---|---|---|
| Self role change via JWT + Data API | High | Migration trigger (pending) |
| Unlimited invites via JWT bypassing Node | High when selling seats | Migration seat trigger + Node flag |
| `tenants.plan` client change | Mitigated | Existing `guard_tenant_update` |
| Invitation tokens in API responses for copy-link | Medium | Tokens returned only for pending invites to managers; never logged |
| `SUPABASE_SECRET_KEY` | — | Agent + pending_action execution only |

## Handed to AI owner

- Do not enforce `aiActionsPerMonth`; keep fields in `plans.ts` / pricing AI row as marketing until AI track owns enforcement.
- No dashboard AI card added.
- Agent screens/components left intact; shared Button/Input props remain compatible.
- Agent still requires `SUPABASE_SECRET_KEY`.

## Feature flags

- `PLAN_ENFORCEMENT_ENABLED` default off
- DB `app.plan_enforcement` after migration

## Verified by tests vs hand

**Tests:** unit policy/entitlements/route/plan-drift/lock (`tests/phase4-saas.test.ts`); prior finance/returns/agent suites expected unchanged.  
**Hand / blocked:** live smoke, visual screenshots both languages/viewports, live RLS proofs (MCP auth skipped), dependency audit deep dive, production secret grep after final build.

## Open decisions

1. Approve Phase 4 migration?
2. Flip `DEFAULT_LOCALE` to English per refactoring.md?
3. When to turn `PLAN_ENFORCEMENT_ENABLED` on after over-limit tenant report?

## Go-live checklist

- [ ] Visual QA closed with after screenshots
- [ ] Migration approved and applied; advisors clean
- [ ] Over-limit tenants reported
- [ ] `PLAN_ENFORCEMENT_ENABLED` decision recorded
- [ ] Smoke: signup → onboarding → item → purchase → sale → return → invite → dashboard
- [ ] Confirm zero AI file diffs in the release PR
- [ ] Rollback path rehearsed

## 10-line summary

1. Preflight checks passed on the Phase 3 tip before Phase 4 edits.  
2. Dashboard presentation moved closer to the reference without changing analytics formulas.  
3. Visual QA remains open pending user-captured screenshots.  
4. Team + workspace switcher + invite accept flows land behind existing roles.  
5. Entitlements enforce users/invoices only when the flag is on.  
6. Locations removed from the pricing UI; AI limits left for the AI owner.  
7. Migration written for self-role + seat hardening — **not applied**.  
8. Security headers, locale constant, and docs updated.  
9. `/dev/ui` is development-only; `check:tokens` is stricter.  
10. Approve the migration plan before any shared-DB apply.
