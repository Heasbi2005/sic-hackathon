# Phase 2 Refactor Report — Authentication on Supabase + Public Website

> **Branch:** `refactor/phase-2-auth-and-website`  
> **Scope:** Supabase Auth (login, signup, email confirmation, forgot/reset password, resend confirmation, feature-flagged PKCE Google OAuth, first-store onboarding), bilingual public Home + Pricing + Legal pages, and legacy auth cleanup.

---

## 1. Files Created, Changed, and Deleted

### Created
- **Server Auth:**
  - `server/supabase/auth.ts` — Extracted auth handlers, HttpOnly cookie helpers, structured `{ code, retryAfterSeconds? }` error mapping, single-flight refresh-token coalescing, PKCE cookie storage adapter for Google OAuth, and `resolveTenant` onboarding logic.
- **Client Auth & Routing Utilities:**
  - `src/context/AuthContext.tsx` — Owns `status` (`loading | anonymous | needs-onboarding | authenticated`), `currentUser`, `googleEnabled`, single-flight `refresh()`, and all auth actions.
  - `src/context/ToastContext.tsx` — Lightweight shared toast state for public/auth routes and `InventoryContext`.
  - `src/utils/safeRedirect.ts` — Open-redirect sanitizer (`isSafeRedirect`, `safeRedirect`).
  - `src/utils/routeGuard.ts` — Pure route-guard resolver (`resolveRouteRedirect`, `isPublicRoute`).
  - `src/utils/usePageMeta.ts` — Per-route & per-locale `<title>`, description, canonical, and Open Graph updater.
  - `src/components/layout/AuthenticatedShell.tsx` — Lazy-loaded authenticated app shell wrapping `InventoryProvider`, `Sidebar`, `Header`, `BottomNavigation`, `FloatingQuickCalculator`, and protected routes.
- **Auth UI Pages (`src/pages/auth/`):**
  - `src/pages/auth/AuthLayout.tsx` (plus `PasswordStrengthHint`, `useAuthErrorMessage`)
  - `src/pages/auth/LoginPage.tsx`
  - `src/pages/auth/SignupPage.tsx`
  - `src/pages/auth/ForgotPasswordPage.tsx`
  - `src/pages/auth/ResetPasswordPage.tsx`
  - `src/pages/auth/VerifyEmailPage.tsx`
  - `src/pages/auth/AuthConfirmPage.tsx`
  - `src/pages/auth/OnboardingPage.tsx`
- **Public Website & Assets:**
  - `src/assets/manifest.ts` & `src/components/common/AssetSlot.tsx`
  - `src/config/plans.ts`
  - `src/components/website/WebsiteHeader.tsx`
  - `src/components/website/HeroSection.tsx`
  - `src/components/website/ShowcaseAndFeatures.tsx`
  - `src/components/website/AlternatingFeaturesSection.tsx`
  - `src/components/website/PricingSection.tsx`
  - `src/components/website/FaqSection.tsx`
  - `src/components/website/WebsiteFooter.tsx` (`FinalCtaSection`, `WebsiteFooter`, `FloatingContactBubble`)
  - `src/pages/website/HomePage.tsx`
  - `src/pages/website/TermsPage.tsx`
  - `src/pages/website/PrivacyPage.tsx`
  - `public/assets/favicon.svg`, `public/robots.txt`, `public/sitemap.xml`
- **Docs & Templates:**
  - `docs/auth/email-templates/confirm-signup.html`
  - `docs/auth/email-templates/reset-password.html`
  - `docs/auth/supabase-setup-checklist.md`
  - `docs/refactor/phase-2-report.md`
- **Tests:**
  - `tests/auth-phase2.test.ts`

### Changed
- `server/supabase/api.ts` — Delegates all auth/session/tenant logic to `server/supabase/auth.ts`; returns `csrf_failed` on Origin/Host mismatch; removed `/api/integrations/sheets/*` legacy aliases.
- `src/App.tsx` — Wraps `LocaleProvider`, `ToastProvider`, `RouterProvider`, `AuthProvider`; lazy-splits website routes, auth pages, and `AuthenticatedShell`.
- `src/router/Router.tsx` — Added `search`, `hash`, `fullPath`, `navigate(to, { replace })`, and `prefers-reduced-motion`-aware hash scrolling.
- `src/services/api.ts` — Skips `sessionStorage` idempotency keys and automatic mutation retries on `/api/auth/*` endpoints while keeping `credentials: 'include'`.
- `src/context/InventoryContext.tsx` — Removed auth state/actions (`isAuthenticated`, `currentUser`, `logout`, `checkAuth`, `localStorage.removeItem('inventory_session_token')`); consumes `useAuth()` and `useToast()`.
- Auth consumer components/pages updated to import `useAuth()` (`Header.tsx`, `Sidebar.tsx`, `BottomNavigation.tsx`, `NotificationToast.tsx`, `InvoiceViewModal.tsx`, `DriveAttachments.tsx`, `FinancialLedger.tsx`, `DashboardPage.tsx`, `SettingsPage.tsx`, `InventoryPage.tsx`, `StockInPage.tsx`, `StockOutPage.tsx`, `InventoryAuditPage.tsx`, `MaintenancePage.tsx`, `CompaniesHubPage.tsx`, `InvoicesPage.tsx`, `ReturnsPage.tsx`, `UnifiedInvoicePage.tsx`, `ProductDetailPage.tsx`, `AccountsPage.tsx`, `AnalyticsPage.tsx`, `SuppliersPage.tsx`).
- `src/config/brand.ts` — Added `contact` and `faviconSrc`.
- `src/i18n/dictionary.ts` — Added bilingual `ar` and `en` keys for all auth pages, error codes, website sections, and legal pages.
- `index.html`, `.env.example`, `package.json`, `tests/supabase-api.test.ts`.

