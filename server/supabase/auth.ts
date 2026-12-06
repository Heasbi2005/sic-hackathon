/**
 * Authentication, session cookies, CSRF-safe error contract, PKCE OAuth,
 * and tenant resolution for the Supabase backend.
 */
import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient, type Session, type User } from '@supabase/supabase-js';
import type { TenantInfo } from './store';
import { safeRedirect } from '../../src/utils/safeRedirect';

export interface ApiEnv {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  APP_URL?: string;
  AUTH_GOOGLE_ENABLED?: string;
  PLAN_ENFORCEMENT_ENABLED?: string;
  [key: string]: string | undefined;
}

export type Role = 'owner' | 'admin' | 'staff' | 'viewer';

export type AuthErrorCode =
  | 'invalid_input'
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'account_exists'
  | 'email_delivery_failed'
  | 'weak_password'
  | 'same_password'
  | 'link_expired'
  | 'rate_limited'
  | 'csrf_failed'
  | 'unauthenticated'
  | 'forbidden'
  | 'server_error';

export interface AuthErrorPayload {
  code: AuthErrorCode;
  retryAfterSeconds?: number;
}

export interface Ctx {
  request: Request;
  url: URL;
  path: string;
  method: string;
  env: ApiEnv;
  secure: boolean;
  setCookies: string[];
}

export interface AuthedCtx extends Ctx {
  user: User;
  db: SupabaseClient;
  tenant: TenantInfo;
  role: Role;
  appUser: Record<string, unknown>;
}

const ACCESS_COOKIE = 'sb_access_token';
const REFRESH_COOKIE = 'sb_refresh_token';
const TENANT_COOKIE = 'sb_tenant';
const PKCE_COOKIE = 'sb_pkce';
const OAUTH_NEXT_COOKIE = 'sb_oauth_next';
const REFRESH_MAX_AGE = 60 * 60 * 24 * 30;
const PKCE_MAX_AGE = 60 * 10;
const PKCE_STORAGE_KEY = 'sb-pkce';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const OTP_TOKEN_RE = /^[A-Za-z0-9]{6,12}$/;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const baseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: baseHeaders });

export function authErrorResponse(code: AuthErrorCode, status: number, retryAfterSeconds?: number): Response {
  const error: AuthErrorPayload = retryAfterSeconds !== undefined ? { code, retryAfterSeconds } : { code };
  return json({ success: false, error }, status);
}

export function parseCookies(request: Request): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) {
      try {
        result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        result[part.slice(0, index).trim()] = part.slice(index + 1).trim();
      }
    }
  }
  return result;
}

export const cookie = (name: string, value: string, maxAge: number, secure: boolean) =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

export function setSessionCookies(ctx: Ctx, session: Session) {
  ctx.setCookies.push(cookie(ACCESS_COOKIE, session.access_token, Math.max(60, session.expires_in || 3600), ctx.secure));
  ctx.setCookies.push(cookie(REFRESH_COOKIE, session.refresh_token, REFRESH_MAX_AGE, ctx.secure));
}

export function clearSessionCookies(ctx: Ctx) {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, TENANT_COOKIE]) {
    ctx.setCookies.push(cookie(name, '', 0, ctx.secure));
  }
}

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
export const publicClient = (env: ApiEnv) => createClient(env.SUPABASE_URL!, env.SUPABASE_PUBLISHABLE_KEY!, clientOptions);
export const userClient = (env: ApiEnv, accessToken: string) =>
  createClient(env.SUPABASE_URL!, env.SUPABASE_PUBLISHABLE_KEY!, {
    ...clientOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
export const backendClient = (env: ApiEnv) =>
  env.SUPABASE_SECRET_KEY ? createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY, clientOptions) : null;

export const toAppRole = (role: Role) => (role === 'owner' || role === 'admin' ? 'admin' : role === 'staff' ? 'staff' : 'viewer');
export const canWrite = (role: Role) => role !== 'viewer';
export const canManage = (role: Role) => role === 'owner' || role === 'admin';

export async function readBody(request: Request): Promise<any | Response> {
  if (Number(request.headers.get('Content-Length') || 0) > 8 * 1024 * 1024) {
    return authErrorResponse('invalid_input', 413);
  }
  try {
    const text = await request.text();
    if (text.length > 8 * 1024 * 1024) return authErrorResponse('invalid_input', 413);
    const parsed = text ? JSON.parse(text) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : authErrorResponse('invalid_input', 400);
  } catch {
    return authErrorResponse('invalid_input', 400);
  }
}

export function validatePasswordPolicy(password: unknown): password is string {
  return typeof password === 'string' && password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}

export function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && EMAIL_RE.test(email) && email.length <= 254;
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === '0.0.0.0';
  } catch {
    return false;
  }
}

