import type {
  ExpenseRecord,
  FinancialEntry,
  InventoryReturn,
  PurchaseInvoice,
  StockOutInvoice,
} from '../../../src/types/inventory';
import { decimalToCents } from '../../../src/utils/financialEngine';
import { round2 } from '../../../src/utils/invoice';
import { toDayKey } from '../dateRange';
import type { ComparisonMode, MetricDelta } from '../types';

export function isConfirmedDocument(doc: { status?: string } | null | undefined): boolean {
  if (!doc) return false;
  return doc.status === 'confirmed';
}

export function calcDeltaPct(
  current: number,
  previous: number,
  comparison: ComparisonMode = 'previous_period'
): number | null {
  if (comparison === 'none') return null;
  if (previous === 0) return null;
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

export function makeDelta(
  current: number,
  previous: number,
  comparison: ComparisonMode = 'previous_period'
): MetricDelta {
  return {
    current,
    previous: comparison === 'none' ? 0 : previous,
    deltaPct: calcDeltaPct(current, previous, comparison),
  };
}

export function inDayRange(dayKey: string, from: string, to: string): boolean {
  return Boolean(dayKey) && dayKey >= from && dayKey <= to;
}

export function getDocDayKey(
  doc: { date?: string; createdAt?: string; timestamp?: string },
  timeZone: string
): string {
  return toDayKey(doc.date || doc.timestamp || doc.createdAt, timeZone);
}

export function getInvoiceTotalCents(inv: StockOutInvoice | PurchaseInvoice): number {
  const raw = 'finalTotal' in inv && inv.finalTotal !== undefined ? inv.finalTotal : inv.netTotal;
  return Math.max(0, decimalToCents(Number(raw) || 0));
}

export function getReturnRefundCents(ret: InventoryReturn): number {
  return Math.max(0, decimalToCents(Number(ret.totalRefundAmount) || 0));
}

export function getLineNetRaw(item: StockOutInvoice['items'][number]): number {
  const anyItem = item as any;
  if (anyItem.lineNetTotal !== undefined) return Number(anyItem.lineNetTotal) || 0;
  if (anyItem.netTotal !== undefined) return Number(anyItem.netTotal) || 0;
  return (Number(item.netUnitPrice) || 0) * (Number(item.pieces) || 0);
}

export function getInvoiceLevelDiscountAmount(
  inv: StockOutInvoice,
  lineNets: number[]
): number {
  if (inv.invoiceDiscountAmount !== undefined && Number.isFinite(Number(inv.invoiceDiscountAmount))) {
    return Math.max(0, Number(inv.invoiceDiscountAmount));
  }
  const rawVal = Math.max(0, Number(inv.invoiceDiscountValue) || 0);
  if (rawVal <= 0) return 0;
  if (inv.invoiceDiscountType === 'percentage') {
    const sumLineNets = lineNets.reduce((sum, v) => sum + v, 0);
    return round2(sumLineNets * (rawVal / 100));
  }
  return rawVal;
}

export interface NormalizedExpenseItem {
  id: string;
  date: string;
  dayKey: string;
  categoryKey: string;
  categoryName: string;
  isUncategorized: boolean;
  amountCents: number;
  note: string;
}

export function collectNormalizedExpenses(
  expensesList: ExpenseRecord[] | undefined,
  financialEntries: FinancialEntry[] | undefined,
  timeZone: string
): NormalizedExpenseItem[] {
  const rows: NormalizedExpenseItem[] = [];
  for (const exp of expensesList || []) {
    const amountCents = Math.max(0, decimalToCents(Number(exp.amount) || 0));
    if (amountCents <= 0) continue;
    const rawCat = (exp.categoryName || '').trim();
    const isUncategorized = !rawCat;
    rows.push({
      id: exp.id,
      date: exp.date || exp.createdAt,
      dayKey: toDayKey(exp.date || exp.createdAt, timeZone),
      categoryKey: isUncategorized ? '__uncategorized__' : rawCat,
      categoryName: rawCat,
      isUncategorized,
      amountCents,
      note: exp.note || '',
    });
  }
  for (const entry of financialEntries || []) {
    if (entry.kind !== 'expense') continue;
    const amountCents = Math.max(0, decimalToCents(Number(entry.amount) || 0));
    if (amountCents <= 0) continue;
    rows.push({
      id: entry.id,
      date: entry.date,
      dayKey: toDayKey(entry.date, timeZone),
      categoryKey: '__legacy_operating__',
      categoryName: '',
      isUncategorized: true,
      amountCents,
      note: entry.notes || '',
    });
  }
  return rows;
}
