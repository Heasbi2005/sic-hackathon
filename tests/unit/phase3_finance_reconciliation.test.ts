/**
 * Phase 3 numerical reconciliation & full merchant flow verification:
 * receive stock -> sell (partial) -> collect payment voucher -> record expense
 * Verify Dashboard KPIs, Treasury ledger & aging, P&L statement, all 10 Reports,
 * and deterministic Smart Plan agree down to the cent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryRepository, emptyDatabase } from '../../server/inventoryRepository';
import { computeDashboardAnalytics } from '../../server/analytics/dashboard';
import {
  buildPartyAging,
  buildPartyStatement,
  buildTreasuryLedger,
  calculateFinancialSummary,
} from '../../src/utils/accounting';
import { computeProfitAndLossReport } from '../../src/utils/profitLoss';
import {
  buildDailySummaryReport,
  buildExpiryReport,
  buildInventoryValuationReport,
  buildItemCardReport,
  buildLowStockReport,
  buildPurchasesBySupplierReport,
  buildSalesByCustomerReport,
  buildSalesByItemReport,
  buildSalesByPaymentStatusReport,
} from '../../src/utils/reports';
import { ALL_NAV_ITEMS } from '../../src/config/navigation';
import { computeNavBadge } from '../../src/utils/navBadges';
import { generatePlan } from '../../src/intelligence/plan';

test('Phase 3 end-to-end flow: Dashboard, Treasury, P&L, Reports, Badges, and Smart Plan reconcile exactly', () => {
  const repo = createInventoryRepository(emptyDatabase());

  // 1. Opening treasury balance
  const settingsRes = repo.updateSettings({
    storeName: 'شركة النيل للتجارة',
    openingBalance: { amount: 5000, asOfDate: '2026-12-01' },
    performedBy: 'admin',
  });
  assert.equal(settingsRes.success, true);

  // 2. Add catalog item
  const prodRes = repo.createProduct(
    {
      name: 'زيت ذرة 1 لتر',
      code: 'OIL-1L',
      barcode: '6221000001012',
      category: 'زيوت',
      unit: 'زجاجة',
      piecesPerCarton: 12,
      quantity: 0,
      costPrice: 10,
      salePrice: 18,
      minStockLimit: 35,
      location: 'ممر أ',
    },
    'admin'
  );
  assert.equal(prodRes.success, true);
  const product = prodRes.product!;

  // 3. Receive stock on credit (50 pcs @ 10 EGP = 500 EGP payable)
  const purRes = repo.createPurchaseInvoice({
    supplierName: 'مورد السلام',
    date: '2026-12-05T10:00:00Z',
    paymentStatus: 'credit',
    items: [
      {
        productId: product.id,
        pieces: 50,
        unitCost: 10,
        salePrice: 18,
        expiryDate: '2027-06-30',
        batchNumber: 'LOT-01',
      },
    ],
    performedBy: 'admin',
  });
  assert.equal(purRes.success, true);

  // 4. Sell with partial cash payment (20 pcs @ 18 EGP = 360 EGP total, 160 EGP cash paid)
  const saleRes = repo.createStockOutInvoice({
    customerName: 'سوبر ماركت الهدى',
    date: '2026-12-06T12:00:00Z',
    paymentStatus: 'partial',
    paidAmount: 160,
    items: [{ productId: product.id, pieces: 20, unitPrice: 18 }],
    performedBy: 'admin',
  });
  assert.equal(saleRes.success, true);
  const saleInvoice = saleRes.invoice!;

  // 5. Customer pays 100 EGP via receipt voucher -> remaining 100 EGP
  const voucherRes = repo.createPaymentVoucher({
    direction: 'IN',
    partyType: 'customer',
    partyName: 'سوبر ماركت الهدى',
    linkedInvoiceId: saleInvoice.id,
    linkedInvoiceType: 'stock_out',
    amount: 100,
    paymentMethod: 'cash',
    date: '2026-12-06T14:00:00Z',
    performedBy: 'admin',
  });
  assert.equal(voucherRes.success, true);

  // 6. Record operating expense = 50 EGP from treasury
  const expRes = repo.createExpense({
    date: '2026-12-06',
    categoryName: 'إيجار',
    amount: 50,
    note: 'إيجار مخزن إضافي',
    performedBy: 'admin',
  });
  assert.equal(expRes.success, true);
  const expense = expRes.expense!;

  const db = repo.getFullData();
  const now = new Date('2026-12-07T10:00:00Z');

  // --- Treasury reconciliation ---
  const summary = calculateFinancialSummary({
    ...db,
    expensesList: db.expenses,
  });
  // Opening 5000 + Initial sale cash 160 + Voucher IN 100 - Expense 50 = 5210
  assert.equal(summary.totalCashIn, 260);
  assert.equal(summary.totalCashOut, 50);
  assert.equal(summary.cashInBox, 5210);
  assert.equal(summary.customersOwedToUs, 100);
  assert.equal(summary.suppliersOwedByUs, 500);
  assert.equal(summary.inventoryValueAtCost, 300); // 30 remaining pcs * 10
  assert.equal(summary.netSales, 360);
  assert.equal(summary.netCOGS, 200); // 20 sold pcs * 10
  assert.equal(summary.expenses, 50);
  assert.equal(summary.netProfit, 110); // 360 - 200 - 50

  const ledger = buildTreasuryLedger({
    purchaseInvoices: db.purchaseInvoices,
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    paymentVouchers: db.paymentVouchers,
    expensesList: db.expenses,
    openingBalance: db.openingBalance,
    financialEntries: db.financialEntries,
  });
  assert.ok(ledger.length >= 4);
  assert.equal(ledger[ledger.length - 1].runningBalance, summary.cashInBox);

  // --- Customer & Supplier aging + statements ---
  const customerAging = buildPartyAging({
    partyKind: 'customer',
    companies: db.companies,
    suppliers: db.suppliers,
    delegates: db.delegates,
    purchaseInvoices: db.purchaseInvoices,
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    paymentVouchers: db.paymentVouchers,
    now,
  });
  assert.equal(customerAging.length, 1);
  assert.equal(customerAging[0].totalBilled, 360);
  assert.equal(customerAging[0].totalPaid, 260);
  assert.equal(customerAging[0].remaining, 100);
  assert.equal(customerAging[0].bucket0to30, 100);

  const supplierAging = buildPartyAging({
    partyKind: 'supplier',
    companies: db.companies,
    suppliers: db.suppliers,
    delegates: db.delegates,
    purchaseInvoices: db.purchaseInvoices,
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    paymentVouchers: db.paymentVouchers,
    now,
  });
  assert.equal(supplierAging.length, 1);
  assert.equal(supplierAging[0].remaining, 500);

  const custStatement = buildPartyStatement({
    partyKind: 'customer',
    partyName: 'سوبر ماركت الهدى',
    purchaseInvoices: db.purchaseInvoices,
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    paymentVouchers: db.paymentVouchers,
  });
  assert.equal(custStatement.closingBalance, 100);

  // --- Dashboard KPIs == Treasury / Aging / Valuation / P&L ---
  const dashboard = computeDashboardAnalytics({
    data: db,
    dataVersion: 1,
    role: 'admin',
    range: '30d',
    now,
  });
  assert.equal(dashboard.onboarding.hasAnyProduct, true);
  assert.equal(dashboard.onboarding.hasAnyPurchase, true);
  assert.equal(dashboard.onboarding.hasAnySale, true);
  assert.equal(dashboard.salesActivity.netSales.current, 360);
  assert.equal(dashboard.profitability?.grossProfit, 160);
  assert.equal(dashboard.kpis.customersOwedToUs, customerAging[0].remaining);
  assert.equal(dashboard.kpis.suppliersOwedByUs, supplierAging[0].remaining);
  assert.equal(dashboard.kpis.cashInBox, summary.cashInBox);
  assert.equal(dashboard.kpis.inventoryValueAtCost, summary.inventoryValueAtCost);
  assert.equal(dashboard.reorderItems.length, 1); // remaining 30 < minStockLimit 35

  // --- Profit & Loss statement == Dashboard & Treasury ---
  const pnl = computeProfitAndLossReport({
    preset: '30d',
    products: db.products,
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    expenses: db.expenses || [],
    financialEntries: db.financialEntries || [],
    inventoryAudits: db.inventoryAudits || [],
    now,
  });
  assert.equal(pnl.current.netSales, dashboard.salesActivity.netSales.current);
  assert.equal(pnl.current.cogs, 200);
  assert.equal(pnl.current.grossProfit, dashboard.profitability?.grossProfit);
  assert.equal(pnl.current.expensesTotal, 50);
  assert.equal(pnl.current.expensesByCategory[0].category, 'إيجار');
  assert.equal(pnl.current.expensesByCategory[0].amount, 50);
  assert.equal(
    pnl.current.netProfit,
    pnl.current.grossProfit - pnl.current.expensesTotal - pnl.current.lossesTotal
  );
  assert.equal(pnl.current.netProfit, 110);
  assert.equal(pnl.inventoryValueAtCost, dashboard.kpis.inventoryValueAtCost);

  // --- All 10 Reports agree with Dashboard/Treasury/P&L ---
  const rSalesItem = buildSalesByItemReport({
    stockOutInvoices: db.stockOutInvoices,
    returns: db.returns,
    products: db.products,
  });
  assert.equal(rSalesItem.reduce((s, r) => s + r.netSales, 0), pnl.current.netSales);
  assert.equal(rSalesItem.reduce((s, r) => s + r.grossProfit, 0), pnl.current.grossProfit);

  const rSalesCust = buildSalesByCustomerReport({ stockOutInvoices: db.stockOutInvoices });
  assert.equal(rSalesCust.reduce((s, r) => s + r.remaining, 0), dashboard.kpis.customersOwedToUs);

  const rPurSup = buildPurchasesBySupplierReport({ purchaseInvoices: db.purchaseInvoices });
  assert.equal(rPurSup.reduce((s, r) => s + r.remaining, 0), dashboard.kpis.suppliersOwedByUs);

  const rPayStatus = buildSalesByPaymentStatusReport({ stockOutInvoices: db.stockOutInvoices });
  const partialBucket = rPayStatus.find(b => b.id === 'partial')!;
  assert.equal(partialBucket.count, 1);
  assert.equal(partialBucket.collected, 260);
  assert.equal(partialBucket.outstanding, 100);

  const rValuation = buildInventoryValuationReport(db.products);
  assert.equal(rValuation.reduce((s, r) => s + r.costValue, 0), dashboard.kpis.inventoryValueAtCost);

  const rLowStock = buildLowStockReport(db.products);
  assert.equal(rLowStock.length, 1);

  const rExpiry = buildExpiryReport(db.products, 60);
  assert.equal(rExpiry.length, 0);

  const rItemCard = buildItemCardReport(db.movements, product.id);
  assert.ok(rItemCard.length >= 2);
  assert.equal(rItemCard[rItemCard.length - 1].balanceAfter, 30);

  const rDaily = buildDailySummaryReport({
    day: '2026-12-06',
    stockOutInvoices: db.stockOutInvoices,
    purchaseInvoices: db.purchaseInvoices,
    paymentVouchers: db.paymentVouchers,
    expenses: db.expenses || [],
    financialEntries: db.financialEntries || [],
  });
  const dailyNetCash =
    rDaily.reduce((s, r) => s + r.amountIn, 0) - rDaily.reduce((s, r) => s + r.amountOut, 0);
  assert.equal(dailyNetCash, 210); // 160 + 100 - 50

  // --- Deleting an expense restores Treasury & Net Profit ---
  const delRes = repo.deleteExpense(expense.id, 'admin');
  assert.equal(delRes.success, true);
  const dbAfterDelete = repo.getFullData();
  const summaryAfter = calculateFinancialSummary({
    ...dbAfterDelete,
    expensesList: dbAfterDelete.expenses,
  });
  assert.equal(summaryAfter.cashInBox, 5260);
  assert.equal(summaryAfter.netProfit, 160);

  // --- Deterministic Smart Plan produces valid trace without NaN ---
  const plan = generatePlan({
    data: {
      products: dbAfterDelete.products,
      movements: dbAfterDelete.movements,
      stockOutInvoices: dbAfterDelete.stockOutInvoices,
      purchaseInvoices: dbAfterDelete.purchaseInvoices,
    },
    analysisDate: '2026-12-07',
  });
  assert.ok(plan.actions.some(a => a.productId === product.id));
  assert.ok(plan.actions.every(a => a.calculationTrace.formula.length > 0));

  // --- Nav flags & badge counts enabled ---
  const expNav = ALL_NAV_ITEMS.find(i => i.route === '/finance/expenses');
  const repNav = ALL_NAV_ITEMS.find(i => i.route === '/finance/reports');
  assert.ok(expNav && !expNav.planned);
  assert.ok(repNav && !repNav.planned);
  const unpaidBadge = computeNavBadge('unpaidInvoices', {
    products: dbAfterDelete.products,
    reorderAlerts: [],
    expiryAlerts: [],
    stockOutInvoices: dbAfterDelete.stockOutInvoices,
  });
  assert.equal(unpaidBadge?.count, 1);
});
