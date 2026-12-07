import type {
  ExpenseRecord,
  FinancialEntry,
  InventoryReturn,
  PaymentStatus,
  PaymentVoucher,
  Product,
  PurchaseInvoice,
  StockMovement,
  StockOutInvoice,
} from '../types/inventory';
import { isPostedDocumentStatus } from '../domain/documentRegistry';
import { allocateDiscountProRata, getInvoicePaymentSnapshot } from './accounting';
import { expiryAlerts } from './expiry';
import { centsToMoney, decimalToCents } from './financialEngine';
import { evaluateReorderAlerts } from './inventory';
import { round2 } from './invoice';
import { toDayKey } from '../../server/analytics/dateRange';

export type ReportId =
  | 'sales-by-item'
  | 'sales-by-customer'
  | 'purchases-by-supplier'
  | 'profit-by-item'
  | 'sales-by-payment-status'
  | 'inventory-valuation'
  | 'low-stock-reorder'
  | 'expiry-report'
  | 'item-card'
  | 'daily-summary';

function inRange(dayKey: string, from?: string, to?: string): boolean {
  if (!dayKey) return false;
  if (from && dayKey < from) return false;
  if (to && dayKey > to) return false;
  return true;
}

export function buildSalesByItemReport(input: {
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  products: Product[];
  from?: string;
  to?: string;
}) {
  const productById = new Map(input.products.map(p => [p.id, p]));
  const map = new Map<
    string,
    {
      id: string;
      productCode: string;
      productName: string;
      soldPieces: number;
      returnedPieces: number;
      netPieces: number;
      grossSales: number;
      netSales: number;
      cogs: number;
      grossProfit: number;
      marginPct: number;
    }
  >();

  const sales = input.stockOutInvoices.filter(
    inv => isPostedDocumentStatus(inv.status) && inRange(toDayKey(inv.date || inv.createdAt), input.from, input.to)
  );
  const custReturns = input.returns.filter(
    r =>
      r.status === 'confirmed' &&
      r.direction === 'customer' &&
      inRange(toDayKey(r.timestamp), input.from, input.to)
  );

  for (const inv of sales) {
    const items = inv.items || [];
    const lineNets = items.map(it => it.finalNetLineTotal ?? it.lineNetTotal ?? it.netUnitPrice * it.pieces);
    const invDiscount = Number(inv.invoiceDiscountAmount || 0);
    const shares = invDiscount > 0 ? allocateDiscountProRata(lineNets, invDiscount) : lineNets.map(() => 0);

    items.forEach((it, idx) => {
      const p = productById.get(it.productId);
      const existing = map.get(it.productId) || {
        id: it.productId,
        productCode: it.productCode || p?.code || '',
        productName: it.productName || p?.name || it.productId,
        soldPieces: 0,
        returnedPieces: 0,
        netPieces: 0,
        grossSales: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        marginPct: 0,
      };
      const netLine = Math.max(0, centsToMoney(decimalToCents(lineNets[idx]) - decimalToCents(shares[idx] || 0)));
      const unitCost = it.unitCostAtSale ?? p?.costPrice ?? 0;
      existing.soldPieces += it.pieces;
      existing.netPieces += it.pieces;
      existing.grossSales = centsToMoney(decimalToCents(existing.grossSales) + decimalToCents(it.lineSubtotal || netLine));
      existing.netSales = centsToMoney(decimalToCents(existing.netSales) + decimalToCents(netLine));
      existing.cogs = centsToMoney(decimalToCents(existing.cogs) + Math.round(it.pieces * decimalToCents(unitCost)));
      map.set(it.productId, existing);
    });
  }

  for (const ret of custReturns) {
    const existing = map.get(ret.productId);
    if (!existing) continue;
    const p = productById.get(ret.productId);
    existing.returnedPieces += ret.quantity;
    existing.netPieces = Math.max(0, existing.netPieces - ret.quantity);
    existing.netSales = centsToMoney(
      Math.max(0, decimalToCents(existing.netSales) - decimalToCents(ret.totalRefundAmount || 0))
    );
    if (ret.disposition === 'resaleable') {
      const unitCost = ret.unitCostAtSale ?? ret.costUnitRate ?? p?.costPrice ?? 0;
      existing.cogs = centsToMoney(
        Math.max(0, decimalToCents(existing.cogs) - Math.round(ret.quantity * decimalToCents(unitCost)))
      );
    }
  }

  return [...map.values()]
    .map(row => {
      const grossProfit = centsToMoney(decimalToCents(row.netSales) - decimalToCents(row.cogs));
      const marginPct = row.netSales > 0 ? round2((grossProfit / row.netSales) * 100) : 0;
      return { ...row, grossProfit, marginPct };
    })
    .sort((a, b) => b.netSales - a.netSales);
}

