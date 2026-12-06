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
  moneyForQuantity,
  rateFromQuantity,
  roundHalfUp,
  stableHash,
  toCents,
  toMilli,
} from './decimal';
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
  stockoutDays: number;
  quality: DataQualityStatus;
  cogsCents: number;
  averageInventoryValueCents: number | null;
  turnover: number | null;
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
  hash: string;
  capabilities: {
    warehouses: false;
    reservations: false;
    openPurchaseOrders: false;
    supplierReturnPolicies: false;
    priceElasticity: false;
  };
}

export interface SnapshotInput {
  products: Product[];
  stockOutInvoices: StockOutInvoice[];
  purchaseInvoices?: PurchaseInvoice[];
  returns?: InventoryReturn[];
  movements?: StockMovement[];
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
  hasSales: boolean;
}

function collectSales(
  input: SnapshotInput,
  analysisDate: string,
  windowDays: number,
): Map<string, ProductSales> {
  const windowStart = addDays(analysisDate, -(windowDays - 1));
  const result = new Map<string, ProductSales>();
  for (const invoice of input.stockOutInvoices || []) {
    if (invoice.status !== 'confirmed') continue;
    const date = dateKeyOf(invoice.date || invoice.createdAt);
    if (!date || date < windowStart || date > analysisDate) continue;
    const daysAgo = daysBetween(date, analysisDate);
    const weekIndex = Math.floor(daysAgo / 7);
    for (const item of invoice.items || []) {
      const net = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
      if (!item.productId || net <= 0) continue;
      const current = result.get(item.productId) || {
        netUnitsMilli: 0,
        cogsCents: 0,
        weeklyUnitsMilli: [],
        hasSales: false,
      };
      const netMilli = toMilli(net);
      current.netUnitsMilli += netMilli;
      current.cogsCents += moneyForQuantity(toCents(item.unitCostAtSale), netMilli);
      current.weeklyUnitsMilli[weekIndex] = (current.weeklyUnitsMilli[weekIndex] || 0) + netMilli;
      current.hasSales = true;
      result.set(item.productId, current);
    }
  }
  return result;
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
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));

  const before = inWindow.filter(movement => movement.date < windowStart).pop();
  let stock = Number(before?.newStock ?? inWindow[0]?.previousStock ?? 0);
  let stockoutDays = 0;
  let stockMilliDays = 0;
  let cursor = windowStart;

  const elapsed = (toKey: string) => {
    if (toKey <= cursor) return 0;
    const days = Math.min(windowDays, Math.max(0, daysBetween(cursor, toKey)));
    return days;
  };

  for (const movement of inWindow) {
    if (movement.date > analysisDate) break;
    const days = elapsed(movement.date);
    if (days > 0) {
      if (stock <= 0) stockoutDays += days;
      else stockMilliDays += Math.max(0, stock) * QTY_SCALE * days;
      cursor = movement.date;
    }
    stock = Number(movement.newStock ?? stock);
  }
  const tailDays = elapsed(addDays(analysisDate, 1));
  if (tailDays > 0) {
    if (stock <= 0) stockoutDays += tailDays;
    else stockMilliDays += Math.max(0, stock) * QTY_SCALE * tailDays;
  }

  return {
    stockoutDays: Math.min(windowDays, stockoutDays),
    averageStockMilli: windowDays > 0 ? roundHalfUp(stockMilliDays / windowDays) : 0,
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
      (a.expiryDate || '9999-12-31').localeCompare(b.expiryDate || '9999-12-31') ||
      String(a.id || a.batchNumber || '').localeCompare(String(b.id || b.batchNumber || '')),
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

export function buildSnapshot(
  input: SnapshotInput,
  analysisDate: string,
  config: ResolvedRuleConfig,
  timezone = 'Africa/Cairo',
): InventorySnapshot {
  if (!isValidDateKey(analysisDate)) throw new Error('analysisDate must be a YYYY-MM-DD date');
  const windowDays = config.demand.observationDays;
  const windowStart = addDays(analysisDate, -(windowDays - 1));
  const sales = collectSales(input, analysisDate, windowDays);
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

    const productSales = sales.get(product.id) || {
      netUnitsMilli: 0,
      cogsCents: 0,
      weeklyUnitsMilli: [],
      hasSales: false,
    };
    const costCents = toCents(product.costPrice);
    const priceCents = toCents(product.salePrice);
    const ledger = reconstructLedger(input.movements || [], product.id, windowStart, analysisDate, windowDays);
    const stockoutDays = config.demand.treatStockoutAsSuppressed ? ledger.stockoutDays : 0;
    const dailyRateMicro = config.demand.weeklyWeights?.length
      ? weightedDailyRate(productSales.weeklyUnitsMilli, config.demand.weeklyWeights)
      : rateFromQuantity(productSales.netUnitsMilli, windowDays);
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
      .sort()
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
        windowDays,
        netUnitsMilli: productSales.netUnitsMilli,
        dailyRateMicro,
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

  products.sort((a, b) => a.id.localeCompare(b.id));
  const batchesAnalyzed = products.reduce((sum, product) => sum + product.batches.length, 0);
  const inventoryValueCents = products.reduce((sum, product) => sum + product.stockValueCents, 0);
  const hash = stableHash({
    analysisDate,
    timezone,
    config,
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
    hash,
    capabilities: {
      warehouses: false,
      reservations: false,
      openPurchaseOrders: false,
      supplierReturnPolicies: false,
      priceElasticity: false,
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
