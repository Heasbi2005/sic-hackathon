/**
 * End-to-end test of server/supabase/api.ts against an in-memory fake of the
 * Supabase HTTP API (Auth + PostgREST), so it runs without a real project.
 * It checks: sign-up creates a store (tenant) + owner, data is saved per store,
 * order is preserved, idempotency works, stores are isolated, AI pending actions.
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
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
  storage: new Map<string, { bytes: Uint8Array; contentType: string }>(),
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
  // Storage uploads carry raw bytes; everything else carries JSON.
  const isUpload = request.method === 'POST' && /^\/storage\/v1\/object\/[^/]+\//.test(url.pathname);
  const rawBody = request.method === 'GET' ? '' : await request.text();
  const body = request.method === 'GET'
    ? null
    : isUpload
      ? Buffer.from(rawBody, 'binary')
      : (rawBody ? JSON.parse(rawBody) : null);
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

  // ---- Storage (private bucket 'documents') ----
  const signMatch = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
  if (signMatch) {
    if (!user) return send({ message: 'JWT required' }, 401);
    const objectPath = decodeURIComponent(signMatch[2]);
    if (!memberOf(objectPath.split('/')[0])) return send({ message: 'RLS' }, 403);
    if (!db.storage.has(`documents/${objectPath}`)) return send({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 404);
    return send({ signedURL: `/object/sign/${signMatch[1]}/${objectPath}?token=fake` });
  }
  const storageMatch = url.pathname.match(/^\/storage\/v1\/object\/(?!sign\/)([^/]+)\/(.+)$/);
  if (storageMatch) {
    if (!user) return send({ message: 'JWT required' }, 401);
    const bucket = storageMatch[1];
    const objectPath = decodeURIComponent(storageMatch[2].replace(/\/object\//, ''));
    const key = `${bucket}/${objectPath}`;
    // Every key is tenant-prefixed by the server; the RLS stand-in enforces it.
    const tenantOfKey = objectPath.split('/')[0];
    if (!memberOf(tenantOfKey)) return send({ message: 'new row violates row-level security policy' }, 403);
    if (request.method === 'POST') {
      if (db.storage.has(key)) return send({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, 409);
      db.storage.set(key, { bytes: new Uint8Array(body as Buffer), contentType: String(request.headers.get('content-type') || '') });
      return send({ Key: key, Id: uid() });
    }
    if (request.method === 'GET') {
      const stored = db.storage.get(key);
      if (!stored) return send({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 404);
      return new Response(stored.bytes, { status: 200, headers: { 'content-type': stored.contentType || 'application/octet-stream' } });
    }
    if (request.method === 'DELETE') {
      db.storage.delete(key);
      return send([{ name: objectPath }]);
    }
  }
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

// ============================================================================
// Inventory Intelligence plan API — role gates, tenant isolation, stale
// rejection and idempotent execution. These exercise the real HTTP handlers
// (handleApi -> handleIntelligence -> store/repository) against the fake
// Supabase above, so they cover authorization, RLS-style tenant scoping and
// persistence rather than only the pure planning engine.
// ============================================================================

const isoDay = (offsetDays: number) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

/** A 200-unit batch expiring in 5 days with 600 units of sales => expiry risk. */
function intelligenceBackup(prefix: string) {
  const productId = `PRD-${prefix}`;
  const batchId = `BATCH-${prefix}`;
  const saleId = `SINV-${prefix}`;
  const productCode = `SKU-${prefix}`;
  return {
    storeName: 'متجر الذكاء',
    currency: 'EGP',
    products: [
      {
        id: productId,
        code: productCode,
        barcode: `62210000${prefix}`,
        name: `عصير برتقال ${prefix}`,
        brand: 'ماركة',
        category: 'مشروبات',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 200,
        minStockLimit: 20,
        costPrice: 6.25,
        wholesalePrice: 7.5,
        salePrice: 8,
        location: 'المستودع الرئيسي',
        status: 'available',
        createdAt: `${isoDay(-20)}T08:00:00.000Z`,
        updatedAt: `${isoDay(-1)}T08:00:00.000Z`,
        batches: [
          {
            id: batchId,
            productId,
            batchNumber: `B-${prefix}`,
            expiryDate: isoDay(5),
            receivedQuantity: 200,
            remainingQuantity: 200,
            unitCost: 6.25,
            status: 'active',
            createdAt: `${isoDay(-20)}T08:00:00.000Z`,
          },
        ],
      },
    ],
    movements: [],
    stockOutInvoices: [
      {
        id: saleId,
        invoiceNumber: saleId,
        customerName: 'عميل تجريبي',
        date: isoDay(-1),
        items: [
          {
            id: `${saleId}-1`,
            productId,
            productName: `عصير برتقال ${prefix}`,
            productCode,
            unit: 'قطعة',
            quantityMode: 'pieces',
            cartons: 0,
            pieces: 600,
            quantity: 600,
            piecesPerCarton: 12,
            originalUnitPrice: 8,
            discountType: 'fixed',
            discountValue: 0,
            discountPercentage: 0,
            discountAmount: 0,
            netUnitPrice: 8,
            lineSubtotal: 4800,
            lineDiscount: 0,
            lineNetTotal: 4800,
            returnedQuantity: 0,
            unitCostAtSale: 6.25,
          },
        ],
        itemsCount: 1,
        totalPieces: 600,
        subtotal: 4800,
        totalDiscount: 0,
        finalTotal: 4800,
        status: 'confirmed',
        paymentStatus: 'paid',
        performedBy: 'tester',
        createdAt: `${isoDay(-1)}T09:00:00.000Z`,
      },
    ],
  };
}