export function buildSalesByCustomerReport(input: {
  stockOutInvoices: StockOutInvoice[];
  from?: string;
  to?: string;
}) {
  const map = new Map<
    string,
    {
      id: string;
      customerName: string;
      invoicesCount: number;
      totalPieces: number;
      netSales: number;
      paid: number;
      remaining: number;
    }
  >();

  for (const inv of input.stockOutInvoices) {
    if (!isPostedDocumentStatus(inv.status)) continue;
    if (!inRange(toDayKey(inv.date || inv.createdAt), input.from, input.to)) continue;
    const snap = getInvoicePaymentSnapshot(inv);
    const key = inv.customerId || inv.customerName.trim().toLowerCase();
    const existing = map.get(key) || {
      id: key,
      customerName: inv.customerName,
      invoicesCount: 0,
      totalPieces: 0,
      netSales: 0,
      paid: 0,
      remaining: 0,
    };
    existing.invoicesCount += 1;
    existing.totalPieces += inv.totalPieces || 0;
    existing.netSales = centsToMoney(decimalToCents(existing.netSales) + decimalToCents(snap.adjustedNetTotal));
    existing.paid = centsToMoney(decimalToCents(existing.paid) + decimalToCents(snap.amountPaid));
    existing.remaining = centsToMoney(decimalToCents(existing.remaining) + Math.max(0, decimalToCents(snap.remainingAmount)));
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) => b.netSales - a.netSales);
}

export function buildPurchasesBySupplierReport(input: {
  purchaseInvoices: PurchaseInvoice[];
  from?: string;
  to?: string;
}) {
  const map = new Map<
    string,
    {
      id: string;
      supplierName: string;
      invoicesCount: number;
      totalPieces: number;
      netPurchases: number;
      paid: number;
      remaining: number;
    }
  >();

  for (const inv of input.purchaseInvoices) {
    if (!isPostedDocumentStatus(inv.status)) continue;
    if (!inRange(toDayKey(inv.date || inv.createdAt), input.from, input.to)) continue;
    const snap = getInvoicePaymentSnapshot(inv);
    const key = inv.supplierId || inv.supplierName.trim().toLowerCase();
    const existing = map.get(key) || {
      id: key,
      supplierName: inv.supplierName,
      invoicesCount: 0,
      totalPieces: 0,
      netPurchases: 0,
      paid: 0,
      remaining: 0,
    };
    existing.invoicesCount += 1;
    existing.totalPieces += inv.totalPieces || 0;
    existing.netPurchases = centsToMoney(decimalToCents(existing.netPurchases) + decimalToCents(snap.adjustedNetTotal));
    existing.paid = centsToMoney(decimalToCents(existing.paid) + decimalToCents(snap.amountPaid));
    existing.remaining = centsToMoney(decimalToCents(existing.remaining) + Math.max(0, decimalToCents(snap.remainingAmount)));
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) => b.netPurchases - a.netPurchases);
}

export function buildSalesByPaymentStatusReport(input: {
  stockOutInvoices: StockOutInvoice[];
  from?: string;
  to?: string;
}) {
  const order: PaymentStatus[] = ['paid', 'partial', 'credit', 'overpaid'];
  const labels: Record<PaymentStatus, string> = {
    paid: 'مسددة بالكامل',
    partial: 'سداد جزئي',
    credit: 'آجل',
    overpaid: 'دفعة زائدة',
  };
  const buckets = new Map<
    PaymentStatus,
    { id: PaymentStatus; statusLabel: string; count: number; netValue: number; collected: number; outstanding: number }
  >();
  for (const st of order) {
    buckets.set(st, { id: st, statusLabel: labels[st], count: 0, netValue: 0, collected: 0, outstanding: 0 });
  }
  for (const inv of input.stockOutInvoices) {
    if (!isPostedDocumentStatus(inv.status)) continue;
    if (!inRange(toDayKey(inv.date || inv.createdAt), input.from, input.to)) continue;
    const snap = getInvoicePaymentSnapshot(inv);
    const b = buckets.get(snap.paymentStatus) || buckets.get('credit')!;
    b.count += 1;
    b.netValue = centsToMoney(decimalToCents(b.netValue) + decimalToCents(snap.adjustedNetTotal));
    b.collected = centsToMoney(decimalToCents(b.collected) + decimalToCents(snap.amountPaid));
    b.outstanding = centsToMoney(decimalToCents(b.outstanding) + Math.max(0, decimalToCents(snap.remainingAmount)));
  }
  return [...buckets.values()];
}

export function buildInventoryValuationReport(products: Product[]) {
  return products
    .filter(p => !p.isArchived)
    .map(p => {
      const qty = Math.max(0, Number(p.quantity) || 0);
      const costValue = centsToMoney(Math.round(qty * decimalToCents(p.costPrice)));
      const retailValue = centsToMoney(Math.round(qty * decimalToCents(p.salePrice)));
      const potentialProfit = centsToMoney(decimalToCents(retailValue) - decimalToCents(costValue));
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        category: p.category,
        quantity: qty,
        unitCost: p.costPrice,
        salePrice: p.salePrice,
        costValue,
        retailValue,
        potentialProfit,
      };
    })
    .sort((a, b) => b.costValue - a.costValue);
}

