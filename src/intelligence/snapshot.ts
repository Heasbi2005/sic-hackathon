/**
 * Layer A — Inventory State Analyzer.
 *
 * Builds one consistent, validated snapshot from the application's own records.
 * It never invents expiry dates, costs, demand or warehouse stock. Anything the
 * source data cannot support becomes an explicit data-quality warning.
 */

import type {
  InventoryReturn,
  Product,
  PurchaseInvoice,
  StockMovement,
  StockOutInvoice,
} from '../types/inventory';
import {
  QTY_SCALE,
  RATE_SCALE,
  canonicalJson,
  compareIds,
  moneyForQuantity,
  rateFromQuantity,
  roundHalfUp,
  sampleStdDev,
  stableHash,
  toCents,
  toMilli,
} from './decimal';
import { resolveProductConfig, type ConfigPolicy } from './config';
import type { DataQualityStatus, DataQualityWarning, ResolvedRuleConfig } from './types';

export interface SnapshotBatch {
  id: string | null;
  batchNumber: string | null;
  remainingMilli: number;
  expiryDate: string | null;
  daysRemaining: number | null;
  unitCostCents: number;
  status: string;
  synthetic: boolean;
  supplierId: string | null;
  supplierName: string | null;
  purchaseInvoiceId: string | null;
  purchaseItemId: string | null;
  returnableMilli: number;
}

export interface DemandMetrics {
  windowDays: number;
  netUnitsMilli: number;
  dailyRateMicro: number;
  /**
   * Daily net-units series over the observation window, oldest day first.
   * Built from the same confirmed invoices as `dailyRateMicro`; this is what
   * makes safety stock statistically meaningful instead of a policy constant.
   * Quantity is milli-units, so the series stays integer.
   */
  dailySeriesMilli: number[];
  /** Sample standard deviation of the daily series, milli-units/day. */
  stdDevDailyMilli: number;
  /** Coefficient of variation = stdDev / mean, null when mean is 0. */
  coefficientOfVariation: number | null;
  /** XYZ demand class derived from the coefficient of variation. */
  variabilityClass: 'X' | 'Y' | 'Z' | null;
  /** Days in the window the product could actually sell. */
  sellingDays: number;
  /**
   * Expected demand rate (micro-units/day) over selling days only — the mean a
   * stochastic policy must protect. Equals `dailyRateMicro` when no day was
   * censored by a stockout.
   */
  expectedDailyRateMicro: number;
  /** The uncensored series variance is estimated on (selling days only). */
  sellingSeriesMilli: number[];
  stockoutDays: number;
  quality: DataQualityStatus;
  cogsCents: number;
  averageInventoryValueCents: number | null;
  turnover: number | null;
}

/** One week of realised price and volume, the evidence an elasticity needs. */
export interface PriceBucket {
  weekKey: string;
  productId: string;
  priceCents: number;
  unitsMilli: number;
}

export interface SnapshotProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: string;
  piecesPerCarton: number;
  availableMilli: number;
  damagedMilli: number;
  costCents: number;
  priceCents: number;
  reorderLevelMilli: number;
  hasCost: boolean;
  hasPrice: boolean;
  batches: SnapshotBatch[];
  demand: DemandMetrics;
  stockValueCents: number;
  quality: DataQualityStatus;
  warnings: string[];
  lastStockInAt: string | null;
}

export interface InventorySnapshot {
  analysisDate: string;
  timezone: string;
  windowStart: string;
  config: ResolvedRuleConfig;
  products: SnapshotProduct[];
  warnings: DataQualityWarning[];
  totals: {
    productsAnalyzed: number;
    batchesAnalyzed: number;
    inventoryValueCents: number;
  };
  /** Realised weekly price/volume evidence, per product. */
  priceBuckets: PriceBucket[];
  hash: string;
  capabilities: {
    warehouses: false;
    reservations: false;
    openPurchaseOrders: false;
    supplierReturnPolicies: false;
    priceElasticity: boolean;
  };
}

