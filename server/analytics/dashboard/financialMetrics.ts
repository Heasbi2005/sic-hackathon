import type { DatabaseSchema } from '../../inventoryRepository';
import type {
  InventoryAuditRecord,
  InventoryReturn,
  PaymentStatus,
  Product,
  PurchaseInvoice,
  StockOutInvoice,
} from '../../../src/types/inventory';
import {
  allocateDiscountProRata,
  getInvoicePaymentSnapshot,
} from '../../../src/utils/accounting';
import { centsToMoney, decimalToCents } from '../../../src/utils/financialEngine';
import { financialSummary } from '../../../src/utils/financialSummary';
import { round2 } from '../../../src/utils/invoice';
import {
  addDaysToKey,
  buildTimeBuckets,
  shiftMonths,
  toDayKey,
} from '../dateRange';
import type {
  CategoryPerformanceRow,
  ComparisonMode,
  CustomerConcentrationRow,
  DateRangeWindow,
  DimensionAmountRow,
  ExecutiveFinancialSummary,
  ExpensesSummary,
  MonthlyOverviewPoint,
  PeriodFinancialPoint,
  PreviousRangeWindow,
  ProductPerformanceRow,
  ProfitabilityMetrics,
  RecentExpenseRow,
  SalesPaymentStatusRow,
  SalesTrendPoint,
  TimeBucketGranularity,
  TopSellingItem,
} from '../types';
import type { CashFlowComputation } from './cashFlowMetrics';
import {
  calcDeltaPct,
  collectNormalizedExpenses,
  getDocDayKey,
  getInvoiceLevelDiscountAmount,
  getInvoiceTotalCents,
  getLineNetRaw,
  getReturnRefundCents,
  inDayRange,
  makeDelta,
} from './helpers';

export interface FinancialMetricsResult {
  curSales: StockOutInvoice[];
  prevSales: StockOutInvoice[];
  curReturns: InventoryReturn[];
  prevReturns: InventoryReturn[];
  curPurchases: PurchaseInvoice[];
  prevPurchases: PurchaseInvoice[];
  curSalesCents: number;
  prevSalesCents: number;
  curReturnsCents: number;
  prevReturnsCents: number;
  curPurchasesCents: number;
  prevPurchasesCents: number;
  curNetSales: number;
  prevNetSales: number;
  curOutstanding: { count: number; amount: number };
  prevOutstanding: { count: number; amount: number };
  salesByPaymentStatus: SalesPaymentStatusRow[];
  salesTrend: SalesTrendPoint[];
  topSellingItems: TopSellingItem[];
  profitability?: ProfitabilityMetrics;
  executive: ExecutiveFinancialSummary;
  periodSeries: PeriodFinancialPoint[];
  monthlyOverview: MonthlyOverviewPoint[];
  salesByCategory: CategoryPerformanceRow[];
  productPerformance: {
    byRevenue: ProductPerformanceRow[];
    byUnits: ProductPerformanceRow[];
    byGrossProfit?: ProductPerformanceRow[];
  };
  allProductPerformance: ProductPerformanceRow[];
  customerAnalytics: {
    activeCustomersCount: number;
    newCustomersCount: number;
    repeatCustomersCount: number;
    topCustomers: CustomerConcentrationRow[];
  };
  expenses: ExpensesSummary;
  missingCostAffectedCount: number;
}

