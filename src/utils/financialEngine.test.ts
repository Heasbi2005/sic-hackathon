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
  calculatePreliminaryPurchaseLine,
  distributeInvoiceDiscountProRata,
  calculateWeightedAverageCost,
  calculateSaleLineItemWithGuardrail,
  calculateDiscountLockedCustomerReturn,
  calculateDiscountLockedSupplierReturn,
  simulateMarginAndBreakEven,
  decimalToCents,
  centsToMoney,
  multiplyMoneyByQuantity,
  calculateDiscountCents,
  calculatePackagePurchase,
} from './financialEngine';

describe('Financial & Math Engine: Bulletproof Zero-Loss Logic', () => {

  test('Unit & Pack Conversion: Bi-directional accuracy', () => {
    // 10 cartons of 24 pieces each + 5 loose pieces = 245 pieces
    const totalPieces = toTotalPieces(10, 5, 24);
    assert.equal(totalPieces, 245);

    // Unpack 245 pieces with 24 piecesPerCarton => 10 cartons, 5 loose
    const unpacked = toCartonsAndPieces(245, 24);
    assert.equal(unpacked.cartons, 10);
    assert.equal(unpacked.loosePieces, 5);

    // Default piecesPerCarton = 1
    assert.equal(toTotalPieces(5, 3, 1), 8);
    const unpackedSingle = toCartonsAndPieces(8, 1);
    assert.equal(unpackedSingle.cartons, 8);
    assert.equal(unpackedSingle.loosePieces, 0);
  });

  test('Purchase Line: Item discount computation (Percent vs Fixed)', () => {
    // 100 pieces at 10.00 EGP, 10% discount
    const percentRes = calculatePreliminaryPurchaseLine({
      productName: 'مولتو كرتونة',
      totalPieces: 100,
      baseUnitPrice: 10,
      lineDiscountType: 'PERCENT',
      lineDiscountValue: 10,
    });
    assert.equal(percentRes.grossLineTotal, 1000.00);
    assert.equal(percentRes.lineDiscountAmount, 100.00);
    assert.equal(percentRes.subTotalAfterLineDiscount, 900.00);
    assert.equal(percentRes.finalNetUnitPrice, 9.00);

    // Fixed discount: 50 EGP off 1000 EGP
    const fixedRes = calculatePreliminaryPurchaseLine({
      productName: 'هوهوز كرتونة',
      totalPieces: 100,
      baseUnitPrice: 10,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 50,
    });
    assert.equal(fixedRes.lineDiscountAmount, 50.00);
    assert.equal(fixedRes.subTotalAfterLineDiscount, 950.00);
    assert.equal(fixedRes.finalNetUnitPrice, 9.50);
  });

  test('Pro-Rata Invoice Discount & Penny Rounding Adjustment', () => {
    // Example from Master Specification Section 2.2:
    // Item 1: Molto 240 pcs @ 10 EGP = 2400 gross, 10% line discount (-240) = 2160 subtotal
    // Item 2: Hohos 100 pcs @ 8 EGP = 800 gross, 5% line discount (-40) = 760 subtotal
    // Subtotal before invoice discount = 2920.00
    // General invoice discount: 2% = 58.40 EGP
    const items = [
      {
        productName: 'مولتو بالشوكولاتة كرتونة',
        totalPieces: 240,
        baseUnitPrice: 10,
        lineDiscountType: 'PERCENT' as const,
        lineDiscountValue: 10,
      },
      {
        productName: 'كيك هوهوز جامبو',
        totalPieces: 100,
        baseUnitPrice: 8,
        lineDiscountType: 'PERCENT' as const,
        lineDiscountValue: 5,
      },
    ];

    const result = distributeInvoiceDiscountProRata(items, 'PERCENT', 2);
    assert.equal(result.grossTotal, 3200.00);
    assert.equal(result.totalLineDiscounts, 280.00);
    assert.equal(result.subTotalBeforeInvoiceDiscount, 2920.00);
    assert.equal(result.invoiceDiscountAmount, 58.40);
    assert.equal(result.finalNetTotal, 2861.60);

    // Verify sum of final net lines matches finalNetTotal exactly to the penny
    const sumNetLines = roundMoney(result.lines.reduce((acc, l) => acc + l.finalNetLineTotal, 0));
    assert.equal(sumNetLines, result.finalNetTotal);

    // Verify penny adjustment test with odd penny distribution (e.g. 100 EGP on 3 lines)
    const oddItems = [
      { productName: 'A', totalPieces: 10, baseUnitPrice: 33.33 },
      { productName: 'B', totalPieces: 10, baseUnitPrice: 33.33 },
      { productName: 'C', totalPieces: 10, baseUnitPrice: 33.34 },
    ];
    const oddResult = distributeInvoiceDiscountProRata(oddItems, 'FIXED', 10.00);
    const sumOddShares = roundMoney(oddResult.lines.reduce((acc, l) => acc + l.distributedInvoiceDiscountAmount, 0));
    assert.equal(sumOddShares, 10.00);
    const sumOddNets = roundMoney(oddResult.lines.reduce((acc, l) => acc + l.finalNetLineTotal, 0));
    assert.equal(sumOddNets, oddResult.finalNetTotal);
  });

  test('Weighted Average Cost (WAC) update formula', () => {
    // 100 existing pieces at 10.00 EGP, receiving 100 new pieces at 8.00 EGP net cost => WAC = 9.00 EGP
    const wac1 = calculateWeightedAverageCost(100, 10.00, 100, 8.00);
    assert.equal(wac1, 9.00);

    // 200 existing pieces at 9.00 EGP, receiving 50 new pieces at 7.00 EGP net cost => (1800 + 350) / 250 = 2150 / 250 = 8.60 EGP
    const wac2 = calculateWeightedAverageCost(200, 9.00, 50, 7.00);
    assert.equal(wac2, 8.60);
  });

  test('Sales & Anti-Loss Guardrail: Flags real loss and supplier discount erosion', () => {
    // Base buy price = 10.00 EGP, WAC = 8.82 EGP (after 10% + 2% supplier discounts)
    // 1. Selling at 12.00 EGP without discount => Profitable
    const safeSale = calculateSaleLineItemWithGuardrail({
      productId: 'P1',
      productName: 'مولتو',
      totalPieces: 10,
      baseSellPrice: 12.00,
      baseBuyPrice: 10.00,
      unitCostWAC: 8.82,
    });
    assert.equal(safeSale.guardrailStatus, 'profitable');
    assert.equal(safeSale.unitProfit, 3.18);
    assert.equal(safeSale.lineProfit, 31.80);

    // 2. Selling at 9.50 EGP: below base supplier buy price (10.00) but above WAC (8.82)
    // => Supplier discount dependent warning
    const dependentSale = calculateSaleLineItemWithGuardrail({
      productId: 'P1',
      productName: 'مولتو',
      totalPieces: 10,
      baseSellPrice: 9.50,
      baseBuyPrice: 10.00,
      unitCostWAC: 8.82,
    });
    assert.equal(dependentSale.guardrailStatus, 'supplier_discount_dependent');
    assert.ok(dependentSale.guardrailMessage?.includes('تعتمد في ربحك على خصم المورد فقط'));
    assert.equal(dependentSale.unitProfit, 0.68);

    // 3. Selling at 10.00 EGP with 20% customer discount => net sell = 8.00 EGP (< 8.82 WAC)
    // => Real Loss warning!
    const lossSale = calculateSaleLineItemWithGuardrail({
      productId: 'P1',
      productName: 'مولتو',
      totalPieces: 10,
      baseSellPrice: 10.00,
      lineDiscountType: 'PERCENT',
      lineDiscountValue: 20,
      baseBuyPrice: 10.00,
      unitCostWAC: 8.82,
    });
    assert.equal(lossSale.guardrailStatus, 'loss');
    assert.ok(lossSale.guardrailMessage?.includes('تحذير خسارة'));
    assert.equal(lossSale.finalNetUnitPrice, 8.00);
    assert.equal(lossSale.unitProfit, -0.82);
    assert.equal(lossSale.lineProfit, -8.20);
  });

  test('Discount-Locked Customer Return: Strictly refunds at historical net price, not base price', () => {
    // Sold at 12.00 base, with discount making net sell price = 10.50 EGP (Cost was 8.82 EGP)
    // Returning 5 pieces
    const retRes = calculateDiscountLockedCustomerReturn({
      returnedPieces: 5,
      originalBaseUnitPrice: 12.00,
      originalNetUnitPrice: 10.50,
      originalUnitCostAtSale: 8.82,
      originalSoldPieces: 20,
      alreadyReturnedPieces: 0,
      disposition: 'GOOD_RESTOCK',
    });

    // Refund MUST be 5 * 10.50 = 52.50 (NOT 5 * 12.00 = 60.00!)
    assert.equal(retRes.totalRefundAmount, 52.50);
    assert.equal(retRes.lockedNetUnitPrice, 10.50);
    assert.equal(retRes.originalUnitDiscount, 1.50);

    // Profit reduction: 5 * (10.50 - 8.82) = 5 * 1.68 = -8.40 EGP
    assert.equal(retRes.profitAdjustmentAmount, -8.40);
    assert.equal(retRes.damagedLossAmount, 0);

    // If Damaged: record damaged loss at cost (5 * 8.82 = 44.10)
    const damagedRet = calculateDiscountLockedCustomerReturn({
      returnedPieces: 5,
      originalBaseUnitPrice: 12.00,
      originalNetUnitPrice: 10.50,
      originalUnitCostAtSale: 8.82,
      disposition: 'DAMAGED_LOSS',
    });
    assert.equal(damagedRet.damagedLossAmount, 44.10);
  });

  test('Discount-Locked Supplier Return: Returns at net supplier cost', () => {
    // Bought at 10.00 base, 10% item discount, 2% invoice discount => net cost = 8.82
    const suppRet = calculateDiscountLockedSupplierReturn({
      returnedPieces: 10,
      originalBaseUnitPrice: 10.00,
      originalNetUnitCost: 8.82,
      fromDamagedQuarantine: true,
    });

    // Credit from supplier = 10 * 8.82 = 88.20 EGP
    assert.equal(suppRet.totalSupplierCredit, 88.20);
    assert.equal(suppRet.lockedNetUnitCost, 8.82);
    // Cancels previous damaged loss
    assert.equal(suppRet.reversedDamagedLossAmount, 88.20);
  });

  test('Commercial Margin & Break-even Simulator', () => {
    // Supplier base = 100, item discount 10%, cash discount 5% => net cost = 100 * 0.9 * 0.95 = 85.50
    // Customer base sell = 110, customer discount 5% => net sell = 104.50
    // Net profit = 104.50 - 85.50 = 19.00 EGP
    // Max allowed customer discount before break-even: (1 - 85.50 / 110) * 100 = 22.27%
    const sim = simulateMarginAndBreakEven({
      supplierBasePrice: 100,
      supplierItemDiscountPercent: 10,
      supplierInvoiceDiscountPercent: 5,
      customerBaseSellPrice: 110,
      customerDiscountPercent: 5,
      piecesPerCarton: 12,
    });

    assert.equal(sim.netCostPerPiece, 85.50);
    assert.equal(sim.netCostPerCarton, 1026.00);
    assert.equal(sim.netSellPerPiece, 104.50);
    assert.equal(sim.netProfitPerPiece, 19.00);
    assert.equal(sim.netProfitPerCarton, 228.00);
    assert.equal(sim.maxAllowedCustomerDiscountPercent, 22.27);
    assert.equal(sim.isProfitable, true);
    assert.equal(sim.status, 'profitable');
  });

  test('Commercial simulator supports fixed cash discounts per piece', () => {
    // Supplier: 100 - 10 (fixed item) = 90, then - 5 (fixed invoice) = 85
    // Customer: 110 - 20 (fixed) = 90 => profit 5 EGP per piece
    const sim = simulateMarginAndBreakEven({
      supplierBasePrice: 100,
      supplierItemDiscountPercent: 10,
      supplierItemDiscountType: 'FIXED',
      supplierInvoiceDiscountPercent: 5,
      supplierInvoiceDiscountType: 'FIXED',
      customerBaseSellPrice: 110,
      customerDiscountPercent: 20,
      customerDiscountType: 'FIXED',
      piecesPerCarton: 12,
    });

    assert.equal(sim.netCostPerPiece, 85);
    assert.equal(sim.netCostPerCarton, 1020);
    assert.equal(sim.netSellPerPiece, 90);
    assert.equal(sim.netProfitPerPiece, 5);

    // A fixed discount larger than the base never pushes the price below zero
    const clamped = simulateMarginAndBreakEven({
      supplierBasePrice: 10,
      supplierItemDiscountPercent: 50,
      supplierItemDiscountType: 'FIXED',
      customerBaseSellPrice: 10,
      customerDiscountPercent: 50,
      customerDiscountType: 'FIXED',
    });
    assert.equal(clamped.netCostPerPiece, 0);
    assert.equal(clamped.netSellPerPiece, 0);
  });
});