/**
 * An elasticity is only identifiable when some product sold at two or more
 * prices inside the window. Claiming the capability on the strength of having
 * *a* price would be the same class of error as claiming a statistical safety
 * stock from a single observation.
 */
export function hasPriceVariation(buckets: PriceBucket[]): boolean {
  const byProduct = new Map<string, Set<number>>();
  for (const bucket of buckets) {
    const prices = byProduct.get(bucket.productId) || new Set<number>();
    prices.add(bucket.priceCents);
    byProduct.set(bucket.productId, prices);
  }
  for (const prices of byProduct.values()) if (prices.size >= 2) return true;
  return false;
}

export interface SnapshotInput {
  products: Product[];
  stockOutInvoices: StockOutInvoice[];
  purchaseInvoices?: PurchaseInvoice[];
  returns?: InventoryReturn[];
  movements?: StockMovement[];
  /**
   * Config precedence chain (tenant > category > product). Needed because
   * `demand.observationDays` and the variability thresholds are resolved **per
   * product**: a category with a 7-day window must not be measured over the
   * tenant's 90 days. Absent = the caller's already-resolved `config` for every
   * product.
   */
  configPolicy?: ConfigPolicy;
  /**
   * Scenario-only override of a product's expected daily demand rate in
   * micro-units/day (1 unit/day = 1e6). Used by the quantile/regime analysis in
   * `robust.ts`. When present for a product it replaces the measured rate and is
   * recorded in the snapshot hash, so two runs with different overrides can never
   * produce the same hash. Absent or undefined = measured demand (normal plan).
   */
  demandRateOverrides?: Record<string, number>;
}

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateKeyOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.slice(0, 10);
  return isValidDateKey(key) ? key : null;
}

export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((Date.parse(`${toKey}T12:00:00Z`) - Date.parse(`${fromKey}T12:00:00Z`)) / DAY_MS);
}

