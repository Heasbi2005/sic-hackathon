import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardAnalytics } from '../server/analytics/dashboard';
import { emptyDatabase } from '../server/inventoryRepository';
import { handleApi } from '../server/supabase/api';

describe('server/analytics/dashboard', () => {
  it('handles an empty tenant cleanly without NaN or fake figures', () => {
    const res = computeDashboardAnalytics({
      data: emptyDatabase(),
      dataVersion: 0,
      role: 'admin',
      range: '30d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    assert.equal(res.dataVersion, 0);
    assert.equal(res.salesActivity.invoicesCount.current, 0);
    assert.equal(res.salesActivity.invoicesCount.deltaPct, null);
    assert.equal(res.salesActivity.netSales.current, 0);
    assert.equal(res.salesActivity.netSales.deltaPct, null);
    assert.equal(res.inventorySummary.quantityInHand, 0);
    assert.equal(res.productDetails.allItems, 0);
    assert.equal(res.productDetails.aboveThresholdPct, 0);
    assert.deepEqual(res.topSellingItems, []);
    assert.ok(res.profitability);
    assert.equal(res.profitability?.revenue, 0);
  });

  it('computes partial/credit invoices, discounts, returns, and excludes cancelled docs', () => {
    const db = emptyDatabase();
    db.products = [
      {
        id: 'P1',
        code: 'SKU-1',
        barcode: '111',
        name: 'شيبسي عائلي',
        brand: 'شيبسي',
        category: 'مقرمشات',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 25,
        damagedQuantity: 3,
        minStockLimit: 10,
        costPrice: 10,
        salePrice: 15,
        location: 'A1',
        status: 'available',
        batches: [
          {
            id: 'B1',
            productId: 'P1',
            batchNumber: 'LOT-1',
            receivedQuantity: 5,
            remainingQuantity: 2,
            unitCost: 10,
            status: 'quarantine',
            createdAt: '2026-06-01T10:00:00Z',
          },
        ],
        createdAt: '2026-06-01T10:00:00Z',
        updatedAt: '2026-06-01T10:00:00Z',
      },
      {
        id: 'P2',
        code: 'SKU-2',
        barcode: '222',
        name: 'بيبسي كانز',
        brand: 'بيبسيكو',
        category: 'مشروبات',
        unit: 'قطعة',
        piecesPerCarton: 24,
        quantity: 5,
        minStockLimit: 10,
        costPrice: 8,
        salePrice: 12,
        location: 'A2',
        status: 'low_stock',
        createdAt: '2026-06-01T10:00:00Z',
        updatedAt: '2026-06-01T10:00:00Z',
      },
    ];

    db.stockOutInvoices = [
      {
        id: 'SO-1',
        invoiceNumber: 'INV-OUT-1',
        date: '2026-06-14T10:00:00Z',
        customerName: 'عميل أ',
        items: [
          {
            productId: 'P1',
            productName: 'شيبسي عائلي',
            unitMode: 'piece',
            piecesPerCarton: 12,
            quantityInput: 10,
            pieces: 10,
            originalUnitPrice: 15,
            discountPercentage: 0,
            discountValue: 0,
            netUnitPrice: 15,
            netTotal: 150,
            unitCostAtSale: 10,
          },
        ],
        subtotal: 150,
        totalLineDiscounts: 0,
        invoiceDiscountType: 'fixed',
        invoiceDiscountValue: 10,
        finalTotal: 140,
        initialPaidAmount: 40,
        amountPaid: 40,
        remainingAmount: 100,
        paymentStatus: 'partial',
        status: 'confirmed',
        createdAt: '2026-06-14T10:00:00Z',
      },
      {
        id: 'SO-2',
        invoiceNumber: 'INV-OUT-2',
        date: '2026-06-15T10:00:00Z',
        customerName: 'عميل ب',
        items: [
          {
            productId: 'P2',
            productName: 'بيبسي كانز',
            unitMode: 'piece',
            piecesPerCarton: 24,
            quantityInput: 5,
            pieces: 5,
            originalUnitPrice: 12,
            discountPercentage: 0,
            discountValue: 0,
            netUnitPrice: 12,
            netTotal: 60,
            unitCostAtSale: 8,
          },
        ],
        subtotal: 60,
        totalLineDiscounts: 0,
        invoiceDiscountType: 'fixed',
        invoiceDiscountValue: 0,
        finalTotal: 60,
        initialPaidAmount: 0,
        amountPaid: 0,
        remainingAmount: 60,
        paymentStatus: 'credit',
        status: 'confirmed',
        createdAt: '2026-06-15T10:00:00Z',
      },
      {
        id: 'SO-CANCELLED',
        invoiceNumber: 'INV-OUT-999',
        date: '2026-06-15T10:00:00Z',
        customerName: 'ملغاة',
        items: [],
        subtotal: 9999,
        totalLineDiscounts: 0,
        invoiceDiscountType: 'fixed',
        invoiceDiscountValue: 0,
        finalTotal: 9999,
        status: 'cancelled' as any,
        createdAt: '2026-06-15T10:00:00Z',
      },
    ];

    db.returns = [
      {
        id: 'RET-1',
        direction: 'customer',
        productId: 'P1',
        productName: 'شيبسي عائلي',
        quantity: 2,
        reason: 'تالف',
        disposition: 'damaged',
        performedBy: 'staff',
        timestamp: '2026-06-15T11:00:00Z',
        totalRefundAmount: 28,
        unitCostAtSale: 10,
        status: 'confirmed',
      },
    ];

    const res = computeDashboardAnalytics({
      data: db,
      dataVersion: 7,
      role: 'staff',
      range: '7d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    assert.equal(res.salesActivity.invoicesCount.current, 2);
    assert.equal(res.salesActivity.netSales.current, 172); // 140 + 60 - 28
    assert.equal(res.salesActivity.outstandingInvoices.count, 2);
    assert.equal(res.salesActivity.outstandingInvoices.amount, 160);
    assert.equal(res.salesActivity.customerReturns.count, 1);
    assert.equal(res.salesActivity.customerReturns.amount, 28);
    assert.equal(res.inventorySummary.quantityInHand, 30);
    assert.equal(res.inventorySummary.damagedAndQuarantinedQuantity, 5); // 3 damaged + 2 quarantine
    assert.equal(res.productDetails.allItems, 2);
    assert.equal(res.productDetails.lowStockItems, 1);
    assert.equal(res.productDetails.aboveThresholdPct, 50);
    assert.equal(res.topSellingItems[0].productId, 'P1');
    assert.equal(res.topSellingItems[0].netQuantitySold, 8); // 10 - 2
    assert.equal(res.topSellingItems[0].netRevenue, 112); // 140 - 28
    assert.ok(res.profitability);
    assert.equal(res.profitability?.revenue, 172);
    assert.equal(res.profitability?.cogs, 120); // (10*10 + 5*8) - 2*10
    assert.equal(res.profitability?.grossProfit, 52);
  });

  it('omits profitability server-side for viewer role', () => {
    const db = emptyDatabase();
    const res = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'viewer',
      range: '7d',
      now: new Date('2026-06-15T12:00:00Z'),
    });
    assert.equal('profitability' in res, false);
    assert.equal(res.profitability, undefined);
  });

  it('respects Africa/Cairo midnight boundary', () => {
    const db = emptyDatabase();
    // 2026-06-14T21:30:00Z is 2026-06-15T00:30:00+03:00 (Cairo DST) -> June 15 in Cairo!
    db.stockOutInvoices = [
      {
        id: 'SO-MIDNIGHT',
        invoiceNumber: 'INV-M1',
        date: '2026-06-14T21:30:00.000Z',
        items: [],
        subtotal: 100,
        totalLineDiscounts: 0,
        invoiceDiscountType: 'fixed',
        invoiceDiscountValue: 0,
        finalTotal: 100,
        status: 'confirmed',
        createdAt: '2026-06-14T21:30:00.000Z',
      },
    ];

    const res = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'admin',
      range: 'custom',
      from: '2026-06-15',
      to: '2026-06-15',
      now: new Date('2026-06-15T12:00:00Z'),
    });
    assert.equal(res.salesActivity.invoicesCount.current, 1);
    assert.equal(res.salesActivity.netSales.current, 100);
  });

  it('enforces tenant isolation on GET /api/analytics/dashboard via user JWT', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'user-a', email: 'a@example.com', user_metadata: { full_name: 'User A' } }), { status: 200 });
      }
      if (url.includes('/rest/v1/tenant_members')) {
        return new Response(JSON.stringify([{ tenant_id: 'tenant-a', role: 'viewer', tenants: { id: 'tenant-a', name: 'Store A', currency: 'EGP', expiry_alert_days: 60 } }]), { status: 200 });
      }
      if (url.includes('/rest/v1/app_state')) {
        return new Response(JSON.stringify({ version: 3 }), { status: 200 });
      }
      if (url.includes('/rest/v1/app_records')) {
        // Assert the query filters strictly by tenant-a, never tenant-b
        assert.ok(url.includes('tenant_id=eq.tenant-a'), `Expected tenant-a filter, got ${url}`);
        return new Response(JSON.stringify([
          {
            collection: 'stockOutInvoices',
            record_id: 'SO-A1',
            sort_key: 1,
            data: {
              id: 'SO-A1',
              invoiceNumber: 'A-1',
              date: '2026-06-15T10:00:00Z',
              items: [],
              subtotal: 500,
              totalLineDiscounts: 0,
              invoiceDiscountType: 'fixed',
              invoiceDiscountValue: 0,
              finalTotal: 500,
              status: 'confirmed',
              createdAt: '2026-06-15T10:00:00Z',
            },
          },
        ]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    try {
      const req = new Request('http://localhost/api/analytics/dashboard?range=custom&from=2026-06-15&to=2026-06-15', {
        method: 'GET',
        headers: { Cookie: 'sb_access_token=jwt-a; sb_tenant=tenant-a' },
      });
      const res = await handleApi(req, {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'anon-key',
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.dataVersion, 3);
      assert.equal(body.salesActivity.netSales.current, 500);
      assert.equal('profitability' in body, false); // viewer role omits profitability
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
