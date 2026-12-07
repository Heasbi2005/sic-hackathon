import type { DatabaseSchema } from '../inventoryRepository';
import type {
  InventoryReturn,
  PaymentStatus,
  Product,
  PurchaseInvoice,
  StockOutInvoice,
} from '../../src/types/inventory';
import {
  allocateDiscountProRata,
  buildPartyAging,
  calculateFinancialSummary,
  getInvoicePaymentSnapshot,
  hasConfiguredOpeningBalance,
} from '../../src/utils/accounting';
import { expiryAlerts } from '../../src/utils/expiry';
import { centsToMoney, decimalToCents } from '../../src/utils/financialEngine';
import { financialSummary } from '../../src/utils/financialSummary';
import { round2 } from '../../src/utils/invoice';
import { addDaysToKey, DEFAULT_TIMEZONE, resolveDateRanges, toDayKey } from './dateRange';
import type {
  AppRole,
  AttentionItem,
  DashboardAnalyticsResponse,
  MetricDelta,
  ReorderItemRow,
  SalesPaymentStatusRow,
  SalesTrendPoint,
  TopDebtorItem,
  TopSellingItem,
} from './types';

function isConfirmedDocument(doc: { status?: string } | null | undefined): boolean {
  if (!doc) return false;
  return doc.status === 'confirmed';
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

function makeDelta(current: number, previous: number): MetricDelta {
  return {
    current,
    previous,
    deltaPct: calcDeltaPct(current, previous),
  };
}

function inDayRange(dayKey: string, from: string, to: string): boolean {
  return Boolean(dayKey) && dayKey >= from && dayKey <= to;
}

function getDocDayKey(doc: { date?: string; createdAt?: string; timestamp?: string }, timeZone: string): string {
  return toDayKey(doc.date || doc.timestamp || doc.createdAt, timeZone);
}

function getInvoiceTotalCents(inv: StockOutInvoice | PurchaseInvoice): number {
  const raw = 'finalTotal' in inv && inv.finalTotal !== undefined ? inv.finalTotal : inv.netTotal;
  return Math.max(0, decimalToCents(Number(raw) || 0));
}

export interface ComputeDashboardInput {
  data: DatabaseSchema;
  dataVersion: number;
  role: AppRole;
  range?: string | null;
  from?: string | null;
  to?: string | null;
  topLimit?: number;
  now?: Date;
  timeZone?: string;
  pendingIntelligenceCount?: number;
}

export function computeDashboardAnalytics(input: ComputeDashboardInput): DashboardAnalyticsResponse {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone || DEFAULT_TIMEZONE;
  const { range, previousRange, today } = resolveDateRanges({
    preset: input.range,
    from: input.from,
    to: input.to,
    now,
    timeZone,
  });

  const products: Product[] = (input.data.products || []).filter(p => !p.isArchived);
  const stockOutInvoices: StockOutInvoice[] = (input.data.stockOutInvoices || []).filter(isConfirmedDocument);
  const purchaseInvoices: PurchaseInvoice[] = (input.data.purchaseInvoices || []).filter(isConfirmedDocument);
  const customerReturns: InventoryReturn[] = (input.data.returns || []).filter(
    r => isConfirmedDocument(r) && r.direction === 'customer'
  );

  // Partition sales invoices, purchases, and customer returns into current vs previous range
  const curSales = stockOutInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), range.from, range.to));
  const prevSales = stockOutInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), previousRange.from, previousRange.to));

  const curReturns = customerReturns.filter(ret => inDayRange(getDocDayKey(ret, timeZone), range.from, range.to));
  const prevReturns = customerReturns.filter(ret => inDayRange(getDocDayKey(ret, timeZone), previousRange.from, previousRange.to));

  const curPurchases = purchaseInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), range.from, range.to));
  const prevPurchases = purchaseInvoices.filter(inv => inDayRange(getDocDayKey(inv, timeZone), previousRange.from, previousRange.to));

  // 1. Sales Activity (summed in integer piastres)
  const sumSalesCents = (list: StockOutInvoice[]) =>
    list.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);
  const sumReturnsCents = (list: InventoryReturn[]) =>
    list.reduce((sum, ret) => sum + Math.max(0, decimalToCents(Number(ret.totalRefundAmount) || 0)), 0);

  const curSalesCents = sumSalesCents(curSales);
  const prevSalesCents = sumSalesCents(prevSales);
  const curReturnsCents = sumReturnsCents(curReturns);
  const prevReturnsCents = sumReturnsCents(prevReturns);

  const curNetSales = centsToMoney(curSalesCents - curReturnsCents);
  const prevNetSales = centsToMoney(prevSalesCents - prevReturnsCents);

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

  // 2. Inventory Summary (current snapshot)
  let quantityInHand = 0;
  let damagedAndQuarantinedQuantity = 0;
  let lowStockItems = 0;
  let outOfStockItems = 0;
  let aboveThresholdCount = 0;

  for (const product of products) {
    const qty = Math.max(0, Number(product.quantity) || 0);
    quantityInHand += qty;

    const damaged = Math.max(0, Number(product.damagedQuantity) || 0);
    const quarantined = (product.batches || [])
      .filter(b => b.status === 'quarantine' && (Number(b.remainingQuantity) || 0) > 0)
      .reduce((sum, b) => sum + Math.max(0, Number(b.remainingQuantity) || 0), 0);
    damagedAndQuarantinedQuantity += damaged + quarantined;

    const minLimit = Math.max(0, Number(product.minStockLimit ?? product.reorderPoint ?? 0));
    if (qty <= 0) {
      outOfStockItems += 1;
    } else if (qty <= minLimit) {
      lowStockItems += 1;
    } else {
      aboveThresholdCount += 1;
    }
  }

  const expiryAlertDays = Math.max(60, Number(input.data.expiryAlertDays) || 60);
  const alerts = expiryAlerts(products, expiryAlertDays, today);
  const expiringBatches = alerts.filter(a => a.status === 'expiring_soon').length;
  const expiredBatches = alerts.filter(a => a.status === 'expired').length;
  const allItems = products.length;
  const aboveThresholdPct = allItems === 0 ? 0 : round2((aboveThresholdCount / allItems) * 100);

  // 3. Top Selling Items in range (net of customer returns in range)
  const productById = new Map(products.map(p => [p.id, p]));
  const topMap = new Map<string, { productId: string; productName: string; barcode: string; qty: number; revenueCents: number }>();

  for (const inv of curSales) {
    const items = inv.items || [];
    const lineNets = items.map(it =>
      (it as any).lineNetTotal !== undefined
        ? Number((it as any).lineNetTotal) || 0
        : (it as any).netTotal !== undefined
          ? Number((it as any).netTotal) || 0
          : (Number(it.netUnitPrice) || 0) * (Number(it.pieces) || 0)
    );
    const invDiscount = Math.max(0, Number(inv.invoiceDiscountValue) || 0);
    const allocatedDiscounts = invDiscount > 0 ? allocateDiscountProRata(lineNets, invDiscount) : lineNets.map(() => 0);

    items.forEach((item, idx) => {
      const existing = topMap.get(item.productId) || {
        productId: item.productId,
        productName: item.productName || productById.get(item.productId)?.name || item.productId,
        barcode: item.barcode || productById.get(item.productId)?.barcode || '',
        qty: 0,
        revenueCents: 0,
      };
      const netLineCents = Math.max(0, decimalToCents(lineNets[idx]) - decimalToCents(allocatedDiscounts[idx] || 0));
      existing.qty += Math.max(0, Number(item.pieces) || 0);
      existing.revenueCents += netLineCents;
      topMap.set(item.productId, existing);
    });
  }

  for (const ret of curReturns) {
    const existing = topMap.get(ret.productId);
    if (!existing) continue;
    existing.qty = Math.max(0, existing.qty - Math.max(0, Number(ret.quantity) || 0));
    existing.revenueCents = Math.max(0, existing.revenueCents - Math.max(0, decimalToCents(Number(ret.totalRefundAmount) || 0)));
  }

  const topLimit = Math.max(1, Math.min(20, input.topLimit ?? 8));
  const topSellingItems: TopSellingItem[] = [...topMap.values()]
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

  // 4. Purchases Summary
  const curPurchasesCents = curPurchases.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);
  const prevPurchasesCents = prevPurchases.reduce((sum, inv) => sum + getInvoiceTotalCents(inv), 0);

  // 5. Sales by Payment Status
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

  // 6. Needs Attention list (expiry, stock, receivables)
  const needsAttention: AttentionItem[] = [];
  for (const alert of alerts.slice(0, 8)) {
    needsAttention.push({
      id: alert.id,
      type: alert.status === 'expired' ? 'expired' : 'expiring',
      category: 'expiry',
      title: alert.productName,
      subtitle: `${alert.expiryDate} (${alert.quantity})`,
      severity: alert.status === 'expired' ? 'danger' : 'warning',
      href: `/inventory/items/${encodeURIComponent(alert.productId)}`,
    });
  }
  for (const p of products) {
    if (needsAttention.length >= 20) break;
    const minLimit = Math.max(0, Number(p.minStockLimit ?? p.reorderPoint ?? 0));
    if (p.quantity <= 0) {
      needsAttention.push({
        id: `stock-out:${p.id}`,
        type: 'out_of_stock',
        category: 'stock',
        title: p.name,
        subtitle: `0 / ${minLimit}`,
        severity: 'danger',
        href: `/inventory/items/${encodeURIComponent(p.id)}`,
      });
    } else if (p.quantity <= minLimit) {
      needsAttention.push({
        id: `stock-low:${p.id}`,
        type: 'low_stock',
        category: 'stock',
        title: p.name,
        subtitle: `${p.quantity} / ${minLimit}`,
        severity: 'warning',
        href: `/inventory/items/${encodeURIComponent(p.id)}`,
      });
    }
  }
  for (const inv of stockOutInvoices) {
    if (needsAttention.length >= 30) break;
    const snap = getInvoicePaymentSnapshot(inv);
    if (snap.remainingAmount > 0) {
      needsAttention.push({
        id: `outstanding:${inv.id}`,
        type: 'outstanding_invoice',
        category: 'receivables',
        title: inv.invoiceNumber || inv.id,
        subtitle: `${inv.customerName || ''} · ${snap.remainingAmount}`.trim(),
        severity: 'info',
        href: `/sales/invoices?status=${snap.paymentStatus}&q=${encodeURIComponent(inv.invoiceNumber || inv.id)}`,
      });
    }
  }

  // 7. Daily Sales Trend (exact sum across days matches curNetSales)
  const dailyCents = new Map<string, number>();
  let cursor = range.from;
  for (let i = 0; i < 400 && cursor <= range.to; i++) {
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
      dailyCents.set(
        dk,
        (dailyCents.get(dk) || 0) - Math.max(0, decimalToCents(Number(ret.totalRefundAmount) || 0))
      );
    }
  }
  const salesTrend: SalesTrendPoint[] = [...dailyCents.entries()].map(([date, cents]) => ({
    date,
    netSales: centsToMoney(cents),
  }));

  // 8. Financial KPIs + Top Debtors + Reorder Items
  const finAll = calculateFinancialSummary({
    products,
    purchaseInvoices: input.data.purchaseInvoices || [],
    stockOutInvoices: input.data.stockOutInvoices || [],
    returns: input.data.returns || [],
    paymentVouchers: input.data.paymentVouchers || [],
    inventoryAudits: input.data.inventoryAudits || [],
    companies: input.data.companies || [],
    suppliers: input.data.suppliers || [],
    delegates: input.data.delegates || [],
    expensesList: input.data.expenses || [],
    openingBalance: input.data.openingBalance,
    financialEntries: input.data.financialEntries || [],
  });

  const customerAging = buildPartyAging({
    partyKind: 'customer',
    companies: input.data.companies || [],
    suppliers: input.data.suppliers || [],
    delegates: input.data.delegates || [],
    purchaseInvoices: input.data.purchaseInvoices || [],
    stockOutInvoices: input.data.stockOutInvoices || [],
    returns: input.data.returns || [],
    paymentVouchers: input.data.paymentVouchers || [],
    now,
  });

  const topDebtors: TopDebtorItem[] = customerAging
    .filter(row => row.remaining > 0)
    .slice(0, 8)
    .map(row => ({
      key: row.key,
      partyId: row.partyId,
      partyName: row.partyName,
      remaining: row.remaining,
      oldestInvoiceAgeDays: row.oldestInvoiceAgeDays,
      openInvoicesCount: row.openInvoicesCount,
    }));

  const reorderItems: ReorderItemRow[] = products
    .filter(p => {
      const reorderLevel = Math.max(0, Number(p.minStockLimit ?? p.reorderPoint ?? 0));
      return p.quantity <= reorderLevel;
    })
    .map(p => {
      const reorderLevel = Math.max(0, Number(p.minStockLimit ?? p.reorderPoint ?? 0));
      return {
        productId: p.id,
        productName: p.name,
        productCode: p.code || '',
        available: Math.max(0, Number(p.quantity) || 0),
        reorderLevel,
        deficit: Math.max(0, reorderLevel - Math.max(0, Number(p.quantity) || 0)),
      };
    })
    .sort((a, b) => (a.available === 0 ? -1 : b.available === 0 ? 1 : b.deficit - a.deficit))
    .slice(0, 8);

  const hasOpeningBalance = hasConfiguredOpeningBalance(
    input.data.openingBalance,
    input.data.financialEntries || []
  );

  const response: DashboardAnalyticsResponse = {
    range,
    previousRange,
    generatedAt: now.toISOString(),
    dataVersion: input.dataVersion,
    currency: input.data.currency || 'EGP',
    timeZone,
    salesActivity: {
      invoicesCount: makeDelta(curSales.length, prevSales.length),
      netSales: makeDelta(curNetSales, prevNetSales),
      outstandingInvoices: {
        count: curOutstanding.count,
        amount: curOutstanding.amount,
        previousCount: prevOutstanding.count,
        previousAmount: prevOutstanding.amount,
        deltaPct: calcDeltaPct(curOutstanding.amount, prevOutstanding.amount),
      },
      customerReturns: {
        count: curReturns.length,
        amount: centsToMoney(curReturnsCents),
        previousCount: prevReturns.length,
        previousAmount: centsToMoney(prevReturnsCents),
        deltaPct: calcDeltaPct(centsToMoney(curReturnsCents), centsToMoney(prevReturnsCents)),
      },
    },
    inventorySummary: {
      quantityInHand,
      damagedAndQuarantinedQuantity,
    },
    productDetails: {
      allItems,
      lowStockItems,
      outOfStockItems,
      expiringBatches,
      expiredBatches,
      aboveThresholdPct,
    },
    topSellingItems,
    purchasesSummary: {
      invoicesCount: makeDelta(curPurchases.length, prevPurchases.length),
      totalValue: makeDelta(centsToMoney(curPurchasesCents), centsToMoney(prevPurchasesCents)),
    },
    salesByPaymentStatus,
    needsAttention,
    kpis: {
      customersOwedToUs: finAll.customersOwedToUs,
      suppliersOwedByUs: finAll.suppliersOwedByUs,
      cashInBox: finAll.cashInBox,
      hasOpeningBalance,
      inventoryValueAtCost: finAll.inventoryValueAtCost,
    },
    salesTrend,
    topDebtors,
    reorderItems,
    onboarding: {
      hasAnyProduct: products.length > 0,
      hasAnyPurchase: purchaseInvoices.length > 0,
      hasAnySale: stockOutInvoices.length > 0,
    },
    pendingIntelligenceCount: input.pendingIntelligenceCount ?? 0,
  };

  // Role-based omission: viewer never sees cost / profit / margin
  if (input.role !== 'viewer') {
    const fin = financialSummary(curSales, curReturns);
    response.profitability = {
      revenue: fin.revenue,
      cogs: fin.cogs,
      grossProfit: fin.grossProfit,
      margin: fin.margin,
      missingCosts: fin.missingCosts,
    };
  }

  return response;
}
