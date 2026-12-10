import type { DatabaseSchema } from '../../inventoryRepository';
import type {
  InventoryReturn,
  Product,
  StockOutInvoice,
} from '../../../src/types/inventory';
import { expiryAlerts } from '../../../src/utils/expiry';
import { centsToMoney, decimalToCents } from '../../../src/utils/financialEngine';
import { round2 } from '../../../src/utils/invoice';
import { addDaysToKey, toDayKey } from '../dateRange';
import type {
  DateRangeWindow,
  InventoryActionRow,
  InventoryAnalyticsSummary,
  InventoryCategoryRow,
  InventoryExpiryRow,
  InventoryHealthBucket,
  InventoryIssueRow,
  InventorySummaryMetrics,
  ProductDetailsMetrics,
  ProductPerformanceRow,
  ReorderItemRow,
} from '../types';
import { getDocDayKey, inDayRange } from './helpers';

export interface InventoryMetricsResult {
  inventorySummary: InventorySummaryMetrics;
  productDetails: ProductDetailsMetrics;
  reorderItems: ReorderItemRow[];
  expiryAlertList: ReturnType<typeof expiryAlerts>;
  inventoryAnalytics: InventoryAnalyticsSummary;
}

export function computeInventoryMetrics(input: {
  data: DatabaseSchema;
  activeProducts: Product[];
  stockOutInvoices: StockOutInvoice[];
  customerReturns: InventoryReturn[];
  allProductPerformance: ProductPerformanceRow[];
  periodCogs: number | null;
  inventoryValueAtCostCanonical: number;
  range: DateRangeWindow;
  today: string;
  now: Date;
  timeZone: string;
  includeFinancialCosts: boolean;
}): InventoryMetricsResult {
  const {
    data,
    activeProducts,
    stockOutInvoices,
    customerReturns,
    allProductPerformance,
    periodCogs,
    inventoryValueAtCostCanonical,
    range,
    today,
    now,
    timeZone,
    includeFinancialCosts,
  } = input;

  const expiryAlertDays = Math.max(60, Number(data.expiryAlertDays) || 60);
  const expiryAlertList = expiryAlerts(activeProducts, expiryAlertDays, today);
  const expiringBatches = expiryAlertList.filter(a => a.status === 'expiring_soon').length;
  const expiredBatches = expiryAlertList.filter(a => a.status === 'expired').length;

  // 90-day demand window ending today for slow/non-moving & days of cover
  const demandFrom90 = addDaysToKey(today, -89);
  const sold90Map = new Map<string, number>();
  const lastSaleDateMap = new Map<string, string>();
  for (const inv of stockOutInvoices) {
    const dk = getDocDayKey(inv, timeZone);
    for (const item of inv.items || []) {
      const prevLast = lastSaleDateMap.get(item.productId);
      if (dk && (!prevLast || dk > prevLast)) {
        lastSaleDateMap.set(item.productId, dk);
      }
      if (inDayRange(dk, demandFrom90, today)) {
        sold90Map.set(item.productId, (sold90Map.get(item.productId) || 0) + Math.max(0, Number(item.pieces) || 0));
      }
    }
  }
  for (const ret of customerReturns) {
    const dk = getDocDayKey(ret, timeZone);
    if (inDayRange(dk, demandFrom90, today)) {
      const prev = sold90Map.get(ret.productId) || 0;
      sold90Map.set(ret.productId, Math.max(0, prev - Math.max(0, Number(ret.quantity) || 0)));
    }
  }

  const lastStockInMap = new Map<string, string>();
  for (const mov of data.movements || []) {
    if (mov.type === 'stock_in' || mov.type === 'purchase' || mov.type === 'initial') {
      const dk = toDayKey(mov.timestamp, timeZone);
      const prevLast = lastStockInMap.get(mov.productId);
      if (dk && (!prevLast || dk > prevLast)) {
        lastStockInMap.set(mov.productId, dk);
      }
    }
  }

  let quantityInHand = 0;
  let damagedUnits = 0;
  let quarantinedUnits = 0;
  let lowStockItems = 0;
  let outOfStockItems = 0;
  let healthyCount = 0;
  let negativeStockCount = 0;
  let missingCostCount = 0;
  let missingPriceCount = 0;

  let potentialRetailCents = 0;
  let damagedValueCents = 0;
  let healthyUnits = 0;
  let healthyValueCents = 0;
  let lowUnits = 0;
  let lowValueCents = 0;

  const catMap = new Map<
    string,
    { skuCount: number; units: number; costCents: number; retailCents: number }
  >();
  const actionRows: Array<InventoryActionRow & { _costCents: number; _isSlow: boolean; _isNonMoving: boolean }> = [];
  const dataQualityIssues: InventoryIssueRow[] = [];

  for (const product of activeProducts) {
    const rawQty = Number(product.quantity) || 0;
    const qty = Math.max(0, rawQty);
    quantityInHand += qty;

    const costPrice = Math.max(0, Number(product.costPrice) || 0);
    const salePrice = Math.max(0, Number(product.salePrice) || 0);
    const costCents = Math.round(qty * decimalToCents(costPrice));
    const retailCents = Math.round(qty * decimalToCents(salePrice));
    potentialRetailCents += retailCents;

    if (rawQty < 0) {
      negativeStockCount += 1;
      dataQualityIssues.push({
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        quantity: rawQty,
        issue: 'negative_stock',
      });
    }
    if (costPrice <= 0) {
      missingCostCount += 1;
      dataQualityIssues.push({
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        quantity: rawQty,
        issue: 'missing_cost',
      });
    }
    if (salePrice <= 0) {
      missingPriceCount += 1;
      dataQualityIssues.push({
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        quantity: rawQty,
        issue: 'missing_price',
      });
    }

    const activeBatchTotal = (product.batches || [])
      .filter(b => b.status === 'active')
      .reduce((sum, b) => sum + Math.max(0, Number(b.remainingQuantity) || 0), 0);
    if ((product.batches || []).length > 0 && activeBatchTotal > qty + 0.001) {
      dataQualityIssues.push({
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        quantity: rawQty,
        issue: 'batch_mismatch',
      });
    }

    const damaged = Math.max(0, Number(product.damagedQuantity) || 0);
    const quarantined = (product.batches || [])
      .filter(b => b.status === 'quarantine' && (Number(b.remainingQuantity) || 0) > 0)
      .reduce((sum, b) => sum + Math.max(0, Number(b.remainingQuantity) || 0), 0);
    damagedUnits += damaged;
    quarantinedUnits += quarantined;
    damagedValueCents += Math.round((damaged + quarantined) * decimalToCents(costPrice));

    const minLimit = Math.max(0, Number(product.minStockLimit ?? product.reorderPoint ?? 0));
    if (qty <= 0) {
      outOfStockItems += 1;
    } else if (qty <= minLimit) {
      lowStockItems += 1;
      lowUnits += qty;
      lowValueCents += costCents;
    } else {
      healthyCount += 1;
      healthyUnits += qty;
      healthyValueCents += costCents;
    }

    const catKey = (product.category || '').trim() || '__uncategorized__';
    const catAcc = catMap.get(catKey) || { skuCount: 0, units: 0, costCents: 0, retailCents: 0 };
    catAcc.skuCount += 1;
    catAcc.units += qty;
    catAcc.costCents += costCents;
    catAcc.retailCents += retailCents;
    catMap.set(catKey, catAcc);

    const unitsSold90d = sold90Map.get(product.id) || 0;
    const dailyDemand = unitsSold90d / 90;
    const daysOfCover = dailyDemand > 0 ? Math.round(qty / dailyDemand) : null;
    const isNonMoving = qty > 0 && unitsSold90d === 0;
    const isSlow = qty > 0 && unitsSold90d > 0 && daysOfCover !== null && daysOfCover > 90;

    if (qty > 0) {
      const row: InventoryActionRow & { _costCents: number; _isSlow: boolean; _isNonMoving: boolean } = {
        productId: product.id,
        productName: product.name,
        productCode: product.code || '',
        category: catKey,
        unitsOnHand: qty,
        unitsSold90d,
        daysOfCover,
        lastSaleDate: lastSaleDateMap.get(product.id) ?? null,
        lastStockInDate: lastStockInMap.get(product.id) ?? null,
        _costCents: costCents,
        _isSlow: isSlow,
        _isNonMoving: isNonMoving,
      };
      if (includeFinancialCosts) {
        row.valueAtCost = centsToMoney(costCents);
        row.potentialRetailValue = centsToMoney(retailCents);
      }
      actionRows.push(row);
    }
  }

  // Expiry valuation & rows
  const productById = new Map(activeProducts.map(p => [p.id, p]));
  let expiredValueCents = 0;
  let nearExpiryValueCents = 0;
  let expiryUnits = 0;
  const expiryProductIds = new Set<string>();

  const nearExpiryItems: InventoryExpiryRow[] = expiryAlertList.map(alert => {
    const prod = productById.get(alert.productId);
    const batch = prod?.batches?.find(b => b.batchNumber === alert.batchNumber && b.expiryDate === alert.expiryDate);
    const unitCost = Number(batch?.unitCost ?? prod?.costPrice ?? 0);
    const valCents = Math.round(Math.max(0, alert.quantity) * decimalToCents(Math.max(0, unitCost)));
    expiryUnits += Math.max(0, alert.quantity);
    expiryProductIds.add(alert.productId);
    if (alert.status === 'expired') expiredValueCents += valCents;
    else nearExpiryValueCents += valCents;

    const row: InventoryExpiryRow = {
      id: alert.id,
      productId: alert.productId,
      productName: alert.productName,
      batchNumber: alert.batchNumber || '',
      expiryDate: alert.expiryDate,
      daysRemaining: alert.daysRemaining,
      status: alert.status,
      quantity: alert.quantity,
    };
    if (includeFinancialCosts) {
      row.valueAtCost = centsToMoney(valCents);
    }
    return row;
  });

  const damagedAndQuarantinedQuantity = damagedUnits + quarantinedUnits;
  const allItems = activeProducts.length;
  const aboveThresholdPct = allItems === 0 ? 0 : round2((healthyCount / allItems) * 100);

  const slowRows = actionRows.filter(r => r._isSlow || r._isNonMoving);
  const nonMovingCount = actionRows.filter(r => r._isNonMoving).length;
  const slowMovingCount = actionRows.filter(r => r._isSlow).length;
  const slowMovingValueCents = slowRows.reduce((s, r) => s + r._costCents, 0);

  const stripInternal = ({ _costCents: _, _isSlow: __, _isNonMoving: ___, ...rest }: (typeof actionRows)[number]): InventoryActionRow => rest;

  const highestValueItems = [...actionRows]
    .sort((a, b) => b._costCents - a._costCents || b.unitsOnHand - a.unitsOnHand)
    .slice(0, 8)
    .map(stripInternal);

  const slowMovingItems = [...slowRows]
    .sort((a, b) => b._costCents - a._costCents || b.unitsOnHand - a.unitsOnHand)
    .slice(0, 8)
    .map(stripInternal);

  const byCategory: InventoryCategoryRow[] = [...catMap.entries()]
    .map(([category, v]) => {
      const row: InventoryCategoryRow = {
        category,
        skuCount: v.skuCount,
        unitsOnHand: v.units,
      };
      if (includeFinancialCosts) {
        row.valueAtCost = centsToMoney(v.costCents);
        row.potentialRetailValue = centsToMoney(v.retailCents);
      }
      return row;
    })
    .sort((a, b) => (b.valueAtCost ?? b.unitsOnHand) - (a.valueAtCost ?? a.unitsOnHand));

  const healthBreakdown: InventoryHealthBucket[] = [
    {
      key: 'healthy',
      skuCount: healthyCount,
      units: healthyUnits,
      ...(includeFinancialCosts ? { valueAtCost: centsToMoney(healthyValueCents) } : {}),
    },
    {
      key: 'low_stock',
      skuCount: lowStockItems,
      units: lowUnits,
      ...(includeFinancialCosts ? { valueAtCost: centsToMoney(lowValueCents) } : {}),
    },
    {
      key: 'out_of_stock',
      skuCount: outOfStockItems,
      units: 0,
      ...(includeFinancialCosts ? { valueAtCost: 0 } : {}),
    },
    {
      key: 'damaged_quarantine',
      skuCount: activeProducts.filter(
        p =>
          (Number(p.damagedQuantity) || 0) > 0 ||
          (p.batches || []).some(b => b.status === 'quarantine' && (Number(b.remainingQuantity) || 0) > 0)
      ).length,
      units: damagedAndQuarantinedQuantity,
      ...(includeFinancialCosts ? { valueAtCost: centsToMoney(damagedValueCents) } : {}),
    },
    {
      key: 'expired_near_expiry',
      skuCount: expiryProductIds.size,
      units: expiryUnits,
      ...(includeFinancialCosts ? { valueAtCost: centsToMoney(expiredValueCents + nearExpiryValueCents) } : {}),
    },
  ];

  // Low margin / high sales products (non-viewer only)
  const lowMarginHighSales: ProductPerformanceRow[] = includeFinancialCosts
    ? [...allProductPerformance]
        .filter(p => p.marginPct !== null && p.marginPct !== undefined && p.marginPct < 12 && p.netRevenue > 0)
        .sort((a, b) => b.netRevenue - a.netRevenue)
        .slice(0, 6)
    : [];

  // Reorder items (backward compatible)
  const reorderItems: ReorderItemRow[] = activeProducts
    .filter(p => {
      const reorderLevel = Math.max(0, Number(p.minStockLimit ?? p.reorderPoint ?? 0));
      return p.quantity <= reorderLevel;
    })
    .map(p => {
      const reorderLevel = Math.max(0, Number(p.minStockLimit ?? p.reorderPoint ?? 0));
      return {
        productId: p.id,
        productName: p.name,
        productCode: p.code || '',
        available: Math.max(0, Number(p.quantity) || 0),
        reorderLevel,
        deficit: Math.max(0, reorderLevel - Math.max(0, Number(p.quantity) || 0)),
      };
    })
    .sort((a, b) => (a.available === 0 ? -1 : b.available === 0 ? 1 : b.deficit - a.deficit))
    .slice(0, 8);

  const inventoryAnalytics: InventoryAnalyticsSummary = {
    asOf: now.toISOString(),
    skuCount: allItems,
    unitsOnHand: quantityInHand,
    damagedUnits,
    quarantinedUnits,
    healthyCount,
    lowStockCount: lowStockItems,
    outOfStockCount: outOfStockItems,
    expiredBatchCount: expiredBatches,
    nearExpiryBatchCount: expiringBatches,
    slowMovingCount,
    nonMovingCount,
    negativeStockCount,
    missingCostCount,
    missingPriceCount,
    byCategory,
    healthBreakdown,
    highestValueItems,
    slowMovingItems,
    nearExpiryItems: nearExpiryItems.slice(0, 10),
    dataQualityIssues: dataQualityIssues.slice(0, 10),
    lowMarginHighSales,
  };

  if (includeFinancialCosts) {
    const valueAtCost = inventoryValueAtCostCanonical;
    const potentialRetailValue = centsToMoney(potentialRetailCents);
    const potentialGrossProfit =
      missingCostCount === 0 && missingPriceCount === 0 && potentialRetailValue > 0
        ? centsToMoney(decimalToCents(potentialRetailValue) - decimalToCents(valueAtCost))
        : potentialRetailValue > 0 && valueAtCost > 0
          ? centsToMoney(decimalToCents(potentialRetailValue) - decimalToCents(valueAtCost))
          : null;

    const stockTurnoverAnnualized =
      periodCogs !== null && periodCogs > 0 && valueAtCost > 0
        ? round2((periodCogs / valueAtCost) * (365 / Math.max(1, range.days)))
        : null;
    const daysOfInventory =
      periodCogs !== null && periodCogs > 0 && valueAtCost > 0
        ? Math.round((valueAtCost / periodCogs) * Math.max(1, range.days))
        : null;

    inventoryAnalytics.valueAtCost = valueAtCost;
    inventoryAnalytics.potentialRetailValue = potentialRetailValue;
    inventoryAnalytics.potentialGrossProfit = potentialGrossProfit;
    inventoryAnalytics.damagedValueAtCost = centsToMoney(damagedValueCents);
    inventoryAnalytics.expiredValueAtCost = centsToMoney(expiredValueCents);
    inventoryAnalytics.nearExpiryValueAtCost = centsToMoney(nearExpiryValueCents);
    inventoryAnalytics.slowMovingValueAtCost = centsToMoney(slowMovingValueCents);
    inventoryAnalytics.stockTurnoverAnnualized = stockTurnoverAnnualized;
    inventoryAnalytics.daysOfInventory = daysOfInventory;
  }

  return {
    inventorySummary: {
      quantityInHand,
      damagedAndQuarantinedQuantity,
    },
    productDetails: {
      allItems,
      lowStockItems,
      outOfStockItems,
      expiringBatches,
      expiredBatches,
      aboveThresholdPct,
    },
    reorderItems,
    expiryAlertList,
    inventoryAnalytics,
  };
}
