import type { DatabaseSchema } from '../../inventoryRepository';
import type { Product, StockOutInvoice } from '../../../src/types/inventory';
import { getInvoicePaymentSnapshot } from '../../../src/utils/accounting';
import { round2 } from '../../../src/utils/invoice';
import type {
  AttentionItem,
  CashFlowSummary,
  DataCoverageItem,
  ExecutiveFinancialSummary,
  ExpensesSummary,
  InventoryAnalyticsSummary,
  OwnerAlert,
  PayablesSummary,
  ReceivablesSummary,
  RecentActivityRow,
} from '../types';
import type { InventoryMetricsResult } from './inventoryMetrics';

export function computeAlertsAndCoverage(input: {
  data: DatabaseSchema;
  activeProducts: Product[];
  stockOutInvoices: StockOutInvoice[];
  executive: ExecutiveFinancialSummary;
  cashFlow: CashFlowSummary;
  receivables: ReceivablesSummary;
  payables: PayablesSummary;
  expenses: ExpensesSummary;
  inventoryResult: InventoryMetricsResult;
  missingCostAffectedCount: number;
  includeFinancialCosts: boolean;
}): {
  needsAttention: AttentionItem[];
  ownerAlerts: OwnerAlert[];
  coverage: DataCoverageItem[];
  recentActivity: RecentActivityRow[];
} {
  const {
    data,
    activeProducts,
    stockOutInvoices,
    executive,
    cashFlow,
    receivables,
    payables,
    expenses,
    inventoryResult,
    missingCostAffectedCount,
    includeFinancialCosts,
  } = input;

  const invAnalytics: InventoryAnalyticsSummary = inventoryResult.inventoryAnalytics;

  // 1. Legacy needsAttention (preserved for backward compatibility and DailyBriefCard)
  const needsAttention: AttentionItem[] = [];
  for (const alert of inventoryResult.expiryAlertList.slice(0, 8)) {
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
  for (const p of activeProducts) {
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

  // 2. Prioritized deterministic Owner Alerts
  const ownerAlerts: OwnerAlert[] = [];

  if (cashFlow.currentTreasuryBalance < 0) {
    ownerAlerts.push({
      id: 'fin-negative-cash',
      severity: 'critical',
      domain: 'financial',
      code: 'negative_cash',
      title: 'negative_cash',
      amount: cashFlow.currentTreasuryBalance,
      href: '/finance/treasury',
      impactScore: 100000 + Math.abs(cashFlow.currentTreasuryBalance),
    });
  }

  if (!cashFlow.openingBalanceConfigured && (cashFlow.cashIn.current > 0 || cashFlow.cashOut.current > 0 || stockOutInvoices.length > 0)) {
    ownerAlerts.push({
      id: 'fin-missing-opening-balance',
      severity: 'warning',
      domain: 'financial',
      code: 'missing_opening_balance',
      title: 'missing_opening_balance',
      href: '/settings',
      impactScore: 60000,
    });
  }

  if (cashFlow.netCashMovement.current < 0) {
    ownerAlerts.push({
      id: 'fin-negative-cashflow',
      severity: 'warning',
      domain: 'financial',
      code: 'cash_outflow_exceeds_inflow',
      title: 'cash_outflow_exceeds_inflow',
      amount: Math.abs(cashFlow.netCashMovement.current),
      href: '/finance/treasury',
      impactScore: 55000 + Math.abs(cashFlow.netCashMovement.current),
    });
  }

  if (receivables.overdueOver30 > 0) {
    ownerAlerts.push({
      id: 'rec-overdue-30',
      severity: 'critical',
      domain: 'receivables',
      code: 'overdue_receivables',
      title: 'overdue_receivables',
      amount: receivables.overdueOver30,
      days: receivables.oldestInvoiceAgeDays,
      count: receivables.aging.filter(b => b.key !== '0_30').reduce((s, b) => s + b.count, 0),
      href: '/finance/treasury?tab=receivables',
      impactScore: 85000 + receivables.overdueOver30,
    });
  }

  // Customer receivable concentration (> 45% in one customer when > 1 debtor)
  if (receivables.total > 0 && receivables.topDebtors.length >= 2) {
    const top = receivables.topDebtors[0];
    const sharePct = round2((top.remaining / receivables.total) * 100);
    if (sharePct >= 45) {
      ownerAlerts.push({
        id: `rec-concentration:${top.key}`,
        severity: 'warning',
        domain: 'receivables',
        code: 'receivables_concentration',
        title: top.partyName,
        amount: top.remaining,
        pct: sharePct,
        href: '/finance/treasury?tab=receivables',
        impactScore: 48000 + top.remaining,
      });
    }
  }

  if (payables.overdueOver30 > 0) {
    ownerAlerts.push({
      id: 'pay-overdue-30',
      severity: 'critical',
      domain: 'payables',
      code: 'overdue_payables',
      title: 'overdue_payables',
      amount: payables.overdueOver30,
      days: payables.oldestInvoiceAgeDays,
      count: payables.aging.filter(b => b.key !== '0_30').reduce((s, b) => s + b.count, 0),
      href: '/finance/treasury?tab=payables',
      impactScore: 80000 + payables.overdueOver30,
    });
  }

  if (includeFinancialCosts && missingCostAffectedCount > 0) {
    ownerAlerts.push({
      id: 'fin-missing-historical-costs',
      severity: 'warning',
      domain: 'financial',
      code: 'missing_historical_costs',
      title: 'missing_historical_costs',
      count: missingCostAffectedCount,
      href: '/sales/invoices?filter=missing_cost',
      impactScore: 65000,
    });
  }

  if (
    includeFinancialCosts &&
    executive.grossMarginPct &&
    executive.grossMarginPct.deltaPts !== null &&
    executive.grossMarginPct.deltaPts <= -3
  ) {
    ownerAlerts.push({
      id: 'fin-margin-drop',
      severity: 'warning',
      domain: 'financial',
      code: 'margin_deterioration',
      title: 'margin_deterioration',
      pct: executive.grossMarginPct.deltaPts,
      href: '/finance/profit-loss',
      impactScore: 52000,
    });
  }

  if (
    expenses.deltaPct !== null &&
    executive.netRevenue.deltaPct !== null &&
    expenses.deltaPct > 15 &&
    expenses.deltaPct > executive.netRevenue.deltaPct + 10
  ) {
    ownerAlerts.push({
      id: 'fin-expenses-outpacing-revenue',
      severity: 'warning',
      domain: 'financial',
      code: 'expenses_rising_faster',
      title: 'expenses_rising_faster',
      pct: expenses.deltaPct,
      amount: expenses.total,
      href: '/finance/expenses',
      impactScore: 47000 + expenses.total,
    });
  }

  // Inventory alerts
  if (invAnalytics.negativeStockCount > 0) {
    ownerAlerts.push({
      id: 'inv-negative-stock',
      severity: 'critical',
      domain: 'inventory',
      code: 'negative_stock',
      title: 'negative_stock',
      count: invAnalytics.negativeStockCount,
      href: '/inventory/stocktake',
      impactScore: 95000,
    });
  }

  if (invAnalytics.expiredBatchCount > 0) {
    ownerAlerts.push({
      id: 'inv-expired-batches',
      severity: 'critical',
      domain: 'inventory',
      code: 'expired_batches',
      title: 'expired_batches',
      count: invAnalytics.expiredBatchCount,
      ...(includeFinancialCosts && invAnalytics.expiredValueAtCost ? { amount: invAnalytics.expiredValueAtCost } : {}),
      href: '/inventory/items?status=expired',
      impactScore: 90000 + (invAnalytics.expiredValueAtCost || 0),
    });
  }

  if (invAnalytics.nearExpiryBatchCount > 0) {
    ownerAlerts.push({
      id: 'inv-near-expiry',
      severity: 'warning',
      domain: 'inventory',
      code: 'near_expiry_batches',
      title: 'near_expiry_batches',
      count: invAnalytics.nearExpiryBatchCount,
      ...(includeFinancialCosts && invAnalytics.nearExpiryValueAtCost ? { amount: invAnalytics.nearExpiryValueAtCost } : {}),
      href: '/inventory/items?status=expiring',
      impactScore: 62000 + (invAnalytics.nearExpiryValueAtCost || 0),
    });
  }

  if (invAnalytics.outOfStockCount > 0) {
    ownerAlerts.push({
      id: 'inv-out-of-stock',
      severity: 'critical',
      domain: 'inventory',
      code: 'out_of_stock',
      title: 'out_of_stock',
      count: invAnalytics.outOfStockCount,
      href: '/inventory/items?status=out',
      impactScore: 75000 + invAnalytics.outOfStockCount * 100,
    });
  }

  if (invAnalytics.lowStockCount > 0) {
    ownerAlerts.push({
      id: 'inv-low-stock',
      severity: 'warning',
      domain: 'inventory',
      code: 'low_stock',
      title: 'low_stock',
      count: invAnalytics.lowStockCount,
      href: '/inventory/items?status=low',
      impactScore: 45000 + invAnalytics.lowStockCount * 50,
    });
  }

  if (invAnalytics.damagedUnits + invAnalytics.quarantinedUnits > 0) {
    ownerAlerts.push({
      id: 'inv-damaged-quarantine',
      severity: 'warning',
      domain: 'inventory',
      code: 'damaged_quarantined',
      title: 'damaged_quarantined',
      quantity: invAnalytics.damagedUnits + invAnalytics.quarantinedUnits,
      ...(includeFinancialCosts && invAnalytics.damagedValueAtCost ? { amount: invAnalytics.damagedValueAtCost } : {}),
      href: '/inventory/items?status=damaged',
      impactScore: 44000 + (invAnalytics.damagedValueAtCost || 0),
    });
  }

  if (invAnalytics.slowMovingCount + invAnalytics.nonMovingCount > 0) {
    ownerAlerts.push({
      id: 'inv-slow-moving',
      severity: 'info',
      domain: 'inventory',
      code: 'slow_moving_stock',
      title: 'slow_moving_stock',
      count: invAnalytics.slowMovingCount + invAnalytics.nonMovingCount,
      ...(includeFinancialCosts && invAnalytics.slowMovingValueAtCost ? { amount: invAnalytics.slowMovingValueAtCost } : {}),
      href: '/intelligence?tab=plan',
      impactScore: 35000 + (invAnalytics.slowMovingValueAtCost || 0),
    });
  }

  if (invAnalytics.missingCostCount + invAnalytics.missingPriceCount > 0) {
    ownerAlerts.push({
      id: 'inv-missing-cost-price',
      severity: 'warning',
      domain: 'inventory',
      code: 'missing_cost_or_price',
      title: 'missing_cost_or_price',
      count: invAnalytics.missingCostCount + invAnalytics.missingPriceCount,
      href: '/inventory/items',
      impactScore: 40000,
    });
  }

  const severityRank: Record<OwnerAlert['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  ownerAlerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || b.impactScore - a.impactScore);

  // 3. Explicit Data Coverage & Limitations (never fabricate absent capabilities)
  const coverage: DataCoverageItem[] = [];

  if (includeFinancialCosts && missingCostAffectedCount > 0) {
    coverage.push({
      id: 'cov-missing-costs',
      domain: 'profitability',
      status: 'unavailable',
      affectedCount: missingCostAffectedCount,
      code: 'missing_historical_costs',
    });
  }
  if (!cashFlow.openingBalanceConfigured) {
    coverage.push({
      id: 'cov-opening-balance',
      domain: 'cash',
      status: 'partial',
      code: 'unconfigured_opening_balance',
    });
  }
  if (receivables.paymentDataIncomplete || payables.paymentDataIncomplete) {
    coverage.push({
      id: 'cov-payment-incomplete',
      domain: 'receivables',
      status: 'partial',
      code: 'incomplete_payment_data',
    });
  }
  if (expenses.uncategorizedCount > 0) {
    coverage.push({
      id: 'cov-uncategorized-expenses',
      domain: 'expenses',
      status: 'partial',
      affectedCount: expenses.uncategorizedCount,
      code: 'uncategorized_expenses',
    });
  }
  if (invAnalytics.negativeStockCount > 0) {
    coverage.push({
      id: 'cov-negative-stock',
      domain: 'inventory',
      status: 'partial',
      affectedCount: invAnalytics.negativeStockCount,
      code: 'negative_stock_items',
    });
  }
  if (invAnalytics.missingCostCount + invAnalytics.missingPriceCount > 0) {
    coverage.push({
      id: 'cov-missing-prices',
      domain: 'inventory',
      status: 'partial',
      affectedCount: invAnalytics.missingCostCount + invAnalytics.missingPriceCount,
      code: 'missing_product_prices_or_costs',
    });
  }

  // Structural schema disclosures (honest capability transparency)
  coverage.push(
    { id: 'cov-recorded-expenses', domain: 'expenses', status: 'partial', code: 'recorded_expenses_only' },
    { id: 'cov-single-treasury', domain: 'cash', status: 'partial', code: 'single_treasury_account' },
    { id: 'cov-no-due-dates', domain: 'receivables', status: 'partial', code: 'no_invoice_due_dates' },
    { id: 'cov-inventory-current', domain: 'inventory', status: 'partial', code: 'inventory_snapshot_current_only' },
    { id: 'cov-no-warehouse', domain: 'dimensions', status: 'unavailable', code: 'no_warehouse_dimension' },
    { id: 'cov-no-sales-rep', domain: 'dimensions', status: 'unavailable', code: 'no_sales_rep_dimension' }
  );

  // 4. Recent Activity Feed (unified latest financial & operational docs)
  const activity: RecentActivityRow[] = [];
  for (const inv of stockOutInvoices.slice(-15)) {
    activity.push({
      id: `sale:${inv.id}`,
      date: inv.date || inv.createdAt,
      kind: 'sale',
      docNumber: inv.invoiceNumber || inv.id,
      partyName: inv.customerName || '',
      amount: inv.finalTotal,
      status: getInvoicePaymentSnapshot(inv).paymentStatus,
      href: `/sales/invoices?q=${encodeURIComponent(inv.invoiceNumber || inv.id)}`,
    });
  }
  for (const inv of (data.purchaseInvoices || []).filter(p => p.status === 'confirmed').slice(-15)) {
    activity.push({
      id: `purchase:${inv.id}`,
      date: inv.date || inv.createdAt,
      kind: 'purchase',
      docNumber: inv.invoiceNumber || inv.id,
      partyName: inv.supplierName || '',
      amount: inv.netTotal,
      status: getInvoicePaymentSnapshot(inv).paymentStatus,
      href: `/purchases/invoices?q=${encodeURIComponent(inv.invoiceNumber || inv.id)}`,
    });
  }
  for (const v of (data.paymentVouchers || []).filter(pv => pv.status === 'confirmed').slice(-15)) {
    activity.push({
      id: `voucher:${v.id}`,
      date: v.date || v.createdAt,
      kind: v.direction === 'IN' ? 'voucher_in' : 'voucher_out',
      docNumber: v.voucherNumber || v.id,
      partyName: v.partyName || '',
      amount: v.amount,
      status: v.paymentMethod || 'cash',
      href: '/finance/treasury',
    });
  }
  for (const exp of (data.expenses || []).slice(-10)) {
    activity.push({
      id: `expense:${exp.id}`,
      date: exp.date || exp.createdAt,
      kind: 'expense',
      docNumber: exp.id,
      partyName: exp.categoryName || '__uncategorized__',
      amount: exp.amount,
      status: 'confirmed',
      href: '/finance/expenses',
    });
  }
  for (const ret of (data.returns || []).filter(r => r.status === 'confirmed').slice(-10)) {
    activity.push({
      id: `return:${ret.id}`,
      date: ret.timestamp,
      kind: ret.direction === 'customer' ? 'customer_return' : 'supplier_return',
      docNumber: ret.originalReference || ret.id,
      partyName: ret.party || ret.productName,
      amount: Number(ret.totalRefundAmount) || 0,
      status: ret.disposition || 'resaleable',
      href: '/sales/returns',
    });
  }

  activity.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));

  return {
    needsAttention,
    ownerAlerts: ownerAlerts.slice(0, 15),
    coverage,
    recentActivity: activity.slice(0, 12),
  };
}
