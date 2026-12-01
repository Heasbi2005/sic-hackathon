/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TestServerInstance } from '../setup';
import { InventoryRepository } from '../../server/storage';
import { initUsers } from '../../server/userService';

describe('Phase 2: Stock Lifecycle Ripple Effects & State Propagation Integration Tests', { concurrency: 1 }, () => {
  let serverInstance: TestServerInstance;
  let baseUrl: string;
  let adminToken = '';

  before(async () => {
    process.env.NODE_ENV = 'test';
    serverInstance = await startTestServer();
    baseUrl = serverInstance.baseUrl;

    // Login Admin once for all integration requests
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
  // PURCHASE INVOICE -> STOCK & WAC RECALCULATION RIPPLE
  // ==========================================================================
  test('Purchase Invoice Ingestion accurately ripples to inventory stock, WAC recalculation, and movement ledger', async () => {
    // 1. Create a supplier
    const supRes = await fetch(`${baseUrl}/api/inventory/suppliers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'شركة جهينة للألبان', phone: '01011112222', city: 'السادس من أكتوبر' }),
    });
    const { supplier } = await supRes.json();
    assert.ok(supplier);
    assert.equal(supplier.totalSuppliedCount, 0);

    // 2. Create base product: 20 pieces @ 10 EGP
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'لبن جهينة كامل الدسم 1 لتر',
        code: 'SKU-JUH-MILK-1L',
        quantity: 20,
        costPrice: 10,
        minStockLimit: 25,
        supplierId: supplier.id,
        supplierName: supplier.name,
      }),
    });
    const { product: initialProd } = await prodRes.json();
    assert.equal(initialProd.quantity, 20);
    assert.equal(initialProd.costPrice, 10);
    assert.equal(initialProd.status, 'low_stock'); // 20 <= minStockLimit (25)

    // 3. Admin receives Purchase Invoice: 80 units @ 15 EGP with 10% discount => 13.50 EGP net unit cost
    const pinvRes = await fetch(`${baseUrl}/api/inventory/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'PINV-INTEG-001',
        supplierName: supplier.name,
        supplierId: supplier.id,
        date: new Date().toISOString(),
        items: [
          {
            productId: initialProd.id,
            productName: initialProd.name,
            productCode: initialProd.code,
            quantityMode: 'pieces',
            cartons: 0,
            pieces: 80,
            quantity: 80,
            piecesPerCarton: 12,
            unitCost: 15,
            originalUnitPrice: 15,
            discountType: 'percentage',
            discountValue: 10,
            discountPercentage: 10,
            discountAmount: 120,
            subtotalGross: 1200,
            subtotalNet: 1080,
            netUnitPrice: 13.5,
          },
        ],
        paymentStatus: 'paid',
        performedBy: 'أمين المستودع الرئيسي',
      }),
    });

    assert.equal(pinvRes.status, 201);
    const pinvData = await pinvRes.json();
    assert.equal(pinvData.success, true);

    // 4. Verify Product A state was updated via cache and API
    const updatedProdRes = await fetch(`${baseUrl}/api/inventory/products/${initialProd.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const { product: updatedProd } = await updatedProdRes.json();

    // Stock: 20 + 80 = 100
    assert.equal(updatedProd.quantity, 100);
    // Status transitioned: low_stock -> available (100 > 25)
    assert.equal(updatedProd.status, 'available');
    // WAC formula: (20 * 10 + 80 * 13.50) / 100 = (200 + 1080) / 100 = 12.80 EGP
    assert.equal(updatedProd.costPrice, 12.8);

    // 5. Verify Stock Movement ledger entry was created
    const dataRes = await fetch(`${baseUrl}/api/inventory/data`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const fullData = await dataRes.json();
    const movement = fullData.movements.find(
      (m: any) => m.productId === initialProd.id && m.type === 'stock_in'
    );
    assert.ok(movement);
    assert.equal(movement.quantity, 80);
    assert.equal(movement.newStock, 100);
    assert.equal(movement.reference, 'PINV-INTEG-001');

    // 6. Verify Supplier totalSuppliedCount incremented
    const updatedSup = fullData.suppliers.find((s: any) => s.id === supplier.id);
    assert.equal(updatedSup.totalSuppliedCount, 1);
  });

  // ==========================================================================
  // SALES DISPATCH -> STOCK DEDUCTION & LOW STOCK TRIGGER RIPPLE
  // ==========================================================================
  test('Sales Dispatch Invoice decrements inventory, transitions status to low_stock, and logs dispatch ledger', async () => {
    // 1. Seed product with 50 units, min limit 20
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'شاي العروسة 250 جم',
        code: 'SKU-AROSA-250',
        quantity: 50,
        costPrice: 20,
        wholesalePrice: 24,
        salePrice: 26,
        minStockLimit: 20,
      }),
    });
    const { product: prod } = await prodRes.json();

    // 2. Dispatch 35 units to Customer (Remaining should be 15, which is <= 20)
    const sinvRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'SINV-INTEG-900',
        customerName: 'سوبرماركت الأمانة',
        customerPhone: '01234567890',
        date: new Date().toISOString(),
        items: [
          {
            productId: prod.id,
            productName: prod.name,
            productCode: prod.code,
            pieces: 35,
            originalUnitPrice: 26,
            netUnitPrice: 26,
            lineNetTotal: 910,
          },
        ],
        paymentStatus: 'paid',
        performedBy: 'مسؤول المبيعات',
      }),
    });

    assert.equal(sinvRes.status, 201);

    // 3. Verify Product Stock decremented and Status updated to 'low_stock'
    const updatedProdRes = await fetch(`${baseUrl}/api/inventory/products/${prod.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const { product: updatedProd } = await updatedProdRes.json();
    assert.equal(updatedProd.quantity, 15);
    assert.equal(updatedProd.status, 'low_stock');

    // 4. Overdraft prevention check: attempting to dispatch 20 more units (when only 15 exist)
    const failOutRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'SINV-OVERDRAFT',
        customerName: 'عميل آخر',
        items: [
          {
            productId: prod.id,
            pieces: 20, // 20 > 15
            originalUnitPrice: 26,
            lineNetTotal: 520,
          },
        ],
        performedBy: 'الكاشير',
      }),
    });

    assert.equal(failOutRes.status, 400);
    const failData = await failOutRes.json();
    assert.equal(failData.success, false);
    assert.ok(failData.error?.includes('تتجاوز الرصيد المتاح'));

    // Verify stock remains intact at 15
    const checkProd = InventoryRepository.getProductById(prod.id);
    assert.equal(checkProd?.quantity, 15);
  });

  // ==========================================================================
  // CUSTOMER RETURNS RIPPLE (DAMAGED VS RESALEABLE)
  // ==========================================================================
  test('Customer Return: Resaleable items replenish saleable stock; Damaged items isolate into damagedQuantity', async () => {
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'زيت قلي 700 مل',
        code: 'SKU-OIL-700',
        quantity: 30,
        damagedQuantity: 0,
      }),
    });
    const { product: prod } = await prodRes.json();

    // 1. Damaged return: 4 pieces
    const damagedRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 4,
        reason: 'كسر بالغطاء وتسريب',
        disposition: 'damaged',
        party: 'سوبرماركت التحرير',
        performedBy: 'أمين المستودع',
      }),
    });
    assert.equal(damagedRes.status, 200);

    let check = InventoryRepository.getProductById(prod.id)!;
    // Saleable stock must NOT inflate: remains 30
    assert.equal(check.quantity, 30);
    // Damaged quarantine must receive 4 pieces
    assert.equal(check.damagedQuantity, 4);

    // 2. Resaleable return: 6 pieces
    const resaleableRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 6,
        reason: 'طلب العميل إلغاء الصنف الزائد',
        disposition: 'resaleable',
        party: 'سوبرماركت التحرير',
        performedBy: 'أمين المستودع',
      }),
    });
    assert.equal(resaleableRes.status, 200);

    check = InventoryRepository.getProductById(prod.id)!;
    // Saleable stock increases: 30 + 6 = 36
    assert.equal(check.quantity, 36);
    // Damaged remains 4
    assert.equal(check.damagedQuantity, 4);
  });

  // ==========================================================================
  // PHYSICAL AUDIT CONFIRMATION -> AUTOMATED ADJUSTMENT RIPPLE
  // ==========================================================================
  test('Audit Confirmation automatically generates discrepancy adjustment and realigns stock', async () => {
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'مكرونة الملكة 400 جم',
        code: 'SKU-MALIKA-400',
        quantity: 80,
        costPrice: 10,
      }),
    });
    const { product: prod } = await prodRes.json();

    // 1. Create Physical Audit draft with counted = 74 (shortage of 6)
    const auditRes = await fetch(`${baseUrl}/api/inventory/audits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: 'جرد قسم البقوليات والمكرونة',
        auditDate: new Date().toISOString(),
        periodType: 'monthly',
        conductedBy: 'لجنة الجرد السنوي',
        items: [
          {
            productId: prod.id,
            productCode: prod.code,
            productName: prod.name,
            unit: 'قطعة',
            expectedQuantity: 80,
            countedQuantity: 74,
            difference: -6,
            unitCost: 10,
            valuationDifference: -60,
            status: 'shortage',
          },
        ],
        totalShortagePieces: 6,
        totalSurplusPieces: 0,
        netPiecesDifference: -6,
        totalShortageValuation: 60,
        totalSurplusValuation: 0,
        netValuationDifference: -60,
        performedBy: 'رئيس لجنة الجرد',
      }),
    });

    assert.equal(auditRes.status, 201);
    const { audit } = await auditRes.json();
    assert.equal(audit.status, 'draft');

    // Before confirmation, stock is still 80
    assert.equal(InventoryRepository.getProductById(prod.id)?.quantity, 80);

    // 2. Confirm Audit
    const confirmRes = await fetch(`${baseUrl}/api/inventory/audits/${audit.id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(confirmRes.status, 200);

    // After confirmation, stock is updated to 74
    const updatedProd = InventoryRepository.getProductById(prod.id)!;
    assert.equal(updatedProd.quantity, 74);

    // Verify adjustment movement was recorded
    const movements = InventoryRepository.getFullData().movements;
    const adjMovement = movements.find(
      (m: any) => m.productId === prod.id && m.type === 'adjustment'
    );
    assert.ok(adjMovement);
    assert.equal(adjMovement.newStock, 74);
  });
});
