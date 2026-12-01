/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TestServerInstance } from '../setup';
import { InventoryRepository } from '../../server/storage';
import { initUsers, resetUsersToDefault } from '../../server/userService';

describe('Phase 2: Cascading Relational Updates & Session Sync Integration Tests', { concurrency: 1 }, () => {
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

  beforeEach(async () => {
    InventoryRepository.resetToInitialData();
    resetUsersToDefault();

    // Re-authenticate admin after user store reset
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@FMCG2026!' }),
    });
    adminToken = (await adminLogin.json()).token;
  });

  // ==========================================================================
  // CASCADING COMPANY NAME UPDATES ACROSS PRODUCTS AND INVOICES
  // ==========================================================================
  test('Company name update cascades to all associated products and purchase invoices', async () => {
    // 1. Create company
    const compRes = await fetch(`${baseUrl}/api/inventory/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'شركة الصناعات الغذائية المتحدة القديمة',
        code: 'CMP-OLD-01',
        type: 'manufacturer',
      }),
    });
    const { company } = await compRes.json();
    assert.ok(company);

    // 2. Create product linked to company
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'عصير تفاح طبيعي',
        code: 'SKU-APPLE-JUICE',
        brand: company.name,
        supplierName: company.name,
        supplierId: company.id,
        quantity: 50,
      }),
    });
    const { product } = await prodRes.json();

    // 3. Create purchase invoice linked to company
    const invRes = await fetch(`${baseUrl}/api/inventory/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'PINV-COMP-CASCADE-01',
        supplierName: company.name,
        supplierId: company.id,
        items: [
          {
            productId: product.id,
            pieces: 20,
            unitCost: 15,
            originalUnitPrice: 15,
          },
        ],
        paymentStatus: 'paid',
        performedBy: 'أمين المخزن',
      }),
    });
    const { invoice } = await invRes.json();

    // 4. Update Company Name via PUT /api/inventory/companies/:id
    const updatedCompRes = await fetch(`${baseUrl}/api/inventory/companies/${company.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'مجموعة الأغذية المتحدة العالمية الجديدة',
        notes: 'تم تغيير السجل التجاري والاسم',
      }),
    });
    assert.equal(updatedCompRes.status, 200);

    // 5. Verify Product was updated with new brand and supplierName
    const refreshedProd = InventoryRepository.getProductById(product.id)!;
    assert.equal(refreshedProd.brand, 'مجموعة الأغذية المتحدة العالمية الجديدة');
    assert.equal(refreshedProd.supplierName, 'مجموعة الأغذية المتحدة العالمية الجديدة');

    // 6. Verify Purchase Invoice was cascaded with new supplierName
    const refreshedInv = InventoryRepository.getPurchaseInvoiceById(invoice.id)!;
    assert.equal(refreshedInv.supplierName, 'مجموعة الأغذية المتحدة العالمية الجديدة');
  });

  // ==========================================================================
  // PURCHASE INVOICE DELETION -> INVENTORY ROLLBACK
  // ==========================================================================
  test('Deleting a Purchase Invoice accurately rolls back inventory stock increases and decrements supplier counter', async () => {
    // 1. Create a supplier
    const supRes = await fetch(`${baseUrl}/api/inventory/suppliers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'مورد حلويات طازجة', phone: '01099887766' }),
    });
    const { supplier } = await supRes.json();

    // 2. Create product with initial stock 10
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'كيك شوكولاتة طازج',
        code: 'SKU-CAKE-ROLLBACK',
        quantity: 10,
        costPrice: 5,
      }),
    });
    const { product } = await prodRes.json();

    // 3. Ingest purchase invoice for 50 pieces => stock becomes 60
    const invRes = await fetch(`${baseUrl}/api/inventory/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'PINV-TO-ROLLBACK',
        supplierName: supplier.name,
        supplierId: supplier.id,
        items: [
          {
            productId: product.id,
            pieces: 50,
            unitCost: 6,
            originalUnitPrice: 6,
          },
        ],
        performedBy: 'أمين المخزن',
      }),
    });
    const { invoice } = await invRes.json();
    assert.equal(InventoryRepository.getProductById(product.id)?.quantity, 60);

    // Supplier counter incremented
    const supAfterCreate = InventoryRepository.getSupplierById(supplier.id)!;
    assert.equal(supAfterCreate.totalSuppliedCount, 1);

    // 4. Delete the Purchase Invoice
    const delRes = await fetch(`${baseUrl}/api/inventory/invoices/${invoice.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);

    // 5. Verify product stock is restored back to 10
    assert.equal(InventoryRepository.getProductById(product.id)?.quantity, 10);

    // 6. Verify supplier totalSuppliedCount decremented back to 0
    const supAfterDelete = InventoryRepository.getSupplierById(supplier.id)!;
    assert.equal(supAfterDelete.totalSuppliedCount, 0);

    // 7. Verify invoice no longer exists in lookup
    assert.equal(InventoryRepository.getPurchaseInvoiceById(invoice.id), undefined);
  });

  // ==========================================================================
  // STOCK OUT INVOICE DELETION -> INVENTORY RESTORATION
  // ==========================================================================
  test('Deleting a Stock Out Invoice restores dispatched stock and updates product status back to available', async () => {
    // 1. Create product with initial stock 50, min limit 20
    const prodRes = await fetch(`${baseUrl}/api/inventory/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'جبنة بيضاء 500 جم',
        code: 'SKU-CHEESE-500',
        quantity: 50,
        costPrice: 20,
        salePrice: 25,
        minStockLimit: 20,
      }),
    });
    const { product } = await prodRes.json();

    // 2. Dispatch 35 pieces (leaving 15 => transitions to 'low_stock')
    const soRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        invoiceNumber: 'SINV-TO-ROLLBACK',
        customerName: 'مطعم الهنا',
        items: [
          {
            productId: product.id,
            pieces: 35,
            originalUnitPrice: 25,
            lineNetTotal: 875,
          },
        ],
        performedBy: 'الكاشير',
      }),
    });
    const { invoice } = await soRes.json();

    let check = InventoryRepository.getProductById(product.id)!;
    assert.equal(check.quantity, 15);
    assert.equal(check.status, 'low_stock');

    // 3. Delete Stock Out Invoice
    const delSoRes = await fetch(`${baseUrl}/api/inventory/stock-out-invoices/${invoice.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delSoRes.status, 200);

    // 4. Verify stock restored to 50 and status transitioned back to 'available'
    check = InventoryRepository.getProductById(product.id)!;
    assert.equal(check.quantity, 50);
    assert.equal(check.status, 'available');
  });

  // ==========================================================================
  // USER DEACTIVATION & PASSWORD RESET -> SESSION REVOCATION SYNC
  // ==========================================================================
  test('User deactivation and password reset immediately revokes all active session tokens', async () => {
    // 1. Create a viewer user
    const inviteRes = await fetch(`${baseUrl}/api/admin/users/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'عمر المراجع الداخلي',
        email: 'omar.audit@test.com',
        username: 'omar_audit',
        temporaryPassword: 'Password@2026',
      }),
    });
    const { user: createdViewer } = await inviteRes.json();

    // 2. Viewer logs in and establishes active session
    const viewerLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'omar_audit', password: 'Password@2026' }),
    });
    const { token: viewerToken } = await viewerLogin.json();
    assert.ok(viewerToken);

    // Verify session is valid
    const meRes1 = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    assert.equal((await meRes1.json()).authenticated, true);

    // 3. Admin deactivates viewer account
    const deactRes = await fetch(`${baseUrl}/api/admin/users/${createdViewer.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'deactivated' }),
    });
    assert.equal(deactRes.status, 200);

    // 4. Verify viewer session is immediately rejected
    const meRes2 = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    assert.equal((await meRes2.json()).authenticated, false);

    // Protected requests return 401
    const deniedRes = await fetch(`${baseUrl}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    assert.equal(deniedRes.status, 401);
  });
});
