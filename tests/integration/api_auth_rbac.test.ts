/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TestServerInstance } from '../setup';
import { InventoryRepository } from '../../server/storage';
import { initUsers, recordSuccessfulLogin, UserService } from '../../server/userService';

describe('Phase 2: API End-to-End Component Wiring & RBAC Integration Tests', { concurrency: 1 }, () => {
  let serverInstance: TestServerInstance;
  let baseUrl: string;

  before(async () => {
    process.env.NODE_ENV = 'test';
    serverInstance = await startTestServer();
    baseUrl = serverInstance.baseUrl;
  });

  after(async () => {
    await serverInstance.close();
  });

  beforeEach(() => {
    InventoryRepository.resetToInitialData();
    initUsers();
    recordSuccessfulLogin('127.0.0.1');
    recordSuccessfulLogin('::1');
  });

  // ==========================================================================
  // AUTHENTICATION LIFECYCLE & COOKIE/BEARER WIRING
  // ==========================================================================
  describe('Authentication Boundary & Token Transport', () => {
    test('Unauthenticated requests to protected inventory endpoints are rejected with 401', async () => {
      const res = await fetch(`${baseUrl}/api/inventory/products`);
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.authenticated, false);
      assert.ok(data.error?.includes('غير مصرح بالدخول'));
    });

    test('Login with invalid credentials returns 400 or 401 with informative error', async () => {
      // 1. Missing credentials -> 400
      const missingRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin' }),
      });
      assert.equal(missingRes.status, 400);

      // 2. Wrong password -> 401
      const wrongRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'WrongPassword123' }),
      });
      assert.equal(wrongRes.status, 401);
      const data = await wrongRes.json();
      assert.equal(data.success, false);
      assert.ok(data.error?.includes('غير صحيحة'));
    });

    test('Admin login sets HttpOnly cookie and returns token and user data without credentials', async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.ok(data.token);
      assert.equal(data.user.role, 'admin');
      assert.equal('hash' in data.user, false);
      assert.equal('salt' in data.user, false);

      const setCookie = res.headers.get('set-cookie');
      assert.ok(setCookie);
      assert.ok(setCookie.includes('inventory_session='));
      assert.ok(setCookie.includes('HttpOnly'));
    });

    test('GET /api/auth/me verifies session via Bearer header and Cookie', async () => {
      // Login first to get token
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
      });
      const loginData = await loginRes.json();
      const token = loginData.token;

      // 1. Via Authorization Bearer Header
      const headerRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(headerRes.status, 200);
      const headerData = await headerRes.json();
      assert.equal(headerData.authenticated, true);
      assert.equal(headerData.user.username, 'admin');

      // 2. Via Cookie Header
      const cookieRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: `inventory_session=${token}` },
      });
      assert.equal(cookieRes.status, 200);
      const cookieData = await cookieRes.json();
      assert.equal(cookieData.authenticated, true);
      assert.equal(cookieData.user.username, 'admin');
    });

    test('Logout invalidates the session token immediately across the system', async () => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
      });
      const { token } = await loginRes.json();

      // Logout request
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(logoutRes.status, 200);

      // Verify token is no longer valid
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const meData = await meRes.json();
      assert.equal(meData.authenticated, false);

      // Verify protected route rejects the revoked token with 401
      const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(prodRes.status, 401);
    });
  });

  // ==========================================================================
  // RBAC PERMISSION ENFORCEMENT (ADMIN VS VIEWER)
  // ==========================================================================
  describe('RBAC Authorization Boundary (Admin vs Viewer)', () => {
    let viewerToken = '';
    let adminToken = '';

    before(async () => {
      // Login Admin
      const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
      });
      adminToken = (await adminLogin.json()).token;

      // Login Viewer
      const viewerLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'viewer', password: 'Viewer@2026!' }),
      });
      viewerToken = (await viewerLogin.json()).token;
    });

    test('Viewer CAN read inventory, analytics, companies, and products', async () => {
      const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      assert.equal(prodRes.status, 200);
      const prodData = await prodRes.json();
      assert.equal(prodData.success, true);
      assert.ok(Array.isArray(prodData.products));

      const analyticsRes = await fetch(`${baseUrl}/api/inventory/analytics`, {
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      assert.equal(analyticsRes.status, 200);
    });

    test('Viewer CANNOT execute Admin-only write operations and receives 403 Forbidden', async () => {
      // 1. Cannot create product
      const createProdRes = await fetch(`${baseUrl}/api/inventory/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${viewerToken}`,
        },
        body: JSON.stringify({
          name: 'منتج غير مصرح به',
          code: 'SKU-UNAUTH-01',
          quantity: 10,
        }),
      });
      assert.equal(createProdRes.status, 403);
      const createData = await createProdRes.json();
      assert.equal(createData.success, false);
      assert.ok(createData.error?.includes('Admin'));

      // 2. Cannot record stock-in
      const stockInRes = await fetch(`${baseUrl}/api/inventory/stock-in`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${viewerToken}`,
        },
        body: JSON.stringify({
          productId: 'PRD-001',
          quantity: 10,
        }),
      });
      assert.equal(stockInRes.status, 403);

      // 3. Cannot adjust stock
      const adjustRes = await fetch(`${baseUrl}/api/inventory/adjustment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${viewerToken}`,
        },
        body: JSON.stringify({
          productId: 'PRD-001',
          newQuantity: 50,
          reason: 'محاولة تعديل رصيد بدون صلاحية',
        }),
      });
      assert.equal(adjustRes.status, 403);

      // 4. Cannot manage users
      const usersRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      assert.equal(usersRes.status, 403);
    });

    test('Admin CAN execute write operations successfully', async () => {
      const createProdRes = await fetch(`${baseUrl}/api/inventory/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: 'بسكويت شوكولاتة معتمد',
          code: 'SKU-AUTH-ADMIN-01',
          quantity: 50,
          costPrice: 8,
          salePrice: 10,
        }),
      });
      assert.equal(createProdRes.status, 201);
      const data = await createProdRes.json();
      assert.equal(data.success, true);
      assert.equal(data.product.code, 'SKU-AUTH-ADMIN-01');
    });
  });
});
