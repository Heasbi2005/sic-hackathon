import type { DatabaseSchema } from '../inventoryRepository';
import type {
  InventoryReturn,
  Product,
  PurchaseInvoice,
  StockOutInvoice,
} from '../../src/types/inventory';
import { hasConfiguredOpeningBalance } from '../../src/utils/accounting';
import { centsToMoney } from '../../src/utils/financialEngine';
import { DEFAULT_TIMEZONE, resolveDateRanges } from './dateRange';
import type { AppRole, DashboardAnalyticsResponse } from './types';
import { computeAlertsAndCoverage } from './dashboard/alertsMetrics';
import { computeCashFlowMetrics } from './dashboard/cashFlowMetrics';
import { computeFinancialMetrics } from './dashboard/financialMetrics';
import { calcDeltaPct, isConfirmedDocument, makeDelta } from './dashboard/helpers';
import { computeInventoryMetrics } from './dashboard/inventoryMetrics';
import { computePartyMetrics } from './dashboard/partyMetrics';

export interface ComputeDashboardInput {
  data: DatabaseSchema;
  dataVersion: number;
  role: AppRole;
  range?: string | null;
  from?: string | null;
  to?: string | null;
  comparison?: string | null;
  topLimit?: number;
  now?: Date;
  timeZone?: string;
  pendingIntelligenceCount?: number;
}

