# Supabase Auth Setup Checklist (Manual Prerequisites)

These settings live in the **Supabase Dashboard** and **Vercel / `.env.local`** and cannot be modified via code or MCP. Complete them in order before testing live authentication in production.

---

## 1. Authentication → URL Configuration

- **Site URL**: `https://hesabi-system.vercel.app` (or your production domain)
- **Redirect URLs (allowlist)**:
  - `http://localhost:3000/api/auth/callback`
  - `http://localhost:3000/**`
  - `https://hesabi-system.vercel.app/api/auth/callback`
  - `https://hesabi-system.vercel.app/auth/confirm`
  - `https://hesabi-system.vercel.app/**`
  - `https://*.vercel.app/**` (or your specific Vercel preview wildcard `https://<project>-*-<team>.vercel.app/**`)

> **Code behavior:** `GET /api/auth/google` always sends a clean `redirectTo` of `<request-origin>/api/auth/callback` (storing `next` in an HttpOnly cookie) so the PKCE cookie and callback share the exact same origin and match strict allowlists. As a fallback, if Supabase redirects to `/?code=...`, the SPA immediately forwards it to `/api/auth/callback`.

---

## 2. Authentication → Email Templates

Replace the default Supabase email bodies with the bilingual HTML templates generated in this repository:

### A) Confirm signup (Primary for `/signup` → Verification Link → `/dashboard`)
- **Subject (AR / Bilingual):** `تأكيد بريدك الإلكتروني — Hesabi | Confirm your email`
- **Subject (EN-only alternative):** `Confirm your Hesabi account`
- **Template file:** `docs/auth/email-templates/confirm-signup.html`
- **Required link inside template:**
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup`
  *(Note: Even Supabase's default `{{ .ConfirmationURL }}` link is supported and redirects straight to `/dashboard` once verified.)*

### B) Magic Link / Email OTP (Optional fallback)
- **Subject (AR / Bilingual):** `{{ .Token }} رمز التحقق — Hesabi | Verification code`
- **Template file:** `docs/auth/email-templates/otp-verification.html`
- **Required variable inside template:** `{{ .Token }}` (Supabase sends the 6-digit OTP when `{{ .Token }}` is present in the **Magic Link** template instead of `{{ .ConfirmationURL }}`).

### C) Reset password
- **Subject (AR / Bilingual):** `إعادة تعيين كلمة المرور — V-Inventory | Reset your password`
- **Subject (EN-only alternative):** `Reset your V-Inventory password`
- **Template file:** `docs/auth/email-templates/reset-password.html`
- **Required link inside template:**
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

> Using `{{ .TokenHash }}` with `/auth/confirm` + `POST /api/auth/verify` prevents corporate email link scanners from consuming one-time OTP tokens on `GET` prefetch.

---

## 3. Authentication → Providers → Google (Optional / Feature-Flagged)

1. In Google Cloud Console, create an OAuth 2.0 Web Client and add the exact **Authorized redirect URI**:
   - `https://ujrcnmjbydqgytnzdncv.supabase.co/auth/v1/callback`
   - *(General format for another project: `https://<project-ref>.supabase.co/auth/v1/callback`)*
2. In **Supabase Dashboard → Authentication → Providers → Google**, toggle **Enabled** ON and paste the Google Client ID and Client Secret.
3. In `.env.local` and Vercel Environment Variables, set:
   ```env
   AUTH_GOOGLE_ENABLED=true
   ```
   When `AUTH_GOOGLE_ENABLED` is unset or not `'true'`, the UI hides the Google button and `/api/auth/google` redirects safely to `/login?error=oauth_disabled`.

4. First-time Google accounts land on `/onboarding` and must create a **primary password** (plus store name/currency). After that they can sign in with either Continue with Google or email + password.

---

## 4. Authentication → Password Requirements

1. Set **Minimum password length** to **`8`**.
2. Enable **Prevent use of leaked passwords** (HaveIBeenPwned integration) if supported by the project's Supabase plan.

---

## 5. Custom SMTP (Production)

- In **Project Settings → Authentication → SMTP Settings**, configure your production SMTP provider (Resend / Postmark / SES / SendGrid).
- The built-in Supabase mail sender is strictly rate-limited and intended only for initial testing.

---

## 6. Email Confirmation Mode

- **Enabled (Recommended for Production):** New signups receive a confirmation email and land on `/verify-email`, then verify via `/auth/confirm` (`POST /api/auth/verify`). Store creation happens automatically via `store_name` user metadata on first verified session.
- **Disabled (Quick Local Testing):** `POST /api/auth/signup` immediately receives a session, sets HttpOnly cookies, creates the tenant via `create_tenant`, and signs the user in directly.
- Both modes are fully supported by `server/supabase/auth.ts`.

---

## 7. Environment Variables (`.env.local` & Vercel)

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | Publishable key (`sb_publishable_...`) used for auth & user-JWT RLS calls |
| `SUPABASE_SECRET_KEY` | Agent / AI execution | Server-only service key (never exposed to browser) |
| `APP_URL` | Recommended in Prod | Public origin (e.g. `https://app.vinventory.com`) used to build email & OAuth redirect URLs; falls back to request origin in dev |
| `AUTH_GOOGLE_ENABLED` | Optional | Set to `true` to enable Google PKCE OAuth (`GET /api/auth/google`) and show the Google button |

`SUPABASE_JWKS_URL` is **not** read by this codebase. Session verification goes
through Supabase's `/auth/v1/user` endpoint (`server/supabase/auth.ts`) and the
`supabase-js` client, so adding the JWKS URL to `.env.local` changes nothing.

### 7.1 Key handling — `sb_secret_...` is a service-role credential

The secret key bypasses Row Level Security for the entire project. Treat it like
the database password.

- Put it in Vercel → Project → Settings → Environment Variables and in
  `.env.local`. Never in chat, a ticket, a screenshot, a commit, or a test
  fixture — `.env*` is gitignored, `.env.example` holds empty values on purpose.
- The test suite only ever uses the literal placeholder `sb_secret_test`.
- **If a secret key is ever pasted anywhere that persists** (chat is included),
  consider it compromised: rotate it in Supabase → Settings → API Keys, then
  update Vercel and `.env.local`. Rotation is cheap; a leaked service key is not.
- The publishable key (`sb_publishable_...`) is designed for client exposure and
  needs no rotation.

---

## 8. Live DB Verification & Security Advisor (Manual Check)

Because Supabase MCP was not available in the build environment, run the **Security Advisor** in **Supabase Dashboard → Advisors → Security Advisor** and inspect:
- Leaked Password Protection enabled
- Auth MFA / OTP expiry settings
- RLS enabled on all `public.*` tables (`tenants`, `tenant_members`, `tenant_invitations`, `app_records`, `app_state`, `pending_actions`, etc.)
- Read-only inspection SQL (if running in SQL Editor):
  ```sql
  select pg_get_functiondef('public.create_tenant(text, text)'::regprocedure);
  select pg_get_functiondef('public.accept_invitation(uuid)'::regprocedure);
  select pg_get_functiondef('public.list_tenant_members(uuid)'::regprocedure);
  select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.tenants'::regclass;
  select policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename in ('tenants', 'tenant_members');
  ```
