import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../server/supabase/api';
import {
  mapSupabaseAuthError,
  resolveTenant,
  userClient,
  validatePasswordPolicy,
  type Ctx,
} from '../server/supabase/auth';
import { isSafeRedirect, safeRedirect } from '../src/utils/safeRedirect';
import { resolveRouteRedirect } from '../src/utils/routeGuard';
import { messages } from '../src/i18n/dictionary';

const SUPABASE_URL = 'https://auth-test.supabase.test';
const baseEnv = {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  APP_URL: 'http://localhost:3000',
};

const uid = () => crypto.randomUUID();
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('safeRedirect accepts safe relative paths and rejects open redirects', () => {
  assert.equal(isSafeRedirect('/dashboard'), true);
  assert.equal(isSafeRedirect('/products/123?tab=batches#top'), true);
  assert.equal(safeRedirect('/inventory?status=low'), '/inventory?status=low');

  const malicious = [
    '',
    '   ',
    '//evil.com',
    '///evil.com',
    'https://evil.com/dashboard',
    'http://evil.com',
    'javascript:alert(1)',
    '/\\evil.com',
    '/%2f%2fevil.com',
    '/%5cevil.com',
    '/%252f%252fevil.com',
    '/dashboard\nSet-Cookie: a=b',
    'dashboard',
  ];
  for (const candidate of malicious) {
    assert.equal(isSafeRedirect(candidate), false, `expected reject: ${candidate}`);
    assert.equal(safeRedirect(candidate, '/dashboard'), '/dashboard');
  }
});

test('validatePasswordPolicy enforces 8 to 72 characters', () => {
  assert.equal(validatePasswordPolicy('1234567'), false);
  assert.equal(validatePasswordPolicy('12345678'), true);
  assert.equal(validatePasswordPolicy('a'.repeat(72)), true);
  assert.equal(validatePasswordPolicy('a'.repeat(73)), false);
  assert.equal(validatePasswordPolicy(''), false);
  assert.equal(validatePasswordPolicy(null), false);
});

test('mapSupabaseAuthError maps Supabase codes to Phase 2 error contract', () => {
  assert.equal(mapSupabaseAuthError({ code: 'invalid_credentials', status: 400 }, 'login').code, 'invalid_credentials');
  assert.equal(mapSupabaseAuthError({ code: 'email_not_confirmed', status: 400 }, 'login').code, 'email_not_confirmed');
  assert.equal(mapSupabaseAuthError({ code: 'over_request_rate_limit', status: 429 }, 'login').code, 'rate_limited');
  assert.equal(mapSupabaseAuthError({ code: 'over_email_send_rate_limit', status: 429 }, 'signup').code, 'rate_limited');
  assert.equal(mapSupabaseAuthError({ code: 'weak_password', status: 422 }, 'signup').code, 'weak_password');
  assert.equal(mapSupabaseAuthError({ code: 'same_password', status: 422 }, 'reset-password').code, 'same_password');
  assert.equal(mapSupabaseAuthError({ code: 'otp_expired', status: 400 }, 'verify').code, 'link_expired');
  assert.equal(mapSupabaseAuthError({ code: 'validation_failed', status: 400 }, 'signup').code, 'invalid_input');
  assert.equal(mapSupabaseAuthError({ code: 'email_address_invalid', status: 422 }, 'signup').code, 'invalid_input');
  assert.equal(mapSupabaseAuthError({ code: 'bad_jwt', status: 401 }, 'login').code, 'unauthenticated');
  assert.equal(mapSupabaseAuthError({ code: 'unexpected_failure', status: 500 }, 'signup').code, 'server_error');
});

