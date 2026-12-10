# Phase 2 engineering audit and enhancement report

**Scope:** architecture-aware review of the existing Hesabi app, with the repository's current stack and business logic preserved. This phase did not deploy migrations, access a live Supabase project, or claim production behavior. This continuation adds dashboard decision cues and a scenario comparison panel, alongside locale formatting, the skill inventory, and regression tests.

## Executive summary

- The repository is a React + TypeScript/Vite client with a Node Web-standard API handler, Supabase Auth/Postgres, server-side tenant context and RLS, and an agent subsystem. It is a modular monolith; replacing the stack or duplicating business rules in UI would add risk without audit evidence.
- The application already has a semantic token file, uses Lucide React for navigation and dashboard icons, has English/Arabic localization infrastructure, and an explicit deterministic inventory-planning workflow. These are foundations to retain rather than replace.
- The dashboard now formats values with `Intl.NumberFormat` (`en-EG` / `ar-EG`) and adds a truthful “Today's focus” summary from existing alert/plan fields. It is deterministic UI over the existing tenant-scoped API response, not an LLM-generated brief or a new data claim. It prioritizes existing alert severities, links alerts to source routes, offers contextual Ask Hesabi, and shows pending plan action count and API generation time.
- The Decision workspace now offers a bilingual, non-persistent replenishment scenario comparison through the existing `/api/intelligence/scenarios` endpoint. It displays proposed-action counts and inventory book value at risk separately, validates the response shape, surfaces immediate-availability and stale-base caveats, and requires staff/admin access. It does not write inventory or create an operational plan.
- The app's own `npm run lint` and `npm run build` completed successfully. The full `npm test` command failed in the isolated unit-test phase with 33 failures, including test-harness/browser environment errors; downstream suites were not reached. Details are below.

## Audit observations

### Frontend design, navigation, dashboard, recommendations

- `src/styles/tokens.css` defines brand, semantic surfaces/text/status, spacing, type, radii, shadows and layout sizing. It is a sound existing basis, but uses many literal values and the visual contrast of token pairs was not measured during this run. Avoid a blanket token rewrite; validate and adjust with design snapshots and contrast checks.
- `src/config/navigation.ts` uses `LucideIcon`, meaningful Lucide symbols, translation keys, role allowlists and route metadata. Navigation architecture is not a candidate for replacement. Continue checking icon-only controls for accessible names in the rendered shell.
- `src/pages/DashboardPage.tsx` has KPI/attention/chart behavior. Dashboard quantities and amounts now use tested locale-aware number formatting; currency remains separately displayed as before, so no accounting or money-storage semantics changed.
- `src/pages/IntelligencePage.tsx` presents inventory planning and decision/recommendation flows. Its source describes deterministic recommendations, not an LLM making inventory decisions. Keep that distinction explicit. Decision routes include explicit accept/reject calls; keep approval decisions separate from execution and do not make recommendations auto-apply.
- `src/i18n/` contains a dictionary and domain-specific copy modules. Some screens, including `RecipesPage.tsx`, define bilingual copy inline rather than through the central message dictionary. This creates translation/key consistency risk; migrate only with focused tests and no business-flow changes.
- CSS direction adaptation exists (`src/index.css` includes directional icon handling), but a systematic RTL screenshot/keyboard pass and bidi isolation audit were not performed. Test at narrow widths, zoom, and in Arabic before asserting responsive/accessibility conformance.

### Backend, data, authorization and agent contracts

- `server/supabase/api.ts` documents the intended boundary: HttpOnly auth cookies, per-user JWT database access so Postgres RLS remains authoritative, and narrowly scoped service-secret use for agent execution marking. Inventory mutations go through `runMutation`, operation fingerprint/idempotency checks and store version conflict handling.
- `server/dev.ts` sends `/api/*` through the same API handler and Vite middleware handles the SPA. This is an appropriate local architecture; no changes made.
- `server/inventoryRepository.ts` centralizes inventory and accounting calculations. Financial arithmetic should remain in this domain layer and must not be reimplemented for UI polish.
- The migration sources include tenant identifiers, RLS enable/force statements and policies for agent tables. Static inspection is not a live policy test. Do not infer tenant isolation in production from migration text alone; run migration tests and authenticated cross-tenant integration checks with the intended Supabase environment.
- `src/api/agent/` and `src/agent/` separate route/context/database surfaces from agent contracts, tools, execution and approval gates. No agent contract changes were made. Maintain schema validation, risk tiers, nonce/payload binding, idempotency and audit trails.
- `server/supabase/api.ts` has `any`-typed request payload helpers (`Mutation`, `validPayload`, and related handlers). This is a typing-hardening opportunity, not evidence of an authorization bypass; address with boundary schemas and contract tests rather than broad casts/refactors.
- Static search found service-role references only in server-side agent DB documentation/source paths, not in frontend `src/`. This is a source search, not a secret-scanning guarantee.

