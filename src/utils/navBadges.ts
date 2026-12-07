import type { BadgeSource } from '../config/navigation';
import { isPostedDocumentStatus } from '../domain/documentRegistry';
import type { Product, ReorderAlert, StockOutInvoice } from '../types/inventory';
import { getInvoicePaymentSnapshot } from './accounting';
import type { ExpiryAlert } from './expiry';

export interface NavBadgeData {
  count: number;
  label: string;
  severity: 'danger' | 'warning';
}

export function formatBadgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function getUnpaidReceivableInvoices(stockOutInvoices: StockOutInvoice[]): StockOutInvoice[] {
  return stockOutInvoices.filter(inv => {
    if (!isPostedDocumentStatus(inv.status)) return false;
    const snap = getInvoicePaymentSnapshot(inv);
    return snap.remainingAmount > 0 || snap.paymentDataIncomplete;
  });
}

export function computeNavBadge(
  source: BadgeSource | undefined,
  data: {
    products: Product[];
    reorderAlerts: ReorderAlert[];
    expiryAlerts: ExpiryAlert[];
    stockOutInvoices: StockOutInvoice[];
  }
): NavBadgeData | null {
  if (!source) return null;

  if (source === 'inventoryAlerts') {
    const outOfStockCount = data.products.filter(p => !p.isArchived && p.quantity <= 0).length;
    const expiredCount = data.expiryAlerts.filter(a => a.level === 'expired').length;
    const total = data.reorderAlerts.length + data.expiryAlerts.length;
    if (total <= 0) return null;
    const severity: 'danger' | 'warning' =
      outOfStockCount > 0 || expiredCount > 0 ? 'danger' : 'warning';
    return { count: total, label: formatBadgeCount(total), severity };
  }

  if (source === 'unpaidInvoices') {
    const unpaidCount = getUnpaidReceivableInvoices(data.stockOutInvoices).length;
    if (unpaidCount <= 0) return null;
    return { count: unpaidCount, label: formatBadgeCount(unpaidCount), severity: 'warning' };
  }

  return null;
}
