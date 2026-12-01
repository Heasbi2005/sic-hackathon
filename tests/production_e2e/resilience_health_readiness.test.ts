/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Phase 3: Production Resilience, Health Checks, Security Headers, and Rate Limiting
 * 
 * Tests system liveness & readiness probes (/health, /ready), external integration health,
 * security headers, malformed payload resilience, and brute-force login rate limiting (HTTP 429).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server/main';
import { InventoryRepository } from '../../server/storage';
import { UserService, createSession, resetUsersToDefault } from '../../server/userService';

describe('Phase 3: Production Readiness, Health Probes & Security Guardrails', () => {
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;

  before(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    resetUsersToDefault();
    InventoryRepository.resetToInitialData();

    const adminUser = UserService.authenticate('admin', 'Admin@FMCG2026!').user!;
    adminToken = createSession(adminUser);
  });

  test('Liveness Probe (/health and /api/health) returns 200 with uptime and timestamp', async () => {
    for (const endpoint of ['/health', '/api/health']) {
      const res = await fetch(`${baseUrl}${endpoint}`);
      assert.equal(res.status, 200, `Endpoint ${endpoint} must respond with 200 OK`);
      
      const data = await res.json();
      assert.equal(data.status, 'ok');
      assert.equal(typeof data.uptime, 'number');
      assert.ok(data.uptime >= 0);
      assert.ok(data.timestamp);
      assert.doesNotThrow(() => new Date(data.timestamp).toISOString());
    }
  });

  test('Readiness Probe (/ready and /api/ready) verifies DB & user state availability', async () => {
    for (const endpoint of ['/ready', '/api/ready']) {
      const res = await fetch(`${baseUrl}${endpoint}`);
      assert.equal(res.status, 200, `Endpoint ${endpoint} must respond with 200 OK`);
      
      const data = await res.json();
      assert.equal(data.ready, true);
      assert.equal(data.status, 'ready');
      assert.ok(data.storeName);
      assert.ok(typeof data.productsCount === 'number');
      assert.ok(typeof data.usersCount === 'number');
      assert.ok(data.usersCount >= 2, 'Default seeded users must be recognized by readiness probe');
    }
  });

  test('External Integration Probe: Google Sheets health check returns graceful status when disconnected', async () => {
    const res = await fetch(`${baseUrl}/api/integrations/sheets/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    // Regardless of whether an actual Google token is configured in the environment,
    // the system must never throw an unhandled 500 error or crash.
    assert.ok([200, 503].includes(res.status));
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.health);
    assert.ok(data.health.lastCheck);
    assert.ok(typeof data.health.connected === 'boolean');
  });

  test('Security Guardrails: Enforces security headers across responses', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);

    // Verify critical OWASP security headers
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('x-xss-protection'), '1; mode=block');
  });

  test('Payload Resilience: Gracefully handles malformed JSON without server crash', async () => {
    const rawMalformedJson = '{ "name": "منتج معطوب", "price": 100, '; // missing closing brace

    const res = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: rawMalformedJson,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(body.error.includes('Malformed JSON') || body.error.includes('غير صحيحة'));
  });

  test('Rate Limiter Guard: Blocks brute-force login attempts after 5 failures with HTTP 429', async () => {
    const bruteForceUsername = 'admin';
    const wrongPassword = 'WrongPassword-999!';

    // Submit 5 consecutive failed login attempts
    for (let i = 1; i <= 5; i++) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: bruteForceUsername, password: wrongPassword }),
      });

      if (i < 5) {
        assert.equal(res.status, 401, `Attempt ${i} should be 401 Unauthorized`);
      } else {
        // By the 5th or 6th attempt, the rate limiter locks the IP
        assert.ok([401, 429].includes(res.status));
      }
    }

    // Subsequent 6th attempt must be strictly locked out with HTTP 429 Too Many Requests
    const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: bruteForceUsername, password: wrongPassword }),
    });

    assert.equal(lockedRes.status, 429, 'Rate limiter must enforce HTTP 429 after threshold');
    const lockedBody = await lockedRes.json();
    assert.ok(lockedBody.error.includes('تم تجاوز عدد محاولات الدخول الخاطئة') || lockedBody.error.includes('مغلق مؤقتاً'));
  });
});
