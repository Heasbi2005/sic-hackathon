# Phase 4 Progress

Branch: `refactor/phase-4-quality-saas`

## Status

| Workstream | Status | Notes |
|---|---|---|
| Preflight lint/test/build/check:tokens | Pass at start; re-run after changes | |
| A Design conformance | **Partial** | Dashboard layout tightened to reference; live screenshot loop blocked by no-local-server rule. Manual checklist in `docs/design/dashboard-visual-qa.md`. Do **not** mark A as passed until screenshots close all items. |
| A3 Component inventory | Draft | `docs/design/component-inventory.md` |
| B Workspaces + team | Code complete (API + UI) | Migration not applied |
| C Plans / entitlements | Code complete; enforcement off by default | Migration not applied |
| D Hardening | Partial | Headers, locale constant, docs; dead-code sweep light |
| Migration | **STOP GATE** | Await approval: `docs/refactor/phase-4-migration-plan.md` |

## Resume next

1. Owner approval for SQL apply.
2. Capture dashboard screenshots with dedicated test tenant (user-run server).
3. Close visual QA items.
4. Dependency audit + deeper dead-code cleanup if needed.

## Feature flags

- `PLAN_ENFORCEMENT_ENABLED` (Node) default off
- DB GUC `app.plan_enforcement` after migration

## AI owner handoff

- Do not change `src/agent/**`, AI plan marketing fields, AI usage limits
- `plans.ts` still exposes `aiActionsPerMonth` and `locations` (locations removed from pricing UI only)
