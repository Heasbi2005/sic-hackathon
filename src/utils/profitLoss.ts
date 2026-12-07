import type {
  ExpenseRecord,
  FinancialEntry,
  InventoryAuditRecord,
  InventoryReturn,
  Product,
  StockOutInvoice,
} from '../types/inventory';
import { isPostedDocumentStatus } from '../domain/documentRegistry';
import { getInvoicePaymentSnapshot } from './accounting';
import { centsToMoney, decimalToCents } from './financialEngine';
import { round2 } from './invoice';
import { resolveDateRanges, toDayKey } from '../../server/analytics/dateRange';
import type { DateRangePreset } from '../components/patterns';

export interface ProfitLossBreakdown {
  netSales: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
  expensesTotal: number;
  expensesByCategory: Array<{ category: string; amount: number }>;
  lossesTotal: number;
  netProfit: number;
  missingCostInvoiceIds: string[];
  missingCostCount: number;
}

export interface MonthlyProfitPoint {
  month: string; // YYYY-MM
  netSales: number;
  expenses: number;
  netProfit: number;
}

function inRange(dayKey: string, from: string, to: string): boolean {
  return Boolean(dayKey) && dayKey >= from && dayKey <= to;
}

export function computeProfitLossForWindow(input: {
  from: string;
  to: string;
  products: Product[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  expenses: ExpenseRecord[];
  financialEntries: FinancialEntry[];
  inventoryAudits: InventoryAuditRecord[];
}): ProfitLossBreakdown {
  const postedSales = input.stockOutInvoices.filter(
    inv => isPostedDocumentStatus(inv.status) && inRange(toDayKey(inv.date || inv.createdAt), input.from, input.to)
  );
  const postedReturns = input.returns.filter(
    ret => ret.status === 'confirmed' && ret.direction === 'customer' && inRange(toDayKey(ret.timestamp), input.from, input.to)
  );
  const unlinkedCustomerReturnsCents = postedReturns
    .filter(r => !r.originalInvoiceId)
    .reduce((sum, r) => sum + decimalToCents(r.totalRefundAmount || 0), 0);

  const salesCents = postedSales.reduce(
    (sum, inv) => sum + decimalToCents(getInvoicePaymentSnapshot(inv).adjustedNetTotal),
    0
  );
  const netSales = centsToMoney(salesCents - unlinkedCustomerReturnsCents);

  const productById = new Map(input.products.map(p => [p.id, p]));
  const missingCostInvoiceIds: string[] = [];
  let cogsCents = 0;

  for (const inv of postedSales) {
    let invMissingCost = false;
    for (const item of inv.items || []) {
      const goodReturned = postedReturns
        .filter(
          r =>
            r.disposition === 'resaleable' &&
            r.originalInvoiceId &&
            (r.originalInvoiceId === inv.id || r.originalInvoiceId === inv.invoiceNumber) &&
            r.productId === item.productId
        )
        .reduce((sum, r) => sum + r.quantity, 0);
      if (item.unitCostAtSale === undefined) {
        invMissingCost = true;
      }
      const product = productById.get(item.productId);
      const unitCost = item.unitCostAtSale ?? product?.costPrice ?? 0;
      const netPieces = Math.max(0, item.pieces - goodReturned);
      cogsCents += Math.round(netPieces * decimalToCents(unitCost));
    }
    if (invMissingCost) {
      missingCostInvoiceIds.push(inv.id);
    }
  }

  for (const ret of postedReturns.filter(r => r.disposition === 'resaleable' && !r.originalInvoiceId)) {
    const unitCost = ret.costUnitRate || productById.get(ret.productId)?.costPrice || 0;
    cogsCents -= Math.round(ret.quantity * decimalToCents(unitCost));
  }
  const cogs = centsToMoney(Math.max(0, cogsCents));
  const grossProfit = centsToMoney(decimalToCents(netSales) - decimalToCents(cogs));
  const marginPct = netSales > 0 ? round2((grossProfit / netSales) * 100) : 0;

  // Expenses in window (new ExpenseRecord[] + legacy financialEntries kind === 'expense')
  const categoryMap = new Map<string, number>();
  for (const exp of input.expenses) {
    if (!inRange(toDayKey(exp.date), input.from, input.to)) continue;
    const cat = exp.categoryName || 'مصروفات عامة';
    categoryMap.set(cat, (categoryMap.get(cat) || 0) + decimalToCents(exp.amount));
  }
  for (const entry of input.financialEntries) {
    if (entry.kind !== 'expense') continue;
    if (!inRange(toDayKey(entry.date), input.from, input.to)) continue;
    const cat = 'مصروفات تشغيلية';
    categoryMap.set(cat, (categoryMap.get(cat) || 0) + decimalToCents(entry.amount));
  }
  const expensesByCategory = [...categoryMap.entries()]
    .map(([category, cents]) => ({ category, amount: centsToMoney(cents) }))
    .sort((a, b) => b.amount - a.amount);
  const expensesTotal = centsToMoney(
    expensesByCategory.reduce((sum, row) => sum + decimalToCents(row.amount), 0)
  );

  // Losses (damaged returns + confirmed audit shortages in window)
  const damagedLossCents = postedReturns
    .filter(r => r.disposition === 'damaged')
    .reduce((sum, r) => sum + Math.round(r.quantity * decimalToCents(r.costUnitRate || 0)), 0);
  const auditShortageCents = input.inventoryAudits
    .filter(a => a.status === 'confirmed' && inRange(toDayKey(a.auditDate || a.createdAt), input.from, input.to))
    .reduce((sum, a) => sum + decimalToCents(a.totalShortageValuation || 0), 0);
  const lossesTotal = centsToMoney(damagedLossCents + auditShortageCents);

  const netProfit = centsToMoney(
    decimalToCents(grossProfit) - decimalToCents(expensesTotal) - decimalToCents(lossesTotal)
  );

  return {
    netSales,
    cogs,
    grossProfit,
    marginPct,
    expensesTotal,
    expensesByCategory,
    lossesTotal,
    netProfit,
    missingCostInvoiceIds,
    missingCostCount: missingCostInvoiceIds.length,
  };
}

export function computeProfitAndLossReport(input: {
  preset: DateRangePreset;
  customFrom?: string;
  customTo?: string;
  products: Product[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  expenses: ExpenseRecord[];
  financialEntries: FinancialEntry[];
  inventoryAudits: InventoryAuditRecord[];
  now?: Date;
}) {
  const { range, previousRange, today } = resolveDateRanges({
    preset: input.preset,
    from: input.customFrom,
    to: input.customTo,
    now: input.now,
  });

  const current = computeProfitLossForWindow({
    from: range.from,
    to: range.to,
    products: input.products,
    stockOutInvoices: input.stockOutInvoices,
    returns: input.returns,
    expenses: input.expenses,
    financialEntries: input.financialEntries,
    inventoryAudits: input.inventoryAudits,
  });

  const previous = computeProfitLossForWindow({
    from: previousRange.from,
    to: previousRange.to,
    products: input.products,
    stockOutInvoices: input.stockOutInvoices,
    returns: input.returns,
    expenses: input.expenses,
    financialEntries: input.financialEntries,
    inventoryAudits: input.inventoryAudits,
  });

  const inventoryValueAtCost = centsToMoney(
    input.products
      .filter(p => !p.isArchived)
      .reduce((sum, p) => sum + Math.round(p.quantity * decimalToCents(p.costPrice)), 0)
  );

  // Last 6 months profit-by-month
  const monthly: MonthlyProfitPoint[] = [];
  const baseDate = new Date(`${today}T12:00:00Z`);
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() - offset, 1));
    const ym = d.toISOString().slice(0, 7);
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);
    const mData = computeProfitLossForWindow({
      from: `${ym}-01`,
      to: lastDay,
      products: input.products,
      stockOutInvoices: input.stockOutInvoices,
      returns: input.returns,
      expenses: input.expenses,
      financialEntries: input.financialEntries,
      inventoryAudits: input.inventoryAudits,
    });
    monthly.push({
      month: ym,
      netSales: mData.netSales,
      expenses: mData.expensesTotal,
      netProfit: mData.netProfit,
    });
  }

  return {
    range,
    previousRange,
    current,
    previous,
    inventoryValueAtCost,
    monthly,
  };
}