export function appOrigin(ctx: Ctx): string {
  const configured = (ctx.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const configuredOrigin = new URL(configured).origin;
      // Never let a leftover localhost APP_URL override a real deployed request origin.
      if (isLoopbackOrigin(configuredOrigin) && !isLoopbackOrigin(ctx.url.origin)) {
        return ctx.url.origin;
      }
      return configuredOrigin;
    } catch {
      // Fallback to request origin if APP_URL is malformed
    }
  }
  return ctx.url.origin;
}

export function isGoogleEnabled(env: ApiEnv): boolean {
  return env.AUTH_GOOGLE_ENABLED === 'true';
}

export type AuthOperation = 'login' | 'signup' | 'verify' | 'reset-password' | 'resend' | 'forgot-password' | 'set-password';

async function updateUserAccount(
  ctx: Ctx,
  accessToken: string,
  payload: { password?: string; data?: Record<string, unknown> },
  operation: AuthOperation = 'set-password',
): Promise<Response | null> {
  const res = await fetch(`${ctx.env.SUPABASE_URL!.replace(/\/+$/, '')}/auth/v1/user`, {
    method: 'PUT',
    headers: {
      apikey: ctx.env.SUPABASE_PUBLISHABLE_KEY!,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    return authFailureResponse(
      { code: errBody?.error_code || errBody?.code, message: errBody?.msg || errBody?.message, status: res.status },
      operation,
    );
  }
  return null;
}

export function mapSupabaseAuthError(
  error: { message?: string; code?: string; status?: number } | null | undefined,
  operation: AuthOperation = 'login',
): { code: AuthErrorCode; status: number; retryAfterSeconds?: number } {
  const rawCode = String(error?.code || '').toLowerCase();
  const rawStatus = Number(error?.status || 0);
  const providerStatus = Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : 0;
  const message = providerStatus >= 500 ? '' : String(error?.message || '');

  if (
    providerStatus === 429 ||
    rawCode === 'over_request_rate_limit' ||
    rawCode === 'over_email_send_rate_limit' ||
    /rate limit/i.test(message)
  ) {
    return { code: 'rate_limited', status: 429, retryAfterSeconds: 60 };
  }

  switch (rawCode) {
    case 'invalid_credentials':
    case 'invalid_grant':
      return { code: 'invalid_credentials', status: 401 };
    case 'email_not_confirmed':
      return { code: 'email_not_confirmed', status: 401 };
    case 'weak_password':
      return { code: 'weak_password', status: 400 };
    case 'same_password':
      return { code: 'same_password', status: 400 };
    case 'otp_expired':
    case 'flow_state_expired':
    case 'flow_state_not_found':
      return { code: 'link_expired', status: 400 };
    case 'reauthentication_needed':
      return { code: 'forbidden', status: 403 };
    case 'validation_failed':
    case 'email_address_invalid':
      return { code: 'invalid_input', status: 400 };
    case 'bad_jwt':
    case 'session_expired':
    case 'session_not_found':
      return { code: 'unauthenticated', status: 401 };
    case 'email_exists':
    case 'user_already_exists':
      return { code: 'account_exists', status: 409 };
    case 'email_address_not_authorized':
    case 'email_provider_disabled':
      if (operation === 'resend') {
        return { code: 'email_delivery_failed', status: providerStatus >= 500 ? 502 : 400 };
      }
      return { code: 'server_error', status: providerStatus >= 500 ? 500 : 400 };
    case 'signup_disabled':
    case 'unexpected_failure':
      return { code: 'server_error', status: providerStatus >= 500 ? 500 : 400 };
  }

  if (/already registered|already exists/i.test(message)) return { code: 'account_exists', status: 409 };
  if (/error sending.*email|smtp|email.*not authorized/i.test(message)) {
    return { code: 'email_delivery_failed', status: providerStatus >= 500 ? 502 : 400 };
  }
  if (/invalid login credentials/i.test(message)) return { code: 'invalid_credentials', status: 401 };
  if (/email not confirmed/i.test(message)) return { code: 'email_not_confirmed', status: 401 };
  if (/same password|different from the old/i.test(message)) return { code: 'same_password', status: 400 };
  if (/password/i.test(message)) return { code: 'weak_password', status: 400 };
  if (/expired|invalid.*token|otp/i.test(message)) return { code: 'link_expired', status: 400 };
  if (/invalid.*email/i.test(message)) return { code: 'invalid_input', status: 400 };

  if (providerStatus >= 500) return { code: 'server_error', status: 500 };
  if (operation === 'login') return { code: 'invalid_credentials', status: 401 };
  if (operation === 'verify') return { code: 'link_expired', status: 400 };
  return { code: 'server_error', status: 400 };
}

function logAuthFailure(operation: string, error: { code?: string; status?: number } | null | undefined) {
  const rawCode = error?.code || '';
  const code = /^[a-z0-9_]{1,64}$/i.test(rawCode) ? rawCode : 'unknown';
  const rawStatus = error?.status || 0;
  const providerStatus = Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : 0;
  // Never log provider messages, request bodies, emails, passwords, or tokens.
  console.warn('Supabase auth failed', { operation, code, status: providerStatus });
}

function authFailureResponse(
  error: { message?: string; code?: string; status?: number } | null | undefined,
  operation: AuthOperation,
  fallbackStatus?: number,
): Response {
  logAuthFailure(operation, error);
  const mapped = mapSupabaseAuthError(error, operation);
  const status = mapped.status === 429 ? 429 : fallbackStatus ?? mapped.status;
  return authErrorResponse(mapped.code, status, mapped.retryAfterSeconds);
}

// ---------------------------------------------------------------------------
// Single-flight refresh coalescing (prevents rotation race on parallel calls)
// ---------------------------------------------------------------------------

interface RefreshResult {
  user: User;
  session: Session;
}

const refreshInFlight = new Map<string, Promise<RefreshResult | null>>();
const recentRefreshes = new Map<string, { result: RefreshResult; expiresAt: number }>();

function refreshKey(refreshToken: string): string {
  return createHash('sha256').update(refreshToken).digest('hex');
}

async function singleFlightRefresh(ctx: Ctx, refreshToken: string): Promise<RefreshResult | null> {
  const key = refreshKey(refreshToken);
  const cached = recentRefreshes.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }
  recentRefreshes.delete(key);

  let pending = refreshInFlight.get(key);
  if (!pending) {
    pending = (async () => {
      const auth = publicClient(ctx.env);
      const { data, error } = await auth.auth.refreshSession({ refresh_token: refreshToken });
      if (!error && data.session && data.user) {
        const result: RefreshResult = { user: data.user, session: data.session };
        recentRefreshes.set(key, { result, expiresAt: Date.now() + 5000 });
        setTimeout(() => {
          const entry = recentRefreshes.get(key);
          if (entry && entry.expiresAt <= Date.now()) recentRefreshes.delete(key);
        }, 5500).unref?.();
        return result;
      }
      return null;
    })().finally(() => {
      refreshInFlight.delete(key);
    });
    refreshInFlight.set(key, pending);
  }
  return pending;
}

// ---------------------------------------------------------------------------
// Session + tenant resolution
// ---------------------------------------------------------------------------

export async function resolveUser(ctx: Ctx): Promise<{ user: User; accessToken: string } | null> {
  const jar = parseCookies(ctx.request);
  const auth = publicClient(ctx.env);
  if (jar[ACCESS_COOKIE]) {
    const { data, error } = await auth.auth.getUser(jar[ACCESS_COOKIE]);
    if (!error && data.user) return { user: data.user, accessToken: jar[ACCESS_COOKIE] };
  }
  if (jar[REFRESH_COOKIE]) {
    const refreshed = await singleFlightRefresh(ctx, jar[REFRESH_COOKIE]);
    if (refreshed) {
      setSessionCookies(ctx, refreshed.session);
      return { user: refreshed.user, accessToken: refreshed.session.access_token };
    }
    clearSessionCookies(ctx);
  }
  return null;
}

interface MembershipRow {
  role: Role;
  created_at: string;
  tenants: TenantInfo;
}

async function loadMemberships(db: SupabaseClient, userId: string): Promise<MembershipRow[]> {
  const { data, error } = await db
    .from('tenant_members')
    .select('role, created_at, tenants ( id, name, currency, expiry_alert_days )')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).filter((row: any) => row.tenants) as unknown as MembershipRow[];
}

