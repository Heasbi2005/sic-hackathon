export type AnalyticsRangePreset = '7d' | '30d' | '90d' | 'ytd' | 'custom';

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
  /** Null when previous is 0 (never divide by zero or show misleading %). */
  deltaPct: number | null;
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

export interface DashboardAnalyticsResponse {
  range: DateRangeWindow;
  previousRange: PreviousRangeWindow;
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
}
