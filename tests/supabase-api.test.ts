/**
 * End-to-end test of server/supabase/api.ts against an in-memory fake of the
 * Supabase HTTP API (Auth + PostgREST), so it runs without a real project.
 * It checks: sign-up creates a store (tenant) + owner, data is saved per store,
 * order is preserved, idempotency works, stores are isolated, AI pending actions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../server/supabase/api';

const SUPABASE_URL = 'https://fake.supabase.test';
const env = { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test' };
let authFailure: { code: string; message: string; status: number } | null = null;
let appRecordsMissing = false;

type Row = Record<string, any>;
const db = {
  users: new Map<string, { id: string; email: string; password: string; meta: any }>(),
  tokens: new Map<string, string>(),
  tenants: [] as Row[],
  members: [] as Row[],
  records: [] as Row[],
  state: [] as Row[],
  pending: [] as Row[],
};

const uid = () => crypto.randomUUID();
const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const userFromAuth = (headers: Headers) => {
  const token = (headers.get('authorization') || '').replace(/^Bearer /, '');
  const id = db.tokens.get(token);
  return id ? db.users.get(id) : undefined;
};
const session = (user: any) => {
  const access = `at-${uid()}`; db.tokens.set(access, user.id);
  const authUser = { id: user.id, email: user.email, user_metadata: user.meta, created_at: new Date().toISOString(), aud: 'authenticated', app_metadata: {} };
  return { access_token: access, refresh_token: `rt-${uid()}`, expires_in: 3600, token_type: 'bearer', user: authUser };
};
const eq = (params: URLSearchParams, key: string) => params.get(key)?.replace(/^eq\./, '');

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin !== SUPABASE_URL) throw new Error(`unexpected fetch ${url}`);
  const body = request.method === 'GET' ? null : await request.text().then(t => (t ? JSON.parse(t) : null));
  const p = url.searchParams;
  const user = userFromAuth(request.headers);
  const memberOf = (tenantId: string) => user && db.members.some(m => m.user_id === user.id && m.tenant_id === tenantId);

  // ---- Auth ----
  if (authFailure && ['/auth/v1/signup', '/auth/v1/token'].includes(url.pathname)) {
    const response = send({ code: authFailure.code, msg: authFailure.message }, authFailure.status);
    response.headers.set('x-supabase-api-version', '2024-01-01');
    return response;
  }
  if (url.pathname === '/auth/v1/signup') {
    if ([...db.users.values()].some(u => u.email === body.email)) return send({ msg: 'User already registered' }, 400);
    const u = { id: uid(), email: body.email, password: body.password, meta: body.data || {} };
    db.users.set(u.id, u);
    return send(session(u));
  }
  if (url.pathname === '/auth/v1/token') {
    const u = [...db.users.values()].find(x => x.email === body.email && x.password === body.password);
    return u ? send(session(u)) : send({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
  }
  if (url.pathname === '/auth/v1/user') {
    return user ? send({ id: user.id, email: user.email, user_metadata: user.meta, aud: 'authenticated', app_metadata: {}, created_at: '' }) : send({ msg: 'invalid JWT' }, 401);
  }
  if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });

  // ---- PostgREST ----
  if (!user) return send({ message: 'JWT required' }, 401);
  const path = url.pathname.replace('/rest/v1/', '');
  if (path === 'rpc/create_tenant') {
    const tenant = { id: uid(), name: body.p_name, currency: body.p_currency, expiry_alert_days: 60 };
    db.tenants.push(tenant); db.members.push({ tenant_id: tenant.id, user_id: user.id, role: 'owner', created_at: new Date().toISOString() });
    return send(tenant.id);
  }
  if (path === 'tenant_members') {
    const rows = db.members.filter(m => m.user_id === eq(p, 'user_id')).map(m => ({ role: m.role, created_at: m.created_at, tenants: db.tenants.find(t => t.id === m.tenant_id) }));
    return send(rows);
  }
  if (path === 'app_state') {
    const row = db.state.find(s => s.tenant_id === eq(p, 'tenant_id') && memberOf(s.tenant_id));
    return send(row ? { version: row.version } : null, row ? 200 : 406);
  }
  if (path === 'app_records' && request.method === 'GET') {
    if (appRecordsMissing) return send({ code: 'PGRST205', message: "Could not find table 'public.app_records' in the schema cache" }, 404);
    const tenantId = eq(p, 'tenant_id')!;
    if (!memberOf(tenantId)) return send([]);
    let rows = db.records.filter(r => r.tenant_id === tenantId);
    const inList = p.get('collection');
    if (inList?.startsWith('in.')) { const names = inList.slice(4, -1).split(',').map(s => s.replace(/"/g, '')); rows = rows.filter(r => names.includes(r.collection)); }
    if (inList?.startsWith('eq.')) rows = rows.filter(r => r.collection === inList.slice(3));
    if (p.get('record_id')) rows = rows.filter(r => r.record_id === eq(p, 'record_id'));
    rows = [...rows].sort((a, b) => a.collection.localeCompare(b.collection) || a.sort_key - b.sort_key || a.record_id.localeCompare(b.record_id));
    const offset = Number(p.get('offset') || 0); const limit = Number(p.get('limit') || 1e9);
    rows = rows.slice(offset, offset + limit);
    const single = (request.headers.get('accept') || '').includes('vnd.pgrst.object');
    if (single) return rows.length ? send(rows[0]) : send({ code: 'PGRST116', message: 'no rows' }, 406);
    return send(rows);
  }
  if (path === 'app_records' && request.method === 'POST') {
    for (const row of [].concat(body)) {
      if (!memberOf((row as any).tenant_id)) return send({ message: 'RLS' }, 403);
      db.records = db.records.filter(r => !(r.tenant_id === (row as any).tenant_id && r.collection === (row as any).collection && r.record_id === (row as any).record_id));
      db.records.push(row as any);
    }
    return send(null, 201);
  }
  if (path === 'rpc/app_commit') {
    if (!memberOf(body.p_tenant_id)) return send({ message: 'RLS' }, 403);
    let state = db.state.find(s => s.tenant_id === body.p_tenant_id);
    if (!state) { state = { tenant_id: body.p_tenant_id, version: 0 }; db.state.push(state); }
    if (state.version !== body.p_expected_version) return send({ code: '40001', message: 'APP_VERSION_CONFLICT' }, 400);
    state.version++;
    for (const u of body.p_upserts) {
      db.records = db.records.filter(r => !(r.tenant_id === body.p_tenant_id && r.collection === u.collection && r.record_id === u.record_id));
      db.records.push({ tenant_id: body.p_tenant_id, ...u });
    }
    for (const d of body.p_deletes) db.records = db.records.filter(r => !(r.tenant_id === body.p_tenant_id && r.collection === d.collection && r.record_id === d.record_id));
    return send(state.version);
  }
  if (path === 'tenants' && request.method === 'PATCH') {
    const t = db.tenants.find(x => x.id === eq(p, 'id')); Object.assign(t!, body); return new Response(null, { status: 204 });
  }
  if (path === 'pending_actions') {
    if (request.method === 'POST') { const row = { id: uid(), status: 'pending', created_at: new Date().toISOString(), ...body }; db.pending.push(row); return send(row, 201); }
    const rows = db.pending.filter(r => r.tenant_id === eq(p, 'tenant_id') && (!p.get('id') || r.id === eq(p, 'id')));
    if (request.method === 'PATCH') { rows.forEach(r => Object.assign(r, body)); return new Response(null, { status: 204 }); }
    const single = (request.headers.get('accept') || '').includes('vnd.pgrst.object');
    return single ? (rows[0] ? send(rows[0]) : send(null, 406)) : send(rows);
  }
  throw new Error(`unhandled fake route ${request.method} ${url.pathname}?${p}`);
}

globalThis.fetch = fakeFetch as typeof fetch;

class Browser {
  jar = new Map<string, string>();
  async call(path: string, method = 'GET', body?: unknown, key?: string) {
    const headers = new Headers({ host: 'localhost:3000' });
    if (this.jar.size) headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    if (body !== undefined) headers.set('content-type', 'application/json');
    if (key) headers.set('Idempotency-Key', key);
    const res = await handleApi(new Request(`http://localhost:3000${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';'); const i = pair.indexOf('='); const name = pair.slice(0, i); const value = pair.slice(i + 1);
      if (/Max-Age=0/.test(c)) this.jar.delete(name); else this.jar.set(name, value);
    }
    return { status: res.status, body: await res.json().catch(() => null) as any };
  }
}

test('Supabase API: sign-up, store onboarding, inventory flow, isolation and AI approvals', async () => {
  const owner = new Browser();
  assert.equal((await owner.call('/api/auth/me')).status, 401);

  const signup = await owner.call('/api/auth/signup', 'POST', { email: 'owner@store.test', password: 'secret123', storeName: 'متجر النور', acceptTerms: true, locale: 'ar' });
  assert.equal(signup.status, 200, JSON.stringify(signup.body));
  assert.equal(signup.body.user.tenantName, 'متجر النور');
  assert.equal(signup.body.user.tenantRole, 'owner');
  assert.equal(signup.body.user.role, 'admin');
  assert.equal(db.tenants.length, 1);

  const me = await owner.call('/api/auth/me');
  assert.equal(me.body.authenticated, true);

  const empty = await owner.call('/api/inventory/data');
  assert.equal(empty.status, 200);
  assert.equal(empty.body.storeName, 'متجر النور');
  assert.deepEqual(empty.body.products, []);

  assert.equal((await owner.call('/api/inventory/products', 'POST', { name: 'x' })).status, 400, 'idempotency key is required');

  const created = await owner.call('/api/inventory/products', 'POST', { name: 'بيبسي 1 لتر', code: 'P-1', category: 'مشروبات', unit: 'قطعة', costPrice: 10, salePrice: 15, minStockLimit: 5, quantity: 0 }, 'op-1');
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const productId = created.body.product.id;
  const replay = await owner.call('/api/inventory/products', 'POST', { name: 'بيبسي 1 لتر', code: 'P-1', category: 'مشروبات', unit: 'قطعة', costPrice: 10, salePrice: 15, minStockLimit: 5, quantity: 0 }, 'op-1');
  assert.deepEqual(replay.body, created.body, 'same key returns the saved result');
  assert.equal((await owner.call('/api/inventory/products', 'POST', { name: 'other', code: 'P-2' }, 'op-1')).status, 409);

  const second = await owner.call('/api/inventory/products', 'POST', { name: 'شيبسي', code: 'P-2', category: 'سناكس', unit: 'قطعة', costPrice: 4, salePrice: 6, minStockLimit: 5, quantity: 0 }, 'op-2');
  assert.equal(second.status, 200, JSON.stringify(second.body));

  const stockIn = await owner.call('/api/inventory/stock-in', 'POST', { productId, quantity: 20, unitCost: 10, reason: 'توريد' }, 'op-3');
  assert.equal(stockIn.status, 200, JSON.stringify(stockIn.body));

  const data = (await owner.call('/api/inventory/data')).body;
  assert.equal(data.products.length, 2);
  assert.equal(data.products.find((p: any) => p.id === productId).quantity, 20);
  assert.equal(data.products[0].code, 'P-2', 'newest-first order is preserved after reload');
  assert.ok(data.movements.length >= 1);

  const settings = await owner.call('/api/inventory/settings', 'PUT', { storeName: 'متجر النور الجديد', expiryAlertDays: 90 }, 'op-4');
  assert.equal(settings.status, 200);
  assert.equal(db.tenants[0].name, 'متجر النور الجديد');

  // A second store cannot see the first store's data.
  const other = new Browser();
  await other.call('/api/auth/signup', 'POST', { email: 'other@store.test', password: 'secret123', storeName: 'متجر آخر', acceptTerms: true, locale: 'ar' });
  const otherData = (await other.call('/api/inventory/data')).body;
  assert.equal(otherData.storeName, 'متجر آخر');
  assert.deepEqual(otherData.products, []);

  // AI prepares an action; it only runs after approval.
  const prepared = await owner.call('/api/ai/pending-actions', 'POST', { action_type: 'stock_adjustment', summary: 'تعديل رصيد بيبسي إلى 18', payload: { productId, newQuantity: 18, reason: 'جرد صوتي' }, source: 'voice' });
  assert.equal(prepared.status, 200, JSON.stringify(prepared.body));
  assert.equal((await owner.call('/api/inventory/data')).body.products.find((p: any) => p.id === productId).quantity, 20, 'nothing changes before approval');
  const approved = await owner.call(`/api/ai/pending-actions/${prepared.body.action.id}/approve`, 'POST', {});
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.status, 'executed');
  assert.equal((await owner.call('/api/inventory/data')).body.products.find((p: any) => p.id === productId).quantity, 18);
  assert.equal((await owner.call(`/api/ai/pending-actions/${prepared.body.action.id}/approve`, 'POST', {})).status, 409, 'cannot run twice');

  // Login / logout.
  assert.equal((await owner.call('/api/auth/logout', 'POST', {})).status, 200);
  assert.equal((await owner.call('/api/auth/me')).status, 401);
  assert.equal((await owner.call('/api/auth/login', 'POST', { email: 'owner@store.test', password: 'wrong' })).status, 401);
  const login = await owner.call('/api/auth/login', 'POST', { email: 'owner@store.test', password: 'secret123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.tenantName, 'متجر النور الجديد');
  assert.equal(db.tenants.length, 2, 'login does not create another store');
});

test('Supabase auth failures explain signup errors without leaking provider messages or credentials', async (t) => {
  const warnings: unknown[][] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => { warnings.push(args); });
  const cases = [
    { operation: 'signup', code: 'email_address_not_authorized', status: 400, expectedCode: 'server_error' },
    { operation: 'signup', code: 'email_address_invalid', status: 422, expectedCode: 'invalid_input' },
    { operation: 'signup', code: 'over_email_send_rate_limit', status: 429, expectedCode: 'rate_limited' },
    { operation: 'login', code: 'invalid_credentials', status: 400, expectedCode: 'invalid_credentials' },
    { operation: 'signup', code: 'unexpected_failure', status: 500, expectedCode: 'server_error' },
  ];
  try {
    for (const scenario of cases) {
      await t.test(scenario.code, async () => {
        const providerMessage = 'private-user@example.test private-password private-api-key';
        authFailure = { ...scenario, message: providerMessage };
        warnings.length = 0;
        const browser = new Browser();
        const result = await browser.call(`/api/auth/${scenario.operation}`, 'POST', {
          email: 'private-user@example.test', password: 'private-password', storeName: 'متجر تجريبي', acceptTerms: true, locale: 'ar',
        });
        assert.equal(result.body.success, false);
        assert.equal(result.body.error?.code, scenario.expectedCode);
        if (scenario.status === 429) {
          assert.equal(typeof result.body.error?.retryAfterSeconds, 'number');
        }
        assert.equal(result.status, scenario.status === 429 ? 429 : scenario.operation === 'signup' ? 400 : 401);
        assert.deepEqual(warnings, [['Supabase auth failed', {
          operation: scenario.operation, code: scenario.status >= 500 ? 'unknown' : scenario.code, status: scenario.status,
        }]]);
        const output = JSON.stringify({ body: result.body, warnings });
        for (const secret of ['private-user@example.test', 'private-password', 'private-api-key']) {
          assert.ok(!output.includes(secret), 'provider messages and credentials must stay private');
        }
      });
    }
  } finally {
    authFailure = null;
  }
});

test('missing app storage directs users to the code migration command', async (t) => {
  t.mock.method(console, 'error', () => {});
  const browser = new Browser();
  const signup = await browser.call('/api/auth/signup', 'POST', {
    email: 'migration@store.test', password: 'secret123', storeName: 'متجر الترحيل', acceptTerms: true, locale: 'ar',
  });
  assert.equal(signup.status, 200);
  appRecordsMissing = true;
  try {
    const response = await browser.call('/api/inventory/data');
    assert.equal(response.status, 503);
    assert.match(response.body.error, /npm run db:migrate/);
    assert.doesNotMatch(response.body.error, /SQL Editor/);
  } finally {
    appRecordsMissing = false;
  }
});