test('resolveRouteRedirect enforces anonymous, needs-onboarding, and authenticated guards', () => {
  assert.equal(resolveRouteRedirect('anonymous', '/pricing'), '/#pricing');
  assert.equal(resolveRouteRedirect('anonymous', '/'), null);
  assert.equal(resolveRouteRedirect('anonymous', '/login'), null);
  assert.equal(resolveRouteRedirect('anonymous', '/signup'), null);
  assert.equal(resolveRouteRedirect('anonymous', '/terms'), null);
  assert.equal(resolveRouteRedirect('anonymous', '/dashboard', '/dashboard?tab=1'), '/login?next=%2Fdashboard%3Ftab%3D1');
  assert.equal(resolveRouteRedirect('anonymous', '/onboarding'), '/login?next=%2Fonboarding');

  assert.equal(resolveRouteRedirect('needs-onboarding', '/onboarding'), null);
  assert.equal(resolveRouteRedirect('needs-onboarding', '/dashboard'), '/onboarding');
  assert.equal(resolveRouteRedirect('needs-onboarding', '/'), '/onboarding');
  assert.equal(resolveRouteRedirect('needs-onboarding', '/login'), '/onboarding');

  assert.equal(resolveRouteRedirect('authenticated', '/'), '/dashboard');
  assert.equal(resolveRouteRedirect('authenticated', '/login'), '/dashboard');
  assert.equal(resolveRouteRedirect('authenticated', '/signup'), '/dashboard');
  assert.equal(resolveRouteRedirect('authenticated', '/forgot-password'), '/dashboard');
  assert.equal(resolveRouteRedirect('authenticated', '/onboarding'), '/dashboard');
  assert.equal(resolveRouteRedirect('authenticated', '/dashboard'), null);
  assert.equal(resolveRouteRedirect('authenticated', '/reset-password'), null);
});

test('i18n dictionary has identical keys in ar and en', () => {
  const arKeys = Object.keys(messages.ar).sort();
  const enKeys = Object.keys(messages.en).sort();
  assert.deepEqual(arKeys, enKeys);
});

