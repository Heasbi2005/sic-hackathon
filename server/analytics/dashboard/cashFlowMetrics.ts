import type { DatabaseSchema } from '../../inventoryRepository';
import {
  buildTreasuryLedger,
  calculateFinancialSummary,
  resolveOpeningCashAmount,
  type TreasuryLedgerRow,
} from '../../../src/utils/accounting';
import { centsToMoney, decimalToCents } from '../../../src/utils/financialEngine';
import { toDayKey } from '../dateRange';
import type {
  CashFlowSummary,
  ComparisonMode,
  DateRangeWindow,
  DimensionAmountRow,
  PreviousRangeWindow,
  RecentCashMovement,
} from '../types';
import { inDayRange, makeDelta } from './helpers';

export interface CashFlowComputation {
  summary: CashFlowSummary;
  ledger: TreasuryLedgerRow[];
  ledgerWithDay: Array<{ row: TreasuryLedgerRow; dayKey: string }>;
  allTimeCashInBox: number;
  finAll: ReturnType<typeof calculateFinancialSummary>;
}

export function computeCashFlowMetrics(input: {
  data: DatabaseSchema;
  activeProducts: DatabaseSchema['products'];
  range: DateRangeWindow;
  previousRange: PreviousRangeWindow;
  comparison: ComparisonMode;
  timeZone: string;
}): CashFlowComputation {
  const { data, activeProducts, range, previousRange, comparison, timeZone } = input;

  const finAll = calculateFinancialSummary({
    products: activeProducts,
    purchaseInvoices: data.purchaseInvoices || [],
    stockOutInvoices: data.stockOutInvoices || [],
    returns: data.returns || [],
    paymentVouchers: data.paymentVouchers || [],
    inventoryAudits: data.inventoryAudits || [],
    companies: data.companies || [],
    suppliers: data.suppliers || [],
    delegates: data.delegates || [],
    expensesList: data.expenses || [],
    openingBalance: data.openingBalance,
    financialEntries: data.financialEntries || [],
  });

  const opening = resolveOpeningCashAmount(data.openingBalance, data.financialEntries || []);
  const ledger = buildTreasuryLedger({
    purchaseInvoices: data.purchaseInvoices || [],
    stockOutInvoices: data.stockOutInvoices || [],
    returns: data.returns || [],
    paymentVouchers: data.paymentVouchers || [],
    expensesList: data.expenses || [],
    openingBalance: data.openingBalance,
    financialEntries: data.financialEntries || [],
  });

  const ledgerWithDay = ledger.map(row => ({
    row,
    dayKey: row.type === 'opening_balance' ? '' : toDayKey(row.date, timeZone),
  }));

  // Period opening cash = opening balance + net movements strictly before range.from
  let periodOpeningCents = opening.configured ? decimalToCents(opening.amount) : 0;
  let curInCents = 0;
  let curOutCents = 0;
  let prevInCents = 0;
  let prevOutCents = 0;

  const receiptSources = new Map<string, { amountCents: number; count: number }>();
  const paymentSources = new Map<string, { amountCents: number; count: number }>();

  const bump = (map: Map<string, { amountCents: number; count: number }>, key: string, cents: number) => {
    if (cents <= 0) return;
    const prev = map.get(key) || { amountCents: 0, count: 0 };
    prev.amountCents += cents;
    prev.count += 1;
    map.set(key, prev);
  };

  for (const { row, dayKey } of ledgerWithDay) {
    if (row.type === 'opening_balance') continue;
    const inCents = Math.max(0, decimalToCents(row.amountIn));
    const outCents = Math.max(0, decimalToCents(row.amountOut));

    if (dayKey && dayKey < range.from) {
      periodOpeningCents += inCents - outCents;
    }

    if (inDayRange(dayKey, range.from, range.to)) {
      curInCents += inCents;
      curOutCents += outCents;
      if (inCents > 0) bump(receiptSources, row.type, inCents);
      if (outCents > 0) bump(paymentSources, row.type, outCents);
    }

    if (inDayRange(dayKey, previousRange.from, previousRange.to)) {
      prevInCents += inCents;
      prevOutCents += outCents;
    }
  }

  // Breakdown by payment method where persisted on period invoices/vouchers
  const methodMap = new Map<string, { amountCents: number; count: number }>();
  for (const v of data.paymentVouchers || []) {
    if (v.status !== 'confirmed') continue;
    const dk = toDayKey(v.date || v.createdAt, timeZone);
    if (!inDayRange(dk, range.from, range.to)) continue;
    const methodKey = v.paymentMethod || 'unassigned';
    bump(methodMap, methodKey, Math.max(0, decimalToCents(v.amount)));
  }
  for (const inv of data.stockOutInvoices || []) {
    if (inv.status !== 'confirmed') continue;
    const dk = toDayKey(inv.date || inv.createdAt, timeZone);
    if (!inDayRange(dk, range.from, range.to)) continue;
    const paidCents = Math.max(0, decimalToCents(Number(inv.initialPaidAmount) || 0));
    if (paidCents > 0) {
      bump(methodMap, inv.paymentMethod || 'cash', paidCents);
    }
  }

  const toDimensionList = (map: Map<string, { amountCents: number; count: number }>): DimensionAmountRow[] =>
    [...map.entries()]
      .map(([key, v]) => ({
        key,
        label: key,
        amount: centsToMoney(v.amountCents),
        count: v.count,
      }))
      .sort((a, b) => b.amount - a.amount);

  const curNetCents = curInCents - curOutCents;
  const prevNetCents = prevInCents - prevOutCents;
  const periodClosingCents = periodOpeningCents + curNetCents;

  // Recent movements (latest 10 non-opening movements within range, or latest 10 overall if range empty)
  const inRangeRows = ledgerWithDay
    .filter(item => item.row.type !== 'opening_balance' && inDayRange(item.dayKey, range.from, range.to))
    .map(item => item.row);
  const recentSource = inRangeRows.length > 0 ? inRangeRows : ledger.filter(r => r.type !== 'opening_balance');
  const recentMovements: RecentCashMovement[] = recentSource
    .slice(-10)
    .reverse()
    .map(r => ({
      id: r.id,
      date: r.date,
      docNumber: r.docNumber,
      partyName: r.partyName,
      type: r.type,
      amountIn: r.amountIn,
      amountOut: r.amountOut,
      runningBalance: r.runningBalance,
      note: r.note,
    }));

  return {
    ledger,
    ledgerWithDay,
    allTimeCashInBox: finAll.cashInBox,
    finAll,
    summary: {
      openingBalanceConfigured: opening.configured,
      openingBalanceAmount: opening.amount,
      openingBalanceDate: opening.asOfDate,
      periodOpeningCash: centsToMoney(periodOpeningCents),
      cashIn: makeDelta(centsToMoney(curInCents), centsToMoney(prevInCents), comparison),
      cashOut: makeDelta(centsToMoney(curOutCents), centsToMoney(prevOutCents), comparison),
      netCashMovement: makeDelta(centsToMoney(curNetCents), centsToMoney(prevNetCents), comparison),
      periodClosingCash: centsToMoney(periodClosingCents),
      currentTreasuryBalance: finAll.cashInBox,
      receiptsBySource: toDimensionList(receiptSources),
      paymentsBySource: toDimensionList(paymentSources),
      byPaymentMethod: toDimensionList(methodMap),
      recentMovements,
    },
  };
}