async function signupStore(email: string, storeName: string) {
  const browser = new Browser();
  const response = await browser.call('/api/auth/signup', 'POST', {
    email,
    password: 'secret123',
    storeName,
    acceptTerms: true,
    locale: 'ar',
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const tenant = db.tenants.find(row => row.name === storeName);
  assert.ok(tenant, `tenant ${storeName} was created`);
  return { browser, tenantId: tenant!.id };
}

function addMembership(browser: Browser, tenantId: string, email: string, role: 'staff' | 'viewer') {
  const user = [...db.users.values()].find(row => row.email === email);
  assert.ok(user, `user ${email} exists`);
  db.members.push({
    tenant_id: tenantId,
    user_id: user!.id,
    role,
    created_at: new Date(Date.now() + db.members.length).toISOString(),
  });
  // An invited member may also own another store, so pin the requested tenant.
  browser.jar.set('sb_tenant', tenantId);
}

/** Import a full catalogue/data snapshot (the repo's existing seeding route). */
async function importSeedData(browser: Browser, data: Record<string, unknown>) {
  const response = await browser.call('/api/inventory/import', 'POST', data, `import-${Math.random().toString(36).slice(2)}`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.success, true);
}

async function importSeed(browser: Browser, prefix: string) {
  const response = await browser.call('/api/inventory/import', 'POST', intelligenceBackup(prefix), `import-${prefix}`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.success, true);
}

async function createPlanResponse(browser: Browser) {
  const response = await browser.call('/api/intelligence/plans', 'POST', {});
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

async function createPlan(browser: Browser) {
  return (await createPlanResponse(browser)).plan;
}

function priceActionOf(plan: any) {
  const action = plan.actions.find((item: any) => item.actionType === 'price_reduction');
  assert.ok(action, `plan should contain a price action: ${JSON.stringify(plan.actions.map((a: any) => a.actionType))}`);
  assert.equal(action.executionSupported, true);
  assert.equal(action.status, 'proposed');
  assert.ok(Number.isInteger(action.proposedPriceCents));
  return action;
}

async function acceptAction(browser: Browser, planId: string, actionId: string) {
  const response = await browser.call(`/api/intelligence/plans/${planId}/actions/${actionId}/decision`, 'POST', { decision: 'accept' });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.action.status, 'accepted');
}

const planActionUrl = (planId: string, actionId: string, operation: 'decision' | 'execute') =>
  `/api/intelligence/plans/${planId}/actions/${actionId}/${operation}`;

async function productOf(browser: Browser, productId: string) {
  const data = (await browser.call('/api/inventory/data')).body;
  return data.products.find((product: any) => product.id === productId);
}

describe('Inventory Intelligence plan API', { concurrency: 1 }, () => {
  test('role gates: viewer cannot plan or decide, staff can decide but cannot execute, owner can execute', async () => {
    const { browser: owner, tenantId } = await signupStore('intel-owner@store.test', 'متجر صلاحيات الذكاء');
    const { browser: staff } = await signupStore('intel-staff@store.test', 'متجر الموظف');
    const { browser: viewer } = await signupStore('intel-viewer@store.test', 'متجر المشاهد');
    addMembership(staff, tenantId, 'intel-staff@store.test', 'staff');
    addMembership(viewer, tenantId, 'intel-viewer@store.test', 'viewer');

    assert.equal((await viewer.call('/api/auth/me')).body.user.tenantId, tenantId);
    assert.equal((await staff.call('/api/auth/me')).body.user.tenantRole, 'staff');

    await importSeed(owner, 'ROLE');
    const product = await productOf(owner, 'PRD-ROLE');

    // Reads are allowed for a viewer, but planning is a write.
    assert.equal((await viewer.call('/api/intelligence/plans')).status, 200);
    assert.equal((await viewer.call('/api/intelligence/plans', 'POST', {})).status, 403);

    const plan = await createPlan(owner);
    const action = priceActionOf(plan);

    const viewerDecision = await viewer.call(planActionUrl(plan.id, action.id, 'decision'), 'POST', { decision: 'accept' });
    assert.equal(viewerDecision.status, 403);

    // Staff may review (canWrite) but execution is owner/admin only (canManage).
    await acceptAction(staff, plan.id, action.id);
    const staffExecute = await staff.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, 'exec-role-staff');
    assert.equal(staffExecute.status, 403);
    assert.equal(staffExecute.body.error.includes('متاح للمالك والمدير'), true, JSON.stringify(staffExecute.body));

    const viewerExecute = await viewer.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, 'exec-role-viewer');
    assert.equal(viewerExecute.status, 403);

    const ownerExecute = await owner.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, 'exec-role-owner');
    assert.equal(ownerExecute.status, 200, JSON.stringify(ownerExecute.body));
    assert.equal(ownerExecute.body.action.status, 'executed');
    assert.equal((await productOf(owner, product.id)).salePrice, action.proposedPriceCents / 100);
  });

  test('tenant isolation: another store cannot read, decide on or execute a plan it does not own', async () => {
    const { browser: owner, tenantId } = await signupStore('intel-isolation-a@store.test', 'متجر العزل أ');
    await importSeed(owner, 'ISO');
    const plan = await createPlan(owner);
    const action = priceActionOf(plan);

    const { browser: other, tenantId: otherTenantId } = await signupStore('intel-isolation-b@store.test', 'متجر العزل ب');
    assert.notEqual(otherTenantId, tenantId);

    const list = await other.call('/api/intelligence/plans');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.plans, [], 'another store sees no plans');

    assert.equal((await other.call(`/api/intelligence/plans/${plan.id}`)).status, 404);
    assert.equal((await other.call(planActionUrl(plan.id, action.id, 'decision'), 'POST', { decision: 'accept' })).status, 404);
    assert.equal((await other.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, 'exec-foreign')).status, 404);

    // The owner's plan and product price are untouched by the foreign attempts.
    const ownerPlan = await owner.call(`/api/intelligence/plans/${plan.id}`);
    assert.equal(ownerPlan.status, 200);
    assert.equal(ownerPlan.body.plan.actions.find((item: any) => item.id === action.id).status, 'proposed');
    assert.equal((await productOf(owner, 'PRD-ISO')).salePrice, 8);
  });

  test('stale rejection: execution is blocked after stock changes since the snapshot', async () => {
    const { browser, tenantId } = await signupStore('intel-stale@store.test', 'متجر البيانات المتغيرة');
    await importSeed(browser, 'STALE');
    const plan = await createPlan(browser);
    const action = priceActionOf(plan);
    await acceptAction(browser, plan.id, action.id);

    const adjustment = await browser.call('/api/inventory/adjustment', 'POST', {
      productId: 'PRD-STALE',
      newQuantity: 150,
      reason: 'جرد بعد اعتماد الخطة',
    }, 'adjust-stale');
    assert.equal(adjustment.status, 200, JSON.stringify(adjustment.body));

    const execute = await browser.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, 'exec-stale');
    assert.equal(execute.status, 409, JSON.stringify(execute.body));
    assert.equal(execute.body.code, 'stale_action');
    assert.equal(execute.body.plan.actions.find((item: any) => item.id === action.id).status, 'stale');

    // Rejection is persisted, and no price mutation leaked through.
    const stored = await browser.call(`/api/intelligence/plans/${plan.id}`);
    assert.equal(stored.body.plan.actions.find((item: any) => item.id === action.id).status, 'stale');
    assert.equal((await productOf(browser, 'PRD-STALE')).salePrice, 8);

    const operations = db.records.filter(row => row.tenant_id === tenantId && row.collection === 'operations' && row.record_id === 'exec-stale');
    assert.equal(operations.length, 0, 'a stale action never reaches the execution log');
  });

  test('idempotent execution: the same Idempotency-Key is applied once and a retry is rejected', async () => {
    const { browser, tenantId } = await signupStore('intel-idempotent@store.test', 'متجر التنفيذ الآمن');
    await importSeed(browser, 'IDEMP');
    const plan = await createPlan(browser);
    const action = priceActionOf(plan);
    await acceptAction(browser, plan.id, action.id);

    const operationKey = 'exec-idempotent-1';
    const first = await browser.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, operationKey);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.action.status, 'executed');
    assert.equal((await productOf(browser, 'PRD-IDEMP')).salePrice, action.proposedPriceCents / 100);

    // A normal retry is stopped by the action state before it can execute twice.
    const duplicate = await browser.call(planActionUrl(plan.id, action.id, 'execute'), 'POST', {}, operationKey);
    assert.equal(duplicate.status, 409);
    assert.equal((await productOf(browser, 'PRD-IDEMP')).salePrice, action.proposedPriceCents / 100);

    const operations = db.records.filter(row => row.tenant_id === tenantId && row.collection === 'operations' && row.record_id === operationKey);
    assert.equal(operations.length, 1, 'only one operation record exists for the key');
    assert.equal((await productOf(browser, 'PRD-IDEMP')).salePrice, action.proposedPriceCents / 100);
  });

  // Regression for a defect measured on a real tenant's stored plans: an action
  // that had been executed came back as `proposed` on the next run, and two
  // accepted + one rejected decision were offered again untouched. A reviewer's
  // work disappeared whenever they pressed "إنشاء خطة جديدة".
  test('a review decision survives regeneration instead of being re-asked', async () => {
    const { browser } = await signupStore('intel-carry@store.test', 'متجر استمرار القرار');
    await importSeed(browser, 'CARRY');

    const first = await createPlan(browser);
    const action = priceActionOf(first);
    await acceptAction(browser, first.id, action.id);

    // Nothing in the catalogue changes, so the regenerated plan reproduces the
    // same action ids — exactly the situation where a reviewer's work used to be
    // silently reset to `proposed`.
    const secondResponse = await createPlanResponse(browser);
    const second = secondResponse.plan;
    const sameAction = second.actions.find((item: any) => item.id === action.id);
    assert.ok(sameAction, 'the recomputed plan reproduces the same action id');
    assert.equal(sameAction.status, 'accepted', 'an accept must not be undone by regenerating');
    assert.ok(sameAction.reviewedAt, 'the original review timestamp is preserved');
    assert.equal(secondResponse.carriedDecisions.length >= 1, true, JSON.stringify(secondResponse.carriedDecisions));
    assert.equal(secondResponse.carriedDecisions[0].actionId, action.id);
    assert.notEqual(second.status, 'proposed', 'the plan reflects that a decision already exists');
  });

  test('repeated runs do not resurrect a rejected action as new work', async () => {
    const { browser } = await signupStore('intel-reject@store.test', 'متجر الرفض المستمر');
    await importSeed(browser, 'REJECT');

    const first = await createPlan(browser);
    const action = priceActionOf(first);
    const decision = await browser.call(planActionUrl(first.id, action.id, 'decision'), 'POST', { decision: 'reject' });
    assert.equal(decision.status, 200, JSON.stringify(decision.body));

    for (const _ of [1, 2]) {
      const next = await createPlan(browser);
      const sameAction = next.actions.find((item: any) => item.id === action.id);
      if (sameAction) assert.equal(sameAction.status, 'rejected', 'a rejection is remembered across runs');
    }
  });

  test('a carried decision is dropped, and reported, when the evidence changed', async () => {
    const { browser } = await signupStore('intel-moved@store.test', 'متجر تغيّر الدليل');
    await importSeed(browser, 'MOVED');

    const first = await createPlan(browser);
    // A replenishment proposes no price, so its action id is stable across a
    // selling-price change — while `sourceState` in the evidence is not. That is
    // exactly the case an id-only carry-forward would get wrong.
    const action = first.actions.find((item: any) => item.actionType === 'replenish');
    assert.ok(action, JSON.stringify(first.actions.map((a: any) => a.actionType)));
    await acceptAction(browser, first.id, action.id);
    const reviewedPrice = action.sourceState.productPriceCents;

    const patch = await browser.call(
      '/api/inventory/products/PRD-MOVED',
      'PUT',
      { salePrice: Number(((reviewedPrice ?? 0) + 100) / 100) },
      'put-moved-price',
    );
    assert.equal(patch.status, 200, JSON.stringify(patch.body));

    const secondResponse = await createPlanResponse(browser);
    const sameAction = secondResponse.plan.actions.find((item: any) => item.id === action.id);
    assert.ok(sameAction, 'same action id is reproduced on the changed data');
    assert.equal(sameAction.status, 'proposed', 'a decision on different numbers is not carried');
    assert.equal(sameAction.sourceState.productPriceCents, reviewedPrice + 100);
    assert.equal(secondResponse.notCarriedDecisions.length >= 1, true, JSON.stringify(secondResponse.notCarriedDecisions));
    assert.equal(secondResponse.notCarriedDecisions[0].actionId, action.id);

    // Reloading the plan must still explain the dropped decision: the response
    // body is gone, the record is not.
    const reloaded = await browser.call(`/api/intelligence/plans/${secondResponse.plan.id}`);
    assert.equal(reloaded.status, 200, JSON.stringify(reloaded.body));
    assert.equal(reloaded.body.plan.reviewCarry.notCarried.length, 1);
    assert.equal(reloaded.body.plan.reviewCarry.notCarried[0].actionId, action.id);
  });
});

