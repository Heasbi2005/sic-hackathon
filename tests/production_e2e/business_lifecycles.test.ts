/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TestServerInstance } from '../setup';
import { InventoryRepository } from '../../server/storage';
import { initUsers, resetUsersToDefault } from '../../server/userService';
import { exportInvoicesToExcel } from '../../src/utils/exportUtils';
import { buildInvoicePdfConfig } from '../../src/utils/pdfExport';

describe('Phase 3: Complete Business Lifecycles & Production User Journeys', { concurrency: 1 }, () => {
  let serverInstance: TestServerInstance;
  let baseUrl: string;
  let adminToken = '';

  before(async () => {
    process.env.NODE_ENV = 'test';
    serverInstance = await startTestServer();
    baseUrl = serverInstance.baseUrl;
  });

  after(async () => {
    await serverInstance.close();
  });

  beforeEach(async () => {
    InventoryRepository.resetToInitialData();
    resetUsersToDefault();

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
    });
    adminToken = (await adminLogin.json()).token;
  });

  // ==========================================================================
  // JOURNEY 1: FULL PROCUREMENT TO RETAIL DISTRIBUTION & REPORTING CYCLE
  // ==========================================================================
  test('User Journey 1: Procurement, WAC Reblending, Sales Dispatch, Reorder Alerting, and Reporting Export', async () => {
    // 1. Onboarding: Register Manufacturer Company
    const compRes = await fetch(`${baseUrl}/api/inventory/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'شركة دومتي للصناعات الغذائية',
        code: 'CMP-DOMTY',
        type: 'manufacturer',
        country: 'مصر',
      }),
    });
    assert.equal(compRes.status, 201);
    const { company } = await compRes.json();

    // 2. Register Sales Delegate
    const delRes = await fetch(`${baseUrl}/api/inventory/delegates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'كابتن حسام حسن',
        phone: '01019998877',
        companyName: company.name,
        companyId: company.id,
        route: 'خط مدينة نصر والقاهرة الجديدة',
      }),
    });
    assert.equal(delRes.status, 201);
    const { delegate } = await delRes.json();

    // 3. Register Supplier
    const supRes = await fetch(`${baseUrl}/api/inventory/suppliers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: company.name,
        phone: '0223456789',
        contactPerson: delegate.name,
      }),
    });
    assert.equal(supRes.status, 201);
    const { supplier } = await supRes.json();

    // 4. Create Initial Product: 20 units @ 10 EGP, Reorder threshold = 30
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'ساندوتش دومتي جبنة رومي',
        code: 'SKU-DOM-ROUMI',
        barcode: '6221111000999',
        brand: company.name,
        supplierId: supplier.id,
        supplierName: supplier.name,
        quantity: 20,
        costPrice: 10,
        salePrice: 15,
        minStockLimit: 30,
        piecesPerCarton: 12,
      }),
    });
    assert.equal(prodRes.status, 201);
    const { product } = await prodRes.json();
    assert.equal(product.status, 'low_stock'); // 20 <= 30

    // 5. Ingest Bulk Purchase Invoice: 80 units @ 15 EGP with 10% discount => 13.50 EGP net unit cost
    const pinvRes = await fetch(`${baseUrl}/api/inventory/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'PINV-E2E-DOMTY-001',
        supplierName: supplier.name,
        supplierId: supplier.id,
        delegateName: delegate.name,
        delegatePhone: delegate.phone,
        items: [
          {
            productId: product.id,
            pieces: 80,
            quantity: 80,
            quantityMode: 'pieces',
            cartons: 0,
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
        performedBy: 'أمين المستودع',
      }),
    });
    assert.equal(pinvRes.status, 201);

    // Verify stock & WAC reblending:
    // Stock: 20 + 80 = 100
    // WAC: (20 * 10 + 80 * 13.5) / 100 = 12.80 EGP
    const prodAfterBuy = InventoryRepository.getProductById(product.id)!;
    assert.equal(prodAfterBuy.quantity, 100);
    assert.equal(prodAfterBuy.costPrice, 12.8);
    assert.equal(prodAfterBuy.status, 'available'); // 100 > 30

    // 6. Sales Dispatch: Customer orders 75 pieces (Leaving 25 <= minStockLimit of 30)
    const sinvRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'SINV-E2E-CUST-001',
        customerName: 'سوبرماركت مترو ماركت',
        customerPhone: '01055554444',
        items: [
          {
            productId: product.id,
            pieces: 75,
            originalUnitPrice: 15,
            netUnitPrice: 15,
            lineNetTotal: 1125,
          },
        ],
        paymentStatus: 'paid',
        performedBy: 'مسؤول التوزيع الميداني',
      }),
    });
    assert.equal(sinvRes.status, 201);
    const { invoice: sinv } = await sinvRes.json();

    // Verify stock dropped to 25 and status transitioned back to 'low_stock'
    const prodAfterSale = InventoryRepository.getProductById(product.id)!;
    assert.equal(prodAfterSale.quantity, 25);
    assert.equal(prodAfterSale.status, 'low_stock');

    // 7. Verify Financial & Inventory Analytics
    const analyticsRes = await fetch(`${baseUrl}/api/inventory/analytics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(analyticsRes.status, 200);
    const body = await analyticsRes.json();
    const summary = body.summary || body.analytics?.summary || body.analytics;
    assert.ok(summary);
    assert.ok(summary.lowStockCount >= 1);
    assert.ok(summary.totalRevenue >= 1125);

    // 8. Generate PDF and Excel Report Configs
    const pdfConfig = buildInvoicePdfConfig({ type: 'stock_out', data: sinv });
    assert.equal(pdfConfig.documentNumber, 'SINV-E2E-CUST-001');
    assert.equal(pdfConfig.partyName, 'سوبرماركت مترو ماركت');

    // Verify export to excel executes cleanly
    assert.doesNotThrow(() => {
      exportInvoicesToExcel([
        {
          id: sinv.id,
          type: 'stock_out',
          invoiceNumber: sinv.invoiceNumber,
          date: sinv.date,
          partyName: sinv.customerName,
          partyPhone: sinv.customerPhone,
          itemsCount: sinv.itemsCount,
          totalPieces: sinv.totalPieces,
          grossSubtotal: sinv.subtotal,
          totalDiscount: sinv.totalDiscount,
          finalTotal: sinv.finalTotal,
          paymentStatus: sinv.paymentStatus,
          status: sinv.status,
          performedBy: sinv.performedBy,
        },
      ], 'test_e2e_journey1.xlsx');
    });
  });

  // ==========================================================================
  // JOURNEY 2: DAMAGED RETURNS, SUPPLIER DEBIT & AUDIT LEDGER TRAIL
  // ==========================================================================
  test('User Journey 2: Damaged Customer Returns, Quarantine, and Supplier Recovery Cycle', async () => {
    // 1. Create product with initial 40 pieces
    const prod = InventoryRepository.createProduct(
      { name: 'عصير دومتي أناناس 1 لتر', code: 'SKU-DOM-PINE', quantity: 40, costPrice: 12 },
      'admin'
    ).product!;

    // 2. Dispatch 20 units to customer
    InventoryRepository.createStockOutInvoice({
      invoiceNumber: 'SINV-E2E-PINE',
      customerName: 'هايبر ماركت الفرجاني',
      items: [{ productId: prod.id, pieces: 20, originalUnitPrice: 18, lineNetTotal: 360 }],
      performedBy: 'الكاشير',
    });
    assert.equal(InventoryRepository.getProductById(prod.id)?.quantity, 20);

    // 3. Customer returns 5 units (3 damaged, 2 resaleable)
    // 3a. Record 3 Damaged
    const damRetRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 3,
        reason: 'تهشم في العبوة أثناء الاستلام',
        disposition: 'damaged',
        party: 'هايبر ماركت الفرجاني',
        originalReference: 'SINV-E2E-PINE',
      }),
    });
    assert.equal(damRetRes.status, 200);

    // 3b. Record 2 Resaleable
    const resRetRes = await fetch(`${baseUrl}/api/inventory/returns/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 2,
        reason: 'طلب العميل تخفيض الكمية',
        disposition: 'resaleable',
        party: 'هايبر ماركت الفرجاني',
        originalReference: 'SINV-E2E-PINE',
      }),
    });
    assert.equal(resRetRes.status, 200);

    let checkProd = InventoryRepository.getProductById(prod.id)!;
    // Active stock: 20 + 2 (resaleable) = 22
    assert.equal(checkProd.quantity, 22);
    // Damaged quarantine: 3
    assert.equal(checkProd.damagedQuantity, 3);

    // 4. Return damaged items to manufacturer for credit/refund
    const suppRetRes = await fetch(`${baseUrl}/api/inventory/returns/supplier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productId: prod.id,
        quantity: 3,
        reason: 'عيوب صناعة وتلف مغلفات',
        party: 'شركة دومتي للأغذية',
        supplierName: 'شركة دومتي للأغذية',
        performedBy: 'أمين المستودع',
      }),
    });
    assert.equal(suppRetRes.status, 200);

    // 5. Verify movements ledger has complete audit trail
    const movements = InventoryRepository.getFullData().movements;
    const prodMovements = movements.filter(m => m.productId === prod.id);
    assert.ok(prodMovements.some(m => m.type === 'stock_out'));
    assert.ok(prodMovements.some(m => m.type === 'customer_return'));
    assert.ok(prodMovements.some(m => m.type === 'supplier_return'));
  });

  // ==========================================================================
  // JOURNEY 3: PHYSICAL AUDIT RECONCILIATION & GOVERNANCE CYCLE
  // ==========================================================================
  test('User Journey 3: Periodic Physical Inventory Audit, Discrepancy Reconciliation & Ledger Alignment', async () => {
    // 1. Setup 2 products: Product 1 has shortage, Product 2 has surplus
    const p1 = InventoryRepository.createProduct(
      { name: 'شاي ليبتون ناعم 100 فتلة', code: 'SKU-LIPTON-100', quantity: 60, costPrice: 45 },
      'admin'
    ).product!;
    const p2 = InventoryRepository.createProduct(
      { name: 'شاي ليبتون ناعم 25 فتلة', code: 'SKU-LIPTON-25', quantity: 40, costPrice: 15 },
      'admin'
    ).product!;

    // 2. Committee conducts physical audit:
    // p1 expected: 60, counted: 55 (shortage of 5, valuation diff = -225)
    // p2 expected: 40, counted: 44 (surplus of 4, valuation diff = +60)
    const auditRes = await fetch(`${baseUrl}/api/inventory/audits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: 'محضر جرد الربع الأول 2026',
        auditDate: new Date().toISOString(),
        periodType: 'quarterly',
        conductedBy: 'لجنة الجرد والمراجعة السنوية',
        items: [
          {
            productId: p1.id,
            productCode: p1.code,
            productName: p1.name,
            unit: 'قطعة',
            expectedQuantity: 60,
            countedQuantity: 55,
            difference: -5,
            unitCost: 45,
            valuationDifference: -225,
            status: 'shortage',
          },
          {
            productId: p2.id,
            productCode: p2.code,
            productName: p2.name,
            unit: 'قطعة',
            expectedQuantity: 40,
            countedQuantity: 44,
            difference: 4,
            unitCost: 15,
            valuationDifference: 60,
            status: 'surplus',
          },
        ],
        totalShortagePieces: 5,
        totalSurplusPieces: 4,
        netPiecesDifference: -1,
        totalShortageValuation: 225,
        totalSurplusValuation: 60,
        netValuationDifference: -165,
        performedBy: 'م/ وائل بهنسي',
      }),
    });

    assert.equal(auditRes.status, 201);
    const { audit } = await auditRes.json();
    assert.equal(audit.status, 'draft');

    // 3. Confirm the Audit
    const confirmRes = await fetch(`${baseUrl}/api/inventory/audits/${audit.id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(confirmRes.status, 200);

    // 4. Verify stock levels were updated to match counted reality
    assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 55);
    assert.equal(InventoryRepository.getProductById(p2.id)?.quantity, 44);

    // 5. Verify system audit log was created
    const logsRes = await fetch(`${baseUrl}/api/inventory/audit-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(logsRes.status, 200);
    const { logs } = await logsRes.json();
    assert.ok(logs.some((l: any) => l.action.includes('AUDIT')));
  });
});
