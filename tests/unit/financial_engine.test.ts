/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundMoney,
  roundRate,
  toTotalPieces,
  toCartonsAndPieces,
  decimalToCents,
  centsToMoney,
  multiplyMoneyByQuantity,
  calculateDiscountCents,
  calculatePackagePurchase,
  calculatePreliminaryPurchaseLine,
  distributeInvoiceDiscountProRata,
  calculateWeightedAverageCost,
  calculateSaleLineItemWithGuardrail,
  calculateDiscountLockedCustomerReturn,
  calculateDiscountLockedSupplierReturn,
  simulateMarginAndBreakEven,
  calculateShelfLifeStatus,
  findBestFEFOBatch,
} from '../../src/utils/financialEngine';

describe('Phase 1: Financial & Math Engine Unit Tests', () => {
  // ==========================================================================
  // PRECISION MATH & CENT CONVERSION
  // ==========================================================================
  describe('Penny Rounding & Cents Conversion', () => {
    test('roundMoney: rounds to two decimal places cleanly avoiding IEEE-754 precision errors', () => {
      assert.equal(roundMoney(0.1 + 0.2), 0.3);
      assert.equal(roundMoney(12.345), 12.35);
      assert.equal(roundMoney(12.344), 12.34);
      assert.equal(roundMoney(-5.555), -5.55);
      assert.equal(roundMoney(0), 0);
    });

    test('roundRate: rounds to 4 decimal places for unit cost precision', () => {
      assert.equal(roundRate(10.123456), 10.1235);
      assert.equal(roundRate(7.0001), 7.0001);
    });

    test('decimalToCents & centsToMoney: converts currency to integer cents without floating drift', () => {
      assert.equal(decimalToCents(19.99), 1999);
      assert.equal(decimalToCents('105.50'), 10550);
      assert.equal(decimalToCents(0), 0);
      assert.equal(decimalToCents(null), 0);
      assert.equal(decimalToCents(undefined), 0);

      assert.equal(centsToMoney(1999), 19.99);
      assert.equal(centsToMoney(10550), 105.5);
      assert.equal(centsToMoney(0), 0);
    });

    test('multiplyMoneyByQuantity: performs exact multiplication of unit money by integer quantity', () => {
      assert.equal(multiplyMoneyByQuantity(15.75, 4), 63);
      assert.equal(multiplyMoneyByQuantity(10.33, 3), 30.99);
      assert.equal(multiplyMoneyByQuantity(0, 100), 0);
    });
  });

  // ==========================================================================
  // UNITS & PACK CONVERSION (CARTONS <-> PIECES)
  // ==========================================================================
  describe('Units & Pack Conversion Logic', () => {
    test('toTotalPieces: calculates total pieces from cartons and loose pieces', () => {
      // 5 cartons of 24 pieces + 7 loose pieces = 127 pieces
      assert.equal(toTotalPieces(5, 7, 24), 127);
      // Handles undefined/zero piecesPerCarton safely
      assert.equal(toTotalPieces(5, 7, 0), 12);
      assert.equal(toTotalPieces(0, 50, 12), 50);
    });

    test('toCartonsAndPieces: decomposes total pieces into full cartons and loose pieces', () => {
      const result = toCartonsAndPieces(127, 24);
      assert.equal(result.cartons, 5);
      assert.equal(result.loosePieces, 7);

      const exactResult = toCartonsAndPieces(120, 24);
      assert.equal(exactResult.cartons, 5);
      assert.equal(exactResult.loosePieces, 0);

      const subCartonResult = toCartonsAndPieces(10, 24);
      assert.equal(subCartonResult.cartons, 0);
      assert.equal(subCartonResult.loosePieces, 10);
    });
  });

  // ==========================================================================
  // DISCOUNT CALCULATIONS (PERCENTAGE & FIXED)
  // ==========================================================================
  describe('Discount Calculations Engine', () => {
    test('calculateDiscountCents: computes percentage discount with exact cents', () => {
      const grossCents = 10000; // 100.00 EGP
      const disc = calculateDiscountCents(grossCents, 'percentage', 10); // 10%
      assert.equal(disc.discountCents, 1000); // 10.00 EGP
      assert.equal(disc.netCents, 9000); // 90.00 EGP
      assert.equal(disc.discountAmount, 10);
      assert.equal(disc.subtotalNet, 90);
    });

    test('calculateDiscountCents: computes fixed discount and prevents negative subtotal', () => {
      const grossCents = 5000; // 50.00 EGP
      // Normal fixed discount
      const normal = calculateDiscountCents(grossCents, 'fixed', 15);
      assert.equal(normal.discountCents, 1500);
      assert.equal(normal.netCents, 3500);

      // Overdraft discount (exceeds gross total) - clamped to gross
      const clamped = calculateDiscountCents(grossCents, 'fixed', 75);
      assert.equal(clamped.discountCents, 5000);
      assert.equal(clamped.netCents, 0);
      assert.equal(clamped.subtotalNet, 0);
    });

    test('calculateDiscountCents: handles boundary values (0, negative, >100%)', () => {
      const gross = 2000;
      const zeroDisc = calculateDiscountCents(gross, 'percentage', 0);
      assert.equal(zeroDisc.discountCents, 0);
      assert.equal(zeroDisc.netCents, 2000);

      const negativeDisc = calculateDiscountCents(gross, 'percentage', -5);
      assert.equal(negativeDisc.discountCents, 0);

      const overHundred = calculateDiscountCents(gross, 'percentage', 150);
      assert.equal(overHundred.discountCents, 2000); // clamped to 100%
      assert.equal(overHundred.netCents, 0);
    });
  });

  // ==========================================================================
  // PACKAGE PURCHASE CALCULATIONS
  // ==========================================================================
  describe('Package Purchase Calculations', () => {
    test('calculatePackagePurchase: calculates cartons mode with accurate unit price derivation', () => {
      const result = calculatePackagePurchase({
        mode: 'cartons',
        cartons: 10,
        unitsPerCarton: 24,
        cartonPrice: 240, // 240 EGP per carton => 10 EGP per piece
        pieces: 0,
        unitPrice: 0,
      });

      assert.equal(result.mode, 'cartons');
      assert.equal(result.totalUnits, 240);
      assert.equal(result.totalPrice, 2400);
      assert.equal(result.unitCost, 10);
      assert.equal(result.autoFellBackToPieces, false);
    });

    test('calculatePackagePurchase: falls back to pieces mode when carton data is incomplete', () => {
      const result = calculatePackagePurchase({
        mode: 'cartons',
        cartons: 5,
        unitsPerCarton: 0, // Missing pack size
        cartonPrice: 100,
        pieces: 60,
        unitPrice: 10,
      });

      assert.equal(result.mode, 'pieces');
      assert.equal(result.autoFellBackToPieces, true);
      assert.equal(result.totalUnits, 60);
      assert.equal(result.totalPrice, 600);
    });

    test('calculatePackagePurchase: explicit pieces mode never derives quantity from stale carton fields', () => {
      const result = calculatePackagePurchase({
        mode: 'pieces',
        cartons: 5, // left over from the carton mode
        unitsPerCarton: 12,
        cartonPrice: 240,
        pieces: 0,
        unitPrice: 10,
      });

      assert.equal(result.mode, 'pieces');
      assert.equal(result.totalUnits, 0);
      assert.equal(result.totalPrice, 0);
      assert.equal(result.autoFellBackToPieces, false);
    });
  });

  // ==========================================================================
  // PRO-RATA INVOICE DISCOUNT DISTRIBUTION & PENNY BALANCING
  // ==========================================================================
  describe('Pro-Rata Invoice Discount Distribution', () => {
    test('distributeInvoiceDiscountProRata: distributes global discount across line items proportionally with penny adjustment', () => {
      const line1 = calculatePreliminaryPurchaseLine({
        productName: 'صنف أ',
        totalPieces: 100,
        baseUnitPrice: 10, // 1000 EGP gross
        lineDiscountType: 'percentage',
        lineDiscountValue: 0,
      });

      const line2 = calculatePreliminaryPurchaseLine({
        productName: 'صنف ب',
        totalPieces: 50,
        baseUnitPrice: 20, // 1000 EGP gross
        lineDiscountType: 'percentage',
        lineDiscountValue: 10, // 10% line discount => 900 EGP net
      });

      // Subtotal before invoice discount = 1000 + 900 = 1900 EGP
      // Apply 190 EGP fixed invoice discount (10% overall)
      const distributed = distributeInvoiceDiscountProRata(
        [
          {
            productName: 'صنف أ',
            totalPieces: 100,
            baseUnitPrice: 10,
            lineDiscountType: 'percentage',
            lineDiscountValue: 0,
          },
          {
            productName: 'صنف ب',
            totalPieces: 50,
            baseUnitPrice: 20,
            lineDiscountType: 'percentage',
            lineDiscountValue: 10,
          },
        ],
        'FIXED',
        190
      );

      assert.equal(distributed.subTotalBeforeInvoiceDiscount, 1900);
      assert.equal(distributed.invoiceDiscountAmount, 190);
      assert.equal(distributed.finalNetTotal, 1710);

      // Verify line 1 took 1000/1900 of the discount (100 EGP)
      assert.equal(distributed.lines[0].distributedInvoiceDiscountAmount, 100);
      assert.equal(distributed.lines[0].finalNetLineTotal, 900);
      assert.equal(distributed.lines[0].finalNetUnitPrice, 9);

      // Verify line 2 took 900/1900 of the discount (90 EGP)
      assert.equal(distributed.lines[1].distributedInvoiceDiscountAmount, 90);
      assert.equal(distributed.lines[1].finalNetLineTotal, 810);
      assert.equal(distributed.lines[1].finalNetUnitPrice, 16.2);

      // Verify penny adjustment discrepancy is zero
      assert.equal(distributed.pennyAdjustmentDiscrepancy, 0);
    });

    test('clamps line and invoice percentage discounts to 100%', () => {
      const line = calculatePreliminaryPurchaseLine({
        productName: 'صنف مبالغ في خصمه',
        totalPieces: 10,
        baseUnitPrice: 10,
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 150,
      });

      assert.equal(line.grossLineTotal, 100);
      assert.equal(line.lineDiscountPercent, 100);
      assert.equal(line.lineDiscountAmount, 100);
      assert.equal(line.subTotalAfterLineDiscount, 0);
      assert.equal(line.finalNetLineTotal, 0);

      const invoice = distributeInvoiceDiscountProRata(
        [
          {
            productName: 'صنف مبالغ في خصمه',
            totalPieces: 10,
            baseUnitPrice: 10,
            lineDiscountType: 'PERCENT',
            lineDiscountValue: 0,
          },
        ],
        'PERCENT',
        150
      );

      assert.equal(invoice.invoiceDiscountPercent, 100);
      assert.equal(invoice.invoiceDiscountAmount, 100);
      assert.equal(invoice.finalNetTotal, 0);
      assert.equal(invoice.totalEffectiveDiscountAmount, 100);
    });
  });

  // ==========================================================================
  // WEIGHTED AVERAGE COST (WAC) ENGINE
  // ==========================================================================
  describe('Weighted Average Cost (WAC) Formula Verification', () => {
    test('calculateWeightedAverageCost: calculates WAC when existing inventory is zero', () => {
      // 0 existing items, incoming 50 items @ 12.00 EGP
      const wac = calculateWeightedAverageCost(0, 0, 50, 12);
      assert.equal(wac, 12);
    });

    test('calculateWeightedAverageCost: calculates Section 2.2 WAC blending formula correctly', () => {
      // Existing: 100 units @ 10 EGP (Valuation = 1000)
      // New: 50 units @ 16 EGP (Valuation = 800)
      // Total units: 150, Total Valuation: 1800 => New WAC = 1800 / 150 = 12.00 EGP
      const wac = calculateWeightedAverageCost(100, 10, 50, 16);
      assert.equal(wac, 12);
    });

    test('calculateWeightedAverageCost: handles decimal fractional costs cleanly', () => {
      // Existing: 30 units @ 8.50 EGP (255)
      // New: 70 units @ 9.25 EGP (647.50)
      // Total: 100 units, 902.50 => 9.03 EGP
      const wac = calculateWeightedAverageCost(30, 8.5, 70, 9.25);
      assert.equal(wac, 9.03);
    });
  });

  // ==========================================================================
  // ANTI-LOSS SALES GUARDRAILS & COMMERCIAL MARGINS
  // ==========================================================================
  describe('Anti-Loss Sales Guardrails & Break-Even Simulator', () => {
    test('calculateSaleLineItemWithGuardrail: flags profitable status when selling above base buy price', () => {
      const sale = calculateSaleLineItemWithGuardrail({
        productId: 'PRD-01',
        productName: 'منتج مربح',
        totalPieces: 10,
        baseSellPrice: 20,
        baseBuyPrice: 15,
        unitCostWAC: 14,
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 5, // 5% disc => net sell 19 EGP (> 15 buy base)
      });

      assert.equal(sale.guardrailStatus, 'profitable');
      assert.equal(sale.unitProfit > 0, true);
      assert.equal(sale.finalNetUnitPrice, 19);
      assert.equal(sale.unitProfit, 5); // 19 - 14
    });

    test('calculateSaleLineItemWithGuardrail: flags supplier_discount_dependent when selling below buy base but above WAC', () => {
      const sale = calculateSaleLineItemWithGuardrail({
        productId: 'PRD-02',
        productName: 'منتج خصم مورد',
        totalPieces: 10,
        baseSellPrice: 15,
        baseBuyPrice: 15, // Supplier list price is 15
        unitCostWAC: 12, // Actual net cost after supplier discount was 12
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 10, // 10% disc => net sell 13.50 (below 15 list price, but above 12 WAC)
      });

      assert.equal(sale.guardrailStatus, 'supplier_discount_dependent');
      assert.equal(sale.unitProfit > 0, true);
      assert.equal(sale.finalNetUnitPrice, 13.5);
      assert.equal(sale.unitProfit, 1.5);
    });

    test('calculateSaleLineItemWithGuardrail: flags loss when selling below net cost WAC', () => {
      const sale = calculateSaleLineItemWithGuardrail({
        productId: 'PRD-03',
        productName: 'منتج خاسر',
        totalPieces: 10,
        baseSellPrice: 15,
        baseBuyPrice: 15,
        unitCostWAC: 13,
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 20, // 20% disc => net sell 12 EGP (< 13 WAC)
      });

      assert.equal(sale.guardrailStatus, 'loss');
      assert.equal(sale.unitProfit < 0, true);
      assert.equal(sale.finalNetUnitPrice, 12);
      assert.equal(sale.unitProfit, -1);
    });

    test('simulateMarginAndBreakEven: calculates net cost, net profit, margin %, and break-even max discount', () => {
      const sim = simulateMarginAndBreakEven({
        piecesPerCarton: 12,
        supplierBasePrice: 10,
        supplierItemDiscountPercent: 10, // 9.00
        supplierInvoiceDiscountPercent: 5, // 8.55 net cost
        customerBaseSellPrice: 15,
        customerDiscountPercent: 10, // 13.50 net sell
      });

      assert.equal(sim.netCostPerPiece, 8.55);
      assert.equal(sim.netSellPerPiece, 13.5);
      assert.equal(sim.netProfitPerPiece, 4.95);
      assert.equal(sim.profitMarginPercent, 36.67);
      assert.equal(sim.isProfitable, true);
      assert.equal(sim.status, 'profitable');
      // Break-even max discount: (1 - 8.55 / 15) * 100 = 43%
      assert.equal(sim.maxAllowedCustomerDiscountPercent, 43);
    });
  });

  // ==========================================================================
  // DISCOUNT-LOCKED RETURNS ENGINE
  // ==========================================================================
  describe('Discount-Locked Returns Calculations', () => {
    test('calculateDiscountLockedCustomerReturn: refunds exact net price paid preserving company margin', () => {
      // Customer bought 10 items at 20 EGP with 10% discount (Net = 18 EGP)
      // Returning 3 items should refund 3 * 18 = 54 EGP
      const ret = calculateDiscountLockedCustomerReturn({
        returnedPieces: 3,
        originalBaseUnitPrice: 20,
        originalNetUnitPrice: 18,
      });
      assert.equal(ret.lockedNetUnitPrice, 18);
      assert.equal(ret.totalRefundAmount, 54);
      assert.equal(ret.originalUnitDiscount, 2); // 2 EGP discount preserved per piece
    });

    test('calculateDiscountLockedSupplierReturn: debits supplier for net cost previously paid', () => {
      // Bought from supplier at 10 EGP with 15% discount (Net = 8.50 EGP)
      // Returning 4 items should credit 4 * 8.50 = 34 EGP
      const ret = calculateDiscountLockedSupplierReturn({
        returnedPieces: 4,
        originalBaseUnitPrice: 10,
        originalNetUnitCost: 8.5,
      });
      assert.equal(ret.lockedNetUnitCost, 8.5);
      assert.equal(ret.totalSupplierCredit, 34);
    });
  });

  // ==========================================================================
  // SHELF LIFE & FEFO ENGINE
  // ==========================================================================
  describe('Shelf Life & FEFO Batch Engine', () => {
    test('calculateShelfLifeStatus: classifies safe, warning, critical, and expired tiers', () => {
      const now = new Date();

      // Safe (> 90 days)
      const safeDate = new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const safe = calculateShelfLifeStatus(safeDate);
      assert.equal(safe.status, 'safe');
      assert.equal(safe.isUrgent, false);

      // Warning (31 to 90 days)
      const warningDate = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const warning = calculateShelfLifeStatus(warningDate);
      assert.equal(warning.status, 'warning');
      assert.equal(warning.isUrgent, true);

      // Critical (1 to 30 days)
      const criticalDate = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const critical = calculateShelfLifeStatus(criticalDate);
      assert.equal(critical.status, 'critical');
      assert.equal(critical.isUrgent, true);

      // Expired (< 0 days)
      const expiredDate = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const expired = calculateShelfLifeStatus(expiredDate);
      assert.equal(expired.status, 'expired');
      assert.equal(expired.isUrgent, true);
    });

    test('findBestFEFOBatch: selects batch with earliest expiration date with available quantity', () => {
      const batches = [
        { batchNumber: 'B3', remainingQuantity: 50, expiryDate: '2026-12-31' },
        { batchNumber: 'B1', remainingQuantity: 20, expiryDate: '2026-06-15' },
        { batchNumber: 'B2', remainingQuantity: 0, expiryDate: '2026-04-01' }, // depleted
        { batchNumber: 'B4', remainingQuantity: 10, expiryDate: '2026-05-01', status: 'quarantine' }, // quarantine
      ];

      const best = findBestFEFOBatch(batches, new Date('2026-01-01T12:00:00Z'));
      assert.ok(best);
      assert.equal(best.batchNumber, 'B1'); // Earliest active batch
    });
  });
});
