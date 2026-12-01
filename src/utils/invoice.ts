/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  InvoiceReturnStatus,
  InvoiceLineReturnStatus,
  InvoiceReturnEligibility,
} from '../types/inventory';

/**
 * Helper to round to 2 decimal places avoiding floating-point precision issues
 */
export function round2(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates item discount amount and net subtotal based on gross subtotal and discount type.
 */
export function calculateItemDiscount(
  subtotalGross: number,
  discountType: 'percentage' | 'fixed' = 'percentage',
  discountValue: number = 0
): { discountAmount: number; subtotalNet: number } {
  const safeGross = Math.max(0, Number(subtotalGross) || 0);
  const safeVal = Math.max(0, Number(discountValue) || 0);

  let discountAmount = 0;
  if (discountType === 'percentage') {
    discountAmount = (safeGross * safeVal) / 100;
  } else {
    discountAmount = Math.min(safeGross, safeVal);
  }

  discountAmount = Math.min(safeGross, round2(discountAmount));
  const subtotalNet = Math.max(0, round2(safeGross - discountAmount));

  return { discountAmount, subtotalNet };
}

/**
 * Calculates a single line item with all financial fields preserved.
 */
export function calculateLineItem(
  quantity: number,
  originalUnitPrice: number,
  discountType: 'percentage' | 'fixed' = 'percentage',
  discountValue: number = 0
): {
  lineSubtotal: number;
  lineDiscount: number;
  lineNetTotal: number;
  netUnitPrice: number;
  discountPercentage: number;
} {
  const qty = Math.max(0, Number(quantity) || 0);
  const unitP = Math.max(0, Number(originalUnitPrice) || 0);
  const lineSubtotal = round2(qty * unitP);

  const safeDiscVal = Math.max(0, Number(discountValue) || 0);
  let lineDiscount = 0;
  if (discountType === 'percentage') {
    lineDiscount = (lineSubtotal * safeDiscVal) / 100;
  } else {
    lineDiscount = Math.min(lineSubtotal, safeDiscVal);
  }
  lineDiscount = Math.min(lineSubtotal, round2(lineDiscount));
  const lineNetTotal = Math.max(0, round2(lineSubtotal - lineDiscount));
  const netUnitPrice = qty > 0 ? round2(lineNetTotal / qty) : 0;
  const discountPercentage = lineSubtotal > 0 ? round2((lineDiscount / lineSubtotal) * 100) : 0;

  return {
    lineSubtotal,
    lineDiscount,
    lineNetTotal,
    netUnitPrice,
    discountPercentage,
  };
}

/**
 * Calculates overall invoice totals including items sum, item discounts, and invoice-level additional discount.
 */
export function calculateInvoiceTotals(
  items: Array<{
    subtotalGross?: number;
    discountAmount?: number;
    subtotalNet?: number;
    lineSubtotal?: number;
    lineDiscount?: number;
    lineNetTotal?: number;
    pieces?: number;
    quantity?: number;
  }>,
  invoiceDiscountType: 'percentage' | 'fixed' = 'percentage',
  invoiceDiscountValue: number = 0,
  additionalCharges: number = 0
): {
  totalGross: number;
  totalItemsDiscount: number;
  itemsNet: number;
  invoiceDiscountAmount: number;
  totalDiscounts: number;
  additionalCharges: number;
  netTotal: number;
  totalPieces: number;
} {
  const totalGross = round2(
    items.reduce((acc, it) => acc + (Number(it.lineSubtotal ?? it.subtotalGross) || 0), 0)
  );
  const totalItemsDiscount = round2(
    items.reduce((acc, it) => acc + (Number(it.lineDiscount ?? it.discountAmount) || 0), 0)
  );
  const totalPieces = items.reduce(
    (acc, it) => acc + (Number(it.pieces ?? it.quantity) || 0),
    0
  );
  const itemsNet = Math.max(0, round2(totalGross - totalItemsDiscount));

  const safeInvoiceDiscountVal = Math.max(0, Number(invoiceDiscountValue) || 0);
  let invoiceDiscountAmount = 0;

  if (invoiceDiscountType === 'percentage') {
    invoiceDiscountAmount = (itemsNet * safeInvoiceDiscountVal) / 100;
  } else {
    invoiceDiscountAmount = Math.min(itemsNet, safeInvoiceDiscountVal);
  }

  invoiceDiscountAmount = Math.min(itemsNet, round2(invoiceDiscountAmount));
  const totalDiscounts = round2(totalItemsDiscount + invoiceDiscountAmount);
  const safeAdditional = Math.max(0, round2(Number(additionalCharges) || 0));
  const netTotal = Math.max(0, round2(itemsNet - invoiceDiscountAmount + safeAdditional));

  return {
    totalGross,
    totalItemsDiscount,
    itemsNet,
    invoiceDiscountAmount,
    totalDiscounts,
    additionalCharges: safeAdditional,
    netTotal,
    totalPieces,
  };
}

/**
 * Calculates return value preserving original purchase or sale discounts and rates.
 */
export function calculatePreservedReturn(
  originalUnitPrice: number,
  originalNetUnitPrice: number,
  returnQuantity: number,
  originalQuantity: number,
  alreadyReturnedQuantity: number = 0
): {
  eligibleQuantity: number;
  unitDiscount: number;
  originalDiscountPercent: number;
  totalDiscountAmount: number;
  netReturnRate: number;
  totalReturnAmount: number;
  remainingAfterReturn: number;
} {
  const origQty = Math.max(0, Number(originalQuantity) || 0);
  const prevRet = Math.max(0, Number(alreadyReturnedQuantity) || 0);
  const maxReturnable = Math.max(0, origQty - prevRet);
  const reqQty = Math.max(0, Number(returnQuantity) || 0);
  const eligibleQuantity = Math.min(maxReturnable, reqQty);

  const origPrice = Math.max(0, Number(originalUnitPrice) || 0);
  const netPrice = Math.max(0, Number(originalNetUnitPrice) || 0);
  const unitDiscount = Math.max(0, round2(origPrice - netPrice));
  const originalDiscountPercent = origPrice > 0 ? round2((unitDiscount / origPrice) * 100) : 0;

  const totalDiscountAmount = round2(unitDiscount * eligibleQuantity);
  const totalReturnAmount = round2(netPrice * eligibleQuantity);
  const remainingAfterReturn = Math.max(0, maxReturnable - eligibleQuantity);

  return {
    eligibleQuantity,
    unitDiscount,
    originalDiscountPercent,
    totalDiscountAmount,
    netReturnRate: netPrice,
    totalReturnAmount,
    remainingAfterReturn,
  };
}

/**
 * Generates formatted invoice number with date prefix
 */
export function generateInvoiceNumber(prefix: string = 'INV-REC'): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${year}${month}${day}-${randomSuffix}`;
}

/**
 * Calculates return eligibility at line-item level and invoice level.
 * An invoice is fully returned when every eligible line has remaining returnable quantity <= 0.
 * An invoice is eligible for return if at least one line has remaining returnable quantity > 0.
 */
export function calculateInvoiceReturnEligibility(
  invoice: {
    items?: Array<{
      id?: string;
      productId: string;
      productName?: string;
      barcode?: string;
      pieces?: number;
      quantity?: number;
      returnedQuantity?: number;
    }>;
  }
): InvoiceReturnEligibility {
  const items = invoice.items || [];
  let totalOriginalPieces = 0;
  let totalReturnedPieces = 0;
  let totalRemainingPieces = 0;

  const itemStatuses: InvoiceLineReturnStatus[] = items.map(it => {
    const originalPieces = Math.max(0, Math.floor(Number(it.pieces ?? it.quantity) || 0));
    const returnedQuantity = Math.max(0, Math.floor(Number(it.returnedQuantity) || 0));
    const remainingPieces = Math.max(0, originalPieces - returnedQuantity);
    const isFullyReturned = originalPieces > 0 ? remainingPieces === 0 : true;

    totalOriginalPieces += originalPieces;
    totalReturnedPieces += returnedQuantity;
    totalRemainingPieces += remainingPieces;

    return {
      itemId: it.id,
      productId: it.productId,
      productName: it.productName,
      barcode: it.barcode,
      originalPieces,
      returnedQuantity,
      remainingPieces,
      isFullyReturned,
    };
  });

  const isFullyReturned = totalOriginalPieces > 0 ? totalRemainingPieces === 0 : false;
  const isEligibleForReturn = totalRemainingPieces > 0;

  let returnStatus: InvoiceReturnStatus = 'not_returned';
  if (isFullyReturned) {
    returnStatus = 'fully_returned';
  } else if (totalReturnedPieces > 0) {
    returnStatus = 'partially_returned';
  } else {
    returnStatus = 'not_returned';
  }

  return {
    totalOriginalPieces,
    totalReturnedPieces,
    totalRemainingPieces,
    returnStatus,
    isFullyReturned,
    isEligibleForReturn,
    items: itemStatuses,
  };
}

/** Allocate invoice discounts in cents, preserving the exact invoice total. */
export function allocateNetAmounts(amounts: number[], discount: number): number[] {
  const cents = amounts.map(value => Math.round(value * 100));
  const total = cents.reduce((sum, value) => sum + value, 0);
  const net = Math.max(0, total - Math.round(discount * 100));
  let cumulative = 0, allocated = 0;
  return cents.map(value => {
    cumulative += value;
    const next = total > 0 ? Math.round(net * cumulative / total) : 0;
    const result = (next - allocated) / 100;
    allocated = next;
    return result;
  });
}

/** Cumulative rounding ensures partial returns refund exactly the original total. */
export function returnAmount(total: number, pieces: number, already: number, quantity: number): number {
  return round2(round2(total * (already + quantity) / pieces) - round2(total * already / pieces));
}
