import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePurchaseInvoiceSummary,
  computeSalesInvoiceSummary,
  computeSalesLine,
  computeUnitMarginPercent,
  formatCartonBreakdown,
  resolveInvoicePayment,
  toCartonsAndPieces,
  toTotalPieces,
} from '../../src/lib/line-math';

describe('line-math pure calculation library', () => {
  test('carton and piece conversions + compact carton breakdown', () => {
    assert.equal(toTotalPieces(5, 9, 24), 129);
    assert.deepEqual(toCartonsAndPieces(129, 24), { cartons: 5, loosePieces: 9 });
    assert.equal(formatCartonBreakdown(129, 24, 'ar'), '5 ك + 9 ق');
    assert.equal(formatCartonBreakdown(48, 24, 'ar'), '2 ك');
    assert.equal(formatCartonBreakdown(7, 24, 'ar'), '7 ق');
    assert.equal(formatCartonBreakdown(15, 1, 'en'), '15 p');
  });

  test('sales line calculation: normal line, margin %, anti-loss, zero qty, oversized discount', () => {
    // 2 cartons of 12 + 3 pieces = 27 pieces @ 10 EGP, cost 7 EGP, 20 EGP fixed discount
    const normal = computeSalesLine({
      productId: 'p1',
      productName: 'بسكويت',
      cartonsCount: 2,
      loosePiecesCount: 3,
      piecesPerCarton: 12,
      baseSellPrice: 10,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 20,
      baseBuyPrice: 7,
      unitCostWAC: 7,
    });
    assert.equal(normal.totalPieces, 27);
    assert.equal(normal.grossLineTotal, 270);
    assert.equal(normal.lineDiscountAmount, 20);
    assert.equal(normal.finalNetLineTotal, 250);
    assert.equal(normal.finalNetUnitPrice, 9.26);
    assert.equal(normal.unitProfit, 2.26);
    assert.equal(normal.lineProfit, 61.02);
    assert.equal(normal.profitMarginPercent, 24.41);
    assert.equal(normal.guardrailStatus, 'profitable');

    // Zero quantity must stay 0 across totals
    const zeroQty = computeSalesLine({
      productId: 'p1',
      productName: 'بسكويت',
      cartonsCount: 0,
      loosePiecesCount: 0,
      piecesPerCarton: 12,
      baseSellPrice: 10,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 50,
      baseBuyPrice: 7,
      unitCostWAC: 7,
    });
    assert.equal(zeroQty.totalPieces, 0);
    assert.equal(zeroQty.grossLineTotal, 0);
    assert.equal(zeroQty.finalNetLineTotal, 0);
    assert.equal(zeroQty.lineProfit, 0);

    // Discount larger than line total clamps at grossLineTotal -> finalNetLineTotal = 0, loss flagged
    const overDiscount = computeSalesLine({
      productId: 'p1',
      productName: 'بسكويت',
      cartonsCount: 0,
      loosePiecesCount: 5,
      piecesPerCarton: 12,
      baseSellPrice: 10,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 999,
      baseBuyPrice: 7,
      unitCostWAC: 7,
    });
    assert.equal(overDiscount.grossLineTotal, 50);
    assert.equal(overDiscount.lineDiscountAmount, 50);
    assert.equal(overDiscount.finalNetLineTotal, 0);
    assert.equal(overDiscount.guardrailStatus, 'loss');
  });

  test('sales invoice summary totals, extra discount, average margin and change due', () => {
    const summary = computeSalesInvoiceSummary(
      [
        {
          productId: 'p1',
          productName: 'A',
          cartonsCount: 1,
          loosePiecesCount: 0,
          piecesPerCarton: 10,
          baseSellPrice: 20,
          lineDiscountType: 'FIXED',
          lineDiscountValue: 10,
          baseBuyPrice: 12,
          unitCostWAC: 12,
        },
        {
          productId: 'p2',
          productName: 'B',
          cartonsCount: 0,
          loosePiecesCount: 5,
          piecesPerCarton: 10,
          baseSellPrice: 10,
          lineDiscountType: 'PERCENT',
          lineDiscountValue: 0,
          baseBuyPrice: 6,
          unitCostWAC: 6,
        },
      ],
      'FIXED',
      15,
      250
    );

    assert.equal(summary.grossTotal, 250);
    assert.equal(summary.totalLineDiscounts, 10);
    assert.equal(summary.subTotal, 240);
    assert.equal(summary.generalDiscountAmount, 15);
    assert.equal(summary.finalNetTotal, 225);
    assert.equal(summary.totalNetProfit, 75);
    assert.equal(summary.overallMargin, 33.33);
    assert.equal(summary.changeDue, 25);
  });

  test('purchase invoice summary: carton mode, piece-only mode, pro-rata discount and rounding', () => {
    const res = computePurchaseInvoiceSummary(
      [
        {
          productId: 'p1',
          productName: 'Carton Item',
          purchaseMode: 'cartons',
          cartonsCount: 3,
          piecesPerCarton: 24,
          piecesCount: 0,
          cartonPrice: 240,
          piecePrice: 0,
          lineDiscountType: 'FIXED',
          lineDiscountValue: 20,
        },
        {
          productId: 'p2',
          productName: 'Piece Only Item',
          purchaseMode: 'pieces',
          cartonsCount: 0,
          piecesPerCarton: 1,
          piecesCount: 15,
          cartonPrice: 0,
          piecePrice: 8.5,
          lineDiscountType: 'FIXED',
          lineDiscountValue: 0,
        },
      ],
      'FIXED',
      27.5
    );

    assert.equal(res.purchases[0].totalUnits, 72);
    assert.equal(res.purchases[0].unitCost, 10);
    assert.equal(res.purchases[0].totalPrice, 720);

    assert.equal(res.purchases[1].mode, 'pieces');
    assert.equal(res.purchases[1].totalUnits, 15);
    assert.equal(res.purchases[1].unitCost, 8.5);
    assert.equal(res.purchases[1].totalPrice, 127.5);

    assert.equal(res.distribution.grossTotal, 847.5);
    assert.equal(res.distribution.totalLineDiscounts, 20);
    assert.equal(res.distribution.subTotalBeforeInvoiceDiscount, 827.5);
    assert.equal(res.distribution.invoiceDiscountAmount, 27.5);
    assert.equal(res.distribution.finalNetTotal, 800);
    const sumLines = res.distribution.lines.reduce((s, l) => s + l.finalNetLineTotal, 0);
    assert.equal(Math.round(sumLines * 100) / 100, 800);
  });

  test('payment status and unit margin helpers', () => {
    assert.deepEqual(resolveInvoicePayment(500, 'paid'), {
      paidAmount: 500,
      remainingAmount: 0,
      status: 'paid',
    });
    assert.deepEqual(resolveInvoicePayment(500, 'credit'), {
      paidAmount: 0,
      remainingAmount: 500,
      status: 'credit',
    });
    assert.deepEqual(resolveInvoicePayment(500, 'partial', 150), {
      paidAmount: 150,
      remainingAmount: 350,
      status: 'partial',
    });
    assert.equal(computeUnitMarginPercent(80, 100), 20);
    assert.equal(computeUnitMarginPercent(50, 0), 0);
  });
});