function resolveAuthProvider(user: User): 'google' | 'email' {
  const provider = String(user.app_metadata?.provider || '').toLowerCase();
  if (provider === 'google') return 'google';
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  if (providers.some(p => String(p).toLowerCase() === 'google')) return 'google';
  const identities = Array.isArray((user as any).identities) ? (user as any).identities : [];
  if (identities.some((id: any) => String(id?.provider || '').toLowerCase() === 'google')) return 'google';
  return 'email';
}

export function toOnboardingUser(user: User) {
  const email = user.email || '';
  return {
    id: user.id,
    email,
    username: email,
    fullName: String(user.user_metadata?.full_name || user.user_metadata?.name || email.split('@')[0] || email),
    picture: '',
    role: 'admin' as const,
    status: 'active' as const,
    authProvider: resolveAuthProvider(user),
    tenantId: '',
    tenantName: '',
    tenantRole: 'owner' as const,
    createdAt: user.created_at,
    lastLogin: user.last_sign_in_at || new Date().toISOString(),
  };
}

export function toAppUser(user: User, tenant: TenantInfo, role: Role) {
  const email = user.email || '';
  return {
    id: user.id,
    email,
    username: email,
    fullName: String(user.user_metadata?.full_name || user.user_metadata?.name || email.split('@')[0] || email),
    picture: '',
    role: toAppRole(role),
    status: 'active',
    authProvider: resolveAuthProvider(user),
    locale: user.user_metadata?.locale === 'en' ? 'en' : user.user_metadata?.locale === 'ar' ? 'ar' : undefined,
    tenantId: tenant.id,
    tenantName: tenant.name,
    tenantRole: role,
    createdAt: user.created_at,
    lastLogin: user.last_sign_in_at || new Date().toISOString(),
  };
}

