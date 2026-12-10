export type AnalyticsRangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | '90d'
  | 'this_month'
  | 'prev_month'
  | 'qtd'
  | 'ytd'
  | 'custom';

export type ComparisonMode = 'previous_period' | 'previous_month' | 'previous_year' | 'none';

export type TimeBucketGranularity = 'day' | 'week' | 'month';

export type AppRole = 'admin' | 'staff' | 'viewer';

export interface DateRangeWindow {
  preset: AnalyticsRangePreset;
  from: string; // YYYY-MM-DD in tenant timezone
  to: string;   // YYYY-MM-DD in tenant timezone
  days: number;
}

export interface PreviousRangeWindow {
  from: string;
  to: string;
  days: number;
}

export interface MetricDelta {
  current: number;
  previous: number;
  /** Null when previous is 0 or comparison is disabled (never divide by zero). */
  deltaPct: number | null;
}

export interface NullableMetricDelta {
  current: number | null;
  previous: number | null;
  deltaPct: number | null;
  available: boolean;
  missingCosts?: boolean;
  affectedCount?: number;
}

export interface CountAmountMetric {
  count: number;
  amount: number;
  previousCount: number;
  previousAmount: number;
  deltaPct: number | null;
}

export interface SalesActivityMetrics {
  invoicesCount: MetricDelta;
  netSales: MetricDelta;
  outstandingInvoices: CountAmountMetric;
  customerReturns: CountAmountMetric;
}

export interface InventorySummaryMetrics {
  quantityInHand: number;
  damagedAndQuarantinedQuantity: number;
}

export interface ProductDetailsMetrics {
  allItems: number;
  lowStockItems: number;
  outOfStockItems: number;
  expiringBatches: number;
  expiredBatches: number;
  aboveThresholdPct: number;
}

export interface TopSellingItem {
  productId: string;
  productName: string;
  barcode: string;
  netQuantitySold: number;
  netRevenue: number;
  imageUrl: string | null;
}

export interface PurchasesSummaryMetrics {
  invoicesCount: MetricDelta;
  totalValue: MetricDelta;
}

export interface SalesPaymentStatusRow {
  status: 'paid' | 'partial' | 'credit' | 'overpaid';
  count: number;
  netValue: number;
  collected: number;
  outstanding: number;
}

export interface ProfitabilityMetrics {
  revenue: number;
  cogs: number | null;
  grossProfit: number | null;
  margin: number | null;
  missingCosts: boolean;
}

export interface AttentionItem {
  id: string;
  type: 'expired' | 'expiring' | 'out_of_stock' | 'low_stock' | 'outstanding_invoice';
  category: 'stock' | 'expiry' | 'receivables';
  title: string;
  subtitle: string;
  severity: 'danger' | 'warning' | 'info';
  href: string;
}

export interface SalesTrendPoint {
  date: string;
  netSales: number;
}

export interface TopDebtorItem {
  key: string;
  partyId?: string;
  partyName: string;
  remaining: number;
  oldestInvoiceAgeDays: number;
  openInvoicesCount: number;
}

export interface ReorderItemRow {
  productId: string;
  productName: string;
  productCode: string;
  available: number;
  reorderLevel: number;
  deficit: number;
}

export interface DashboardKPIStrip {
  customersOwedToUs: number;
  suppliersOwedByUs: number;
  cashInBox: number;
  hasOpeningBalance: boolean;
  inventoryValueAtCost: number;
}

export interface DashboardOnboardingStatus {
  hasAnyProduct: boolean;
  hasAnyPurchase: boolean;
  hasAnySale: boolean;
}

/* ── Owner Executive BI Extension Types ─────────────────────────────── */

export type CoverageStatus = 'complete' | 'partial' | 'unavailable';

export interface DataCoverageItem {
  id: string;
  domain: 'profitability' | 'cash' | 'receivables' | 'payables' | 'inventory' | 'dimensions' | 'expenses';
  status: CoverageStatus;
  affectedCount?: number;
  coveragePct?: number | null;
  code:
    | 'missing_historical_costs'
    | 'unconfigured_opening_balance'
    | 'incomplete_payment_data'
    | 'no_invoice_due_dates'
    | 'inventory_snapshot_current_only'
    | 'no_warehouse_dimension'
    | 'no_sales_rep_dimension'
    | 'single_treasury_account'
    | 'recorded_expenses_only'
    | 'uncategorized_expenses'
    | 'negative_stock_items'
    | 'missing_product_prices_or_costs';
}