// ============================================================================
// Invoice & Document Intelligence — the §23 acceptance scenario against the
// real HTTP handler (handleApi -> handleIntake -> store/repository).
//
// Steps covered: upload -> needs_review with blockers -> reviewer resolves the
// two ambiguous lines and corrects a quantity -> draft saved with NO stock
// change -> owner receives -> ledger updated exactly once, with an audit trail.
// Plus: role gates, tenant isolation, duplicate guards, idempotent receipt, and
// the honest NOT_CONFIGURED path for a photo.
// ============================================================================

function intakeCatalog() {
  return {
    storeName: 'متجر الفواتير',
    currency: 'EGP',
    products: [
      {
        id: 'PRD-CHIPS', code: 'SKU-1001', barcode: '6221031001234',
        name: 'شيبسي كبير ٥٠ جرام', brand: 'شيبسي', category: 'مقرمشات', unit: 'قطعة',
        piecesPerCarton: 24, quantity: 0, minStockLimit: 5, costPrice: 5.5, salePrice: 7,
        location: 'المستودع', status: 'out_of_stock', createdAt: `${isoDay(-30)}T08:00:00.000Z`, updatedAt: `${isoDay(-30)}T08:00:00.000Z`,
      },
      {
        id: 'PRD-CHITOS', code: 'SKU-1002', barcode: '6221031001241',
        name: 'شيتوس جبنة ٤٠ جرام', brand: 'شيتوس', category: 'مقرمشات', unit: 'قطعة',
        piecesPerCarton: 24, quantity: 0, minStockLimit: 5, costPrice: 4.25, salePrice: 6,
        location: 'المستودع', status: 'out_of_stock', createdAt: `${isoDay(-30)}T08:00:00.000Z`, updatedAt: `${isoDay(-30)}T08:00:00.000Z`,
      },
      {
        // Same printed name as PRD-CHIPS → deliberately ambiguous so the review
        // step of the acceptance scenario is reachable.
        id: 'PRD-CHIPS-2', code: 'SKU-1004', barcode: '6221031001265',
        name: 'شيبسي كبير ٥٠ جرام', brand: 'شيبسي', category: 'مقرمشات', unit: 'قطعة',
        piecesPerCarton: 24, quantity: 0, minStockLimit: 5, costPrice: 5.6, salePrice: 7,
        location: 'المستودع', status: 'out_of_stock', createdAt: `${isoDay(-30)}T08:00:00.000Z`, updatedAt: `${isoDay(-30)}T08:00:00.000Z`,
      },
      {
        id: 'PRD-PEPSI', code: 'SKU-1003', barcode: '6221031001258',
        name: 'بيبسي كولا ٣٣٠ مل', brand: 'بيبسي', category: 'مشروبات', unit: 'قطعة',
        piecesPerCarton: 12, quantity: 0, minStockLimit: 10, costPrice: 8, salePrice: 10,
        location: 'المستودع', status: 'out_of_stock', createdAt: `${isoDay(-30)}T08:00:00.000Z`, updatedAt: `${isoDay(-30)}T08:00:00.000Z`,
      },
    ],
    suppliers: [
      { id: 'SUP-NOUR', name: 'شركة النور للتوزيع', phone: '01000000000', city: 'القاهرة', contactPerson: 'أحمد', categories: ['مقرمشات'], totalSuppliedCount: 0 },
    ],
    movements: [], returns: [], companies: [], delegates: [], purchaseInvoices: [], stockOutInvoices: [],
    paymentVouchers: [], inventoryAudits: [], auditLogs: [], financialEntries: [], expenses: [], expenseCategories: [],
  };
}

