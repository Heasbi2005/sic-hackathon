/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  round2,
  calculateItemDiscount,
  calculateLineItem,
  calculateInvoiceTotals,
  calculatePreservedReturn,
  generateInvoiceNumber,
} from '../../src/utils/invoice';

describe('Phase 1: Invoice Mathematical Formulas & Pricing Engine Unit Tests', () => {
  // ==========================================================================
  // ROUNDING & EPSILON ARITHMETIC
  // ==========================================================================
  describe('round2 Precision Arithmetic', () => {
    test('round2: rounds accurately with Number.EPSILON to handle floating edge cases', () => {
      assert.equal(round2(1.005), 1.01);
      assert.equal(round2(2.555), 2.56);
      assert.equal(round2(0), 0);
      assert.equal(round2(undefined as any), 0);
      assert.equal(round2(null as any), 0);
    });
  });

  // ==========================================================================
  // ITEM DISCOUNT CALCULATIONS
  // ==========================================================================
  describe('calculateItemDiscount Matrix', () => {
    test('percentage discount: computes exact discount amount and net subtotal', () => {
      const res = calculateItemDiscount(500, 'percentage', 10);
      assert.equal(res.discountAmount, 50);
      assert.equal(res.subtotalNet, 450);
    });

    test('fixed discount: clamps discount to not exceed subtotal gross', () => {
      const normal = calculateItemDiscount(300, 'fixed', 50);
      assert.equal(normal.discountAmount, 50);
      assert.equal(normal.subtotalNet, 250);

      // Clamped when discount exceeds gross
      const clamped = calculateItemDiscount(100, 'fixed', 150);
      assert.equal(clamped.discountAmount, 100);
      assert.equal(clamped.subtotalNet, 0);
    });

    test('zero and invalid values: handles 0% and negative inputs safely', () => {
      const zero = calculateItemDiscount(200, 'percentage', 0);
      assert.equal(zero.discountAmount, 0);
      assert.equal(zero.subtotalNet, 200);

      const negative = calculateItemDiscount(-50, 'percentage', -10);
      assert.equal(negative.discountAmount, 0);
      assert.equal(negative.subtotalNet, 0);
    });
  });

  // ==========================================================================
  // LINE ITEM FINANCIAL CALCULATIONS
  // ==========================================================================
  describe('calculateLineItem Matrix', () => {
    test('percentage line discount: calculates gross, net, effective discount % and net unit price', () => {
      // 10 units @ 25 EGP = 250 EGP gross, with 20% discount (50 EGP discount) => net 200 EGP => net unit price 20 EGP
      const line = calculateLineItem(10, 25, 'percentage', 20);
      assert.equal(line.lineSubtotal, 250);
      assert.equal(line.lineDiscount, 50);
      assert.equal(line.lineNetTotal, 200);
      assert.equal(line.netUnitPrice, 20);
      assert.equal(line.discountPercentage, 20);
    });

    test('fixed line discount: calculates net total and derives effective discount percentage', () => {
      // 5 units @ 40 EGP = 200 EGP gross, with 30 EGP fixed discount => net 170 EGP => effective discount 15%
      const line = calculateLineItem(5, 40, 'fixed', 30);
      assert.equal(line.lineSubtotal, 200);
      assert.equal(line.lineDiscount, 30);
      assert.equal(line.lineNetTotal, 170);
      assert.equal(line.netUnitPrice, 34); // 170 / 5
      assert.equal(line.discountPercentage, 15); // (30 / 200) * 100
    });

    test('zero quantity: calculates zero totals without division by zero errors', () => {
      const line = calculateLineItem(0, 50, 'percentage', 10);
      assert.equal(line.lineSubtotal, 0);
      assert.equal(line.lineDiscount, 0);
      assert.equal(line.lineNetTotal, 0);
      assert.equal(line.netUnitPrice, 0);
      assert.equal(line.discountPercentage, 0);
    });
  });

  // ==========================================================================
  // INVOICE TOTALS & GLOBAL DISCOUNT DISTRIBUTION
  // ==========================================================================
  describe('calculateInvoiceTotals Matrix', () => {
    test('computes comprehensive totals combining line discounts and invoice-level discount with additional charges', () => {
      const items = [
        { lineSubtotal: 1000, lineDiscount: 100, pieces: 50 }, // net 900
        { lineSubtotal: 600, lineDiscount: 0, pieces: 30 },    // net 600
      ];
      // Total Gross = 1600 EGP
      // Total Items Discount = 100 EGP
      // Items Net = 1500 EGP
      // Apply 10% invoice-level discount on itemsNet (150 EGP)
      // Additional charges (e.g. shipping/labor) = 25 EGP
      // Net Total = 1500 - 150 + 25 = 1375 EGP
      const invoice = calculateInvoiceTotals(items, 'percentage', 10, 25);

      assert.equal(invoice.totalGross, 1600);
      assert.equal(invoice.totalItemsDiscount, 100);
      assert.equal(invoice.itemsNet, 1500);
      assert.equal(invoice.invoiceDiscountAmount, 150);
      assert.equal(invoice.totalDiscounts, 250); // 100 + 150
      assert.equal(invoice.additionalCharges, 25);
      assert.equal(invoice.netTotal, 1375);
      assert.equal(invoice.totalPieces, 80);
    });

    test('fixed invoice discount: applies fixed reduction accurately and prevents negative invoice net', () => {
      const items = [
        { subtotalGross: 500, discountAmount: 50, quantity: 20 }, // net 450
      ];

      const normal = calculateInvoiceTotals(items, 'fixed', 50, 0);
      assert.equal(normal.totalGross, 500);
      assert.equal(normal.itemsNet, 450);
      assert.equal(normal.invoiceDiscountAmount, 50);
      assert.equal(normal.netTotal, 400);

      // Overdraft discount clamped to itemsNet
      const overdraft = calculateInvoiceTotals(items, 'fixed', 900, 0);
      assert.equal(overdraft.invoiceDiscountAmount, 450);
      assert.equal(overdraft.netTotal, 0);
    });

    test('empty items list: returns all zero metrics safely', () => {
      const empty = calculateInvoiceTotals([], 'percentage', 0, 0);
      assert.equal(empty.totalGross, 0);
      assert.equal(empty.itemsNet, 0);
      assert.equal(empty.netTotal, 0);
      assert.equal(empty.totalPieces, 0);
    });
  });

  // ==========================================================================
  // PRESERVED RETURN FINANCIAL FORMULAS
  // ==========================================================================
  describe('calculatePreservedReturn Matrix', () => {
    test('calculates eligible quantity and locks refund to historical net unit rate', () => {
      // Originally bought 100 pieces at 15 EGP list price, 12 EGP net price (3 EGP unit discount = 20%)
      // 20 already returned previously
      // Requesting return of 30 pieces
      const ret = calculatePreservedReturn(15, 12, 30, 100, 20);

      assert.equal(ret.eligibleQuantity, 30);
      assert.equal(ret.unitDiscount, 3);
      assert.equal(ret.originalDiscountPercent, 20);
      assert.equal(ret.totalDiscountAmount, 90); // 30 * 3
      assert.equal(ret.netReturnRate, 12);
      assert.equal(ret.totalReturnAmount, 360); // 30 * 12
      assert.equal(ret.remainingAfterReturn, 50); // 100 - 20 - 30
    });

    test('overdraft return: caps eligible quantity to maximum returnable remaining pieces', () => {
      // 10 originally, 8 already returned => only 2 remaining
      // Client requests return of 5
      const ret = calculatePreservedReturn(50, 45, 5, 10, 8);

      assert.equal(ret.eligibleQuantity, 2);
      assert.equal(ret.totalReturnAmount, 90); // 2 * 45
      assert.equal(ret.remainingAfterReturn, 0);
    });
  });

  // ==========================================================================
  // INVOICE NUMBER GENERATION
  // ==========================================================================
  describe('generateInvoiceNumber Pattern', () => {
    test('generates formatted invoice number with custom prefix and timestamp components', () => {
      const invNum = generateInvoiceNumber('INV-REC');
      assert.ok(invNum.startsWith('INV-REC-'));

      const now = new Date();
      const yyyy = now.getFullYear();
      assert.ok(invNum.includes(String(yyyy)));

      const customPrefix = generateInvoiceNumber('SOINV');
      assert.ok(customPrefix.startsWith('SOINV-'));
    });
  });
});