export interface DimensionAmountRow {
  key: string;
  label: string;
  amount: number;
  count: number;
}

export interface PeriodFinancialPoint {
  bucket: string; // YYYY-MM-DD (day or week start) or YYYY-MM
  from: string;
  to: string;
  grossSales: number;
  customerReturns: number;
  netRevenue: number;
  purchases: number;
  expenses: number;
  cashIn: number;
  cashOut: number;
  netCashMovement: number;
  /** Omitted server-side for viewer role. */
  cogs?: number | null;
  /** Omitted server-side for viewer role. */
  grossProfit?: number | null;
  /** Omitted server-side for viewer role. */
  operatingProfit?: number | null;
}

export interface MonthlyOverviewPoint {
  month: string; // YYYY-MM
  netRevenue: number;
  expenses: number;
  cashIn: number;
  cashOut: number;
  netCashMovement: number;
  /** Omitted server-side for viewer role. */
  grossProfit?: number | null;
  /** Omitted server-side for viewer role. */
  operatingProfit?: number | null;
}

export interface CategoryPerformanceRow {
  category: string;
  isUncategorized: boolean;
  grossSales: number;
  customerReturns: number;
  netRevenue: number;
  unitsSold: number;
  invoiceCount: number;
  /** Omitted server-side for viewer role. */
  cogs?: number | null;
  /** Omitted server-side for viewer role. */
  grossProfit?: number | null;
  /** Omitted server-side for viewer role. */
  marginPct?: number | null;
  /** Omitted server-side for viewer role. */
  missingCosts?: boolean;
}

export interface ProductPerformanceRow {
  productId: string;
  productName: string;
  barcode: string;
  category: string;
  netQuantitySold: number;
  netRevenue: number;
  currentStock: number;
  /** Omitted server-side for viewer role. */
  cogs?: number | null;
  /** Omitted server-side for viewer role. */
  grossProfit?: number | null;
  /** Omitted server-side for viewer role. */
  marginPct?: number | null;
  /** Omitted server-side for viewer role. */
  missingCosts?: boolean;
  /** Omitted server-side for viewer role. */
  inventoryValueAtCost?: number;
}

export interface CustomerConcentrationRow {
  key: string;
  partyId?: string;
  partyName: string;
  netRevenue: number;
  invoiceCount: number;
  sharePct: number;
  isRepeat: boolean;
}

export interface ExecutiveFinancialSummary {
  grossSales: MetricDelta;
  customerReturns: MetricDelta;
  netRevenue: MetricDelta;
  discountsTotal: number;
  discountRatePct: number | null;
  unitsSold: MetricDelta;
  averageOrderValue: NullableMetricDelta;
  returnRateByValuePct: number | null;
  returnRateByCountPct: number | null;
  operatingExpenses: MetricDelta;
  lossesTotal: number;
  /** Omitted server-side for viewer role. */
  cogs?: NullableMetricDelta;
  /** Omitted server-side for viewer role. */
  grossProfit?: NullableMetricDelta;
  /** Omitted server-side for viewer role. */
  grossMarginPct?: {
    current: number | null;
    previous: number | null;
    deltaPts: number | null;
    available: boolean;
    missingCosts: boolean;
  };
  /** Omitted server-side for viewer role. */
  operatingProfit?: NullableMetricDelta & {
    basis: 'recorded_expenses';
  };
}

export interface RecentCashMovement {
  id: string;
  date: string;
  docNumber: string;
  partyName: string;
  type:
    | 'opening_balance'
    | 'sale_cash'
    | 'purchase_cash'
    | 'voucher_in'
    | 'voucher_out'
    | 'return_refund'
    | 'expense'
    | 'manual_entry';
  amountIn: number;
  amountOut: number;
  runningBalance: number;
  note?: string;
}