export function computeFinancialMetrics(input: {
  data: DatabaseSchema;
  activeProducts: Product[];
  allProducts: Product[];
  stockOutInvoices: StockOutInvoice[];
  purchaseInvoices: PurchaseInvoice[];
  customerReturns: InventoryReturn[];
  range: DateRangeWindow;
  previousRange: PreviousRangeWindow;
  comparison: ComparisonMode;
  granularity: TimeBucketGranularity;
  timeZone: string;
  topLimit: number;
  includeFinancialCosts: boolean;
  cashFlowComp: CashFlowComputation;
}): FinancialMetricsResult {
  const {
    data,
    activeProducts,
    allProducts,
    stockOutInvoices,
    purchaseInvoices,
    customerReturns,
    range,
    previousRange,
    comparison,
    granularity,
    timeZone,
    topLimit,
    includeFinancialCosts,
    cashFlowComp,
  } = input;

  const productById = new Map(allProducts.map(p => [p.id, p]));
  const activeProductById = new Map(activeProducts.map(p => [p.id, p]));

  const curSales = stockOutInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), range.from, range.to));
  const prevSales = stockOutInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), previousRange.from, previousRange.to));

  const curReturns = customerReturns.filter(ret => inDayRange(getDocDayKey(ret, timeZone), range.from, range.to));
  const prevReturns = customerReturns.filter(ret => inDayRange(getDocDayKey(ret, timeZone), previousRange.from, previousRange.to));

  const curPurchases = purchaseInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), range.from, range.to));
  const prevPurchases = purchaseInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), previousRange.from, previousRange.to));

  const curSalesCents = curSales.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);
  const prevSalesCents = prevSales.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);
  const curReturnsCents = curReturns.reduce((sum, ret) => sum + getReturnRefundCents(ret), 0);
  const prevReturnsCents = prevReturns.reduce((sum, ret) => sum + getReturnRefundCents(ret), 0);
  const curPurchasesCents = curPurchases.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);
  const prevPurchasesCents = prevPurchases.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);

  const curNetSalesCents = curSalesCents - curReturnsCents;
  const prevNetSalesCents = prevSalesCents - prevReturnsCents;
  const curNetSales = centsToMoney(curNetSalesCents);
  const prevNetSales = centsToMoney(prevNetSalesCents);

  const summarizeOutstanding = (list: StockOutInvoice[]) => {
    let count = 0;
    let totalCents = 0;
    for (const inv of list) {
      const snap = getInvoicePaymentSnapshot(inv);
      const remCents = Math.max(0, decimalToCents(snap.remainingAmount));
      if (remCents > 0) {
        count += 1;
        totalCents += remCents;
      }
    }
    return { count, amount: centsToMoney(totalCents) };
  };
  const curOutstanding = summarizeOutstanding(curSales);
  const prevOutstanding = summarizeOutstanding(prevSales);

  // Discounts, units sold, AOV, return rates
  let curDiscountsCents = 0;
  let curSubtotalCents = 0;
  let curGrossUnits = 0;
  let prevGrossUnits = 0;

  for (const inv of curSales) {
    const subtotal = Math.max(0, decimalToCents(Number(inv.subtotal) || 0));
    curSubtotalCents += subtotal;
    const totalDisc =
      inv.totalDiscount !== undefined
        ? Math.max(0, decimalToCents(Number(inv.totalDiscount) || 0))
        : Math.max(0, subtotal - getInvoiceTotalCents(inv));
    curDiscountsCents += totalDisc;
    for (const item of inv.items || []) {
      curGrossUnits += Math.max(0, Number(item.pieces) || 0);
    }
  }
  for (const inv of prevSales) {
    for (const item of inv.items || []) {
      prevGrossUnits += Math.max(0, Number(item.pieces) || 0);
    }
  }
  const curReturnedUnits = curReturns.reduce((s, r) => s + Math.max(0, Number(r.quantity) || 0), 0);
  const prevReturnedUnits = prevReturns.reduce((s, r) => s + Math.max(0, Number(r.quantity) || 0), 0);
  const curNetUnits = Math.max(0, curGrossUnits - curReturnedUnits);
  const prevNetUnits = Math.max(0, prevGrossUnits - prevReturnedUnits);

  const curAov = curSales.length > 0 ? round2(centsToMoney(curSalesCents) / curSales.length) : null;
  const prevAov = prevSales.length > 0 ? round2(centsToMoney(prevSalesCents) / prevSales.length) : null;

  const discountRatePct = curSubtotalCents > 0 ? round2((curDiscountsCents / curSubtotalCents) * 100) : null;
  const returnRateByValuePct = curSalesCents > 0 ? round2((curReturnsCents / curSalesCents) * 100) : null;
  const returnRateByCountPct = curSales.length > 0 ? round2((curReturns.length / curSales.length) * 100) : null;

  // Expenses (confirmed records + legacy financialEntries kind === 'expense')
  const allExpenses = collectNormalizedExpenses(data.expenses, data.financialEntries, timeZone);
  const curExpenses = allExpenses.filter(e => inDayRange(e.dayKey, range.from, range.to));
  const prevExpenses = allExpenses.filter(e => inDayRange(e.dayKey, previousRange.from, previousRange.to));

  const curExpensesCents = curExpenses.reduce((sum, e) => sum + e.amountCents, 0);
  const prevExpensesCents = prevExpenses.reduce((sum, e) => sum + e.amountCents, 0);

  const expCatMap = new Map<string, { label: string; cents: number; count: number }>();
  let uncategorizedExpCents = 0;
  let uncategorizedExpCount = 0;

  for (const e of curExpenses) {
    if (e.isUncategorized) {
      uncategorizedExpCents += e.amountCents;
      uncategorizedExpCount += 1;
    }
    const existing = expCatMap.get(e.categoryKey) || {
      label: e.isUncategorized ? '__uncategorized__' : e.categoryName,
      cents: 0,
      count: 0,
    };
    existing.cents += e.amountCents;
    existing.count += 1;
    expCatMap.set(e.categoryKey, existing);
  }

  const expensesByCategory: DimensionAmountRow[] = [...expCatMap.entries()]
    .map(([key, v]) => ({
      key,
      label: v.label,
      amount: centsToMoney(v.cents),
      count: v.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  const recentExpenses: RecentExpenseRow[] = [...curExpenses]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
    .map(e => ({
      id: e.id,
      date: e.date,
      categoryName: e.isUncategorized ? '__uncategorized__' : e.categoryName,
      amount: centsToMoney(e.amountCents),
      note: e.note,
    }));

  const expensesSummary: ExpensesSummary = {
    total: centsToMoney(curExpensesCents),
    previousTotal: comparison === 'none' ? 0 : centsToMoney(prevExpensesCents),
    deltaPct: calcDeltaPct(centsToMoney(curExpensesCents), centsToMoney(prevExpensesCents), comparison),
    expenseToRevenuePct: curNetSalesCents > 0 ? round2((curExpensesCents / curNetSalesCents) * 100) : null,
    uncategorizedAmount: centsToMoney(uncategorizedExpCents),
    uncategorizedCount: uncategorizedExpCount,
    byCategory: expensesByCategory,
    recentExpenses,
  };

  // Stock & audit losses in period (kept distinct from sales COGS)
  const damagedReturnLossCents = curReturns
    .filter(r => r.disposition === 'damaged')
    .reduce((sum, r) => sum + Math.round(Math.max(0, Number(r.quantity) || 0) * decimalToCents(Number(r.costUnitRate ?? r.unitCostAtSale ?? 0))), 0);
  const auditShortageLossCents = (data.inventoryAudits || [] as InventoryAuditRecord[])
    .filter(a => a.status === 'confirmed' && inDayRange(toDayKey(a.auditDate || a.createdAt, timeZone), range.from, range.to))
    .reduce((sum, a) => sum + Math.max(0, decimalToCents(Number(a.totalShortageValuation) || 0)), 0);
  const lossesTotal = centsToMoney(damagedReturnLossCents + auditShortageLossCents);

  // Authoritative profitability (strictly requires historical unitCostAtSale)
  const curFinSummary = financialSummary(curSales, curReturns);
  const prevFinSummary = financialSummary(prevSales, prevReturns);

  const missingCostInvoiceIds = new Set<string>();
  for (const inv of curSales) {
    if ((inv.items || []).some(it => it.unitCostAtSale === undefined)) {
      missingCostInvoiceIds.add(inv.id);
    }
  }
  const missingCostReturnsCount = curReturns.filter(
    r => r.unitCostAtSale === undefined || r.totalRefundAmount === undefined
  ).length;
  const missingCostAffectedCount = missingCostInvoiceIds.size + missingCostReturnsCount;

  // Sales by Payment Status
  const statusOrder: PaymentStatus[] = ['paid', 'partial', 'credit', 'overpaid'];
  const statusBuckets = new Map<PaymentStatus, { count: number; netCents: number; collectedCents: number; outstandingCents: number }>();
  for (const st of statusOrder) {
    statusBuckets.set(st, { count: 0, netCents: 0, collectedCents: 0, outstandingCents: 0 });
  }
  for (const inv of curSales) {
    const snap = getInvoicePaymentSnapshot(inv);
    const bucket = statusBuckets.get(snap.paymentStatus) || statusBuckets.get('credit')!;
    bucket.count += 1;
    bucket.netCents += decimalToCents(snap.adjustedNetTotal);
    bucket.collectedCents += decimalToCents(snap.amountPaid);
    bucket.outstandingCents += Math.max(0, decimalToCents(snap.remainingAmount));
  }
  const salesByPaymentStatus: SalesPaymentStatusRow[] = statusOrder.map(status => {
    const b = statusBuckets.get(status)!;
    return {
      status,
      count: b.count,
      netValue: centsToMoney(b.netCents),
      collected: centsToMoney(b.collectedCents),
      outstanding: centsToMoney(b.outstandingCents),
    };
  });

  // Daily Sales Trend (legacy backward-compatible daily points; exact sum matches curNetSales)
  const dailyCents = new Map<string, number>();
  let cursor = range.from;
  for (let i = 0; i < 735 && cursor <= range.to; i++) {
    dailyCents.set(cursor, 0);
    cursor = addDaysToKey(cursor, 1);
  }
  for (const inv of curSales) {
    const dk = getDocDayKey(inv, timeZone);
    if (dailyCents.has(dk)) {
      dailyCents.set(dk, (dailyCents.get(dk) || 0) + getInvoiceTotalCents(inv));
    }
  }
  for (const ret of curReturns) {
    const dk = getDocDayKey(ret, timeZone);
    if (dailyCents.has(dk)) {
      dailyCents.set(dk, (dailyCents.get(dk) || 0) - getReturnRefundCents(ret));
    }
  }
  const salesTrend: SalesTrendPoint[] = [...dailyCents.entries()].map(([date, cents]) => ({
    date,
    netSales: centsToMoney(cents),
  }));

  // Product & Category Performance
  interface ProdAcc {
    productId: string;
    productName: string;
    barcode: string;
    category: string;
    qty: number;
    revenueCents: number;
    cogsCents: number;
    missingCosts: boolean;
  }
  interface CatAcc {
    category: string;
    isUncategorized: boolean;
    grossSalesCents: number;
    returnsCents: number;
    unitsSold: number;
    invoiceIds: Set<string>;
    cogsCents: number;
    missingCosts: boolean;
  }

  const prodMap = new Map<string, ProdAcc>();
  const catMap = new Map<string, CatAcc>();

  const ensureCat = (rawCategory: string | undefined) => {
    const clean = (rawCategory || '').trim();
    const isUncategorized = !clean;
    const key = isUncategorized ? '__uncategorized__' : clean;
    let acc = catMap.get(key);
    if (!acc) {
      acc = {
        category: key,
        isUncategorized,
        grossSalesCents: 0,
        returnsCents: 0,
        unitsSold: 0,
        invoiceIds: new Set<string>(),
        cogsCents: 0,
        missingCosts: false,
      };
      catMap.set(key, acc);
    }
    return acc;
  };

  for (const inv of curSales) {
    const items = inv.items || [];
    const invTotalCents = getInvoiceTotalCents(inv);

    if (items.length === 0) {
      if (invTotalCents > 0) {
        const cat = ensureCat('');
        cat.grossSalesCents += invTotalCents;
        cat.invoiceIds.add(inv.id);
      }
      continue;
    }

    const lineNets = items.map(getLineNetRaw);
    const invDiscount = getInvoiceLevelDiscountAmount(inv, lineNets);
    const allocatedDiscounts = invDiscount > 0 ? allocateDiscountProRata(lineNets, invDiscount) : lineNets.map(() => 0);

    let allocatedLineSumCents = 0;

    items.forEach((item, idx) => {
      const prod = productById.get(item.productId);
      const rawCat = prod?.category || '';
      const catAcc = ensureCat(rawCat);
      const netLineCents = Math.max(0, decimalToCents(lineNets[idx]) - decimalToCents(allocatedDiscounts[idx] || 0));
      allocatedLineSumCents += netLineCents;

      const pieces = Math.max(0, Number(item.pieces) || 0);
      const existing = prodMap.get(item.productId) || {
        productId: item.productId,
        productName: item.productName || prod?.name || item.productId,
        barcode: item.barcode || prod?.barcode || '',
        category: rawCat.trim() || '__uncategorized__',
        qty: 0,
        revenueCents: 0,
        cogsCents: 0,
        missingCosts: false,
      };
      existing.qty += pieces;
      existing.revenueCents += netLineCents;

      catAcc.grossSalesCents += netLineCents;
      catAcc.unitsSold += pieces;
      catAcc.invoiceIds.add(inv.id);

      if (item.unitCostAtSale === undefined) {
        existing.missingCosts = true;
        catAcc.missingCosts = true;
      } else {
        const lineCogsCents = Math.round(pieces * decimalToCents(item.unitCostAtSale));
        existing.cogsCents += lineCogsCents;
        catAcc.cogsCents += lineCogsCents;
      }

      prodMap.set(item.productId, existing);
    });

    // Reconcile any additional charges or invoice-level rounding difference into uncategorized so category sum == net revenue
    const residualCents = invTotalCents - allocatedLineSumCents;
    if (residualCents !== 0) {
      const catAcc = ensureCat('');
      catAcc.grossSalesCents += residualCents;
      catAcc.invoiceIds.add(inv.id);
    }
  }

  for (const ret of curReturns) {
    const refundCents = getReturnRefundCents(ret);
    const retQty = Math.max(0, Number(ret.quantity) || 0);
    const prod = productById.get(ret.productId);
    const catAcc = ensureCat(prod?.category || '');

    catAcc.returnsCents += refundCents;
    catAcc.unitsSold = Math.max(0, catAcc.unitsSold - retQty);
    if (ret.unitCostAtSale === undefined || ret.totalRefundAmount === undefined) {
      catAcc.missingCosts = true;
    } else {
      catAcc.cogsCents -= Math.round(retQty * decimalToCents(ret.unitCostAtSale));
    }

    const existing = prodMap.get(ret.productId);
    if (existing) {
      existing.qty = Math.max(0, existing.qty - retQty);
      existing.revenueCents = Math.max(0, existing.revenueCents - refundCents);
      if (ret.unitCostAtSale === undefined || ret.totalRefundAmount === undefined) {
        existing.missingCosts = true;
      } else {
        existing.cogsCents -= Math.round(retQty * decimalToCents(ret.unitCostAtSale));
      }
    }
  }

  // Legacy topSellingItems (preserve exact sort & shape for backward compatibility)
  const topSellingItems: TopSellingItem[] = [...prodMap.values()]
    .filter(item => item.qty > 0)
    .sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents)
    .slice(0, topLimit)
    .map(item => ({
      productId: item.productId,
      productName: item.productName,
      barcode: item.barcode,
      netQuantitySold: item.qty,
      netRevenue: centsToMoney(item.revenueCents),
      imageUrl: null,
    }));

  // Rich Product Performance rows (with viewer RBAC enforcement)
  const allProductPerformance: ProductPerformanceRow[] = [...prodMap.values()]
    .filter(item => item.qty > 0 || item.revenueCents > 0)
    .map(item => {
      const prod = activeProductById.get(item.productId) ?? productById.get(item.productId);
      const currentStock = Math.max(0, Number(prod?.quantity) || 0);
      const netRevenue = centsToMoney(item.revenueCents);
      const row: ProductPerformanceRow = {
        productId: item.productId,
        productName: item.productName,
        barcode: item.barcode,
        category: item.category,
        netQuantitySold: item.qty,
        netRevenue,
        currentStock,
      };
      if (includeFinancialCosts) {
        const cogs = item.missingCosts ? null : centsToMoney(item.cogsCents);
        const grossProfit = cogs === null ? null : centsToMoney(item.revenueCents - item.cogsCents);
        const marginPct = grossProfit === null ? null : netRevenue > 0 ? round2((grossProfit / netRevenue) * 100) : 0;
        row.cogs = cogs;
        row.grossProfit = grossProfit;
        row.marginPct = marginPct;
        row.missingCosts = item.missingCosts;
        row.inventoryValueAtCost = centsToMoney(Math.round(currentStock * decimalToCents(Number(prod?.costPrice) || 0)));
      }
      return row;
    });

  const byRevenue = [...allProductPerformance]
    .sort((a, b) => b.netRevenue - a.netRevenue || b.netQuantitySold - a.netQuantitySold)
    .slice(0, topLimit);

  const byUnits = [...allProductPerformance]
    .sort((a, b) => b.netQuantitySold - a.netQuantitySold || b.netRevenue - a.netRevenue)
    .slice(0, topLimit);

  const productPerformance: FinancialMetricsResult['productPerformance'] = {
    byRevenue,
    byUnits,
  };
  if (includeFinancialCosts) {
    productPerformance.byGrossProfit = [...allProductPerformance]
      .filter(p => p.grossProfit !== null && p.grossProfit !== undefined)
      .sort((a, b) => (b.grossProfit ?? 0) - (a.grossProfit ?? 0))
      .slice(0, topLimit);
  }

  // Category performance
  const salesByCategory: CategoryPerformanceRow[] = [...catMap.values()]
    .map(c => {
      const netCents = c.grossSalesCents - c.returnsCents;
      const netRevenue = centsToMoney(netCents);
      const row: CategoryPerformanceRow = {
        category: c.category,
        isUncategorized: c.isUncategorized,
        grossSales: centsToMoney(c.grossSalesCents),
        customerReturns: centsToMoney(c.returnsCents),
        netRevenue,
        unitsSold: c.unitsSold,
        invoiceCount: c.invoiceIds.size,
      };
      if (includeFinancialCosts) {
        const cogs = c.missingCosts ? null : centsToMoney(c.cogsCents);
        const grossProfit = cogs === null ? null : centsToMoney(netCents - c.cogsCents);
        const marginPct = grossProfit === null ? null : netRevenue > 0 ? round2((grossProfit / netRevenue) * 100) : 0;
        row.cogs = cogs;
        row.grossProfit = grossProfit;
        row.marginPct = marginPct;
        row.missingCosts = c.missingCosts;
      }
      return row;
    })
    .sort((a, b) => b.netRevenue - a.netRevenue);

  // Customer concentration + New vs Repeat customers
  const customerKey = (inv: StockOutInvoice) => {
    const id = inv.customerId?.trim();
    const name = (inv.customerName || '').trim();
    return id ? `id:${id}` : `name:${name.toLocaleLowerCase('ar') || '__walkin__'}`;
  };
  const priorCustomerKeys = new Set<string>();
  for (const inv of stockOutInvoices) {
    const dk = getDocDayKey(inv, timeZone);
    if (dk && dk < range.from) {
      priorCustomerKeys.add(customerKey(inv));
    }
  }
  const custMap = new Map<string, { partyId?: string; partyName: string; revenueCents: number; invoiceCount: number }>();
  for (const inv of curSales) {
    const key = customerKey(inv);
    const existing = custMap.get(key) || {
      partyId: inv.customerId,
      partyName: (inv.customerName || '').trim() || '__walkin__',
      revenueCents: 0,
      invoiceCount: 0,
    };
    existing.revenueCents += getInvoiceTotalCents(inv);
    existing.invoiceCount += 1;
    custMap.set(key, existing);
  }
  let newCustomersCount = 0;
  let repeatCustomersCount = 0;
  for (const [key, v] of custMap.entries()) {
    if (priorCustomerKeys.has(key) || v.invoiceCount > 1) repeatCustomersCount += 1;
    else newCustomersCount += 1;
  }
  const topCustomers: CustomerConcentrationRow[] = [...custMap.entries()]
    .map(([key, v]) => ({
      key,
      partyId: v.partyId,
      partyName: v.partyName,
      netRevenue: centsToMoney(v.revenueCents),
      invoiceCount: v.invoiceCount,
      sharePct: curSalesCents > 0 ? round2((v.revenueCents / curSalesCents) * 100) : 0,
      isRepeat: priorCustomerKeys.has(key) || v.invoiceCount > 1,
    }))
    .sort((a, b) => b.netRevenue - a.netRevenue)
    .slice(0, 8);

  // Period Series (auto-grouped by day / week / month, reconciling strictly to KPI totals)
  const { buckets, bucketForDay } = buildTimeBuckets(range.from, range.to, granularity);
  const bucketState = new Map(
    buckets.map(b => [
      b.bucket,
      {
        from: b.from,
        to: b.to,
        sales: [] as StockOutInvoice[],
        returns: [] as InventoryReturn[],
        grossSalesCents: 0,
        returnsCents: 0,
        purchasesCents: 0,
        expensesCents: 0,
        cashInCents: 0,
        cashOutCents: 0,
      },
    ])
  );

  for (const inv of curSales) {
    const bKey = bucketForDay(getDocDayKey(inv, timeZone));
    const st = bKey ? bucketState.get(bKey) : undefined;
    if (!st) continue;
    st.sales.push(inv);
    st.grossSalesCents += getInvoiceTotalCents(inv);
  }
  for (const ret of curReturns) {
    const bKey = bucketForDay(getDocDayKey(ret, timeZone));
    const st = bKey ? bucketState.get(bKey) : undefined;
    if (!st) continue;
    st.returns.push(ret);
    st.returnsCents += getReturnRefundCents(ret);
  }
  for (const pur of curPurchases) {
    const bKey = bucketForDay(getDocDayKey(pur, timeZone));
    const st = bKey ? bucketState.get(bKey) : undefined;
    if (!st) continue;
    st.purchasesCents += getInvoiceTotalCents(pur);
  }
  for (const exp of curExpenses) {
    const bKey = bucketForDay(exp.dayKey);
    const st = bKey ? bucketState.get(bKey) : undefined;
    if (!st) continue;
    st.expensesCents += exp.amountCents;
  }
  for (const { row, dayKey } of cashFlowComp.ledgerWithDay) {
    if (row.type === 'opening_balance') continue;
    if (!inDayRange(dayKey, range.from, range.to)) continue;
    const bKey = bucketForDay(dayKey);
    const st = bKey ? bucketState.get(bKey) : undefined;
    if (!st) continue;
    st.cashInCents += Math.max(0, decimalToCents(row.amountIn));
    st.cashOutCents += Math.max(0, decimalToCents(row.amountOut));
  }

  const periodSeries: PeriodFinancialPoint[] = buckets.map(b => {
    const st = bucketState.get(b.bucket)!;
    const netRevCents = st.grossSalesCents - st.returnsCents;
    const point: PeriodFinancialPoint = {
      bucket: b.bucket,
      from: st.from,
      to: st.to,
      grossSales: centsToMoney(st.grossSalesCents),
      customerReturns: centsToMoney(st.returnsCents),
      netRevenue: centsToMoney(netRevCents),
      purchases: centsToMoney(st.purchasesCents),
      expenses: centsToMoney(st.expensesCents),
      cashIn: centsToMoney(st.cashInCents),
      cashOut: centsToMoney(st.cashOutCents),
      netCashMovement: centsToMoney(st.cashInCents - st.cashOutCents),
    };
    if (includeFinancialCosts) {
      const bf = financialSummary(st.sales, st.returns);
      point.cogs = bf.cogs;
      point.grossProfit = bf.grossProfit;
      point.operatingProfit =
        bf.grossProfit === null ? null : centsToMoney(decimalToCents(bf.grossProfit) - st.expensesCents);
    }
    return point;
  });

  // 6-Month Business Overview ending at range.to's month
  const endMonthAnchor = `${range.to.slice(0, 7)}-01`;
  const monthlyOverview: MonthlyOverviewPoint[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const monthStart = shiftMonths(endMonthAnchor, -offset);
    const ym = monthStart.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

    const mSales = stockOutInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), monthStart, monthEnd));
    const mReturns = customerReturns.filter(ret => inDayRange(getDocDayKey(ret, timeZone), monthStart, monthEnd));
    const mSalesCents = mSales.reduce((s, inv) => s + getInvoiceTotalCents(inv), 0);
    const mRetCents = mReturns.reduce((s, r) => s + getReturnRefundCents(r), 0);
    const mExpCents = allExpenses
      .filter(e => inDayRange(e.dayKey, monthStart, monthEnd))
      .reduce((s, e) => s + e.amountCents, 0);

    let mCashInCents = 0;
    let mCashOutCents = 0;
    for (const { row, dayKey } of cashFlowComp.ledgerWithDay) {
      if (row.type === 'opening_balance') continue;
      if (inDayRange(dayKey, monthStart, monthEnd)) {
        mCashInCents += Math.max(0, decimalToCents(row.amountIn));
        mCashOutCents += Math.max(0, decimalToCents(row.amountOut));
      }
    }

    const pt: MonthlyOverviewPoint = {
      month: ym,
      netRevenue: centsToMoney(mSalesCents - mRetCents),
      expenses: centsToMoney(mExpCents),
      cashIn: centsToMoney(mCashInCents),
      cashOut: centsToMoney(mCashOutCents),
      netCashMovement: centsToMoney(mCashInCents - mCashOutCents),
    };
    if (includeFinancialCosts) {
      const mf = financialSummary(mSales, mReturns);
      pt.grossProfit = mf.grossProfit;
      pt.operatingProfit =
        mf.grossProfit === null ? null : centsToMoney(decimalToCents(mf.grossProfit) - mExpCents);
    }
    monthlyOverview.push(pt);
  }

  // Executive Financial Summary (strictly omits cost/profit for viewer)
  const executive: ExecutiveFinancialSummary = {
    grossSales: makeDelta(centsToMoney(curSalesCents), centsToMoney(prevSalesCents), comparison),
    customerReturns: makeDelta(centsToMoney(curReturnsCents), centsToMoney(prevReturnsCents), comparison),
    netRevenue: makeDelta(curNetSales, prevNetSales, comparison),
    discountsTotal: centsToMoney(curDiscountsCents),
    discountRatePct,
    unitsSold: makeDelta(curNetUnits, prevNetUnits, comparison),
    averageOrderValue: {
      current: curAov,
      previous: comparison === 'none' ? null : prevAov,
      deltaPct: curAov !== null && prevAov !== null ? calcDeltaPct(curAov, prevAov, comparison) : null,
      available: curAov !== null,
    },
    returnRateByValuePct,
    returnRateByCountPct,
    operatingExpenses: makeDelta(centsToMoney(curExpensesCents), centsToMoney(prevExpensesCents), comparison),
    lossesTotal,
  };

  let profitability: ProfitabilityMetrics | undefined;

  if (includeFinancialCosts) {
    profitability = {
      revenue: curFinSummary.revenue,
      cogs: curFinSummary.cogs,
      grossProfit: curFinSummary.grossProfit,
      margin: curFinSummary.margin,
      missingCosts: curFinSummary.missingCosts,
    };

    const curOpProfit =
      curFinSummary.grossProfit === null
        ? null
        : centsToMoney(decimalToCents(curFinSummary.grossProfit) - curExpensesCents);
    const prevOpProfit =
      prevFinSummary.grossProfit === null
        ? null
        : centsToMoney(decimalToCents(prevFinSummary.grossProfit) - prevExpensesCents);

    executive.cogs = {
      current: curFinSummary.cogs,
      previous: comparison === 'none' ? null : prevFinSummary.cogs,
      deltaPct:
        curFinSummary.cogs !== null && prevFinSummary.cogs !== null
          ? calcDeltaPct(curFinSummary.cogs, prevFinSummary.cogs, comparison)
          : null,
      available: curFinSummary.cogs !== null,
      missingCosts: curFinSummary.missingCosts,
      affectedCount: missingCostAffectedCount,
    };
    executive.grossProfit = {
      current: curFinSummary.grossProfit,
      previous: comparison === 'none' ? null : prevFinSummary.grossProfit,
      deltaPct:
        curFinSummary.grossProfit !== null && prevFinSummary.grossProfit !== null
          ? calcDeltaPct(curFinSummary.grossProfit, prevFinSummary.grossProfit, comparison)
          : null,
      available: curFinSummary.grossProfit !== null,
      missingCosts: curFinSummary.missingCosts,
      affectedCount: missingCostAffectedCount,
    };
    executive.grossMarginPct = {
      current: curFinSummary.margin,
      previous: comparison === 'none' ? null : prevFinSummary.margin,
      deltaPts:
        comparison !== 'none' && curFinSummary.margin !== null && prevFinSummary.margin !== null
          ? round2(curFinSummary.margin - prevFinSummary.margin)
          : null,
      available: curFinSummary.margin !== null && curNetSalesCents > 0,
      missingCosts: curFinSummary.missingCosts,
    };
    executive.operatingProfit = {
      current: curOpProfit,
      previous: comparison === 'none' ? null : prevOpProfit,
      deltaPct:
        curOpProfit !== null && prevOpProfit !== null
          ? calcDeltaPct(curOpProfit, prevOpProfit, comparison)
          : null,
      available: curOpProfit !== null,
      missingCosts: curFinSummary.missingCosts,
      affectedCount: missingCostAffectedCount,
      basis: 'recorded_expenses',
    };
  }

  return {
    curSales,
    prevSales,
    curReturns,
    prevReturns,
    curPurchases,
    prevPurchases,
    curSalesCents,
    prevSalesCents,
    curReturnsCents,
    prevReturnsCents,
    curPurchasesCents,
    prevPurchasesCents,
    curNetSales,
    prevNetSales,
    curOutstanding,
    prevOutstanding,
    salesByPaymentStatus,
    salesTrend,
    topSellingItems,
    profitability,
    executive,
    periodSeries,
    monthlyOverview,
    salesByCategory,
    productPerformance,
    allProductPerformance,
    customerAnalytics: {
      activeCustomersCount: custMap.size,
      newCustomersCount,
      repeatCustomersCount,
      topCustomers,
    },
    expenses: expensesSummary,
    missingCostAffectedCount,
  };
}
