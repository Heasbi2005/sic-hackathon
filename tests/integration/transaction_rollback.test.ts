/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TestServerInstance } from '../setup';
import { InventoryRepository } from '../../server/storage';
import { initUsers } from '../../server/userService';

describe('Phase 2: Transactional Integrity & Multi-Component Rollback Integration Tests', { concurrency: 1 }, () => {
  let serverInstance: TestServerInstance;
  let baseUrl: string;
  let adminToken = '';

  before(async () => {
    process.env.NODE_ENV = 'test';
    serverInstance = await startTestServer();
    baseUrl = serverInstance.baseUrl;

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
    });
    adminToken = (await adminLogin.json()).token;
  });

  after(async () => {
    await serverInstance.close();
  });

  beforeEach(() => {
    InventoryRepository.resetToInitialData();
    initUsers();
  });

  // ==========================================================================
  // MULTI-ITEM PURCHASE INVOICE ATOMIC ROLLBACK
  // ==========================================================================
  test('Purchase Invoice: If item 3 is invalid, items 1 & 2 cleanly roll back with zero orphaned movements or stock increments', async () => {
    // 1. Create two valid products
    const p1 = InventoryRepository.createProduct(
      { name: 'عصير برتقال 1 لتر', code: 'SKU-ROLL-P1', quantity: 20, costPrice: 10 },
      'admin'
    ).product!;
    const p2 = InventoryRepository.createProduct(
      { name: 'عصير مانجو 1 لتر', code: 'SKU-ROLL-P2', quantity: 30, costPrice: 12 },
      'admin'
    ).product!;

    const initialMovementsCount = InventoryRepository.getFullData().movements.length;
    const initialInvoicesCount = InventoryRepository.getFullData().purchaseInvoices.length;

    // 2. Submit multi-item purchase invoice where item 3 has an invalid negative quantity
    const payload = {
      invoiceNumber: 'PINV-FAIL-TX-001',
      supplierName: 'شركة جهينة للصناعات الغذائية',
      items: [
        {
          productId: p1.id,
          productName: p1.name,
          productCode: p1.code,
          pieces: 50,
          quantity: 50,
          quantityMode: 'pieces' as const,
          unitCost: 11,
          originalUnitPrice: 11,
        },
        {
          productId: p2.id,
          productName: p2.name,
          productCode: p2.code,
          pieces: 40,
          quantity: 40,
          quantityMode: 'pieces' as const,
          unitCost: 13,
          originalUnitPrice: 13,
        },
        {
          productId: 'NON-EXISTENT-PROD-ID', // Will fail because item doesn't exist and has no valid name
          pieces: 0, // Invalid 0 quantity
          quantity: 0,
          quantityMode: 'pieces' as const,
          unitCost: 10,
          originalUnitPrice: 10,
        },
      ],
      performedBy: 'أمين المخزن',
    };

    const res = await fetch(`${baseUrl}/api/inventory/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.error);

    // 3. Verify Product 1 stock did NOT increase (must remain at 20)
    const checkP1 = InventoryRepository.getProductById(p1.id)!;
    assert.equal(checkP1.quantity, 20);
    assert.equal(checkP1.costPrice, 10);

    // 4. Verify Product 2 stock did NOT increase (must remain at 30)
    const checkP2 = InventoryRepository.getProductById(p2.id)!;
    assert.equal(checkP2.quantity, 30);
    assert.equal(checkP2.costPrice, 12);

    // 5. Verify NO orphaned stock movements were created in the ledger
    const movementsAfter = InventoryRepository.getFullData().movements;
    assert.equal(movementsAfter.length, initialMovementsCount);

    // 6. Verify NO partial invoice was saved
    const invoicesAfter = InventoryRepository.getFullData().purchaseInvoices;
    assert.equal(invoicesAfter.length, initialInvoicesCount);
  });

  // ==========================================================================
  // MULTI-ITEM SALES DISPATCH ATOMIC ROLLBACK
  // ==========================================================================
  test('Stock Out Invoice: If item 3 exceeds available stock, items 1 & 2 are not deducted and no movements persist', async () => {
    // 1. Create three products
    const p1 = InventoryRepository.createProduct(
      { name: 'تونة قطعة واحدة 185 جم', code: 'SKU-ROLL-OUT-1', quantity: 50, salePrice: 40 },
      'admin'
    ).product!;
    const p2 = InventoryRepository.createProduct(
      { name: 'تونة قطع 185 جم', code: 'SKU-ROLL-OUT-2', quantity: 40, salePrice: 35 },
      'admin'
    ).product!;
    const p3 = InventoryRepository.createProduct(
      { name: 'تونة مفتتة 140 جم', code: 'SKU-ROLL-OUT-3', quantity: 5, salePrice: 20 },
      'admin'
    ).product!;

    const initialMovementsCount = InventoryRepository.getFullData().movements.length;

    // 2. Submit multi-item stock-out invoice where item 3 requests 25 pieces (only 5 in stock)
    const dispatchPayload = {
      invoiceNumber: 'SINV-FAIL-OVERDRAFT-TX',
      customerName: 'سوبرماركت التوحيد',
      items: [
        {
          productId: p1.id,
          productName: p1.name,
          productCode: p1.code,
          pieces: 10, // Valid (10 <= 50)
          originalUnitPrice: 40,
          netUnitPrice: 40,
          lineNetTotal: 400,
        },
        {
          productId: p2.id,
          productName: p2.name,
          productCode: p2.code,
          pieces: 15, // Valid (15 <= 40)
          originalUnitPrice: 35,
          netUnitPrice: 35,
          lineNetTotal: 525,
        },
        {
          productId: p3.id,
          productName: p3.name,
          productCode: p3.code,
          pieces: 25, // INVALID: 25 > 5 (Overdraft)
          originalUnitPrice: 20,
          netUnitPrice: 20,
          lineNetTotal: 500,
        },
      ],
      performedBy: 'الكاشير',
    };

    const res = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(dispatchPayload),
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.error);
    assert.ok(data.error?.includes('تتجاوز الرصيد المتاح'));

    // 3. Verify items 1 and 2 were NOT deducted
    assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 50);
    assert.equal(InventoryRepository.getProductById(p2.id)?.quantity, 40);
    assert.equal(InventoryRepository.getProductById(p3.id)?.quantity, 5);

    // 4. Verify movement ledger was not touched
    const movementsAfter = InventoryRepository.getFullData().movements;
    assert.equal(movementsAfter.length, initialMovementsCount);

    // 5. Verify no stock out invoice was saved
    assert.equal(InventoryRepository.getStockOutInvoiceById('SINV-FAIL-OVERDRAFT-TX'), undefined);
  });

  // ==========================================================================
  // TRANSACTIONAL CONSISTENCY DURING REPEATED ATTEMPTS
  // ==========================================================================
  test('State remains strictly consistent after failed attempts followed by corrected transaction', async () => {
    const prod = InventoryRepository.createProduct(
      { name: 'مسحوق غسيل أوتوماتيك 3 كجم', code: 'SKU-DETERGENT-3KG', quantity: 20, costPrice: 80 },
      'admin'
    ).product!;

    // Failed attempt 1: Overdraft
    const failRes = await fetch(`${baseUrl}/api/inventory/stock-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 50, // 50 > 20
        customerName: 'فندق السلام',
        reference: 'OUT-FAIL-01',
      }),
    });
    assert.equal(failRes.status, 400);
    assert.equal(InventoryRepository.getProductById(prod.id)?.quantity, 20);

    // Success attempt 2: Corrected quantity within stock (5 pieces)
    const successRes = await fetch(`${baseUrl}/api/inventory/stock-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 5,
        customerName: 'فندق السلام',
        reference: 'OUT-SUCCESS-01',
      }),
    });
    assert.equal(successRes.status, 200);

    // Quantity decrements cleanly to exactly 15
    const checkProd = InventoryRepository.getProductById(prod.id)!;
    assert.equal(checkProd.quantity, 15);
  });
});