export interface CashFlowSummary {
  openingBalanceConfigured: boolean;
  openingBalanceAmount: number;
  openingBalanceDate: string | null;
  /** Cash balance right before range.from */
  periodOpeningCash: number;
  cashIn: MetricDelta;
  cashOut: MetricDelta;
  netCashMovement: MetricDelta;
  /** Cash balance at range.to (periodOpeningCash + cashIn - cashOut) */
  periodClosingCash: number;
  /** Current all-time closing treasury balance (matches Treasury page) */
  currentTreasuryBalance: number;
  receiptsBySource: DimensionAmountRow[];
  paymentsBySource: DimensionAmountRow[];
  byPaymentMethod: DimensionAmountRow[];
  recentMovements: RecentCashMovement[];
}

export interface AgingBucketSummary {
  key: '0_30' | '31_60' | '61_90' | '90_plus';
  amount: number;
  count: number;
}

export interface PartyBalanceRow {
  key: string;
  partyId?: string;
  partyName: string;
  totalBilled: number;
  totalPaid: number;
  remaining: number;
  unappliedCredit: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket90Plus: number;
  oldestInvoiceAgeDays: number;
  openInvoicesCount: number;
  paymentDataIncomplete: boolean;
}

export interface ReceivablesSummary {
  asOf: string;
  total: number;
  current0to30: number;
  overdueOver30: number;
  customerCredits: number;
  openInvoicesCount: number;
  oldestInvoiceAgeDays: number;
  /** Collected / Adjusted Net Sales for invoices in selected period (null if no sales). */
  collectionRatePct: number | null;
  aging: AgingBucketSummary[];
  topDebtors: PartyBalanceRow[];
  paymentDataIncomplete: boolean;
}

export interface PayablesSummary {
  asOf: string;
  total: number;
  current0to30: number;
  overdueOver30: number;
  supplierAdvances: number;
  openInvoicesCount: number;
  oldestInvoiceAgeDays: number;
  aging: AgingBucketSummary[];
  topSuppliers: PartyBalanceRow[];
  paymentDataIncomplete: boolean;
}

export interface RecentExpenseRow {
  id: string;
  date: string;
  categoryName: string;
  amount: number;
  note: string;
}

export interface ExpensesSummary {
  total: number;
  previousTotal: number;
  deltaPct: number | null;
  expenseToRevenuePct: number | null;
  uncategorizedAmount: number;
  uncategorizedCount: number;
  byCategory: DimensionAmountRow[];
  recentExpenses: RecentExpenseRow[];
}

export interface InventoryCategoryRow {
  category: string;
  skuCount: number;
  unitsOnHand: number;
  /** Omitted server-side for viewer role. */
  valueAtCost?: number;
  /** Omitted server-side for viewer role. */
  potentialRetailValue?: number;
}

export interface InventoryHealthBucket {
  key: 'healthy' | 'low_stock' | 'out_of_stock' | 'damaged_quarantine' | 'expired_near_expiry';
  skuCount: number;
  units: number;
  /** Omitted server-side for viewer role. */
  valueAtCost?: number;
}

export interface InventoryActionRow {
  productId: string;
  productName: string;
  productCode: string;
  category: string;
  unitsOnHand: number;
  unitsSold90d: number;
  daysOfCover: number | null;
  lastSaleDate: string | null;
  lastStockInDate: string | null;
  /** Omitted server-side for viewer role. */
  valueAtCost?: number;
  /** Omitted server-side for viewer role. */
  potentialRetailValue?: number;
}

export interface InventoryExpiryRow {
  id: string;
  productId: string;
  productName: string;
  batchNumber: string;
  expiryDate: string;
  daysRemaining: number;
  status: 'expired' | 'expiring_soon';
  quantity: number;
  /** Omitted server-side for viewer role. */
  valueAtCost?: number;
}

export interface InventoryIssueRow {
  productId: string;
  productName: string;
  productCode: string;
  quantity: number;
  issue: 'negative_stock' | 'missing_cost' | 'missing_price' | 'batch_mismatch';
}