export type TenantResolution =
  | { needsOnboarding: true; user: ReturnType<typeof toOnboardingUser> }
  | { needsOnboarding: false; tenant: TenantInfo; role: Role; user: ReturnType<typeof toAppUser> };

/**
 * Single decision point for store membership resolution:
 * - Existing membership -> pick requested sb_tenant or first membership.
 * - No membership + store_name metadata (email signup) -> auto-create store as owner.
 * - No membership + no store_name metadata (e.g. OAuth) -> needsOnboarding: true.
 */
export async function resolveTenant(ctx: Ctx, db: SupabaseClient, user: User): Promise<TenantResolution> {
  let memberships = await loadMemberships(db, user.id);
  if (!memberships.length) {
    const storeName = String(user.user_metadata?.store_name || '').trim().slice(0, 150);
    if (!storeName) {
      return { needsOnboarding: true, user: toOnboardingUser(user) };
    }
    const { error } = await db.rpc('create_tenant', { p_name: storeName, p_currency: 'EGP' });
    if (error) throw error;
    memberships = await loadMemberships(db, user.id);
    if (!memberships.length) throw new Error('TENANT_CREATE_FAILED');
  }
  const wanted = parseCookies(ctx.request)[TENANT_COOKIE];
  const chosen = memberships.find(m => m.tenants.id === wanted) || memberships[0];
  const tenant = chosen.tenants;
  const role = chosen.role;
  return {
    needsOnboarding: false,
    tenant,
    role,
    user: toAppUser(user, tenant, role),
  };
}

export async function authenticate(ctx: Ctx): Promise<AuthedCtx | Response> {
  const resolved = await resolveUser(ctx);
  if (!resolved) {
    return json({ authenticated: false, error: { code: 'unauthenticated' } }, 401);
  }
  const db = userClient(ctx.env, resolved.accessToken);
  const resolvedTenant = await resolveTenant(ctx, db, resolved.user);
  if (resolvedTenant.needsOnboarding) {
    return json({ authenticated: true, needsOnboarding: true, error: { code: 'forbidden' } }, 403);
  }
  return {
    ...ctx,
    user: resolved.user,
    db,
    tenant: resolvedTenant.tenant,
    role: resolvedTenant.role,
    appUser: resolvedTenant.user,
  };
}

// ---------------------------------------------------------------------------
// PKCE cookie storage adapter for Google OAuth
// ---------------------------------------------------------------------------

function createPkceClient(ctx: Ctx, options?: { fresh?: boolean }) {
  const jar = parseCookies(ctx.request);
  const store = new Map<string, string>();
  if (!options?.fresh && jar[PKCE_COOKIE]) {
    try {
      const parsed = JSON.parse(jar[PKCE_COOKIE]);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') store.set(k, v);
        }
      }
    } catch {
      // Ignore malformed PKCE cookie
    }
  }

  const setPkceCookieHeader = (headerValue: string) => {
    const idx = ctx.setCookies.findIndex(c => c.startsWith(`${PKCE_COOKIE}=`));
    if (idx >= 0) ctx.setCookies[idx] = headerValue;
    else ctx.setCookies.push(headerValue);
  };

  const syncCookie = () => {
    if (store.size === 0) {
      setPkceCookieHeader(cookie(PKCE_COOKIE, '', 0, ctx.secure));
      return;
    }
    const serialized = JSON.stringify(Object.fromEntries(store.entries()));
    setPkceCookieHeader(cookie(PKCE_COOKIE, serialized, PKCE_MAX_AGE, ctx.secure));
  };

  return {
    client: createClient(ctx.env.SUPABASE_URL!, ctx.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: {
        flowType: 'pkce',
        storageKey: PKCE_STORAGE_KEY,
        // Must be true so GoTrueClient uses the custom cookie-backed storage adapter instead of memoryStorage.
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
            syncCookie();
          },
          removeItem: (key: string) => {
            store.delete(key);
            syncCookie();
          },
        },
      },
    }),
    clearCookie: () => {
      store.clear();
      setPkceCookieHeader(cookie(PKCE_COOKIE, '', 0, ctx.secure));
    },
  };
}

