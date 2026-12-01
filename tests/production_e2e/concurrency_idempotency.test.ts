/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Phase 3: Production Concurrency, Idempotency, and Multi-Actor Orchestration
 * 
 * Tests concurrent user operations, race-condition mitigation, duplicate-click
 * idempotency prevention, and multi-actor role boundary enforcement under simultaneous load.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server/main';
import { InventoryRepository } from '../../server/storage';
import { UserService, createSession, resetUsersToDefault } from '../../server/userService';
import { Product } from '../../src/types/inventory';

describe('Phase 3: Production Concurrency & Idempotency Orchestration', () => {
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let viewerToken: string;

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

    const viewerUser = UserService.authenticate('viewer', 'Viewer@2026!').user!;
    viewerToken = createSession(viewerUser);
  });

  test('Race Condition Guard: Concurrent stock-out requests competing for limited stock', async () => {
    // 1. Create a product with strictly 12 units available
    const productData: Partial<Product> = {
      name: 'شيبسي عائلي بالجبنة المتبلة 120جم',
      code: 'CHIPS-FAM-120G',
      category: 'سناكس وشيبسي',
      unit: 'قطعة',
      piecesPerCarton: 12,
      cartonPrice: 180,
      costPrice: 15,
      wholesalePrice: 20,
      salePrice: 22,
      quantity: 12,
      minStockLimit: 5,
    };
    const prodRes = InventoryRepository.createProduct(productData, 'admin');
    assert.ok(prodRes.success && prodRes.product);
    const productId = prodRes.product.id;

    // 2. Simulate two concurrent buyers (Actor A and Actor B) both trying to order 8 units simultaneously.
    // Total demand = 16 units, but warehouse only has 12 units!
    const orderPayloadA = {
      customerName: 'سوبرماركت التوحيد',
      items: [{ productId, pieces: 8, unitPrice: 20 }],
      paymentStatus: 'paid',
    };

    const orderPayloadB = {
      customerName: 'سوبرماركت النور',
      items: [{ productId, pieces: 8, unitPrice: 20 }],
      paymentStatus: 'paid',
    };

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(orderPayloadA),
      }),
      fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(orderPayloadB),
      }),
    ]);

    const statuses = [resA.status, resB.status];
    // Exactly one request must succeed (201) and one must be rejected (400)
    assert.ok(statuses.includes(201), 'One of the concurrent orders must succeed');
    assert.ok(statuses.includes(400), 'The conflicting concurrent order must be rejected');

    const successfulRes = resA.status === 201 ? resA : resB;
    const rejectedRes = resA.status === 400 ? resA : resB;

    const successData = await successfulRes.json();
    assert.ok(successData.success);
    assert.ok(successData.invoice);

    const rejectedData = await rejectedRes.json();
    assert.ok(rejectedData.error.includes('تتجاوز الرصيد المتاح'));

    // 3. Verify final stock is exactly 4 (12 - 8) and never negative or inconsistent
    const updatedProd = InventoryRepository.getProductById(productId)!;
    assert.equal(updatedProd.quantity, 4, 'Remaining stock must reflect exactly one deduction without over-selling');
  });

  test('Idempotency Guard: Duplicate Purchase Invoice submission prevents double-counting stock', async () => {
    // 1. Create a product with initial 10 units
    const prodRes = InventoryRepository.createProduct(
      {
        name: 'تونة صن شاين قطع 185جم',
        code: 'TUNA-SUN-185',
        category: 'معلبات',
        unit: 'قطعة',
        piecesPerCarton: 24,
        costPrice: 40,
        salePrice: 50,
        quantity: 10,
        minStockLimit: 5,
      },
      'admin'
    );
    const prod = prodRes.product!;

    // 2. Prepare purchase invoice payload with an explicit idempotency invoiceNumber
    const duplicateInvoiceNumber = 'PUR-IDEMP-TEST-999';
    const purchasePayload = {
      invoiceNumber: duplicateInvoiceNumber,
      supplierName: 'شركة الإسكندرية للأغذية المحفوظة',
      date: new Date().toISOString(),
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          pieces: 50,
          unitCost: 40,
          sellingPrice: 50,
        },
      ],
      paymentStatus: 'paid',
    };

    // First submission (User submits)
    const firstRes = await fetch(`${baseUrl}/api/inventory/purchase-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(purchasePayload),
    });
    assert.equal(firstRes.status, 201);
    const firstBody = await firstRes.json();
    assert.ok(firstBody.success);
    assert.equal(firstBody.invoice.invoiceNumber, duplicateInvoiceNumber);

    // Immediate duplicate submission (Double click or network retry)
    const secondRes = await fetch(`${baseUrl}/api/inventory/purchase-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(purchasePayload),
    });
    assert.equal(secondRes.status, 400);
    const secondBody = await secondRes.json();
    assert.ok(secondBody.error.includes('مسجل مسبقاً'));

    // 3. Verify stock only increased once (+50 from 10 = 60), not +100
    const finalProd = InventoryRepository.getProductById(prod.id)!;
    assert.equal(finalProd.quantity, 60, 'Stock must only be incremented once despite duplicate submissions');
  });

  test('Idempotency Guard: Duplicate Stock-Out Invoice submission prevents double-decrementing stock', async () => {
    // 1. Create a product with 100 units
    const prodRes = InventoryRepository.createProduct(
      {
        name: 'شاي العروسة ناعم 250جم',
        code: 'TEA-AROUSA-250G',
        category: 'مشروبات وبن',
        unit: 'قطعة',
        piecesPerCarton: 40,
        costPrice: 50,
        salePrice: 60,
        quantity: 100,
        minStockLimit: 10,
      },
      'admin'
    );
    const prod = prodRes.product!;

    // 2. Prepare stock-out invoice payload with an explicit idempotency invoiceNumber
    const duplicateInvoiceNumber = 'SOINV-IDEMP-TEST-777';
    const stockOutPayload = {
      invoiceNumber: duplicateInvoiceNumber,
      customerName: 'هايبر ماركت الفرجاني',
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          pieces: 30,
          unitPrice: 60,
        },
      ],
      paymentStatus: 'paid',
    };

    // First dispatch
    const firstRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(stockOutPayload),
    });
    assert.equal(firstRes.status, 201);

    // Duplicate dispatch with identical invoiceNumber
    const secondRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(stockOutPayload),
    });
    assert.equal(secondRes.status, 400);
    const secondBody = await secondRes.json();
    assert.ok(secondBody.error.includes('مسجل مسبقاً'));

    // 3. Verify stock only decremented by 30 (100 - 30 = 70), not 40
    const finalProd = InventoryRepository.getProductById(prod.id)!;
    assert.equal(finalProd.quantity, 70, 'Stock must only be deducted once');
  });

  test('Catalog Integrity: Concurrent product creation with identical SKU rejects duplication', async () => {
    const identicalCode = 'COLLISION-SKU-999';
    const payloadA = {
      name: 'بسكويت شوكولاتة فاخر - دفعة أ',
      code: identicalCode,
      category: 'حلويات وبسكويت',
      unit: 'علبة',
      costPrice: 10,
      salePrice: 15,
      quantity: 20,
    };

    const payloadB = {
      name: 'بسكويت شوكولاتة فاخر - دفعة ب',
      code: identicalCode,
      category: 'حلويات وبسكويت',
      unit: 'علبة',
      costPrice: 12,
      salePrice: 16,
      quantity: 30,
    };

    const [resA, resB] = await Promise.all([
      fetch(`${baseUrl}/api/inventory/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payloadA),
      }),
      fetch(`${baseUrl}/api/inventory/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payloadB),
      }),
    ]);

    const statuses = [resA.status, resB.status];
    assert.ok(statuses.includes(201), 'One product creation must succeed');
    assert.ok(statuses.includes(400), 'The colliding SKU must be rejected');

    // Confirm catalog contains exactly one product with this SKU
    const allProducts = InventoryRepository.getProducts();
    const matches = allProducts.filter(p => p.code === identicalCode);
    assert.equal(matches.length, 1, 'Exactly one product with the SKU should exist in storage');
  });

  test('Multi-Actor Concurrency & RBAC Isolation under Simultaneous Request Traffic', async () => {
    // Viewer tries to write while Admin writes and reads
    const adminActionPromise = fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'قهوة اسبريسو مطحونة 250جم',
        code: 'COFFEE-ESP-250',
        category: 'مشروبات وبن',
        costPrice: 70,
        salePrice: 95,
        quantity: 50,
      }),
    });

    const viewerUnauthorizedWritePromise = fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${viewerToken}`,
      },
      body: JSON.stringify({
        name: 'محاولة اختراق الصلاحيات',
        code: 'HACK-UNAUTH-001',
        category: 'عام',
        costPrice: 1,
        salePrice: 1,
        quantity: 1,
      }),
    });

    const viewerAuthorizedReadPromise = fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });

    const [adminRes, viewerWriteRes, viewerReadRes] = await Promise.all([
      adminActionPromise,
      viewerUnauthorizedWritePromise,
      viewerAuthorizedReadPromise,
    ]);

    // Admin write succeeds
    assert.equal(adminRes.status, 201);

    // Viewer write is strictly blocked with 403 Forbidden
    assert.equal(viewerWriteRes.status, 403);
    const viewerWriteBody = await viewerWriteRes.json();
    assert.equal(viewerWriteBody.success, false);
    assert.ok(viewerWriteBody.error.includes('Admin'));

    // Viewer read is allowed with 200 OK
    assert.equal(viewerReadRes.status, 200);
    const viewerReadBody = await viewerReadRes.json();
    assert.ok(Array.isArray(viewerReadBody.products));
  });
});