export interface InventoryAnalyticsSummary {
  asOf: string;
  skuCount: number;
  unitsOnHand: number;
  damagedUnits: number;
  quarantinedUnits: number;
  healthyCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  expiredBatchCount: number;
  nearExpiryBatchCount: number;
  slowMovingCount: number;
  nonMovingCount: number;
  negativeStockCount: number;
  missingCostCount: number;
  missingPriceCount: number;
  /** Omitted server-side for viewer role. */
  valueAtCost?: number;
  /** Omitted server-side for viewer role. */
  potentialRetailValue?: number;
  /** Omitted server-side for viewer role. Unrealized estimate only. */
  potentialGrossProfit?: number | null;
  /** Omitted server-side for viewer role. */
  damagedValueAtCost?: number;
  /** Omitted server-side for viewer role. */
  expiredValueAtCost?: number;
  /** Omitted server-side for viewer role. */
  nearExpiryValueAtCost?: number;
  /** Omitted server-side for viewer role. */
  slowMovingValueAtCost?: number;
  /** Omitted server-side for viewer role. Annualized COGS / current inventory cost. */
  stockTurnoverAnnualized?: number | null;
  /** Omitted server-side for viewer role. */
  daysOfInventory?: number | null;
  byCategory: InventoryCategoryRow[];
  healthBreakdown: InventoryHealthBucket[];
  highestValueItems: InventoryActionRow[];
  slowMovingItems: InventoryActionRow[];
  nearExpiryItems: InventoryExpiryRow[];
  dataQualityIssues: InventoryIssueRow[];
  lowMarginHighSales: ProductPerformanceRow[];
}

export interface OwnerAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  domain: 'financial' | 'inventory' | 'receivables' | 'payables';
  code: string;
  title: string;
  subtitle?: string;
  amount?: number;
  quantity?: number;
  count?: number;
  days?: number;
  pct?: number;
  href: string;
  impactScore: number;
}

export interface RecentActivityRow {
  id: string;
  date: string;
  kind: 'sale' | 'purchase' | 'voucher_in' | 'voucher_out' | 'expense' | 'customer_return' | 'supplier_return';
  docNumber: string;
  partyName: string;
  amount: number;
  status: string;
  href: string;
}

export interface DashboardAnalyticsResponse {
  range: DateRangeWindow;
  previousRange: PreviousRangeWindow;
  comparison: ComparisonMode;
  granularity: TimeBucketGranularity;
  generatedAt: string;
  dataVersion: number;
  currency: string;
  timeZone: string;
  salesActivity: SalesActivityMetrics;
  inventorySummary: InventorySummaryMetrics;
  productDetails: ProductDetailsMetrics;
  topSellingItems: TopSellingItem[];
  purchasesSummary: PurchasesSummaryMetrics;
  salesByPaymentStatus: SalesPaymentStatusRow[];
  needsAttention: AttentionItem[];
  kpis: DashboardKPIStrip;
  salesTrend: SalesTrendPoint[];
  topDebtors: TopDebtorItem[];
  reorderItems: ReorderItemRow[];
  onboarding: DashboardOnboardingStatus;
  pendingIntelligenceCount: number;
  /** Omitted server-side for viewer role. */
  profitability?: ProfitabilityMetrics;

  /* ── Executive Owner BI Domains (additive, typed) ── */
  coverage: DataCoverageItem[];
  executive: ExecutiveFinancialSummary;
  periodSeries: PeriodFinancialPoint[];
  monthlyOverview: MonthlyOverviewPoint[];
  salesByCategory: CategoryPerformanceRow[];
  productPerformance: {
    byRevenue: ProductPerformanceRow[];
    byUnits: ProductPerformanceRow[];
    /** Omitted server-side for viewer role. */
    byGrossProfit?: ProductPerformanceRow[];
  };
  customerAnalytics: {
    activeCustomersCount: number;
    newCustomersCount: number;
    repeatCustomersCount: number;
    topCustomers: CustomerConcentrationRow[];
  };
  cashFlow: CashFlowSummary;
  receivables: ReceivablesSummary;
  payables: PayablesSummary;
  expenses: ExpensesSummary;
  inventoryAnalytics: InventoryAnalyticsSummary;
  ownerAlerts: OwnerAlert[];
  recentActivity: RecentActivityRow[];
}