## Prioritized recommendations

1. **P1 — Locale-correct dashboard formatting (implemented).** Existing dashboard displays now use active-locale `Intl.NumberFormat`; preserve separate currency labels and keep monetary storage/calculation untouched.
2. **P1 — Run the full test suite in its supported environment.** The dedicated intelligence suite passes, but `npm test` still has isolated-test failures (see verification). Diagnose those failures independently before concluding whether they are test harness issues or product regressions.
3. **P2 — Centralize new/inline user-facing copy.** Move incremental copy into the existing dictionary and check both locale catalogs, interpolation, Arabic grammar and plural categories. Avoid one massive extraction pass.
4. **P2 — Rendered RTL/accessibility audit.** Keyboard-walk dashboard, navigation and recommendation acceptance/rejection; test at 320 CSS px and 200–400% zoom; measure foreground/background contrast. Add only targeted fixes and accessible names.
5. **P2 — Tighten API input types at boundaries.** Replace selected `any` parsing with runtime validation and precise types; preserve request/response shape and validate that retries/idempotency and tenant isolation still hold.
6. **P3 — Verify Supabase-backed behavior in the project's connected/test environment.** Test RLS and storage policies with authenticated same-tenant and cross-tenant actors, then verify unapplied migrations separately. No migration deployment was attempted in this phase.

## Validation evidence

Fresh commands run in this phase:

| Command | Outcome |
|---|---|
| `npx tsx --test tests/dashboard-number-format.test.ts tests/daily-brief.test.ts tests/intelligence/scenario-comparison.test.ts` | Passed: 7 focused tests covering locale formatting, daily focus ordering, scenario deltas and response validation |
| `npm run test:intelligence` | Passed: 363 tests, 0 failures |
| `npm run check:tokens` | Passed; 0 forbidden brand refs, hardcoded fonts or shared-layer hex colors. Reports 57 tracked legacy page/print hex occurrences and 543 non-blocking raw-control warnings. |
| `npm run lint` | Passed (`tsc --noEmit`, exit 0) |
| `npm run build` | Passed (Vite production build, exit 0; emitted bundle-size warnings/data, no build error) |
| `npm test` | Failed (exit 1) during `scripts/test-isolated.mjs`; TAP summary: 359 tests, 326 pass, 33 fail. Follow-up log capture confirms multiple `tests/intelligence` screen tests fail with `thread.scrollTo is not a function`, and multiple `tests/intake` UI tests fail because expected upload/camera controls are absent. The aggregate output did not reach the later `test:supabase`, `test:agent`, `test:intelligence`, or `test:intake` script stages. These failures are not claimed to be pre-existing or merely environmental; root cause remains to be established. |
| `npx --yes skills list --json` | Passed; installed skills reported as project-scoped/tracked for Claude Code |
| `find .agents/skills -mindepth 2 -maxdepth 2 -name SKILL.md` | 26 manifests verified |

## Not performed / constraints

- Source changes add a deterministic dashboard focus summary, locale-aware display formatting and a non-persistent replenishment scenario comparison. Financial calculations, recommendation rules and write workflows are unchanged. The brief is not LLM-generated, and the scenario writes no inventory or plan data. Broader OCR and responsive redesign work has not shipped.
- No browser screenshot/accessibility tree review or live Supabase verification was performed.
- No deployment, migration application, secrets access, or service-role exposure was introduced.
- Recipe photo migration `supabase/migrations/0006_recipe_images.sql` remains undeployed/unverified; recipe assistant search remains unimplemented, as noted in session history.