export function addDays(key: string, days: number): string {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function demandQualityFor(hasSales: boolean, stockoutDays: number, hasCost: boolean): DataQualityStatus {
  if (!hasSales) return 'insufficient_data';
  if (stockoutDays > 0) return 'partially_validated';
  return hasCost ? 'validated' : 'partially_validated';
}

interface ProductSales {
  netUnitsMilli: number;
  cogsCents: number;
  weeklyUnitsMilli: number[];
  /** Net units per day, index 0 = oldest day in this product's window. */
  dailyUnitsMilli: number[];
  /** Length of this product's observation window. */
  windowDays: number;
  hasSales: boolean;
}

/**
 * Bucket confirmed sales into per-product daily and weekly series.
 *
 * Each product has its **own** observation window (`demand.observationDays` is
 * overridable per product/category), so every product gets its own day mapping:
 * index 0 is that product's oldest day. Using one snapshot-wide `windowDays`
 * here would silently misalign a product whose window differs from the tenant
 * default — its sales would land in the wrong buckets and its variance would be
 * computed over the wrong span.
 */
function collectSales(
  input: SnapshotInput,
  analysisDate: string,
  windowDaysOf: (productId: string) => number,
  buckets?: Map<string, { weekKey: string; productId: string; revenueCents: number; unitsMilli: number }>,
): Map<string, ProductSales> {
  const result = new Map<string, ProductSales>();
  for (const invoice of input.stockOutInvoices || []) {
    if (invoice.status !== 'confirmed') continue;
    const date = dateKeyOf(invoice.date || invoice.createdAt);
    if (!date || date > analysisDate) continue;
    for (const item of invoice.items || []) {
      const net = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
      if (!item.productId || net <= 0) continue;
      const windowDays = windowDaysOf(item.productId);
      const windowStart = addDays(analysisDate, -(windowDays - 1));
      if (date < windowStart) continue;
      const daysAgo = daysBetween(date, analysisDate);
      const weekIndex = Math.floor(daysAgo / 7);
      const current = result.get(item.productId) || {
        netUnitsMilli: 0,
        cogsCents: 0,
        weeklyUnitsMilli: [],
        dailyUnitsMilli: [],
        windowDays,
        hasSales: false,
      };
      const netMilli = toMilli(net);
      current.netUnitsMilli += netMilli;
      current.cogsCents += moneyForQuantity(toCents(item.unitCostAtSale), netMilli);
      current.weeklyUnitsMilli[weekIndex] = (current.weeklyUnitsMilli[weekIndex] || 0) + netMilli;
      // daysAgo counts backwards from analysisDate; index 0 is the oldest day.
      const dayIndex = windowDays - 1 - daysAgo;
      if (dayIndex >= 0 && dayIndex < windowDays) {
        current.dailyUnitsMilli[dayIndex] = (current.dailyUnitsMilli[dayIndex] || 0) + netMilli;
      }
      current.hasSales = true;
      result.set(item.productId, current);

      // Price/volume evidence for the elasticity fit. Uses the *realised* net
      // unit price on the line, which is the only price history the app has:
      // a product sold at different prices over weeks is a natural experiment.
      if (buckets) {
        // `netUnitPrice` is the realised price after every discount; the
        // original list price would hide exactly the variation we need.
        const netUnitPriceCents = item.netUnitPrice !== undefined
          ? toCents(item.netUnitPrice)
          : item.originalUnitPrice !== undefined
            ? toCents(item.originalUnitPrice)
            : 0;
        if (netUnitPriceCents > 0) {
          const weekKey = weekKeyOf(date);
          const key = `${item.productId}|${weekKey}`;
          const bucket = buckets.get(key) || { weekKey, productId: item.productId, revenueCents: 0, unitsMilli: 0 };
          // Revenue-weighted mean price: accumulating revenue and units (not the
          // price itself) keeps this exact integer arithmetic.
          bucket.revenueCents += moneyForQuantity(netUnitPriceCents, netMilli);
          bucket.unitsMilli += netMilli;
          buckets.set(key, bucket);
        }
      }
    }
  }
  return result;
}

/**
 * Demand for one product: the uncensored daily series, the selling-day series
 * that variance is estimated on, and the expected daily rate.
 *
 * The full series is padded to exactly `windowDays` entries (a day with no
 * invoice is a real zero, not missing data) and kept in integer milli-units.
 *
 * Censoring. A day the product could not sell is *not* a zero-demand day: the
 * demand existed and went unserved. Counting those days as zeros made a product
 * selling a flat 10/day look like 3.3/day with "erratic" (Z) variability purely
 * because of a three-week stockout, which distorts both the mean and the
 * variance the safety stock depends on.
 *
 * Only days inside a verified zero-stock interval are dropped, and the
 * indicator is emitted as evidence by the ledger. Days before the first in-window
 * movement are deliberately NOT treated as censored: their stock level is simply
 * unknown, and multiplying demand up on an unverified window is worse than
 * leaving it out.
 *
 * XYZ classification (standard inventory segmentation):
 *   X  cv <  variabilityXMax          steady, forecastable demand
 *   Y  variabilityXMax <= cv < YMax   seasonal / irregular
 *   Z  cv >= variabilityYMax          erratic, low forecast confidence
 */
function demandDistribution(
  dailyUnitsMilli: number[],
  windowDays: number,
  censoredDays: boolean[],
  xMax: number,
  yMax: number,
): {
  dailySeriesMilli: number[];
  sellingSeriesMilli: number[];
  sellingDays: number;
  expectedRateMicro: number;
  stdDevDailyMilli: number;
  coefficientOfVariation: number | null;
  variabilityClass: 'X' | 'Y' | 'Z' | null;
} {
  const series: number[] = [];
  const sellingSeries: number[] = [];
  for (let day = 0; day < windowDays; day++) {
    const units = dailyUnitsMilli[day] || 0;
    series.push(units);
    if (!censoredDays[day]) sellingSeries.push(units);
  }
  const sellingDays = Math.max(1, sellingSeries.length);
  const totalMilli = series.reduce((sum, units) => sum + units, 0);
  const expectedRateMicro = roundHalfUp((totalMilli * RATE_SCALE) / (sellingDays * QTY_SCALE));
  const meanMilli = roundHalfUp((expectedRateMicro * QTY_SCALE) / RATE_SCALE);
  const stdDevDailyMilli = Math.round(sampleStdDev(sellingSeries, 6));

  if (meanMilli <= 0) {
    return {
      dailySeriesMilli: series,
      sellingSeriesMilli: sellingSeries,
      sellingDays,
      expectedRateMicro,
      stdDevDailyMilli,
      coefficientOfVariation: null,
      variabilityClass: null,
    };
  }
  const coefficientOfVariation = Math.round((stdDevDailyMilli / meanMilli) * 1_000_000) / 1_000_000;
  const variabilityClass = coefficientOfVariation < xMax ? 'X' : coefficientOfVariation < yMax ? 'Y' : 'Z';
  return {
    dailySeriesMilli: series,
    sellingSeriesMilli: sellingSeries,
    sellingDays,
    expectedRateMicro,
    stdDevDailyMilli,
    coefficientOfVariation,
    variabilityClass,
  };
}

function weightedDailyRate(weeklyUnitsMilli: number[], weights: number[]): number {
  const weeks = Math.min(weights.length, weeklyUnitsMilli.length);
  if (!weeks) return 0;
  let weighted = 0;
  let weightSum = 0;
  for (let index = 0; index < weeks; index++) {
    const weight = weights[index];
    weighted += weight * (weeklyUnitsMilli[index] || 0);
    weightSum += weight;
  }
  if (weightSum <= 0) return 0;
  // weighted milli-units per week -> micro-units per day
  return roundHalfUp((weighted / weightSum) * (RATE_SCALE / (7 * QTY_SCALE)));
}

interface StockLedgerResult {
  stockoutDays: number;
  averageStockMilli: number;
  /**
   * One flag per day of the window (index 0 = oldest): true when the ledger
   * proves stock was <= 0 for that whole day, i.e. sales were censored.
   * All false when `hasStockEvidence` is false.
   */
  censoredDays: boolean[];
  /**
   * Whether any movement (inside or before the window) establishes a stock
   * level at all. With no ledger the stockout estimate is a smoke detector, not
   * evidence, and demand must never be multiplied up on the strength of it.
   */
  hasStockEvidence: boolean;
}

/** Reconstruct an approximate daily stock ledger from recorded movements. */
function reconstructLedger(
  movements: StockMovement[],
  productId: string,
  windowStart: string,
  analysisDate: string,
  windowDays: number,
): StockLedgerResult {
  const inWindow = movements
    .filter(movement => movement.productId === productId)
    .map(movement => ({ ...movement, date: dateKeyOf(movement.timestamp) }))
    .filter((movement): movement is StockMovement & { date: string } => !!movement.date)
    .sort((a, b) => compareIds(a.date, b.date) || compareIds(String(a.id), String(b.id)));

  const before = inWindow.filter(movement => movement.date < windowStart).pop();
  let stock = Number(before?.newStock ?? inWindow[0]?.previousStock ?? 0);
  let stockoutDays = 0;
  let stockMilliDays = 0;
  let cursor = windowStart;
  const censoredDays: boolean[] = Array.from({ length: windowDays }, () => false);
  // Day index helper: windowStart is index 0.
  const markCensored = (fromKey: string, days: number) => {
    const startIndex = Math.max(0, daysBetween(windowStart, fromKey));
    for (let offset = 0; offset < days; offset++) {
      const index = startIndex + offset;
      if (index >= 0 && index < windowDays) censoredDays[index] = true;
    }
  };

  const elapsed = (toKey: string) => {
    if (toKey <= cursor) return 0;
    const days = Math.min(windowDays, Math.max(0, daysBetween(cursor, toKey)));
    return days;
  };

  for (const movement of inWindow) {
    if (movement.date > analysisDate) break;
    const days = elapsed(movement.date);
    if (days > 0) {
      if (stock <= 0) {
        stockoutDays += days;
        markCensored(cursor, days);
      } else stockMilliDays += Math.max(0, stock) * QTY_SCALE * days;
      cursor = movement.date;
    }
    stock = Number(movement.newStock ?? stock);
  }
  const tailDays = elapsed(addDays(analysisDate, 1));
  if (tailDays > 0) {
    if (stock <= 0) {
      stockoutDays += tailDays;
      markCensored(cursor, tailDays);
    } else stockMilliDays += Math.max(0, stock) * QTY_SCALE * tailDays;
  }

  const hasStockEvidence = inWindow.length > 0 || before !== undefined;
  return {
    stockoutDays: Math.min(windowDays, stockoutDays),
    averageStockMilli: windowDays > 0 ? roundHalfUp(stockMilliDays / windowDays) : 0,
    // Without evidence every day would be "censored" (stock defaults to 0),
    // which would divide the demand by a single selling day. Refuse that.
    censoredDays: hasStockEvidence ? censoredDays : censoredDays.map(() => false),
    hasStockEvidence,
  };
}

function batchExpiry(input: Product, analysisDate: string): SnapshotBatch[] {
  const batches: SnapshotBatch[] = [];
  const existing = (input.batches || []).filter(batch => Number(batch.remainingQuantity) > 0 && batch.status !== 'depleted');
  if (existing.length) {
    for (const batch of existing) {
      const expiryDate = dateKeyOf(batch.expiryDate);
      batches.push({
        id: batch.id,
        batchNumber: batch.batchNumber || null,
        remainingMilli: toMilli(batch.remainingQuantity),
        expiryDate,
        daysRemaining: expiryDate ? daysBetween(analysisDate, expiryDate) : null,
        unitCostCents: toCents(batch.unitCost),
        status: batch.status,
        synthetic: false,
        supplierId: batch.supplierId || input.supplierId || null,
        supplierName: batch.supplierName || input.supplierName || null,
        purchaseInvoiceId: batch.purchaseInvoiceId || null,
        purchaseItemId: null,
        returnableMilli: 0,
      });
    }
  } else if (input.quantity > 0 && dateKeyOf(input.expiryDate)) {
    // Product-level expiry is only used when the product has no batch ledger;
    // it is never derived from the product creation date.
    const expiryDate = dateKeyOf(input.expiryDate)!;
    batches.push({
      id: null,
      batchNumber: input.batchNumber || null,
      remainingMilli: toMilli(input.quantity),
      expiryDate,
      daysRemaining: daysBetween(analysisDate, expiryDate),
      unitCostCents: toCents(input.costPrice),
      status: 'active',
      synthetic: true,
      supplierId: input.supplierId || null,
      supplierName: input.supplierName || null,
      purchaseInvoiceId: null,
      purchaseItemId: null,
      returnableMilli: 0,
    });
  }
  return batches.sort(
    (a, b) =>
      compareIds(a.expiryDate || '9999-12-31', b.expiryDate || '9999-12-31') ||
      compareIds(String(a.id || a.batchNumber || ''), String(b.id || b.batchNumber || '')),
  );
}

function attachSupplierReturnEligibility(batches: SnapshotBatch[], input: Product, purchaseInvoices: PurchaseInvoice[]) {
  for (const batch of batches) {
    if (batch.synthetic) continue;
    for (const invoice of purchaseInvoices) {
      if (invoice.status !== 'confirmed') continue;
      for (const item of invoice.items || []) {
        if (item.productId !== input.id) continue;
        const batchMatches =
          (batch.id && item.purchaseInvoiceId === invoice.id) ||
          (batch.batchNumber && item.batchNumber === batch.batchNumber) ||
          (batch.expiryDate && dateKeyOf(item.expiryDate) === batch.expiryDate);
        if (!batchMatches) continue;
        const remaining = item.remainingPieces !== undefined
          ? Number(item.remainingPieces)
          : Math.max(0, Number(item.pieces || item.quantity || 0) - Number(item.returnedQuantity || 0));
        if (remaining <= 0) continue;
        batch.purchaseInvoiceId = invoice.id;
        batch.purchaseItemId = item.id;
        batch.returnableMilli = Math.min(batch.remainingMilli, toMilli(remaining));
        if (item.supplierId) batch.supplierId = item.supplierId;
        if (item.supplierName) batch.supplierName = item.supplierName;
      }
    }
  }
}

/**
 * ISO-8601 week key (`YYYY-Www`) for a `YYYY-MM-DD` date, computed with UTC
 * arithmetic on integers only — no local timezone, no clock.
 */
export function weekKeyOf(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Shift to the Thursday of this week: the ISO week belongs to whichever year
  // owns that Thursday.
  const dayOfWeek = (date.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(date.getTime() + (3 - dayOfWeek) * 86_400_000);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const firstDayOfWeek = (firstThursday.getUTCDay() + 6) % 7;
  const weekOneThursday = new Date(firstThursday.getTime() + (3 - firstDayOfWeek) * 86_400_000);
  const week = Math.round((thursday.getTime() - weekOneThursday.getTime()) / (7 * 86_400_000)) + 1;
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

export function buildSnapshot(
  input: SnapshotInput,
  analysisDate: string,
  config: ResolvedRuleConfig,
  timezone = 'Africa/Cairo',
): InventorySnapshot {
  if (!isValidDateKey(analysisDate)) throw new Error('analysisDate must be a YYYY-MM-DD date');
  const windowDays = config.demand.observationDays;
  const windowStart = addDays(analysisDate, -(windowDays - 1));
  // `demand.observationDays` is resolvable per product/category, so the window
  // is a property of the product, not of the snapshot. `windowDays`/`windowStart`
  // below remain the tenant-default window and are recorded as such.
  const configOf: (productId: string) => ResolvedRuleConfig = input.configPolicy
    ? (productId) => {
        const product = (input.products || []).find(entry => entry.id === productId);
        return resolveProductConfig(input.configPolicy, product?.category || 'uncategorized', productId);
      }
    : () => config;
  const windowDaysOf = (productId: string): number => {
    const days = configOf(productId).demand.observationDays;
    return Number.isSafeInteger(days) && days > 0 ? days : windowDays;
  };
  const bucketAccumulator = new Map<
    string,
    { weekKey: string; productId: string; revenueCents: number; unitsMilli: number }
  >();
  const sales = collectSales(input, analysisDate, windowDaysOf, bucketAccumulator);
  const purchaseInvoices = (input.purchaseInvoices || []).filter(invoice => invoice.status === 'confirmed');
  const warnings: DataQualityWarning[] = [];
  const products: SnapshotProduct[] = [];

  for (const product of input.products || []) {
    if (product.isArchived) continue;
    const availableMilli = roundHalfUp(Number(product.quantity || 0) * QTY_SCALE);
    if (Number(product.quantity || 0) < 0) {
      warnings.push({
        code: 'negative_stock',
        message: `Product ${product.name} has a negative available quantity.`,
        productId: product.id,
        severity: 'blocking',
      });
    }

    const productConfig = configOf(product.id);
    const productWindowDays = windowDaysOf(product.id);
    const productWindowStart = addDays(analysisDate, -(productWindowDays - 1));
    const productSales = sales.get(product.id) || {
      netUnitsMilli: 0,
      cogsCents: 0,
      weeklyUnitsMilli: [],
      dailyUnitsMilli: [],
      windowDays: productWindowDays,
      hasSales: false,
    };
    const costCents = toCents(product.costPrice);
    const priceCents = toCents(product.salePrice);
    const ledger = reconstructLedger(
      input.movements || [],
      product.id,
      productWindowStart,
      analysisDate,
      productWindowDays,
    );
    const stockoutDays = productConfig.demand.treatStockoutAsSuppressed ? ledger.stockoutDays : 0;
    const dailyRateMicro = productConfig.demand.weeklyWeights?.length
      ? weightedDailyRate(productSales.weeklyUnitsMilli, productConfig.demand.weeklyWeights)
      : rateFromQuantity(productSales.netUnitsMilli, productWindowDays);
    // Days the ledger proves the product could not sell are censored, not zero
    // demand. The flag comes from the movement ledger, never from a guess.
    const censoredDays = productConfig.demand.treatStockoutAsSuppressed && ledger.hasStockEvidence
      ? ledger.censoredDays
      : Array.from({ length: productWindowDays }, () => false);
    const measured = demandDistribution(
      productSales.dailyUnitsMilli,
      productWindowDays,
      censoredDays,
      productConfig.demand.variabilityXMax,
      productConfig.demand.variabilityYMax,
    );
    // An override changes the rate the policy plans against; variance and class
    // stay measured, because a scenario about the mean is not evidence about the
    // spread.
    const overrideRate = input.demandRateOverrides?.[product.id];
    const distribution =
      typeof overrideRate === 'number' && Number.isFinite(overrideRate) && overrideRate >= 0
        ? { ...measured, expectedRateMicro: roundHalfUp(overrideRate) }
        : measured;
    const averageInventoryValueCents = costCents > 0
      ? moneyForQuantity(costCents, ledger.averageStockMilli)
      : null;
    const turnover = averageInventoryValueCents && averageInventoryValueCents > 0
      ? Math.round((productSales.cogsCents / averageInventoryValueCents) * 10000) / 10000
      : null;

    const batches = batchExpiry(product, analysisDate);
    attachSupplierReturnEligibility(batches, product, purchaseInvoices);

    const productWarnings: string[] = [];
    if (costCents <= 0) {
      productWarnings.push('missing_cost');
      warnings.push({
        code: 'missing_cost',
        message: `Product ${product.name} has no purchase cost; margin and discount calculations are unavailable.`,
        productId: product.id,
        severity: 'warning',
      });
    }
    if (priceCents <= 0) {
      productWarnings.push('missing_price');
      warnings.push({
        code: 'missing_price',
        message: `Product ${product.name} has no selling price; price-based actions are blocked.`,
        productId: product.id,
        severity: 'warning',
      });
    }
    if (!productSales.hasSales) {
      productWarnings.push('zero_observed_sales');
    }
    if (stockoutDays > 0 && productSales.hasSales) {
      productWarnings.push('demand_suppressed_by_stockout');
    }
    const batchTotalMilli = batches.reduce((sum, batch) => sum + batch.remainingMilli, 0);
    if (batches.length && batchTotalMilli > availableMilli + QTY_SCALE) {
      productWarnings.push('batch_over_available');
      warnings.push({
        code: 'batch_over_available',
        message: `Batch remaining quantities exceed ${product.name}'s available stock; expiry analysis is limited to recorded batches.`,
        productId: product.id,
        severity: 'warning',
      });
    }
    for (const batch of batches) {
      if (!batch.expiryDate) {
        productWarnings.push('missing_expiry');
        warnings.push({
          code: 'missing_expiry',
          message: `Batch ${batch.batchNumber || batch.id || product.name} has no valid expiry date; excluded from expiry analysis.`,
          productId: product.id,
          batchId: batch.id || undefined,
          severity: 'warning',
        });
      }
    }

    const quality: DataQualityStatus =
      Number(product.quantity || 0) < 0
        ? 'blocked'
        : demandQualityFor(productSales.hasSales, stockoutDays, costCents > 0);

    const lastStockIn = (input.movements || [])
      .filter(movement => movement.productId === product.id && (movement.type === 'stock_in' || movement.type === 'initial'))
      .map(movement => dateKeyOf(movement.timestamp))
      .filter((value): value is string => !!value)
      // Date keys are zero-padded `YYYY-MM-DD`, so code-unit order IS
      // chronological order. Sorting with `compareIds` keeps that explicit
      // instead of relying on the default comparator.
      .sort(compareIds)
      .pop() || null;

    products.push({
      id: product.id,
      name: product.name,
      sku: product.code || '',
      barcode: product.barcode || '',
      category: product.category || 'uncategorized',
      unit: product.unit || 'piece',
      piecesPerCarton: Math.max(1, Number(product.piecesPerCarton) || 1),
      availableMilli,
      damagedMilli: toMilli(product.damagedQuantity),
      costCents,
      priceCents,
      reorderLevelMilli: toMilli(Math.max(0, Number(product.minStockLimit ?? product.reorderPoint) || 0)),
      hasCost: costCents > 0,
      hasPrice: priceCents > 0,
      batches,
      demand: {
        windowDays: productWindowDays,
        netUnitsMilli: productSales.netUnitsMilli,
        dailyRateMicro,
        dailySeriesMilli: distribution.dailySeriesMilli,
        stdDevDailyMilli: distribution.stdDevDailyMilli,
        coefficientOfVariation: distribution.coefficientOfVariation,
        variabilityClass: distribution.variabilityClass,
        sellingDays: distribution.sellingDays,
        expectedDailyRateMicro: distribution.expectedRateMicro,
        sellingSeriesMilli: distribution.sellingSeriesMilli,
        stockoutDays,
        quality,
        cogsCents: productSales.cogsCents,
        averageInventoryValueCents,
        turnover,
      },
      stockValueCents: moneyForQuantity(costCents, availableMilli),
      quality,
      warnings: [...new Set(productWarnings)],
      lastStockInAt: lastStockIn,
    });
  }

  products.sort((a, b) => compareIds(a.id, b.id));
  // Realised weekly price/volume evidence, sorted so the elasticity fit sees a
  // stable order regardless of invoice iteration order.
  const priceBuckets: PriceBucket[] = [...bucketAccumulator.values()]
    .map(bucket => ({
      weekKey: bucket.weekKey,
      productId: bucket.productId,
      // Revenue ÷ units, rounded to the cent, is the realised mean price.
      priceCents: bucket.unitsMilli > 0 ? Math.round(bucket.revenueCents / (bucket.unitsMilli / 1000)) : 0,
      unitsMilli: bucket.unitsMilli,
    }))
    .sort(
      (a, b) =>
        compareIds(a.productId, b.productId) ||
        compareIds(a.weekKey, b.weekKey) ||
        a.priceCents - b.priceCents,
    );
  const batchesAnalyzed = products.reduce((sum, product) => sum + product.batches.length, 0);
  const inventoryValueCents = products.reduce((sum, product) => sum + product.stockValueCents, 0);
  const hash = stableHash({
    analysisDate,
    timezone,
    config,
    demandRateOverrides: input.demandRateOverrides ?? null,
    products: products.map(product => ({
      id: product.id,
      availableMilli: product.availableMilli,
      costCents: product.costCents,
      priceCents: product.priceCents,
      reorderLevelMilli: product.reorderLevelMilli,
      demand: product.demand,
      batches: product.batches,
    })),
    warnings,
  });

  return {
    analysisDate,
    timezone,
    windowStart,
    config,
    products,
    warnings,
    totals: { productsAnalyzed: products.length, batchesAnalyzed, inventoryValueCents },
    priceBuckets,
    hash,
    capabilities: {
      warehouses: false,
      reservations: false,
      openPurchaseOrders: false,
      supplierReturnPolicies: false,
      // True when at least one product has price VARIATION, i.e. when an
      // elasticity could actually be identified. A capability that depends on
      // the data must be computed, not hard-coded.
      priceElasticity: hasPriceVariation(priceBuckets),
    },
  };
}

export function snapshotDigest(snapshot: InventorySnapshot): string {
  return canonicalJson({
    analysisDate: snapshot.analysisDate,
    hash: snapshot.hash,
    config: snapshot.config.configVersion,
  });
}