test('Auth API handlers: signup modes, anti-enumeration, verify, reset, onboarding, refresh coalescing, OAuth flag', async () => {
  const originalFetch = globalThis.fetch;

  let confirmEmailEnabled = false;
  let refreshCalls = 0;
  let signOutOthersCalled = false;

  const users = new Map<string, { id: string; email: string; password: string; meta: Record<string, any> }>();
  const accessTokens = new Map<string, string>();
  const refreshTokens = new Map<string, string>();
  const tenants: Array<{ id: string; name: string; currency: string; expiry_alert_days: number }> = [];
  const members: Array<{ tenant_id: string; user_id: string; role: string; created_at: string }> = [];

  const issueSession = (u: { id: string; email: string; meta: Record<string, any> }) => {
    const access_token = `at-${uid()}`;
    const refresh_token = `rt-${uid()}`;
    accessTokens.set(access_token, u.id);
    refreshTokens.set(refresh_token, u.id);
    return {
      access_token,
      refresh_token,
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: u.id,
        email: u.email,
        user_metadata: u.meta,
        created_at: new Date().toISOString(),
        aud: 'authenticated',
        app_metadata: {},
      },
    };
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.method === 'GET' ? null : await req.text().then(t => (t ? JSON.parse(t) : null));
    const bearer = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    const authedUserId = accessTokens.get(bearer);
    const authedUser = authedUserId ? users.get(authedUserId) : undefined;

    if (url.pathname === '/auth/v1/signup') {
      const existing = [...users.values()].find(x => x.email === body.email);
      if (existing) {
        return jsonRes({ code: 'user_already_exists', msg: 'User already registered' }, 422);
      }
      const u = { id: uid(), email: body.email, password: body.password, meta: body.data || {} };
      users.set(u.id, u);
      if (confirmEmailEnabled) {
        return jsonRes({ user: { id: u.id, email: u.email, user_metadata: u.meta }, session: null });
      }
      return jsonRes(issueSession(u));
    }

    if (url.pathname === '/auth/v1/token') {
      const grantType = url.searchParams.get('grant_type');
      if (grantType === 'refresh_token') {
        refreshCalls += 1;
        const userId = refreshTokens.get(body.refresh_token);
        if (!userId) return jsonRes({ code: 'invalid_grant', msg: 'Already used' }, 400);
        // Single-use refresh token rotation
        refreshTokens.delete(body.refresh_token);
        const u = users.get(userId)!;
        return jsonRes(issueSession(u));
      }
      const u = [...users.values()].find(x => x.email === body.email && x.password === body.password);
      return u ? jsonRes(issueSession(u)) : jsonRes({ code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    }

    if (url.pathname === '/auth/v1/recover' || url.pathname === '/auth/v1/resend') {
      return jsonRes({});
    }

    if (url.pathname === '/auth/v1/verify') {
      if (body.token_hash === 'expired') {
        return jsonRes({ code: 'otp_expired', msg: 'Token has expired' }, 400);
      }
      const email = body.token_hash === 'oauth_tok' ? 'oauth@store.test' : 'confirmed@store.test';
      let u = [...users.values()].find(x => x.email === email);
      if (!u) {
        u = {
          id: uid(),
          email,
          password: 'Password123',
          meta: body.token_hash === 'oauth_tok' ? {} : { store_name: 'متجر المؤكد' },
        };
        users.set(u.id, u);
      }
      return jsonRes(issueSession(u));
    }

    if (url.pathname === '/auth/v1/user') {
      if (!authedUser) return jsonRes({ code: 'bad_jwt', msg: 'invalid JWT' }, 401);
      if (req.method === 'PUT') {
        authedUser.password = body.password;
        return jsonRes({ id: authedUser.id, email: authedUser.email, user_metadata: authedUser.meta });
      }
      return jsonRes({ id: authedUser.id, email: authedUser.email, user_metadata: authedUser.meta, created_at: '' });
    }

    if (url.pathname === '/auth/v1/logout') {
      if (url.searchParams.get('scope') === 'others') signOutOthersCalled = true;
      return new Response(null, { status: 204 });
    }

    if (!authedUser) return jsonRes({ message: 'JWT required' }, 401);

    const restPath = url.pathname.replace('/rest/v1/', '');
    if (restPath === 'tenant_members') {
      const rows = members
        .filter(m => m.user_id === authedUser.id)
        .map(m => ({ role: m.role, created_at: m.created_at, tenants: tenants.find(t => t.id === m.tenant_id) }));
      return jsonRes(rows);
    }

    if (restPath === 'rpc/create_tenant') {
      const t = { id: uid(), name: body.p_name, currency: body.p_currency || 'EGP', expiry_alert_days: 60 };
      tenants.push(t);
      members.push({ tenant_id: t.id, user_id: authedUser.id, role: 'owner', created_at: new Date().toISOString() });
      return jsonRes(t.id);
    }

    throw new Error(`Unhandled fetch ${req.method} ${url.pathname}`);
  }) as typeof fetch;

  class BrowserClient {
    cookies = new Map<string, string>();
    async call(path: string, method = 'GET', body?: unknown, extraHeaders: Record<string, string> = {}, envOverride?: Record<string, string>) {
      const headers = new Headers({ host: 'localhost:3000', ...extraHeaders });
      if (this.cookies.size) {
        headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
      }
      if (body !== undefined) headers.set('content-type', 'application/json');
      const res = await handleApi(
        new Request(`http://localhost:3000${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        { ...baseEnv, ...envOverride },
      );
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const idx = pair.indexOf('=');
        const name = pair.slice(0, idx);
        const value = pair.slice(idx + 1);
        if (/Max-Age=0/.test(c)) this.cookies.delete(name);
        else this.cookies.set(name, value);
      }
      return {
        status: res.status,
        headers: res.headers,
        cookies: res.headers.getSetCookie(),
        body: await res.json().catch(() => null) as any,
      };
    }
  }

  try {
    // 1. CSRF rejection on Origin mismatch
    const csrfBrowser = new BrowserClient();
    const csrfRes = await csrfBrowser.call('/api/auth/login', 'POST', { email: 'a@b.com', password: 'secret' }, { origin: 'https://evil.example' });
    assert.equal(csrfRes.status, 403);
    assert.equal(csrfRes.body.error.code, 'csrf_failed');

    // 2. Signup validation & confirmation-off mode
    const b1 = new BrowserClient();
    const noTerms = await b1.call('/api/auth/signup', 'POST', { email: 'u1@store.test', password: 'Password123', storeName: 'S1', acceptTerms: false, locale: 'ar' });
    assert.equal(noTerms.status, 400);
    assert.equal(noTerms.body.error.code, 'invalid_input');

    const weakPass = await b1.call('/api/auth/signup', 'POST', { email: 'u1@store.test', password: 'short', storeName: 'S1', acceptTerms: true, locale: 'ar' });
    assert.equal(weakPass.status, 400);
    assert.equal(weakPass.body.error.code, 'weak_password');

    const immediateSignup = await b1.call('/api/auth/signup', 'POST', { email: 'u1@store.test', password: 'Password123', storeName: 'متجر 1', acceptTerms: true, locale: 'ar' });
    assert.equal(immediateSignup.status, 200);
    assert.equal(immediateSignup.body.authenticated, true);
    assert.ok(immediateSignup.cookies.some(c => c.includes('sb_access_token=') && c.includes('HttpOnly') && c.includes('SameSite=Lax')));

    // 3. Signup confirmation-on mode & anti-enumeration for existing email
    confirmEmailEnabled = true;
    const b2 = new BrowserClient();
    const newUnconfirmed = await b2.call('/api/auth/signup', 'POST', { email: 'new@store.test', password: 'Password123', storeName: 'متجر 2', acceptTerms: true, locale: 'en' });
    const existingEmail = await b2.call('/api/auth/signup', 'POST', { email: 'u1@store.test', password: 'Password123', storeName: 'متجر 1', acceptTerms: true, locale: 'en' });
    assert.deepEqual(newUnconfirmed.body, { success: true, needsConfirmation: true });
    assert.deepEqual(existingEmail.body, { success: true, needsConfirmation: true });

    // 4. Forgot password & resend confirmation: identical responses for known and unknown emails
    const forgotKnown = await b2.call('/api/auth/forgot-password', 'POST', { email: 'u1@store.test' });
    const forgotUnknown = await b2.call('/api/auth/forgot-password', 'POST', { email: 'nobody@store.test' });
    assert.equal(forgotKnown.status, 200);
    assert.equal(forgotUnknown.status, 200);
    assert.deepEqual(forgotKnown.body, forgotUnknown.body);

    const resendKnown = await b2.call('/api/auth/resend-confirmation', 'POST', { email: 'new@store.test' });
    const resendUnknown = await b2.call('/api/auth/resend-confirmation', 'POST', { email: 'nobody@store.test' });
    assert.equal(resendKnown.status, 200);
    assert.equal(resendUnknown.status, 200);
    assert.deepEqual(resendKnown.body, resendUnknown.body);

    // 5. Legacy user with <8 char password can still log in
    const legacyId = uid();
    users.set(legacyId, { id: legacyId, email: 'legacy@store.test', password: '123456', meta: { store_name: 'متجر قديم' } });
    const legacyBrowser = new BrowserClient();
    const legacyLogin = await legacyBrowser.call('/api/auth/login', 'POST', { email: 'legacy@store.test', password: '123456' });
    assert.equal(legacyLogin.status, 200);
    assert.equal(legacyLogin.body.authenticated, true);

    // 6. Verify OTP: recovery -> /reset-password, expired -> 400 link_expired, user without store_name -> /onboarding
    const verifyExpired = await b2.call('/api/auth/verify', 'POST', { tokenHash: 'expired', type: 'signup' });
    assert.equal(verifyExpired.status, 400);
    assert.equal(verifyExpired.body.error.code, 'link_expired');

    const verifyRecovery = await b2.call('/api/auth/verify', 'POST', { tokenHash: 'valid_rec', type: 'recovery' });
    assert.equal(verifyRecovery.status, 200);
    assert.equal(verifyRecovery.body.next, '/reset-password');

    // Reset password requires session & revokes others
    const anonReset = await new BrowserClient().call('/api/auth/reset-password', 'POST', { password: 'NewPassword123' });
    assert.equal(anonReset.status, 401);
    const authedReset = await b2.call('/api/auth/reset-password', 'POST', { password: 'NewPassword123' });
    assert.equal(authedReset.status, 200);
    assert.equal(signOutOthersCalled, true);

    // 7. Onboarding: user without membership and without store_name metadata gets needsOnboarding: true
    const oauthBrowser = new BrowserClient();
    const verifyOauth = await oauthBrowser.call('/api/auth/verify', 'POST', { tokenHash: 'oauth_tok', type: 'email' });
    assert.equal(verifyOauth.status, 200);
    assert.equal(verifyOauth.body.next, '/onboarding');

    const meBefore = await oauthBrowser.call('/api/auth/me');
    assert.equal(meBefore.body.authenticated, true);
    assert.equal(meBefore.body.needsOnboarding, true);

    const onboardMissingPassword = await oauthBrowser.call('/api/auth/onboarding', 'POST', {
      storeName: 'متجر OAuth',
      currency: 'EGP',
    });
    assert.equal(onboardMissingPassword.status, 400);
    assert.equal(onboardMissingPassword.body.error.code, 'weak_password');

    const onboardWeakPassword = await oauthBrowser.call('/api/auth/onboarding', 'POST', {
      storeName: 'متجر OAuth',
      currency: 'EGP',
      password: 'short',
    });
    assert.equal(onboardWeakPassword.status, 400);
    assert.equal(onboardWeakPassword.body.error.code, 'weak_password');

    const onboarded = await oauthBrowser.call('/api/auth/onboarding', 'POST', {
      storeName: 'متجر OAuth',
      currency: 'EGP',
      password: 'PrimaryPass123',
    });
    assert.equal(onboarded.status, 200);
    assert.equal(onboarded.body.needsOnboarding, false);
    assert.equal(onboarded.body.user.tenantName, 'متجر OAuth');
    const oauthUser = [...users.values()].find(u => u.email === 'oauth@store.test');
    assert.ok(oauthUser);
    assert.equal(oauthUser.password, 'PrimaryPass123');

    // Onboarding rejected when membership already exists
    const onboardAgain = await oauthBrowser.call('/api/auth/onboarding', 'POST', {
      storeName: 'متجر ثاني',
      password: 'PrimaryPass123',
    });
    assert.equal(onboardAgain.status, 409);
    assert.equal(onboardAgain.body.error.code, 'forbidden');

    // 8. Concurrent refresh-token coalescing
    const expiredBrowser = new BrowserClient();
    const refreshOnlyUser = users.get(legacyId)!;
    const freshSess = issueSession(refreshOnlyUser);
    expiredBrowser.cookies.set('sb_access_token', 'expired-jwt');
    expiredBrowser.cookies.set('sb_refresh_token', freshSess.refresh_token);
    refreshCalls = 0;
    const [r1, r2] = await Promise.all([
      expiredBrowser.call('/api/auth/me'),
      expiredBrowser.call('/api/auth/me'),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(refreshCalls, 1, 'parallel requests must share one refreshSession call');

    // 9. Google OAuth feature flag
    const cfgOff = await new BrowserClient().call('/api/auth/config');
    assert.equal(cfgOff.body.googleEnabled, false);
    const googleOff = await new BrowserClient().call('/api/auth/google');
    assert.equal(googleOff.status, 302);
    assert.equal(googleOff.headers.get('location'), '/login?error=oauth_disabled');

    const cfgOn = await new BrowserClient().call('/api/auth/config', 'GET', undefined, {}, { AUTH_GOOGLE_ENABLED: 'true' });
    assert.equal(cfgOn.body.googleEnabled, true);
    const googleOn = await new BrowserClient().call('/api/auth/google?next=/inventory', 'GET', undefined, {}, { AUTH_GOOGLE_ENABLED: 'true' });
    assert.equal(googleOn.status, 302);
    assert.ok(googleOn.cookies.some(c => c.includes('sb_pkce=') && c.includes('HttpOnly')));

    // 10. resolveTenant unit check (3 branches)
    const dummyCtx: Ctx = {
      request: new Request('http://localhost:3000/api/auth/me'),
      url: new URL('http://localhost:3000/api/auth/me'),
      path: '/api/auth/me',
      method: 'GET',
      env: baseEnv,
      secure: false,
      setCookies: [],
    };
    const noMetaUser = { id: uid(), email: 'nometa@test', user_metadata: {}, created_at: '' } as any;
    users.set(noMetaUser.id, { id: noMetaUser.id, email: 'nometa@test', password: 'x', meta: {} });
    const noMetaSess = issueSession({ id: noMetaUser.id, email: 'nometa@test', meta: {} });
    const resNoMeta = await resolveTenant(dummyCtx, userClient(baseEnv, noMetaSess.access_token), noMetaUser);
    assert.equal(resNoMeta.needsOnboarding, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