### Deleted (with non-reference proof)
- `src/pages/LoginPage.tsx` — Replaced by `src/pages/auth/LoginPage.tsx`; verified zero remaining references via `grep`.
- `server.ts` — Legacy Express bootstrapper; verified zero references in `package.json`, `vercel.json`, `scripts/`, `server/`, `src/`, `tests/`.
- `/api/integrations/sheets/health` & `/api/integrations/sheets/test-sync` in `server/supabase/api.ts` — Verified zero references from `src/`, `server/dev.ts`, `server/vercel-handler.ts`, `tests/supabase-api.test.ts`.
- `localStorage.removeItem('inventory_session_token')` in `InventoryContext.tsx` & `authErrorMessage` Arabic error translator in `server/supabase/api.ts` — Replaced by `AuthContext` + structured error codes.
- `data/*.json` — Already absent from workspace.

### Retained (Referenced by Automated Tests)
- `server/main.ts` (legacy Express auth with `inventory_session`) and `express` / `cookie-parser` dependencies were **NOT deleted** because they are still imported by `tests/setup.ts:341`, `tests/production_e2e/resilience_health_readiness.test.ts:14`, `tests/production_e2e/concurrency_idempotency.test.ts:14`, and `tests/integration/api_auth_rbac.test.ts`.

---

## 2. Final Auth API Contract

All non-`GET`/`HEAD` requests enforce same-origin CSRF (`Origin` vs `Host` → `403 csrf_failed`). Auth endpoints never use tenant-scoped `OPERATIONS` idempotency storage.

### Failure Contract
```json
{ "success": false, "error": { "code": "<AuthErrorCode>", "retryAfterSeconds": 60 } }
```
Allowed `code` values: `invalid_input`, `invalid_credentials`, `email_not_confirmed`, `weak_password`, `same_password`, `link_expired`, `rate_limited`, `csrf_failed`, `unauthenticated`, `forbidden`, `server_error`.

### Endpoints
| Method & Path | Request Body / Params | Response |
|---|---|---|
| `GET /api/auth/config` | — | `{ googleEnabled: boolean }` |
| `GET /api/auth/me` | Cookies | `200 { authenticated: true, needsOnboarding, user }` or `401 { authenticated: false, error: { code: 'unauthenticated' } }` |
| `POST /api/auth/login` | `{ email, password }` | `200 { success: true, authenticated: true, needsOnboarding, user }` + HttpOnly cookies; allows legacy `<8`-char passwords |
| `POST /api/auth/signup` | `{ email, password (8..72), storeName, fullName?, acceptTerms: true, locale }` | `200 { success: true, needsConfirmation: true }` (when confirmation on or email already exists) or `200 { success: true, authenticated: true, needsOnboarding, user }` |
| `POST /api/auth/resend-confirmation` | `{ email }` | `200 { success: true }` (or `429 rate_limited`) |
| `POST /api/auth/forgot-password` | `{ email }` | `200 { success: true }` (identical for known & unknown emails; `429 rate_limited` on rate limit) |
| `POST /api/auth/verify` | `{ tokenHash, type: 'signup' \| 'recovery' \| 'email' }` | `200 { success: true, next: '/reset-password' \| '/onboarding' \| '/dashboard' }` + HttpOnly cookies |
| `POST /api/auth/reset-password` | `{ password (8..72) }` (authenticated) | `200 { success: true }` + revokes other sessions (`scope=others`) |
| `POST /api/auth/onboarding` | `{ storeName, currency? }` (authenticated, no existing membership) | `200 { success: true, authenticated: true, needsOnboarding: false, user }` (`409 forbidden` if membership already exists) |
| `GET /api/auth/google` | `?next=...` | `302` to `/login?error=oauth_disabled` if disabled, else sets `sb_pkce` (`Max-Age=600`, HttpOnly, SameSite=Lax) & `302` to Google OAuth URL |
| `GET /api/auth/callback` | `?code=...&next=...` | Exchanges code with `sb_pkce`, clears `sb_pkce`, sets session cookies, `302` to sanitized `next` or `/onboarding` or `/login?error=oauth_failed` |
| `POST /api/auth/logout` | — | `200 { success: true }` + clears `sb_access_token`, `sb_refresh_token`, `sb_tenant` |