export function buildLowStockReport(products: Product[]) {
  return evaluateReorderAlerts(products.filter(p => !p.isArchived)).map(a => ({
    id: a.productId,
    code: a.productCode,
    name: a.productName,
    category: a.category,
    available: a.currentQuantity,
    reorderLevel: a.minStockLimit,
    deficit: a.deficitPieces,
    suggestedOrder: a.suggestedOrderPieces,
    estimatedCost: a.estimatedReorderCost,
    urgency: a.urgency,
  }));
}

export function buildExpiryReport(products: Product[], expiryAlertDays = 60) {
  return expiryAlerts(products.filter(p => !p.isArchived), expiryAlertDays).map(a => ({
    id: a.id,
    productId: a.productId,
    productName: a.productName,
    batchNumber: a.batchNumber || '—',
    expiryDate: a.expiryDate,
    daysRemaining: a.daysRemaining,
    quantity: a.quantity,
    status: a.status,
  }));
}

export function buildItemCardReport(movements: StockMovement[], productId: string, from?: string, to?: string) {
  return movements
    .filter(m => m.productId === productId && inRange(toDayKey(m.timestamp), from, to))
    .slice()
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .map(m => ({
      id: m.id,
      date: m.timestamp,
      type: m.type,
      reference: m.reference,
      party: m.party,
      qtyIn: m.quantityIn ?? (m.newStock > m.previousStock ? m.quantity : 0),
      qtyOut: m.quantityOut ?? (m.newStock < m.previousStock ? m.quantity : 0),
      balanceAfter: m.newStock,
      unitCost: m.unitCost ?? 0,
    }));
}

export function buildDailySummaryReport(input: {
  day: string;
  stockOutInvoices: StockOutInvoice[];
  purchaseInvoices: PurchaseInvoice[];
  paymentVouchers: PaymentVoucher[];
  expenses: ExpenseRecord[];
  financialEntries: FinancialEntry[];
}) {
  const rows: Array<{
    id: string;
    section: string;
    docNumber: string;
    party: string;
    amountIn: number;
    amountOut: number;
    note: string;
  }> = [];

  for (const inv of input.stockOutInvoices) {
    if (!isPostedDocumentStatus(inv.status) || toDayKey(inv.date || inv.createdAt) !== input.day) continue;
    const snap = getInvoicePaymentSnapshot(inv);
    rows.push({
      id: `sale-${inv.id}`,
      section: 'مبيعات',
      docNumber: inv.invoiceNumber,
      party: inv.customerName,
      amountIn: snap.initialPaidAmount,
      amountOut: 0,
      note: `إجمالي الفاتورة ${snap.adjustedNetTotal.toFixed(2)}`,
    });
  }

  for (const inv of input.purchaseInvoices) {
    if (!isPostedDocumentStatus(inv.status) || toDayKey(inv.date || inv.createdAt) !== input.day) continue;
    const snap = getInvoicePaymentSnapshot(inv);
    rows.push({
      id: `pur-${inv.id}`,
      section: 'مشتريات',
      docNumber: inv.invoiceNumber,
      party: inv.supplierName,
      amountIn: 0,
      amountOut: snap.initialPaidAmount,
      note: `إجمالي الفاتورة ${snap.adjustedNetTotal.toFixed(2)}`,
    });
  }

  for (const v of input.paymentVouchers) {
    if (v.status !== 'confirmed' || toDayKey(v.date || v.createdAt) !== input.day) continue;
    rows.push({
      id: `v-${v.id}`,
      section: v.direction === 'IN' ? 'مقبوضات (سند قبض)' : 'مدفوعات (سند صرف)',
      docNumber: v.voucherNumber,
      party: v.partyName,
      amountIn: v.direction === 'IN' ? v.amount : 0,
      amountOut: v.direction === 'OUT' ? v.amount : 0,
      note: v.notes || '',
    });
  }

  for (const exp of input.expenses) {
    if (toDayKey(exp.date) !== input.day) continue;
    rows.push({
      id: `exp-${exp.id}`,
      section: 'مصروفات',
      docNumber: exp.id,
      party: exp.categoryName,
      amountIn: 0,
      amountOut: exp.amount,
      note: exp.note || '',
    });
  }

  for (const entry of input.financialEntries) {
    if (entry.kind !== 'expense' || toDayKey(entry.date) !== input.day) continue;
    rows.push({
      id: `fin-${entry.id}`,
      section: 'مصروفات',
      docNumber: entry.id,
      party: 'مصروف تشغيلي',
      amountIn: 0,
      amountOut: entry.amount,
      note: entry.notes,
    });
  }

  return rows;
}
