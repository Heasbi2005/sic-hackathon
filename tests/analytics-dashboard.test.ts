import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardAnalytics } from '../server/analytics/dashboard';
import { createInventoryRepository, emptyDatabase } from '../server/inventoryRepository';
import { handleApi } from '../server/supabase/api';
import { round2 } from '../src/utils/invoice';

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

  it('reconciles periodSeries, category sums, cash opening+in-out=closing, and prevents voucher double-counting', () => {
    const repo = createInventoryRepository(emptyDatabase());
    repo.updateSettings({
      storeName: 'متجر التطابق',
      openingBalance: { amount: 10000, asOfDate: '2026-05-01' },
      performedBy: 'admin',
    });

    const p1 = repo.createProduct(
      {
        name: 'عصير مانجو 1 لتر',
        code: 'JUI-1',
        barcode: '6220001',
        category: 'مشروبات',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 0,
        costPrice: 12,
        salePrice: 20,
        minStockLimit: 10,
        location: 'A1',
      },
      'admin'
    ).product!;

    const p2 = repo.createProduct(
      {
        name: 'بسكويت شوكولاتة',
        code: 'BIS-1',
        barcode: '6220002',
        category: '', // deliberately uncategorized
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 0,
        costPrice: 5,
        salePrice: 10,
        minStockLimit: 10,
        location: 'A2',
      },
      'admin'
    ).product!;

    // Purchase stock: 500 EGP paid immediately, 350 EGP credit
    repo.createPurchaseInvoice({
      supplierName: 'مورد الأغذية',
      date: '2026-06-02T09:00:00Z',
      paymentStatus: 'partial',
      paidAmount: 500,
      items: [
        { productId: p1.id, pieces: 50, unitCost: 12, salePrice: 20, expiryDate: '2027-01-01', batchNumber: 'B1' },
        { productId: p2.id, pieces: 50, unitCost: 5, salePrice: 10, expiryDate: '2027-01-01', batchNumber: 'B2' },
      ],
      performedBy: 'admin',
    });

    // Sale 1: 10 * 20 + 10 * 10 = 300, 100 paid upfront
    const s1 = repo.createStockOutInvoice({
      customerName: 'عميل النخبة',
      date: '2026-06-05T10:00:00Z',
      paymentStatus: 'partial',
      paidAmount: 100,
      items: [
        { productId: p1.id, pieces: 10, unitPrice: 20 },
        { productId: p2.id, pieces: 10, unitPrice: 10 },
      ],
      performedBy: 'admin',
    }).invoice!;

    // Linked payment voucher: 120 EGP collected (must NOT double count initial 100)
    repo.createPaymentVoucher({
      direction: 'IN',
      partyType: 'customer',
      partyName: 'عميل النخبة',
      linkedInvoiceId: s1.id,
      linkedInvoiceType: 'stock_out',
      amount: 120,
      paymentMethod: 'bank_transfer',
      date: '2026-06-08T12:00:00Z',
      performedBy: 'admin',
    });

    // Expense: 80 EGP
    repo.createExpense({
      date: '2026-06-10',
      categoryName: 'كهرباء ومياه',
      amount: 80,
      note: 'فاتورة يونيو',
      performedBy: 'admin',
    });

    const fullData = repo.getFullData();
    // Simulate a legacy product with blank category to verify uncategorized bucket reconciliation
    fullData.products = fullData.products.map(p => (p.id === p2.id ? { ...p, category: '' } : p));

    const res = computeDashboardAnalytics({
      data: fullData,
      dataVersion: 12,
      role: 'admin',
      range: '30d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    // Reconcile periodSeries sums against KPIs
    const sumField = (fn: (p: (typeof res.periodSeries)[number]) => number) =>
      round2(res.periodSeries.reduce((s, p) => s + fn(p), 0));

    assert.equal(sumField(p => p.netRevenue), res.executive.netRevenue.current);
    assert.equal(sumField(p => p.purchases), res.purchasesSummary.totalValue.current);
    assert.equal(sumField(p => p.expenses), res.expenses.total);
    assert.equal(sumField(p => p.cashIn), res.cashFlow.cashIn.current);
    assert.equal(sumField(p => p.cashOut), res.cashFlow.cashOut.current);
    assert.equal(sumField(p => p.netCashMovement), res.cashFlow.netCashMovement.current);
    assert.equal(sumField(p => p.grossProfit ?? 0), res.profitability?.grossProfit);

    // Cash opening + in - out == closing
    assert.equal(
      round2(res.cashFlow.periodOpeningCash + res.cashFlow.cashIn.current - res.cashFlow.cashOut.current),
      res.cashFlow.periodClosingCash
    );
    assert.equal(res.cashFlow.cashIn.current, 220); // 100 initial + 120 voucher (not doubled!)
    assert.equal(res.cashFlow.cashOut.current, 580); // 500 purchase + 80 expense
    assert.equal(res.cashFlow.periodClosingCash, 9640); // 10000 + 220 - 580
    assert.equal(res.cashFlow.currentTreasuryBalance, 9640);

    // Category revenue sum reconciles to netRevenue (including uncategorized)
    const catSum = round2(res.salesByCategory.reduce((s, c) => s + c.netRevenue, 0));
    assert.equal(catSum, res.executive.netRevenue.current);
    assert.ok(res.salesByCategory.some(c => c.isUncategorized && c.netRevenue === 100));

    // Operating profit = gross profit (130) - expenses (80) = 50
    assert.equal(res.executive.grossProfit?.current, 130);
    assert.equal(res.executive.operatingProfit?.current, 50);
    assert.equal(res.executive.operatingProfit?.basis, 'recorded_expenses');
  });

  it('marks profit unavailable when historical unitCostAtSale is missing (never guesses current cost)', () => {
    const db = emptyDatabase();
    db.products = [
      {
        id: 'P1',
        code: 'SKU-1',
        barcode: '111',
        name: 'صنف بدون تكلفة تاريخية',
        brand: 'ماركة',
        category: 'بقالة',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 20,
        minStockLimit: 5,
        costPrice: 10, // today's cost exists, MUST NOT be silently substituted!
        salePrice: 15,
        location: 'A1',
        status: 'available',
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
    ];
    db.stockOutInvoices = [
      {
        id: 'SO-NO-COST',
        invoiceNumber: 'INV-NC-1',
        customerName: 'عميل قديم',
        date: '2026-06-14T10:00:00Z',
        items: [
          {
            id: 'L1',
            productId: 'P1',
            productName: 'صنف بدون تكلفة تاريخية',
            productCode: 'SKU-1',
            unit: 'قطعة',
            quantityMode: 'pieces',
            cartons: 0,
            pieces: 5,
            quantity: 5,
            piecesPerCarton: 12,
            originalUnitPrice: 15,
            discountType: 'fixed',
            discountValue: 0,
            discountPercentage: 0,
            discountAmount: 0,
            netUnitPrice: 15,
            lineSubtotal: 75,
            lineDiscount: 0,
            lineNetTotal: 75,
            // unitCostAtSale deliberately undefined
          },
        ],
        itemsCount: 1,
        totalPieces: 5,
        subtotal: 75,
        totalDiscount: 0,
        finalTotal: 75,
        status: 'confirmed',
        paymentStatus: 'paid',
        initialPaidAmount: 75,
        amountPaid: 75,
        remainingAmount: 0,
        performedBy: 'admin',
        createdAt: '2026-06-14T10:00:00Z',
      },
    ];

    const res = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'admin',
      range: '7d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    assert.equal(res.profitability?.missingCosts, true);
    assert.equal(res.profitability?.cogs, null);
    assert.equal(res.profitability?.grossProfit, null);
    assert.equal(res.executive.operatingProfit?.current, null);
    assert.equal(res.executive.operatingProfit?.available, false);
    assert.ok(res.coverage.some(c => c.code === 'missing_historical_costs'));
    assert.ok(res.ownerAlerts.some(a => a.code === 'missing_historical_costs'));
  });

  it('computes 4-tier aging buckets, separates customer credits and supplier advances, and flags negative cash/stock', () => {
    const db = emptyDatabase();
    db.products = [
      {
        id: 'P-NEG',
        code: 'NEG-1',
        barcode: '999',
        name: 'صنف سالب',
        brand: 'ماركة',
        category: 'مقرمشات',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: -4,
        minStockLimit: 5,
        costPrice: 0, // missing cost too
        salePrice: 10,
        location: 'B1',
        status: 'out_of_stock',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    db.stockOutInvoices = [
      // 10 days old (0-30 bucket)
      {
        id: 'SO-10',
        invoiceNumber: 'S-10',
        customerName: 'عميل 1',
        date: '2026-06-05T10:00:00Z',
        items: [],
        itemsCount: 0,
        totalPieces: 0,
        subtotal: 200,
        totalDiscount: 0,
        finalTotal: 200,
        status: 'confirmed',
        paymentStatus: 'credit',
        initialPaidAmount: 0,
        amountPaid: 0,
        remainingAmount: 200,
        performedBy: 'admin',
        createdAt: '2026-06-05T10:00:00Z',
      },
      // 45 days old (31-60 bucket)
      {
        id: 'SO-45',
        invoiceNumber: 'S-45',
        customerName: 'عميل 2',
        date: '2026-05-01T10:00:00Z',
        items: [],
        itemsCount: 0,
        totalPieces: 0,
        subtotal: 300,
        totalDiscount: 0,
        finalTotal: 300,
        status: 'confirmed',
        paymentStatus: 'credit',
        initialPaidAmount: 0,
        amountPaid: 0,
        remainingAmount: 300,
        performedBy: 'admin',
        createdAt: '2026-05-01T10:00:00Z',
      },
      // 100 days old (90+ bucket)
      {
        id: 'SO-100',
        invoiceNumber: 'S-100',
        customerName: 'عميل 3',
        date: '2026-03-07T10:00:00Z',
        items: [],
        itemsCount: 0,
        totalPieces: 0,
        subtotal: 500,
        totalDiscount: 0,
        finalTotal: 500,
        status: 'confirmed',
        paymentStatus: 'credit',
        initialPaidAmount: 0,
        amountPaid: 0,
        remainingAmount: 500,
        performedBy: 'admin',
        createdAt: '2026-03-07T10:00:00Z',
      },
      // Overpaid invoice -> customer credit (NOT receivable)
      {
        id: 'SO-OVER',
        invoiceNumber: 'S-OVER',
        customerName: 'عميل دائن',
        date: '2026-06-10T10:00:00Z',
        items: [],
        itemsCount: 0,
        totalPieces: 0,
        subtotal: 100,
        totalDiscount: 0,
        finalTotal: 100,
        status: 'confirmed',
        paymentStatus: 'overpaid',
        initialPaidAmount: 150,
        amountPaid: 150,
        remainingAmount: -50,
        performedBy: 'admin',
        createdAt: '2026-06-10T10:00:00Z',
      },
    ];
    // Large expense forcing negative cash balance
    db.expenses = [
      {
        id: 'EXP-BIG',
        date: '2026-06-12',
        categoryName: 'إيجار',
        amount: 1000,
        paymentSource: 'treasury',
        note: 'إيجار كبير',
        createdBy: 'admin',
        createdAt: '2026-06-12T08:00:00Z',
      },
    ];

    const res = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'admin',
      range: '30d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    assert.equal(res.receivables.total, 1000);
    assert.equal(res.receivables.customerCredits, 50);
    assert.equal(res.receivables.current0to30, 200);
    assert.equal(res.receivables.overdueOver30, 800);
    assert.equal(res.receivables.aging.find(b => b.key === '0_30')?.amount, 200);
    assert.equal(res.receivables.aging.find(b => b.key === '31_60')?.amount, 300);
    assert.equal(res.receivables.aging.find(b => b.key === '90_plus')?.amount, 500);
    assert.equal(res.cashFlow.currentTreasuryBalance, -850); // 150 - 1000
    assert.equal(res.inventoryAnalytics.negativeStockCount, 1);
    assert.ok(res.ownerAlerts.some(a => a.code === 'negative_cash' && a.severity === 'critical'));
    assert.ok(res.ownerAlerts.some(a => a.code === 'negative_stock' && a.severity === 'critical'));
    assert.ok(res.ownerAlerts.some(a => a.code === 'overdue_receivables' && a.severity === 'critical'));
  });

  it('strictly omits all cost, profit, margin, and inventory-cost fields for viewer role', () => {
    const repo = createInventoryRepository(emptyDatabase());
    const p1 = repo.createProduct(
      {
        name: 'منتج حساس',
        code: 'SEC-1',
        barcode: '555',
        category: 'ألبان',
        unit: 'قطعة',
        piecesPerCarton: 12,
        quantity: 10,
        costPrice: 20,
        salePrice: 30,
        minStockLimit: 2,
        location: 'A1',
      },
      'admin'
    ).product!;
    repo.createStockOutInvoice({
      customerName: 'عميل س',
      date: '2026-06-14T10:00:00Z',
      paymentStatus: 'paid',
      items: [{ productId: p1.id, pieces: 3, unitPrice: 30 }],
      performedBy: 'admin',
    });

    const res = computeDashboardAnalytics({
      data: repo.getFullData(),
      dataVersion: 2,
      role: 'viewer',
      range: '30d',
      now: new Date('2026-06-15T12:00:00Z'),
    });

    assert.equal('profitability' in res, false);
    assert.equal('cogs' in res.executive, false);
    assert.equal('grossProfit' in res.executive, false);
    assert.equal('grossMarginPct' in res.executive, false);
    assert.equal('operatingProfit' in res.executive, false);
    assert.equal('byGrossProfit' in res.productPerformance, false);
    assert.equal('valueAtCost' in res.inventoryAnalytics, false);
    assert.equal('potentialRetailValue' in res.inventoryAnalytics, false);
    assert.equal('stockTurnoverAnnualized' in res.inventoryAnalytics, false);
    assert.ok(res.periodSeries.every(p => !('cogs' in p) && !('grossProfit' in p) && !('operatingProfit' in p)));
    assert.ok(res.salesByCategory.every(c => !('cogs' in c) && !('grossProfit' in c) && !('marginPct' in c)));
    assert.ok(res.productPerformance.byRevenue.every(p => !('cogs' in p) && !('grossProfit' in p) && !('inventoryValueAtCost' in p)));
    assert.equal(res.kpis.inventoryValueAtCost, 0);
  });

  it('supports all executive date presets, comparison modes, and safe custom range clamping', () => {
    const db = emptyDatabase();
    const now = new Date('2026-06-15T12:00:00Z');

    const todayRes = computeDashboardAnalytics({ data: db, dataVersion: 1, role: 'admin', range: 'today', now });
    assert.equal(todayRes.range.from, '2026-06-15');
    assert.equal(todayRes.range.to, '2026-06-15');
    assert.equal(todayRes.granularity, 'day');

    const prevMonthRes = computeDashboardAnalytics({ data: db, dataVersion: 1, role: 'admin', range: 'prev_month', now });
    assert.equal(prevMonthRes.range.from, '2026-05-01');
    assert.equal(prevMonthRes.range.to, '2026-05-31');

    const qtdRes = computeDashboardAnalytics({ data: db, dataVersion: 1, role: 'admin', range: 'qtd', now });
    assert.equal(qtdRes.range.from, '2026-04-01');
    assert.equal(qtdRes.range.to, '2026-06-15');
    assert.equal(qtdRes.granularity, 'week');

    const noCompRes = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'admin',
      range: '30d',
      comparison: 'none',
      now,
    });
    assert.equal(noCompRes.comparison, 'none');
    assert.equal(noCompRes.executive.netRevenue.deltaPct, null);

    // Extreme 10-year custom range gets safely clamped to <= 730 days
    const clampedRes = computeDashboardAnalytics({
      data: db,
      dataVersion: 1,
      role: 'admin',
      range: 'custom',
      from: '2016-01-01',
      to: '2026-06-15',
      now,
    });
    assert.ok(clampedRes.range.days <= 730);
    assert.equal(clampedRes.granularity, 'month');
  });
});