---

## 3. Supabase Schema Inspection & Advisor Notes (Step 1)

- **Environment note:** Supabase MCP (`Hesabi-Mcp`) is not exposed in this runtime and `.env.local` is absent; therefore, schema inspection was performed read-only against [supabase/schema.sql](file:///Users/u/Documents/sic-hackathon/supabase/schema.sql) and [prisma/migrations/20261203000000_existing_app/migration.sql](file:///Users/u/Documents/sic-hackathon/prisma/migrations/20261203000000_existing_app/migration.sql). Live Security Advisor checks could not be executed automatically and are documented in `docs/auth/supabase-setup-checklist.md`.
- **`public.tenants.plan` CHECK constraint:** `check (plan in ('starter', 'professional', 'business'))`.
  - `src/config/plans.ts` uses DB keys `'starter'`, `'professional'` (marketing name: Growth), `'business'` (featured), plus `'enterprise'` (contact-only CTA, never written to `tenants.plan`).
- **`public.create_tenant(p_name, p_currency)`:** `SECURITY DEFINER`, creates tenant (`EGP` default) and inserts `owner` membership for `auth.uid()`.
- **`public.accept_invitation(p_token)` & `public.list_tenant_members(p_tenant_id)`:** `SECURITY DEFINER`, `set search_path = ''`, granted to `authenticated, service_role`.
- **RLS on `tenants` & `tenant_members`:** Enabled; `tenants` has `SELECT` (member), `UPDATE` (owner/admin + `guard_tenant_update` trigger preventing `plan` mutation by non-backend), `DELETE` (owner), no `INSERT` policy.

---

## 4. Marketing Placeholders Awaiting Owner Decision

1. **Plans & Pricing (`src/config/plans.ts`):** All 4 tiers carry `isPlaceholder: true` (`starter`: 299 EGP/mo, `professional`: 699 EGP/mo, `business`: 1299 EGP/mo, `enterprise`: custom, 20% yearly discount, user/location/invoice/AI limits).
2. **Contact Details (`src/config/brand.ts`):** `contact.email = 'sales@vinventory.example'`, `contact.whatsapp = null` (`isPlaceholder: true`).
3. **Legal Text (`src/pages/website/TermsPage.tsx`, `src/pages/website/PrivacyPage.tsx`):** Structured bilingual placeholders flagged as requiring formal legal review before launch.
4. **SEO Origin (`public/robots.txt`, `public/sitemap.xml`):** Uses `https://vinventory.example` placeholder domain.
5. **Visual Assets (`src/assets/manifest.ts`):** All 5 `AssetSlot` entries (`home-hero`, `home-product-showcase`, `home-features`, `home-cta`, `auth-illustration`) have `src: null` awaiting Phase 3/design assets.

---

## 5. Manual Supabase Checklist Status

Created [docs/auth/supabase-setup-checklist.md](file:///Users/u/Documents/sic-hackathon/docs/auth/supabase-setup-checklist.md) and templates in `docs/auth/email-templates/`. All Dashboard items (URL configuration, email templates, Google OAuth provider, min password length 8 + leaked password check, custom SMTP, live Security Advisor) await human execution in Supabase Dashboard.

---

## 6. Verification Summary (Automated / Mocked vs Manual)

- **Verified by automated tests & build:**
  - `npm run lint` (`tsc --noEmit`): passed (0 errors).
  - `npm run check:tokens`: passed (0 forbidden brand refs, 0 hardcoded fonts, 0 shared-layer hex colors).
  - `npm run build` (`vite build`): passed; verified separate lazy chunks for `HomePage` (7.50 kB), auth pages (`LoginPage`, `SignupPage`, etc.), and `AuthenticatedShell` (225.54 kB); `grep` confirmed zero `SUPABASE_SECRET_KEY` / `sb_secret_` in `dist/`.
  - `npm test`: `test-isolated.mjs` (251 tests), `test:supabase` (`supabase-api.test.ts` + `auth-phase2.test.ts`, 14 tests with mocked Supabase HTTP API), and `test:agent` (58 tests).
- **Not verified in live environment (requires `.env.local` + real Supabase project + browser):**
  - Live Supabase Auth email delivery, live Google OAuth consent screen round-trip, and live Lighthouse mobile LCP/CLS audit.

---

## 7. Known Leftovers & Target Phase

- `server/main.ts`, `express`, `cookie-parser`: Retained solely for legacy `tests/unit`, `tests/integration`, `tests/production_e2e` suites (target removal: once those regression suites are ported to `server/supabase/api.ts`).
- `PHASE_3_DEBT_ALLOWLIST` in `scripts/check-tokens.mjs`: 15 Phase 3 dashboard/ERP pages & print templates (target: Phase 3).
- `public/assets/aistudio/` legacy images: Retained until Phase 3/asset replacement.