export function computeDashboardAnalytics(input: ComputeDashboardInput): DashboardAnalyticsResponse {
  const now = input.now ?? new Date();
  const timeZone = input.timeZone || DEFAULT_TIMEZONE;
  const { range, previousRange, comparison, granularity, today } = resolveDateRanges({
    preset: input.range,
    from: input.from,
    to: input.to,
    comparison: input.comparison,
    now,
    timeZone,
  });

  const includeFinancialCosts = input.role !== 'viewer';
  const topLimit = Math.max(1, Math.min(20, input.topLimit ?? 8));

  const allProducts: Product[] = input.data.products || [];
  const activeProducts: Product[] = allProducts.filter(p => !p.isArchived);
  const stockOutInvoices: StockOutInvoice[] = (input.data.stockOutInvoices || []).filter(isConfirmedDocument);
  const purchaseInvoices: PurchaseInvoice[] = (input.data.purchaseInvoices || []).filter(isConfirmedDocument);
  const customerReturns: InventoryReturn[] = (input.data.returns || []).filter(
    r => isConfirmedDocument(r) && r.direction === 'customer'
  );

  // 1. Authoritative Cash Flow & All-Time Snapshot Balances
  const cashFlowComp = computeCashFlowMetrics({
    data: input.data,
    activeProducts,
    range,
    previousRange,
    comparison,
    timeZone,
  });

  // 2. Period Financial, Sales, Profitability, Expenses, Category & Product Metrics
  const finComp = computeFinancialMetrics({
    data: input.data,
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
  });

  // 3. Receivables & Payables Aging
  const partyComp = computePartyMetrics({
    data: input.data,
    curSales: finComp.curSales,
    customersOwedToUs: cashFlowComp.finAll.customersOwedToUs,
    customersOwedByUs: cashFlowComp.finAll.customersOwedByUs,
    suppliersOwedByUs: cashFlowComp.finAll.suppliersOwedByUs,
    suppliersOwedToUs: cashFlowComp.finAll.suppliersOwedToUs,
    now,
  });

  // 4. Current Inventory Valuation, Health, Risk & Slow-Moving Analytics
  const inventoryComp = computeInventoryMetrics({
    data: input.data,
    activeProducts,
    stockOutInvoices,
    customerReturns,
    allProductPerformance: finComp.allProductPerformance,
    periodCogs: includeFinancialCosts ? (finComp.profitability?.cogs ?? null) : null,
    inventoryValueAtCostCanonical: cashFlowComp.finAll.inventoryValueAtCost,
    range,
    today,
    now,
    timeZone,
    includeFinancialCosts,
  });

  // 5. Prioritized Deterministic Alerts, Coverage Disclosures & Recent Activity
  const alertsComp = computeAlertsAndCoverage({
    data: input.data,
    activeProducts,
    stockOutInvoices,
    executive: finComp.executive,
    cashFlow: cashFlowComp.summary,
    receivables: partyComp.receivables,
    payables: partyComp.payables,
    expenses: finComp.expenses,
    inventoryResult: inventoryComp,
    missingCostAffectedCount: finComp.missingCostAffectedCount,
    includeFinancialCosts,
  });

  const hasOpeningBalance = hasConfiguredOpeningBalance(
    input.data.openingBalance,
    input.data.financialEntries || []
  );

  const response: DashboardAnalyticsResponse = {
    range,
    previousRange,
    comparison,
    granularity,
    generatedAt: now.toISOString(),
    dataVersion: input.dataVersion,
    currency: input.data.currency || 'EGP',
    timeZone,
    salesActivity: {
      invoicesCount: makeDelta(finComp.curSales.length, finComp.prevSales.length, comparison),
      netSales: makeDelta(finComp.curNetSales, finComp.prevNetSales, comparison),
      outstandingInvoices: {
        count: finComp.curOutstanding.count,
        amount: finComp.curOutstanding.amount,
        previousCount: comparison === 'none' ? 0 : finComp.prevOutstanding.count,
        previousAmount: comparison === 'none' ? 0 : finComp.prevOutstanding.amount,
        deltaPct: calcDeltaPct(finComp.curOutstanding.amount, finComp.prevOutstanding.amount, comparison),
      },
      customerReturns: {
        count: finComp.curReturns.length,
        amount: centsToMoney(finComp.curReturnsCents),
        previousCount: comparison === 'none' ? 0 : finComp.prevReturns.length,
        previousAmount: comparison === 'none' ? 0 : centsToMoney(finComp.prevReturnsCents),
        deltaPct: calcDeltaPct(
          centsToMoney(finComp.curReturnsCents),
          centsToMoney(finComp.prevReturnsCents),
          comparison
        ),
      },
    },
    inventorySummary: inventoryComp.inventorySummary,
    productDetails: inventoryComp.productDetails,
    topSellingItems: finComp.topSellingItems,
    purchasesSummary: {
      invoicesCount: makeDelta(finComp.curPurchases.length, finComp.prevPurchases.length, comparison),
      totalValue: makeDelta(
        centsToMoney(finComp.curPurchasesCents),
        centsToMoney(finComp.prevPurchasesCents),
        comparison
      ),
    },
    salesByPaymentStatus: finComp.salesByPaymentStatus,
    needsAttention: alertsComp.needsAttention,
    kpis: {
      customersOwedToUs: cashFlowComp.finAll.customersOwedToUs,
      suppliersOwedByUs: cashFlowComp.finAll.suppliersOwedByUs,
      cashInBox: cashFlowComp.finAll.cashInBox,
      hasOpeningBalance,
      inventoryValueAtCost: includeFinancialCosts ? cashFlowComp.finAll.inventoryValueAtCost : 0,
    },
    salesTrend: finComp.salesTrend,
    topDebtors: partyComp.topDebtorsLegacy,
    reorderItems: inventoryComp.reorderItems,
    onboarding: {
      hasAnyProduct: activeProducts.length > 0,
      hasAnyPurchase: purchaseInvoices.length > 0,
      hasAnySale: stockOutInvoices.length > 0,
    },
    pendingIntelligenceCount: input.pendingIntelligenceCount ?? 0,
    coverage: alertsComp.coverage,
    executive: finComp.executive,
    periodSeries: finComp.periodSeries,
    monthlyOverview: finComp.monthlyOverview,
    salesByCategory: finComp.salesByCategory,
    productPerformance: finComp.productPerformance,
    customerAnalytics: finComp.customerAnalytics,
    cashFlow: cashFlowComp.summary,
    receivables: partyComp.receivables,
    payables: partyComp.payables,
    expenses: finComp.expenses,
    inventoryAnalytics: inventoryComp.inventoryAnalytics,
    ownerAlerts: alertsComp.ownerAlerts,
    recentActivity: alertsComp.recentActivity,
  };

  if (includeFinancialCosts && finComp.profitability) {
    response.profitability = finComp.profitability;
  }

  return response;
}