describe('Package Purchase vs Single Unit Purchase (Decimal Safe)', () => {
  test('Package mode: 3 cartons × 12 units × 240 EGP carton price', () => {
    const result = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 3,
      unitsPerCarton: 12,
      cartonPrice: 240,
    });

    assert.equal(result.mode, 'cartons');
    assert.equal(result.totalUnits, 36);
    assert.equal(result.unitCost, 20);
    assert.equal(result.totalPrice, 720);
    assert.equal(result.autoFellBackToPieces, false);
  });

  test('Single unit mode: 7 pieces × 15 EGP', () => {
    const result = calculatePackagePurchase({
      mode: 'pieces',
      pieces: 7,
      unitPrice: 15,
    });

    assert.equal(result.mode, 'pieces');
    assert.equal(result.totalUnits, 7);
    assert.equal(result.unitCost, 15);
    assert.equal(result.totalPrice, 105);
    assert.equal(result.autoFellBackToPieces, false);
  });

  test('Automatically falls back to single-unit mode when carton data is incomplete', () => {
    const result = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 3,
      unitsPerCarton: 0,
      cartonPrice: 240,
      pieces: 5,
      unitPrice: 9.5,
    });

    assert.equal(result.mode, 'pieces');
    assert.equal(result.autoFellBackToPieces, true);
    assert.equal(result.totalUnits, 5);
    assert.equal(result.unitCost, 9.5);
    assert.equal(result.totalPrice, 47.5);
  });

  test('Never assumes a default carton capacity', () => {
    const noPack = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 2,
      cartonPrice: 100,
      pieces: 2,
      unitPrice: 50,
    });

    assert.equal(noPack.mode, 'pieces');
    assert.equal(noPack.unitsPerCarton, 1);
    assert.equal(noPack.totalUnits, 2);
    assert.equal(noPack.totalPrice, 100);
  });

  test('Money helpers avoid floating point accumulation', () => {
    assert.equal(decimalToCents('0.1') + decimalToCents('0.2'), 30);
    assert.equal(centsToMoney(30), 0.3);
    assert.equal(multiplyMoneyByQuantity(19.99, 3), 59.97);
    assert.equal(multiplyMoneyByQuantity('14.25', 7), 99.75);

    const discounted = calculateDiscountCents(72000, 'percentage', 10);
    assert.equal(discounted.discountAmount, 72);
    assert.equal(discounted.subtotalNet, 648);
    assert.equal(discounted.netCents, 64800);
  });

  test('Carton gross total uses the exact carton price, not rounded unit cost', () => {
    const purchase = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 3,
      unitsPerCarton: 7,
      cartonPrice: 100,
    });

    assert.equal(purchase.totalUnits, 21);
    assert.equal(purchase.totalPrice, 300);
    assert.equal(purchase.unitCost, 14.2857);
  });
});
