/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateItemDiscount,
  calculateLineItem,
  calculateInvoiceTotals,
  calculatePreservedReturn,
  generateInvoiceNumber,
} from './invoice';

describe('Invoice pure calculations and discount engine', () => {
  test('calculateItemDiscount computes percentage discounts correctly', () => {
    // 1000 EGP with 10% discount
    const res1 = calculateItemDiscount(1000, 'percentage', 10);
    assert.equal(res1.discountAmount, 100);
    assert.equal(res1.subtotalNet, 900);

    // 250 EGP with 2.5% discount
    const res2 = calculateItemDiscount(250, 'percentage', 2.5);
    assert.equal(res2.discountAmount, 6.25);
    assert.equal(res2.subtotalNet, 243.75);
  });

  test('calculateItemDiscount handles fixed amount discount and clamps to gross', () => {
    // 500 EGP with 50 EGP discount
    const res1 = calculateItemDiscount(500, 'fixed', 50);
    assert.equal(res1.discountAmount, 50);
    assert.equal(res1.subtotalNet, 450);

    // Fixed discount higher than subtotal clamps to subtotal
    const res2 = calculateItemDiscount(100, 'fixed', 150);
    assert.equal(res2.discountAmount, 100);
    assert.equal(res2.subtotalNet, 0);
  });

  test('calculateItemDiscount handles 0 or negative values safely', () => {
    const res1 = calculateItemDiscount(500, 'percentage', 0);
    assert.equal(res1.discountAmount, 0);
    assert.equal(res1.subtotalNet, 500);

    const res2 = calculateItemDiscount(500, 'percentage', -10);
    assert.equal(res2.discountAmount, 0);
    assert.equal(res2.subtotalNet, 500);
  });

  test('calculateInvoiceTotals calculates items discounts + invoice level discount correctly', () => {
    const items = [
      { subtotalGross: 1000, discountAmount: 100, subtotalNet: 900, pieces: 50 }, // 10% on item 1
      { subtotalGross: 500, discountAmount: 25, subtotalNet: 475, pieces: 20 },   // 5% on item 2
      { subtotalGross: 200, discountAmount: 0, subtotalNet: 200, pieces: 10 },    // 0% on item 3
    ];

    // Total gross: 1700
    // Total items discount: 125
    // Items net: 1575
    // Invoice additional discount: 5% on 1575 = 78.75
    // Total discounts: 125 + 78.75 = 203.75
    // Net total: 1575 - 78.75 = 1496.25
    // Total pieces: 80

    const totals = calculateInvoiceTotals(items, 'percentage', 5);
    assert.equal(totals.totalGross, 1700);
    assert.equal(totals.totalItemsDiscount, 125);
    assert.equal(totals.itemsNet, 1575);
    assert.equal(totals.invoiceDiscountAmount, 78.75);
    assert.equal(totals.totalDiscounts, 203.75);
    assert.equal(totals.netTotal, 1496.25);
    assert.equal(totals.totalPieces, 80);
  });

  test('calculateInvoiceTotals handles fixed invoice discount', () => {
    const items = [
      { subtotalGross: 1000, discountAmount: 100, subtotalNet: 900, pieces: 20 },
    ];
    // Items net = 900, Fixed invoice discount = 200 -> Net total = 700
    const totals = calculateInvoiceTotals(items, 'fixed', 200);
    assert.equal(totals.invoiceDiscountAmount, 200);
    assert.equal(totals.totalDiscounts, 300);
    assert.equal(totals.netTotal, 700);
  });

  test('calculateLineItem computes line subtotal, line discount, line net total, and net unit price correctly', () => {
    // 10 units at 100 EGP with 5% discount
    const item1 = calculateLineItem(10, 100, 'percentage', 5);
    assert.equal(item1.lineSubtotal, 1000);
    assert.equal(item1.lineDiscount, 50);
    assert.equal(item1.lineNetTotal, 950);
    assert.equal(item1.netUnitPrice, 95);
    assert.equal(item1.discountPercentage, 5);

    // 24 units at 35.50 EGP with 10% discount
    const item2 = calculateLineItem(24, 35.5, 'percentage', 10);
    assert.equal(item2.lineSubtotal, 852);
    assert.equal(item2.lineDiscount, 85.2);
    assert.equal(item2.lineNetTotal, 766.8);
    assert.equal(item2.netUnitPrice, 31.95);
    assert.equal(item2.discountPercentage, 10);
  });

  test('calculateInvoiceTotals calculates multi-item issuing invoice with additional charges', () => {
    // 3 products
    const itemA = calculateLineItem(10, 100, 'percentage', 5); // 1000 gross, 50 disc, 950 net
    const itemB = calculateLineItem(20, 50, 'percentage', 10);  // 1000 gross, 100 disc, 900 net
    const itemC = calculateLineItem(5, 200, 'percentage', 0);   // 1000 gross, 0 disc, 1000 net

    const items = [
      { lineSubtotal: itemA.lineSubtotal, lineDiscount: itemA.lineDiscount, lineNetTotal: itemA.lineNetTotal, pieces: 10 },
      { lineSubtotal: itemB.lineSubtotal, lineDiscount: itemB.lineDiscount, lineNetTotal: itemB.lineNetTotal, pieces: 20 },
      { lineSubtotal: itemC.lineSubtotal, lineDiscount: itemC.lineDiscount, lineNetTotal: itemC.lineNetTotal, pieces: 5 },
    ];

    // Total gross = 3000
    // Total line discounts = 150
    // Items net = 2850
    // Additional charges (shipping/handling) = 50
    // Net total = 2850 + 50 = 2900
    const invoiceTotals = calculateInvoiceTotals(items, 'percentage', 0, 50);

    assert.equal(invoiceTotals.totalGross, 3000);
    assert.equal(invoiceTotals.totalItemsDiscount, 150);
    assert.equal(invoiceTotals.itemsNet, 2850);
    assert.equal(invoiceTotals.additionalCharges, 50);
    assert.equal(invoiceTotals.netTotal, 2900);
    assert.equal(invoiceTotals.totalPieces, 35);
  });

  test('calculatePreservedReturn computes exact refund and enforces remaining unreturned limit', () => {
    // Original line: 10 pieces at 100 EGP gross, net unit rate 95 EGP (5% discount)
    // 2 pieces already returned earlier
    // Returning 3 more pieces
    const ret1 = calculatePreservedReturn(100, 95, 3, 10, 2);
    assert.equal(ret1.eligibleQuantity, 3);
    assert.equal(ret1.unitDiscount, 5);
    assert.equal(ret1.originalDiscountPercent, 5);
    assert.equal(ret1.totalDiscountAmount, 15);
    assert.equal(ret1.netReturnRate, 95);
    assert.equal(ret1.totalReturnAmount, 285); // 3 * 95 = 285 EGP
    assert.equal(ret1.remainingAfterReturn, 5); // 10 - 2 - 3 = 5

    // Attempting to return 10 pieces when only 5 remain
    const retOver = calculatePreservedReturn(100, 95, 10, 10, 5);
    assert.equal(retOver.eligibleQuantity, 5, 'Clamps to available remaining returnable');
    assert.equal(retOver.totalReturnAmount, 475); // 5 * 95 = 475
    assert.equal(retOver.remainingAfterReturn, 0);
  });

  test('generateInvoiceNumber returns valid string format', () => {
    const inv = generateInvoiceNumber('INV-REC');
    assert.match(inv, /^INV-REC-\d{8}-\d{4}$/);
  });
});