function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, ...baseHeaders } });
}

// ---------------------------------------------------------------------------
// Auth route handler
// ---------------------------------------------------------------------------

export async function handleAuth(ctx: Ctx): Promise<Response | null> {
  const { path, method } = ctx;

  if (path === '/api/auth/config' && method === 'GET') {
    return json({ googleEnabled: isGoogleEnabled(ctx.env) });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const resolved = await resolveUser(ctx);
    if (!resolved) {
      return json({ authenticated: false, error: { code: 'unauthenticated' } }, 401);
    }
    const db = userClient(ctx.env, resolved.accessToken);
    const tenantResult = await resolveTenant(ctx, db, resolved.user);
    return json({
      authenticated: true,
      needsOnboarding: tenantResult.needsOnboarding,
      user: tenantResult.user,
    });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) {
      return authErrorResponse('invalid_input', 400);
    }
    const { data, error } = await publicClient(ctx.env).auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      return authFailureResponse(error, 'login', 401);
    }
    setSessionCookies(ctx, data.session);
    const db = userClient(ctx.env, data.session.access_token);
    const tenantResult = await resolveTenant(ctx, db, data.session.user);
    return json({
      success: true,
      authenticated: true,
      needsOnboarding: tenantResult.needsOnboarding,
      user: tenantResult.user,
    });
  }

  if (path === '/api/auth/signup' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const inviteSignup = body.intent === 'invite';
    const storeName = String(body.storeName || '').trim();
    const fullName = String(body.fullName || '').trim().slice(0, 150);
    const acceptTerms = body.acceptTerms === true;
    const locale = body.locale === 'en' ? 'en' : 'ar';

    if (!isValidEmail(email) || !acceptTerms || (!inviteSignup && (!storeName || storeName.length > 150))) {
      return authErrorResponse('invalid_input', 400);
    }
    if (!validatePasswordPolicy(password)) {
      return authErrorResponse('weak_password', 400);
    }

    const userMetadata = inviteSignup
      ? {
          full_name: fullName || undefined,
          locale,
          invite_pending: true,
          terms_accepted_at: new Date().toISOString(),
        }
      : {
          store_name: storeName,
          full_name: fullName || undefined,
          locale,
          terms_accepted_at: new Date().toISOString(),
        };

    const redirectUrl = `${appOrigin(ctx)}/auth/confirm`;
    const { data, error } = await publicClient(ctx.env).auth.signUp({
      email,
      password,
      options: {
        data: userMetadata,
        emailRedirectTo: redirectUrl,
      },
    });

    if (error) {
      const mapped = mapSupabaseAuthError(error, 'signup');
      if (mapped.code === 'account_exists') {
        return authErrorResponse('account_exists', 409);
      }
      return authFailureResponse(error, 'signup', 400);
    }

    if (!data.session) {
      const returnedUser = data.user as (User & { confirmed_at?: string }) | null;
      const hasObfuscatedIdentities =
        Array.isArray(returnedUser?.identities) && returnedUser.identities.length === 0;
      const isAlreadyConfirmed =
        !returnedUser ||
        hasObfuscatedIdentities ||
        Boolean(returnedUser.email_confirmed_at || returnedUser.confirmed_at);

      if (isAlreadyConfirmed) {
        return authErrorResponse('account_exists', 409);
      }

      let effectiveUser: User = returnedUser;
      const backend = backendClient(ctx.env);
      if (backend && returnedUser.id) {
        try {
          const { data: adminData } = await backend.auth.admin.getUserById(returnedUser.id);
          if (adminData?.user) {
            if (adminData.user.email_confirmed_at || (adminData.user as any).confirmed_at) {
              return authErrorResponse('account_exists', 409);
            }
            effectiveUser = adminData.user;
          }
        } catch {
          // Best-effort lookup; continue with returned user object
        }
      }

      const createdAtMs = Date.parse(effectiveUser.created_at || '');
      const isExistingUnconfirmed = Number.isFinite(createdAtMs) && Date.now() - createdAtMs > 10_000;

      if (isExistingUnconfirmed && backend && effectiveUser.id) {
        try {
          await backend.auth.admin.updateUserById(effectiveUser.id, {
            password,
            user_metadata: userMetadata,
          });
        } catch {
          // Best-effort sync of latest metadata/password while account is unconfirmed
        }
      }

      const sentAtMs = Date.parse(effectiveUser.confirmation_sent_at || '');
      let emailSent = true;
      let retryAfterSeconds: number | undefined;
      if (isExistingUnconfirmed && Number.isFinite(sentAtMs)) {
        const ageSec = Math.floor((Date.now() - sentAtMs) / 1000);
        if (ageSec >= 10 && ageSec < 60) {
          emailSent = false;
          retryAfterSeconds = Math.max(1, 60 - ageSec);
        } else if (ageSec >= 60) {
          const { error: resendErr } = await publicClient(ctx.env).auth.resend({
            type: 'signup',
            email,
            options: { emailRedirectTo: redirectUrl },
          });
          if (resendErr) {
            const mapped = mapSupabaseAuthError(resendErr, 'resend');
            if (mapped.code === 'rate_limited') {
              emailSent = false;
              retryAfterSeconds = mapped.retryAfterSeconds || 60;
            } else if (mapped.code === 'email_delivery_failed' || mapped.status >= 500) {
              return authFailureResponse(resendErr, 'resend', mapped.status);
            }
          }
        }
      }

      return json({
        success: true,
        needsConfirmation: true,
        ...(isExistingUnconfirmed ? { existingUnconfirmed: true } : {}),
        emailSent,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      });
    }

    setSessionCookies(ctx, data.session);
    const db = userClient(ctx.env, data.session.access_token);
    const tenantResult = await resolveTenant(ctx, db, data.session.user);
    return json({
      success: true,
      authenticated: true,
      needsOnboarding: tenantResult.needsOnboarding,
      user: tenantResult.user,
    });
  }

  if (path === '/api/auth/resend-confirmation' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return authErrorResponse('invalid_input', 400);
    }
    const { error } = await publicClient(ctx.env).auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${appOrigin(ctx)}/auth/confirm` },
    });
    if (error) {
      logAuthFailure('resend', error);
      const mapped = mapSupabaseAuthError(error, 'resend');
      if (mapped.code === 'rate_limited') {
        return authErrorResponse('rate_limited', 429, mapped.retryAfterSeconds);
      }
      if (mapped.code === 'email_delivery_failed' || mapped.status >= 500) {
        return authErrorResponse(mapped.code, mapped.status);
      }
    }
    return json({ success: true });
  }

  if (path === '/api/auth/forgot-password' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return authErrorResponse('invalid_input', 400);
    }
    const { error } = await publicClient(ctx.env).auth.resetPasswordForEmail(email, {
      redirectTo: `${appOrigin(ctx)}/auth/confirm?type=recovery`,
    });
    if (error) {
      logAuthFailure('forgot-password', error);
      const mapped = mapSupabaseAuthError(error, 'forgot-password');
      if (mapped.code === 'rate_limited') {
        return authErrorResponse('rate_limited', 429, mapped.retryAfterSeconds);
      }
    }
    return json({ success: true });
  }

  if (path === '/api/auth/signup-otp/send' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    const acceptTerms = body.acceptTerms === true;
    const inviteSignup = body.intent === 'invite';
    const locale = body.locale === 'en' ? 'en' : 'ar';

    if (!isValidEmail(email) || !acceptTerms) {
      return authErrorResponse('invalid_input', 400);
    }

    const { error } = await publicClient(ctx.env).auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        data: {
          locale,
          terms_accepted_at: new Date().toISOString(),
          ...(inviteSignup ? { invite_pending: true } : {}),
        },
        emailRedirectTo: `${appOrigin(ctx)}/auth/confirm`,
      },
    });
    if (error) {
      return authFailureResponse(error, 'signup', 400);
    }
    return json({ success: true });
  }

  if (path === '/api/auth/signup-otp/verify' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const email = String(body.email || '').trim().toLowerCase();
    const token = String(body.token || '').trim();
    const otpType = body.type === 'signup' ? 'signup' : 'email';

    if (!isValidEmail(email) || !OTP_TOKEN_RE.test(token)) {
      return authErrorResponse('invalid_input', 400);
    }

    let result = await publicClient(ctx.env).auth.verifyOtp({
      email,
      token,
      type: otpType,
    });
    if (result.error && otpType === 'signup') {
      const fallback = await publicClient(ctx.env).auth.verifyOtp({
        email,
        token,
        type: 'email',
      });
      if (!fallback.error && fallback.data?.session && fallback.data?.user) {
        result = fallback;
      }
    }

    if (result.error || !result.data.session || !result.data.user) {
      return authFailureResponse(result.error, 'verify', 400);
    }

    setSessionCookies(ctx, result.data.session);
    const db = userClient(ctx.env, result.data.session.access_token);
    const tenantResult = await resolveTenant(ctx, db, result.data.user);
    return json({
      success: true,
      authenticated: true,
      needsOnboarding: tenantResult.needsOnboarding,
      user: tenantResult.user,
    });
  }

  if (path === '/api/auth/verify' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const tokenHash = String(body.tokenHash || '').trim();
    const type = String(body.type || '').trim();
    if (!tokenHash || (type !== 'signup' && type !== 'recovery' && type !== 'email')) {
      return authErrorResponse('invalid_input', 400);
    }
    let result = await publicClient(ctx.env).auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (result.error && type === 'signup') {
      const mapped = mapSupabaseAuthError(result.error, 'verify');
      if (mapped.code !== 'rate_limited') {
        const fallback = await publicClient(ctx.env).auth.verifyOtp({
          token_hash: tokenHash,
          type: 'email',
        });
        if (!fallback.error && fallback.data?.session && fallback.data?.user) {
          result = fallback;
        }
      }
    }
    const { data, error } = result;
    if (error || !data.session || !data.user) {
      return authFailureResponse(error, 'verify', 400);
    }
    setSessionCookies(ctx, data.session);
    const db = userClient(ctx.env, data.session.access_token);
    const tenantResult = await resolveTenant(ctx, db, data.session.user);
    const next =
      type === 'recovery'
        ? '/reset-password'
        : tenantResult.needsOnboarding
          ? '/onboarding'
          : '/dashboard';
    return json({ success: true, next });
  }

  if (path === '/api/auth/reset-password' && method === 'POST') {
    const resolved = await resolveUser(ctx);
    if (!resolved) {
      return authErrorResponse('unauthenticated', 401);
    }
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const password = String(body.password || '');
    if (!validatePasswordPolicy(password)) {
      return authErrorResponse('weak_password', 400);
    }
    const passwordError = await updateUserAccount(ctx, resolved.accessToken, { password }, 'reset-password');
    if (passwordError) return passwordError;
    try {
      await fetch(`${ctx.env.SUPABASE_URL!.replace(/\/+$/, '')}/auth/v1/logout?scope=others`, {
        method: 'POST',
        headers: {
          apikey: ctx.env.SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${resolved.accessToken}`,
        },
      });
    } catch {
      // Best-effort revocation of other sessions
    }
    return json({ success: true });
  }

  if (path === '/api/auth/onboarding' && method === 'POST') {
    const resolved = await resolveUser(ctx);
    if (!resolved) {
      return authErrorResponse('unauthenticated', 401);
    }
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const storeName = String(body.storeName || '').trim();
    const currency = String(body.currency || 'EGP').trim().slice(0, 20) || 'EGP';
    const fullName = String(body.fullName || '').trim().slice(0, 150);
    const password = String(body.password || '');
    if (!storeName || storeName.length > 150) {
      return authErrorResponse('invalid_input', 400);
    }
    // OAuth / OTP users must set a primary password so email+password login works later.
    if (!validatePasswordPolicy(password)) {
      return authErrorResponse('weak_password', 400);
    }

    const db = userClient(ctx.env, resolved.accessToken);
    const existing = await loadMemberships(db, resolved.user.id);
    if (existing.length > 0) {
      return authErrorResponse('forbidden', 409);
    }

    const updatePayload: { password: string; data?: Record<string, unknown> } = { password };
    if (fullName) {
      updatePayload.data = { full_name: fullName };
    }
    const passwordError = await updateUserAccount(ctx, resolved.accessToken, updatePayload, 'set-password');
    if (passwordError) return passwordError;

    const { error } = await db.rpc('create_tenant', { p_name: storeName, p_currency: currency });
    if (error) throw error;
    const memberships = await loadMemberships(db, resolved.user.id);
    if (!memberships.length) throw new Error('TENANT_CREATE_FAILED');
    const chosen = memberships[0];
    const effectiveUser = fullName
      ? { ...resolved.user, user_metadata: { ...resolved.user.user_metadata, full_name: fullName } }
      : resolved.user;
    return json({
      success: true,
      authenticated: true,
      needsOnboarding: false,
      user: toAppUser(effectiveUser, chosen.tenants, chosen.role),
    });
  }

  if (path === '/api/auth/oauth-session' && method === 'POST') {
    const body = await readBody(ctx.request);
    if (body instanceof Response) return body;
    const accessToken = String(body.accessToken || '').trim();
    const refreshToken = String(body.refreshToken || '').trim();
    if (!accessToken || !refreshToken) {
      return authErrorResponse('invalid_input', 400);
    }
    const { data: userData, error: userErr } = await publicClient(ctx.env).auth.getUser(accessToken);
    if (userErr || !userData.user) {
      return authErrorResponse('unauthenticated', 401);
    }
    const { data: refreshed, error: refreshErr } = await publicClient(ctx.env).auth.refreshSession({
      refresh_token: refreshToken,
    });
    const session = !refreshErr && refreshed.session ? refreshed.session : {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
      token_type: 'bearer',
      user: userData.user,
    } as Session;
    setSessionCookies(ctx, session);
    const db = userClient(ctx.env, session.access_token);
    const tenantResult = await resolveTenant(ctx, db, session.user);
    return json({
      success: true,
      authenticated: true,
      needsOnboarding: tenantResult.needsOnboarding,
      user: tenantResult.user,
    });
  }

  if (path === '/api/auth/google' && method === 'GET') {
    if (!isGoogleEnabled(ctx.env)) {
      return redirectResponse('/login?error=oauth_disabled');
    }
    const next = safeRedirect(ctx.url.searchParams.get('next'), '/dashboard');
    ctx.setCookies.push(cookie(OAUTH_NEXT_COOKIE, next, PKCE_MAX_AGE, ctx.secure));
    const pkce = createPkceClient(ctx, { fresh: true });
    // Always callback to the exact request origin where sb_pkce was set, with no query params
    // so Supabase URL allowlist matching succeeds even without wildcard rules.
    const redirectTo = `${ctx.url.origin}/api/auth/callback`;
    const { data, error } = await pkce.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data?.url) {
      if (error) logAuthFailure('oauth-start', error);
      pkce.clearCookie();
      ctx.setCookies.push(cookie(OAUTH_NEXT_COOKIE, '', 0, ctx.secure));
      return redirectResponse('/login?error=oauth_failed');
    }
    return redirectResponse(data.url);
  }

  if (path === '/api/auth/callback' && method === 'GET') {
    if (!isGoogleEnabled(ctx.env)) {
      return redirectResponse('/login?error=oauth_disabled');
    }
    const jar = parseCookies(ctx.request);
    const next = safeRedirect(ctx.url.searchParams.get('next') || jar[OAUTH_NEXT_COOKIE], '/dashboard');
    ctx.setCookies.push(cookie(OAUTH_NEXT_COOKIE, '', 0, ctx.secure));

    const code = ctx.url.searchParams.get('code');
    const flowId = ctx.url.searchParams.get('sb_flow_id') || undefined;
    const oauthError = ctx.url.searchParams.get('error');
    const pkce = createPkceClient(ctx);

    if (!code || oauthError) {
      pkce.clearCookie();
      return redirectResponse('/login?error=oauth_failed');
    }

    const { data, error } = await pkce.client.auth.exchangeCodeForSession(
      code,
      flowId ? { flowId } : undefined,
    );
    pkce.clearCookie();
    if (error || !data.session || !data.user) {
      if (error) logAuthFailure('oauth-callback', error);
      return redirectResponse('/login?error=oauth_failed');
    }

    setSessionCookies(ctx, data.session);
    try {
      const db = userClient(ctx.env, data.session.access_token);
      const tenantResult = await resolveTenant(ctx, db, data.session.user);
      if (next.startsWith('/invite')) {
        return redirectResponse(next);
      }
      if (tenantResult.needsOnboarding) {
        return redirectResponse('/onboarding');
      }
      return redirectResponse(next === '/onboarding' ? '/dashboard' : next);
    } catch (err: any) {
      console.warn('OAuth tenant resolution failed', { code: err?.code || 'unknown' });
      clearSessionCookies(ctx);
      return redirectResponse('/login?error=oauth_failed');
    }
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const token = parseCookies(ctx.request)[ACCESS_COOKIE];
    if (token) {
      try {
        await userClient(ctx.env, token).auth.signOut({ scope: 'local' } as any);
      } catch {
        // Cookie is cleared anyway
      }
    }
    clearSessionCookies(ctx);
    return json({ success: true });
  }

  return null;
}