/** Two "photos" of one invoice, transcribed as text (the pipeline is identical). */
const INVOICE_PAGE_ONE = [
  'شركة النور للتوزيع',
  'رقم الفاتورة: INV-7781',
  'التاريخ: 2026-12-01',
  'الصنف  الكمية  السعر  الإجمالي',
  'شيبسي كبير ٥٠ جرام  5  5.50  660.00',
  'شيتوس جبنة ٤٠ جرام  3  4.25  306.00',
].join('\n');

const INVOICE_PAGE_TWO = [
  'الصنف  الكمية  السعر  الإجمالي',
  'بيبسي كولا ٣٣٠ مل  4  8.00  384.00',
  'شيبسي كبير ٥٠ جرام  2  5.50  264.00',
  'الإجمالي قبل الخصم: 1,482.00',
  'الصافي: 1,482.00',
].join('\n');

const textFile = (text: string, name = 'invoice.txt') => ({
  fileName: name,
  mimeType: 'text/plain',
  fileData: `data:text/plain;base64,${Buffer.from(text, 'utf8').toString('base64')}`,
});

const xlsxFile = (rows: Array<Array<string | number | null>>, name = 'invoice.xlsx') => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Invoice');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return {
    fileName: name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileData: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString('base64')}`,
  };
};

describe('Invoice intake API', { concurrency: 1 }, () => {
  test('the whole acceptance scenario: two pages -> review -> draft (no stock) -> receipt (stock once)', async () => {
    const { browser: owner, tenantId } = await signupStore('intake-owner@store.test', 'متجر الفواتير');
    await importSeedData(owner, intakeCatalog());

    // ---- step 1: two photos of the same invoice -------------------------
    const first = await owner.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'intake-up-1');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.document.status, 'needs_review');
    const firstId = first.body.document.id;

    const second = await owner.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_TWO, 'invoice-p2.txt'), 'intake-up-2');
    assert.equal(second.status, 201, JSON.stringify(second.body));
    const secondId = second.body.document.id;

    // ---- step 2: the extraction is real, and the blockers are real ------
    const page1 = (await owner.call(`/api/intake/documents/${firstId}`)).body.document;
    assert.equal(page1.candidate.supplierName, 'شركة النور للتوزيع');
    assert.equal(page1.candidate.invoiceNumber, 'INV-7781');
    assert.equal(page1.candidate.date, '2026-12-01');
    assert.equal(page1.candidate.lines.length, 2);
    // line 1 is ambiguous between the two identically named products
    const ambiguous = page1.review.blockers.filter((issue: any) => issue.code === 'LINE_PRODUCT_AMBIGUOUS');
    assert.equal(ambiguous.length, 1);
    assert.equal(ambiguous[0].lineIndex, 1);
    assert.equal(ambiguous[0].details.candidates.length, 2);
    // barcode-only line matched exactly
    assert.equal(page1.candidate.lines[1].productId, 'PRD-CHITOS');
    // the original is retrievable through a tenant-scoped signed URL
    assert.match(page1.originalUrl, /\/storage\/v1\/object\/sign\/documents\//);
    assert.match(page1.originalUrl, new RegExp(tenantId));

    // ---- step 3: the reviewer resolves the ambiguity + corrects a qty ---
    const reviewed = await owner.call(`/api/intake/documents/${firstId}/review`, 'POST', {
      corrections: [
        { field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' },
        // the printed 3 cartons was misread; the paper says 2
        { field: 'line.quantity', lineIndex: 2, value: 48 },
      ],
    }, 'intake-edit-1');
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
    assert.equal(reviewed.body.applied, 2);
    assert.deepEqual(reviewed.body.document.review.blockers, []);
    assert.equal(reviewed.body.document.candidate.lines[0].productId, 'PRD-CHIPS');
    assert.equal(reviewed.body.document.candidate.lines[1].quantityPieces, 48);
    // the correction is audited with an actor and a before/after
    const corrections = reviewed.body.document.review.corrections;
    assert.equal(corrections.length, 2);
    assert.equal(corrections[0].before, null);
    assert.equal(corrections[0].after, 'PRD-CHIPS');
    assert.equal(corrections[1].before, 72);
    assert.equal(corrections[1].after, 48);
    assert.ok(corrections[0].actor && corrections[0].at);

    // ---- step 4: save the draft — and prove nothing moved --------------
    const stockBefore = (await owner.call('/api/inventory/data')).body;
    const drafted = await owner.call(`/api/intake/documents/${firstId}/draft`, 'POST', {}, 'intake-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    assert.equal(drafted.body.status, 'drafted');
    const draft = drafted.body.document.draft;
    assert.equal(draft.supplierId, 'SUP-NOUR');
    assert.equal(draft.items.length, 2);
    // 120 (5 cartons x 24) + 48 (corrected)
    assert.equal(draft.totals.totalPieces, 168); // 120 + 48
    // 120 × 5.50 + 48 × 4.25 = 660 + 204 = 864
    assert.equal(draft.totals.netTotal, 864);
    assert.ok(draft.draftHash && draft.draftHash.length === 64);

    const stockAfterDraft = (await owner.call('/api/inventory/data')).body;
    assert.deepEqual(stockAfterDraft.products.map((p: any) => [p.id, p.quantity]), stockBefore.products.map((p: any) => [p.id, p.quantity]));
    assert.equal(stockAfterDraft.movements.length, stockBefore.movements.length, 'a draft never writes a movement');
    assert.equal(stockAfterDraft.purchaseInvoices.length, stockBefore.purchaseInvoices.length, 'a draft is not an invoice');

    // ---- step 5: an authorized user receives it ------------------------
    const receipt = await owner.call(`/api/intake/documents/${firstId}/receipt`, 'POST', { draftHash: draft.draftHash }, 'intake-receipt-1');
    assert.equal(receipt.status, 201, JSON.stringify(receipt.body));
    assert.equal(receipt.body.status, 'posted', JSON.stringify(receipt.body));
    assert.equal(receipt.body.invoice.invoiceNumber, 'INV-7781');
    assert.equal(receipt.body.invoice.netTotal, 864);

    const afterPost = (await owner.call('/api/inventory/data')).body;
    const chips = afterPost.products.find((p: any) => p.id === 'PRD-CHIPS');
    const chitos = afterPost.products.find((p: any) => p.id === 'PRD-CHITOS');
    assert.equal(chips.quantity, 120, 'stock moved exactly once, by the drafted quantity');
    assert.equal(chitos.quantity, 48);
    assert.equal(afterPost.purchaseInvoices.length, 1);
    assert.ok(afterPost.auditLogs.length >= 1, 'the domain engine wrote an audit log');

    // ---- step 6: receiving twice is impossible -------------------------
    const again = await owner.call(`/api/intake/documents/${firstId}/receipt`, 'POST', {}, 'intake-receipt-2');
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'already_posted');
    // the idempotent replay of the SAME key returns the original result
    const replay = await owner.call(`/api/intake/documents/${firstId}/receipt`, 'POST', { draftHash: draft.draftHash }, 'intake-receipt-1');
    assert.equal(replay.body.status, 'posted');
    assert.equal((await owner.call('/api/inventory/data')).body.products.find((p: any) => p.id === 'PRD-CHIPS').quantity, 120);
    assert.equal((await owner.call('/api/inventory/data')).body.purchaseInvoices.length, 1);

    // ---- step 7: the second page is a separate document and still open -
    const stillOpen = (await owner.call(`/api/intake/documents/${secondId}`)).body.document;
    assert.equal(stillOpen.id, secondId);
    assert.equal(stillOpen.status, 'needs_review');
  });

  test('a duplicate invoice number is blocked, and the domain engine refuses it too', async () => {
    const { browser } = await signupStore('intake-dup@store.test', 'متجر التكرار');
    await importSeedData(browser, intakeCatalog());

    const upload = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'dup-up-1');
    const id = upload.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'dup-edit-1');
    const draft = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'dup-draft-1');
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.equal((await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'dup-receipt-1')).status, 201);

    // The same invoice number, uploaded as a DIFFERENT file (different bytes).
    const sameInvoiceDifferentBytes = await browser.call(
      '/api/intake/documents', 'POST',
      textFile(`${INVOICE_PAGE_ONE}\nملاحظة: نسخة ثانية`, 'copy.txt'),
      'dup-up-2',
    );
    assert.equal(sameInvoiceDifferentBytes.status, 201);
    const duplicateDoc = sameInvoiceDifferentBytes.body.document;
    const codes = duplicateDoc.review.blockers.map((issue: any) => issue.code);
    assert.ok(codes.includes('DUPLICATE_INVOICE_NUMBER'), JSON.stringify(codes));

    const blocked = await browser.call(`/api/intake/documents/${duplicateDoc.id}/draft`, 'POST', {}, 'dup-draft-2');
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'draft_incomplete');
    assert.ok(blocked.body.blockers.some((issue: any) => issue.code === 'DUPLICATE_INVOICE_NUMBER'));
  });

  test('uploading the same bytes twice is flagged as a duplicate document', async () => {
    const { browser } = await signupStore('intake-bytes@store.test', 'متجر نفس الملف');
    await importSeedData(browser, intakeCatalog());

    const file = textFile(INVOICE_PAGE_ONE, 'same.txt');
    const first = await browser.call('/api/intake/documents', 'POST', file, 'same-up-1');
    assert.equal(first.status, 201);
    const second = await browser.call('/api/intake/documents', 'POST', file, 'same-up-2');
    assert.equal(second.status, 201);
    const codes = second.body.document.review.blockers.map((issue: any) => issue.code);
    assert.ok(codes.includes('DUPLICATE_DOCUMENT'), JSON.stringify(codes));
  });

  test('role gates: viewer cannot upload or review, staff cannot receive', async () => {
    const { browser: owner, tenantId } = await signupStore('intake-roles@store.test', 'متجر صلاحيات الفواتير');
    await importSeedData(owner, intakeCatalog());
    const { browser: staff } = await signupStore('intake-staff@store.test', 'متجر موظف');
    const { browser: viewer } = await signupStore('intake-viewer@store.test', 'متجر مشاهد');
    addMembership(staff, tenantId, 'intake-staff@store.test', 'staff');
    addMembership(viewer, tenantId, 'intake-viewer@store.test', 'viewer');

    assert.equal((await viewer.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'role-up-1')).status, 403);
    assert.equal((await viewer.call('/api/intake/documents')).status, 200, 'a viewer may read the list');

    const uploaded = await staff.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'role-up-2');
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const id = uploaded.body.document.id;

    assert.equal((await viewer.call(`/api/intake/documents/${id}/review`, 'POST', { corrections: [] }, 'role-edit-1')).status, 403);

    const reviewed = await staff.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'role-edit-2');
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
    const drafted = await staff.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'role-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));

    const forbidden = await staff.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'role-receipt-1');
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.code, 'forbidden');
    assert.equal((await owner.call('/api/inventory/data')).body.purchaseInvoices.length, 0, 'a rejected receipt wrote nothing');

    const received = await owner.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'role-receipt-2');
    assert.equal(received.status, 201, JSON.stringify(received.body));
  });

  test('tenant isolation: another store cannot read, review or receive the document', async () => {
    const { browser: owner } = await signupStore('intake-iso@store.test', 'متجر العزل');
    await importSeedData(owner, intakeCatalog());
    const uploaded = await owner.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'iso-up-1');
    const id = uploaded.body.document.id;

    const { browser: intruder } = await signupStore('intake-intruder@store.test', 'متجر آخر تماماً');
    assert.equal((await intruder.call('/api/intake/documents')).body.documents.length, 0, 'the list is tenant-scoped');
    assert.equal((await intruder.call(`/api/intake/documents/${id}`)).status, 404);
    assert.equal((await intruder.call(`/api/intake/documents/${id}/review`, 'POST', { corrections: [] }, 'iso-edit-1')).status, 404);
    assert.equal((await intruder.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'iso-draft-1')).status, 404);
    assert.equal((await intruder.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'iso-receipt-1')).status, 404);

    // The stored blob is unreachable too: the fake storage enforces the tenant
    // prefix of the object key, exactly like the storage RLS policy.
    const stored = [...db.storage.keys()].filter(key => key.includes(id));
    assert.equal(stored.length, 1);
    assert.ok(stored[0].startsWith(`documents/${db.tenants.find(t => t.name === 'متجر العزل')!.id}/intake/`));
  });

  test('a photo is refused honestly when no OCR provider is configured', async () => {
    const { browser } = await signupStore('intake-photo@store.test', 'متجر الصور');
    await importSeedData(browser, intakeCatalog());
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const response = await browser.call('/api/intake/documents', 'POST', {
      fileName: 'invoice.jpg',
      mimeType: 'image/jpeg',
      fileData: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    }, 'photo-up-1');
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.document.status, 'failed');
    assert.equal(response.body.document.candidate, null);
    assert.ok(response.body.document.review.blockers.some((issue: any) => issue.code === 'NOT_CONFIGURED'));
    // The file IS stored (so it can be processed once a provider exists).
    assert.ok([...db.storage.keys()].some(key => key.includes('invoice.jpg')));
    // And it cannot be drafted.
    assert.equal((await browser.call(`/api/intake/documents/${response.body.document.id}/draft`, 'POST', {}, 'photo-draft-1')).status, 409);

    const config = await browser.call('/api/intake/config');
    assert.equal(config.body.visionConfigured, false);
    /**
     * `ocr` is now a reading mode whenever an engine can actually run.
     *
     * This assertion used to pin `['spreadsheet','text']`, which encoded the defect:
     * the deployment listed no pixel reader even though an in-process OCR engine was
     * installed, and `describeOcrEngines` was never able to say otherwise because the
     * engine could not find its language model. The list is asserted by *membership*
     * rather than exact shape so it does not break wherever tesseract is absent:
     * what matters is that the config tells the truth about this deployment.
     */
    assert.ok(Array.isArray(config.body.readingModes));
    assert.ok(config.body.readingModes.includes('spreadsheet') && config.body.readingModes.includes('text'));
    assert.equal(
      config.body.readingModes.includes('ocr'),
      Boolean(config.body.ocrConfigured),
      'readingModes disagreed with the engine probe',
    );
  });

  test('an Excel price list is read for real and becomes a postable draft', async () => {
    const { browser } = await signupStore('intake-xlsx@store.test', 'متجر الإكسل');
    await importSeedData(browser, intakeCatalog());
    const file = xlsxFile([
      ['المورد:', 'شركة النور للتوزيع'],
      ['رقم الفاتورة:', 'INV-4400'],
      ['التاريخ:', '2026-12-02'],
      ['الصنف', 'الباركود', 'الكمية', 'عدد القطع بالكرتونة', 'سعر القطعة', 'الإجمالي'],
      ['شيبسي كبير ٥٠ جرام', '6221031001234', 2, 24, 5.5, 264],
      ['شيتوس جبنة ٤٠ جرام', '6221031001241', 1, 24, 4.25, 102],
    ]);
    const uploaded = await browser.call('/api/intake/documents', 'POST', file, 'xlsx-up-1');
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    assert.equal(uploaded.body.document.extraction.provider, 'spreadsheet');
    assert.deepEqual(uploaded.body.document.review.blockers, [], JSON.stringify(uploaded.body.document.review.blockers));
    // 48 × 5.50 + 24 × 4.25 = 264 + 102 = 366
    const drafted = await browser.call(`/api/intake/documents/${uploaded.body.document.id}/draft`, 'POST', {}, 'xlsx-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    assert.equal(drafted.body.document.draft.totals.netTotal, 366);
    const received = await browser.call(`/api/intake/documents/${uploaded.body.document.id}/receipt`, 'POST', {}, 'xlsx-receipt-1');
    assert.equal(received.status, 201, JSON.stringify(received.body));
    const data = (await browser.call('/api/inventory/data')).body;
    assert.equal(data.products.find((p: any) => p.id === 'PRD-CHIPS').quantity, 48);
    assert.equal(data.products.find((p: any) => p.id === 'PRD-CHITOS').quantity, 24);
  });

  test('a stale draft hash is refused before anything is written', async () => {
    const { browser } = await signupStore('intake-stale@store.test', 'متجر القديم');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'stale-up-1');
    const id = uploaded.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'stale-edit-1');
    await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'stale-draft-1');
    const stale = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', { draftHash: 'f'.repeat(64) }, 'stale-receipt-1');
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'stale_draft');
    assert.equal((await browser.call('/api/inventory/data')).body.purchaseInvoices.length, 0);
  });

  test('a correctly-keyed retry of a rejected receipt returns the ORIGINAL failure, and nothing else is invented', async () => {
    const { browser } = await signupStore('intake-retryfail@store.test', 'متجر إعادة المحاولة الفاشلة');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'rf-up-1');
    const id = uploaded.body.document.id;
    // Not drafted yet → the receipt is refused and NOT recorded as an operation.
    assert.equal((await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'rf-receipt-1')).status, 409);
    const operations = db.records.filter(row => row.collection === 'intakeOperations' && row.record_id === 'rf-receipt-1');
    assert.equal(operations.length, 0, 'a refused receipt must not be cached as a success-shaped replay');
    // Drafting now works, and the SAME key is still free to be used for real.
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'rf-edit-1');
    assert.equal((await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'rf-draft-1')).status, 200);
    const receipt = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'rf-receipt-1');
    assert.equal(receipt.status, 201, JSON.stringify(receipt.body));
    assert.equal(receipt.body.status, 'posted');
  });

  test('rejecting a document is terminal and cannot be received afterwards', async () => {
    const { browser } = await signupStore('intake-reject@store.test', 'متجر الإلغاء');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'rej-up-1');
    const id = uploaded.body.document.id;
    const rejected = await browser.call(`/api/intake/documents/${id}/reject`, 'POST', { reason: 'فاتورة مكررة يدوياً' }, 'rej-1');
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(rejected.body.status, 'rejected');
    assert.equal(rejected.body.document.rejectReason, 'فاتورة مكررة يدوياً');
    assert.equal((await browser.call(`/api/intake/documents/${id}/reject`, 'POST', {}, 'rej-2')).status, 409);
    assert.equal((await browser.call(`/api/intake/documents/${id}/review`, 'POST', { corrections: [] }, 'rej-3')).status, 409);
    assert.equal((await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'rej-4')).status, 409);
    // A rejected document does not block a later document with the same number.
    const again = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'retry.txt'), 'rej-up-2');
    assert.ok(!again.body.document.review.blockers.some((issue: any) => issue.code === 'DUPLICATE_INVOICE_NUMBER'));
  });

  test('two photos of one invoice become ONE document via the pages endpoint', async () => {
    const { browser } = await signupStore('intake-pages@store.test', 'متجر صفحتين');
    await importSeedData(browser, intakeCatalog());

    // Photo 1: header + the first two lines.
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'p1.txt'), 'pg-up-1');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const id = first.body.document.id;
    assert.equal(first.body.document.candidate.lines.length, 2);

    // Photo 2: the continuation page.
    const page2 = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(INVOICE_PAGE_TWO, 'p2.txt'), 'pg-add-1');
    assert.equal(page2.status, 200, JSON.stringify(page2.body));
    assert.equal(page2.body.pageIndex, 2, 'the first appended page is page 2');
    assert.equal(page2.body.linesAdded, 2);
    assert.equal(page2.body.document.source.pages.length, 1, 'one extra page is recorded');
    // ONE document, now with all four lines and the page-2 totals.
    const merged = page2.body.document;
    assert.equal(merged.candidate.lines.length, 4);
    assert.deepEqual(merged.candidate.lines.map((l: any) => l.index), [1, 2, 3, 4]);
    // Page boundaries are preserved: two lines on page 1, two on page 2.
    assert.deepEqual(merged.candidate.lines.map((l: any) => l.sourcePage), [1, 1, 2, 2]);
    assert.equal(merged.candidate.printed.netTotalCents, 148200, 'the continuation page supplied the totals');
    // Both lines from page 2 are still flagged as ambiguous (same duplicated name).
    assert.equal(merged.review.blockers.filter((i: any) => i.code === 'LINE_PRODUCT_AMBIGUOUS').length, 2);
    // Page 1's own signed URL still resolves, and the added page has one too.
    assert.ok(merged.originalUrl);

    // Resolve both ambiguous lines, draft, and receive — one invoice, one document.
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [
        { field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' },
        { field: 'line.productId', lineIndex: 4, value: 'PRD-CHIPS' },
        { field: 'line.quantity', lineIndex: 4, value: 24 },
      ],
    }, 'pg-edit-1');
    const drafted = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'pg-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    // 120x5.50 + 72x4.25 + 48x8.00 + 24x5.50 = 660 + 306 + 384 + 132 = 1482
    assert.equal(drafted.body.document.draft.totals.netTotal, 1482);
    assert.equal(drafted.body.document.draft.totals.totalPieces, 264);

    const receipt = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'pg-receipt-1');
    assert.equal(receipt.status, 201, JSON.stringify(receipt.body));
    const data = (await browser.call('/api/inventory/data')).body;
    assert.equal(data.purchaseInvoices.length, 1, 'one invoice for a two-page document');
    assert.equal(data.products.find((p: any) => p.id === 'PRD-CHIPS').quantity, 144);
    // The list still shows ONE document, not two.
    assert.equal((await browser.call('/api/intake/documents')).body.documents.length, 1);
  });

  test('adding a page invalidates an existing draft, and refuses the page itself', async () => {
    const { browser } = await signupStore('intake-pages2@store.test', 'متجر صفحات ثانية');
    await importSeedData(browser, intakeCatalog());
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'a.txt'), 'pg2-up-1');
    const id = first.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'pg2-edit-1');
    assert.equal((await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'pg2-draft-1')).status, 200);

    // Re-adding the SAME bytes as page 2 is refused.
    const sameBytes = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(INVOICE_PAGE_ONE, 'a.txt'), 'pg2-same-1');
    assert.equal(sameBytes.status, 409);
    assert.equal(sameBytes.body.code, 'duplicate_page');

    const added = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(INVOICE_PAGE_TWO, 'b.txt'), 'pg2-add-1');
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal(added.body.document.draft, null, 'a new page invalidates the old draft');
    assert.ok(added.body.document.draftInvalidatedAt);
  });

  test('an unreadable page is recorded without touching the candidate, status or draft', async () => {
    const { browser } = await signupStore('intake-pages3@store.test', 'متجر صفحة غير مقروءة');
    await importSeedData(browser, intakeCatalog());
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'u.txt'), 'pu-up-1');
    const id = first.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'pu-edit-1');
    const drafted = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'pu-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const before = drafted.body.document;

    // A page with no parsable invoice content at all.
    const blank = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile('شكراً لتعاملكم معنا', 'blank.txt'), 'pu-add-1');
    assert.equal(blank.status, 200, JSON.stringify(blank.body));
    const after = blank.body.document;
    assert.equal(blank.body.linesAdded, 0);
    assert.equal(after.candidate.lines.length, before.candidate.lines.length, 'lines unchanged');
    assert.deepEqual(after.candidate.printed, before.candidate.printed, 'totals unchanged');
    assert.equal(after.status, before.status, 'a useless page does not reopen a drafted document');
    assert.equal(after.draft?.totals.netTotal, before.draft?.totals.netTotal, 'the draft survives');
    assert.equal(after.source.pages.length, 1, 'the page is still filed for audit');
    assert.ok(after.review.warnings.some((i: any) => i.code === 'PAGE_UNREADABLE'));

    // And the invoice still posts normally afterwards.
    assert.equal((await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'pu-receipt-1')).status, 201);
  });

  test('the same page twice is refused even when it is not the original upload', async () => {
    const { browser } = await signupStore('intake-pages4@store.test', 'متجر صفحة مكررة');
    await importSeedData(browser, intakeCatalog());
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'd.txt'), 'pd-up-1');
    const id = first.body.document.id;
    assert.equal((await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(INVOICE_PAGE_TWO, 'd2.txt'), 'pd-add-1')).status, 200);
    // Second attempt with the SAME bytes: with a fresh key it must still be refused.
    const dup = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(INVOICE_PAGE_TWO, 'd2.txt'), 'pd-add-2');
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'duplicate_page');
    // The document kept exactly one extra page and four lines total.
    const doc = (await browser.call(`/api/intake/documents/${id}`)).body.document;
    assert.equal(doc.source.pages.length, 1);
    assert.equal(doc.candidate.lines.length, 4);
    // A closed document refuses pages outright.
    await browser.call(`/api/intake/documents/${id}/reject`, 'POST', { reason: 'اختبار' }, 'pd-rej-1');
    assert.equal((await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile('صفحة ثالثة', 'd3.txt'), 'pd-add-3')).status, 409);
  });

  test('a document cannot grow past the page cap', async () => {
    const { browser } = await signupStore('intake-pages5@store.test', 'متجر حد الصفحات');
    await importSeedData(browser, intakeCatalog());
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE, 'cap.txt'), 'cap-up-1');
    const id = first.body.document.id;
    let refused: any = null;
    for (let i = 2; i <= 12; i += 1) {
      const body = await browser.call(`/api/intake/documents/${id}/pages`, 'POST', textFile(`صفحة رقم ${i} بلا بيانات`, `cap${i}.txt`), `cap-add-${i}`);
      if (body.status !== 200) { refused = body; break; }
    }
    assert.ok(refused, 'appending eventually stops');
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, 'too_many_pages');
    const doc = (await browser.call(`/api/intake/documents/${id}`)).body.document;
    assert.equal(doc.source.pages.length, 9, 'page 1 + 9 appended pages = the cap');
  });

  test('a product deleted after drafting blocks the receipt instead of being silently re-created', async () => {
    const { browser } = await signupStore('intake-deleted@store.test', 'متجر صنف محذوف');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'del-up-1');
    const id = uploaded.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'del-edit-1');
    const drafted = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'del-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const draftHash = drafted.body.document.draft.draftHash;

    const beforeProducts = (await browser.call('/api/inventory/data')).body.products.length;
    // The product is deleted between drafting and receiving.
    const deleted = await browser.call('/api/inventory/products/PRD-CHIPS', 'DELETE', undefined, 'del-product-1');
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));

    const receipt = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', { draftHash }, 'del-receipt-1');
    assert.equal(receipt.status, 409, JSON.stringify(receipt.body));
    assert.equal(receipt.body.code, 'stale_draft');
    assert.ok(receipt.body.blockers.some((issue: any) => issue.details?.reason === 'deleted_after_draft'));

    const after = (await browser.call('/api/inventory/data')).body;
    // THE POINT: the engine's inline product auto-creation must not have run.
    assert.equal(
      after.products.filter((product: any) => product.id === 'PRD-CHIPS').length,
      0,
      'a deleted product must not be re-created from the draft description',
    );
    assert.equal(after.products.length, beforeProducts - 1);
    assert.equal(after.purchaseInvoices.length, 0, 'nothing was posted');
    // The document was returned to review, with its draft invalidated.
    const doc = (await browser.call(`/api/intake/documents/${id}`)).body.document;
    assert.equal(doc.status, 'needs_review');
    assert.equal(doc.draft, null);
  });

  test('an archived product blocks the receipt too', async () => {
    const { browser } = await signupStore('intake-archived@store.test', 'متجر صنف موقوف');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'arch-up-1');
    const id = uploaded.body.document.id;
    await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'arch-edit-1');
    await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'arch-draft-1');

    // Archive PRD-CHIPS through the existing product route.
    const archived = await browser.call('/api/inventory/products/PRD-CHIPS', 'PUT', { isArchived: true }, 'arch-product-1');
    assert.equal(archived.status, 200, JSON.stringify(archived.body));

    const receipt = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', {}, 'arch-receipt-1');
    assert.equal(receipt.status, 409, JSON.stringify(receipt.body));
    assert.equal(receipt.body.code, 'stale_draft');
    assert.equal((await browser.call('/api/inventory/data')).body.purchaseInvoices.length, 0);
  });

  test('upload header overrides validate the date and re-run supplier matching', async () => {
    const { browser } = await signupStore('intake-override@store.test', 'متجر التجاوزات');
    await importSeedData(browser, intakeCatalog());
    // A photo we cannot read, but the user types the header while uploading.
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const response = await browser.call('/api/intake/documents', 'POST', {
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      fileData: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      text: INVOICE_PAGE_ONE,
      fields: { supplierName: 'شركة النور للتوزيع', invoiceNumber: 'INV-5150', date: '01/12/2026' },
    }, 'ovr-up-1');
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const doc = response.body.document;
    assert.equal(doc.candidate.supplierName, 'شركة النور للتوزيع');
    assert.equal(doc.candidate.supplierId, 'SUP-NOUR', 'the override re-ran the supplier match');
    assert.equal(doc.candidate.invoiceNumber, 'INV-5150');
    assert.equal(doc.candidate.date, '2026-12-01', 'a day-first date was parsed, not stored raw');

    // Garbage date is rejected with a warning, and NOT stored raw.
    const bad = await browser.call('/api/intake/documents', 'POST', {
      fileName: 'photo2.jpg',
      mimeType: 'image/jpeg',
      fileData: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      text: INVOICE_PAGE_ONE,
      fields: { date: 'not a date at all' },
    }, 'ovr-up-2');
    assert.equal(bad.status, 201);
    assert.notEqual(bad.body.document.candidate.date, 'not a date at all');
    assert.ok(bad.body.document.review.warnings.some((issue: any) => issue.code === 'MISSING_DATE'));
  });

  test('a header correction with an impossible date is refused, not stored', async () => {
    const { browser } = await signupStore('intake-baddate@store.test', 'متجر تاريخ خاطئ');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'bd-up-1');
    const id = uploaded.body.document.id;
    const bad = await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'date', value: '31/02/2026' }],
    }, 'bd-edit-1');
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'invalid_date');
    // The stored document is untouched.
    const doc = (await browser.call(`/api/intake/documents/${id}`)).body.document;
    assert.equal(doc.candidate.date, '2026-12-01');
  });

  test('a valid date correction is stored as ISO', async () => {
    const { browser } = await signupStore('intake-gooddate@store.test', 'متجر تاريخ صحيح');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'gd-up-1');
    const id = uploaded.body.document.id;
    const ok = await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'date', value: '١٥/١١/٢٠٢٦' }],
    }, 'gd-edit-1');
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.document.candidate.date, '2026-11-15');
  });

  test('correcting a drafted document invalidates the draft instead of leaving stale totals', async () => {
    const { browser } = await signupStore('intake-invalidate@store.test', 'متجر إبطال المسودة');
    await importSeedData(browser, intakeCatalog());
    const uploaded = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'inval-up-1');
    const id = uploaded.body.document.id;
    const reviewed = await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'inval-edit-1');
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
    assert.equal(reviewed.body.document.status, 'reviewed');

    const drafted = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'inval-draft-1');
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const firstHash = drafted.body.document.draft.draftHash;
    assert.ok(firstHash);

    // A correction after drafting must invalidate it.
    const corrected = await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.quantity', lineIndex: 2, value: 24 }],
    }, 'inval-edit-2');
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
    assert.equal(corrected.body.draftInvalidated, true);
    assert.equal(corrected.body.document.draft, null, 'the stale draft is gone, not silently kept');
    assert.equal(corrected.body.document.draftHash, null);
    assert.equal(corrected.body.document.status, 'reviewed');

    // And the old hash can never be used to receive it.
    const staleReceipt = await browser.call(`/api/intake/documents/${id}/receipt`, 'POST', { draftHash: firstHash }, 'inval-receipt-1');
    assert.equal(staleReceipt.status, 409);
    assert.equal((await browser.call('/api/inventory/data')).body.purchaseInvoices.length, 0);

    // Re-drafting yields a NEW hash for the new content.
    const redrafted = await browser.call(`/api/intake/documents/${id}/draft`, 'POST', {}, 'inval-draft-2');
    assert.equal(redrafted.status, 200, JSON.stringify(redrafted.body));
    assert.notEqual(redrafted.body.document.draft.draftHash, firstHash);
    // 120 x 5.50 + 24 x 4.25 = 660 + 102 = 762
    assert.equal(redrafted.body.document.draft.totals.netTotal, 762);
  });

  test('a failed document with no candidate can be corrected by pasting text, then drafted', async () => {
    const { browser } = await signupStore('intake-reprocess@store.test', 'متجر إعادة المعالجة');
    await importSeedData(browser, intakeCatalog());
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const uploaded = await browser.call('/api/intake/documents', 'POST', {
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      fileData: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    }, 'repro-up-1');
    assert.equal(uploaded.body.document.status, 'failed');
    const id = uploaded.body.document.id;

    assert.equal((await browser.call(`/api/intake/documents/${id}/review`, 'POST', { corrections: [] }, 'repro-edit-0')).status, 409, 'nothing to correct yet');

    const reprocessed = await browser.call(`/api/intake/documents/${id}/reprocess`, 'POST', {
      text: INVOICE_PAGE_ONE,
    }, 'repro-retry-1');
    assert.equal(reprocessed.status, 200, JSON.stringify(reprocessed.body));
    assert.equal(reprocessed.body.status, 'needs_review');
    assert.equal(reprocessed.body.document.candidate.invoiceNumber, 'INV-7781');

    const reviewed = await browser.call(`/api/intake/documents/${id}/review`, 'POST', {
      corrections: [{ field: 'line.productId', lineIndex: 1, value: 'PRD-CHIPS' }],
    }, 'repro-edit-1');
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
    assert.deepEqual(reviewed.body.document.review.blockers, []);
  });

  test('upload validation: an idempotency key is required and a retry returns the same document', async () => {
    const { browser } = await signupStore('intake-keys@store.test', 'متجر المفاتيح');
    await importSeedData(browser, intakeCatalog());
    assert.equal((await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE))).status, 400);
    const first = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'key-up-1');
    assert.equal(first.status, 201);
    const retry = await browser.call('/api/intake/documents', 'POST', textFile(INVOICE_PAGE_ONE), 'key-up-1');
    assert.equal(retry.body.document.id, first.body.document.id, 'a retried upload does not create a second document');
    const total = db.records.filter(row => row.collection === 'intakeDocuments').length;
    assert.ok(total >= 1);
  });
});
