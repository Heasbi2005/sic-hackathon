import {
  calculatePackagePurchase,
  calculateSaleLineItemWithGuardrail,
  distributeInvoiceDiscountProRata,
  roundMoney,
  roundRate,
  toCartonsAndPieces,
  toTotalPieces,
  type InvoiceDistributionResult,
  type LossGuardrailStatus,
  type PackagePurchaseInput,
  type PackagePurchaseResult,
  type PurchaseLineCalculationInput,
  type PurchaseQuantityMode,
  type SaleLineCalculationInput,
  type SaleLineCalculationResult,
} from '../utils/financialEngine';
import { calculatePaymentStatus } from '../utils/accounting';
import type { PaymentStatus } from '../types/inventory';

export {
  roundMoney,
  roundRate,
  toTotalPieces,
  toCartonsAndPieces,
  calculatePackagePurchase,
  distributeInvoiceDiscountProRata,
  calculatePaymentStatus,
};

export type {
  InvoiceDistributionResult,
  LossGuardrailStatus,
  PackagePurchaseInput,
  PackagePurchaseResult,
  PurchaseLineCalculationInput,
  PurchaseQuantityMode,
  SaleLineCalculationInput,
  SaleLineCalculationResult,
};

export interface SalesLineInput {
  productId: string;
  productName: string;
  cartonsCount: number;
  loosePiecesCount: number;
  piecesPerCarton: number;
  baseSellPrice: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  baseBuyPrice: number;
  unitCostWAC: number;
}

export interface SalesInvoiceSummaryResult {
  lines: SaleLineCalculationResult[];
  grossTotal: number;
  totalLineDiscounts: number;
  subTotal: number;
  generalDiscountAmount: number;
  finalNetTotal: number;
  totalNetProfit: number;
  overallMargin: number;
  hasLossRow: boolean;
  changeDue: number;
}

export interface PurchaseLineInput {
  productId?: string;
  productName: string;
  purchaseMode: PurchaseQuantityMode;
  cartonsCount: number;
  piecesPerCarton: number;
  piecesCount: number;
  cartonPrice: number;
  piecePrice: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  catalogSalePrice?: number;
}

export interface PurchaseInvoiceSummaryResult {
  purchases: PackagePurchaseResult[];
  distribution: InvoiceDistributionResult;
}

/**
 * Formats total pieces into compact carton + loose piece breakdown (e.g. "5 ك + 9 ق").
 */
export function formatCartonBreakdown(
  totalPieces: number,
  piecesPerCarton: number = 1,
  locale: 'ar' | 'en' = 'ar'
): string {
  const pack = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
  const total = Math.max(0, Math.floor(Number(totalPieces) || 0));
  const cUnit = locale === 'ar' ? 'ك' : 'c';
  const pUnit = locale === 'ar' ? 'ق' : 'p';
  if (pack <= 1) {
    return `${total.toLocaleString('en-US')} ${pUnit}`;
  }
  const { cartons, loosePieces } = toCartonsAndPieces(total, pack);
  if (cartons > 0 && loosePieces > 0) {
    return `${cartons.toLocaleString('en-US')} ${cUnit} + ${loosePieces.toLocaleString('en-US')} ${pUnit}`;
  }
  if (cartons > 0) {
    return `${cartons.toLocaleString('en-US')} ${cUnit}`;
  }
  return `${loosePieces.toLocaleString('en-US')} ${pUnit}`;
}

/**
 * Computes unit margin % for read-only catalog / inventory views.
 */
export function computeUnitMarginPercent(costPrice: number, salePrice: number): number {
  const cost = Math.max(0, Number(costPrice) || 0);
  const sale = Math.max(0, Number(salePrice) || 0);
  if (sale <= 0) return 0;
  return roundMoney(((sale - cost) / sale) * 100);
}

/**
 * Computes a single sales line using the exact QuickSell / FinancialEngine math.
 * Returns zeroed totals when totalPieces === 0 so empty/unfilled rows never inflate invoice totals.
 */
export function computeSalesLine(input: SalesLineInput): SaleLineCalculationResult {
  const pack = Math.max(1, Math.floor(Number(input.piecesPerCarton) || 1));
  const cartons = Math.max(0, Math.floor(Number(input.cartonsCount) || 0));
  const loose = Math.max(0, Math.floor(Number(input.loosePiecesCount) || 0));
  const totalPieces = toTotalPieces(cartons, loose, pack);

  if (totalPieces <= 0) {
    const baseSellPrice = roundMoney(Math.max(0, Number(input.baseSellPrice) || 0));
    const unitCostWAC = roundMoney(Math.max(0, Number(input.unitCostWAC) || 0));
    const baseBuyPrice = roundMoney(Math.max(0, Number(input.baseBuyPrice) || unitCostWAC));
    return {
      totalPieces: 0,
      cartonsCount: 0,
      loosePiecesCount: 0,
      piecesPerCarton: pack,
      baseSellPrice,
      grossLineTotal: 0,
      lineDiscountType: input.lineDiscountType === 'FIXED' ? 'FIXED' : 'PERCENT',
      lineDiscountValue: Math.max(0, Number(input.lineDiscountValue) || 0),
      lineDiscountPercent: 0,
      lineDiscountAmount: 0,
      subTotalAfterLineDiscount: 0,
      distributedInvoiceDiscountAmount: 0,
      finalNetLineTotal: 0,
      finalNetUnitPrice: baseSellPrice,
      effectiveDiscountPercent: 0,
      unitCostWAC,
      baseBuyPrice,
      unitProfit: roundMoney(baseSellPrice - unitCostWAC),
      lineProfit: 0,
      profitMarginPercent: 0,
      guardrailStatus: 'profitable',
    };
  }

  return calculateSaleLineItemWithGuardrail({
    productId: input.productId,
    productName: input.productName,
    totalPieces,
    piecesPerCarton: pack,
    cartonsCount: cartons,
    loosePiecesCount: loose,
    baseSellPrice: input.baseSellPrice,
    lineDiscountType: input.lineDiscountType,
    lineDiscountValue: input.lineDiscountValue,
    baseBuyPrice: input.baseBuyPrice,
    unitCostWAC: input.unitCostWAC,
  });
}

/**
 * Aggregates sales lines into invoice-level totals, net profit, average margin %, and change due.
 * Matches QuickSellPage pre-refactor behavior identically.
 */
export function computeSalesInvoiceSummary(
  rows: SalesLineInput[],
  invoiceDiscountType: 'PERCENT' | 'FIXED',
  invoiceDiscountValue: number,
  cashTendered: number = 0
): SalesInvoiceSummaryResult {
  const lines = rows.map(computeSalesLine);
  const grossTotal = roundMoney(lines.reduce((sum, r) => sum + r.grossLineTotal, 0));
  const totalLineDiscounts = roundMoney(lines.reduce((sum, r) => sum + r.lineDiscountAmount, 0));
  const subTotal = Math.max(0, roundMoney(grossTotal - totalLineDiscounts));

  const safeDiscVal = Math.max(0, Number(invoiceDiscountValue) || 0);
  let generalDiscountAmount = 0;
  if (invoiceDiscountType === 'PERCENT') {
    const pct = Math.min(100, safeDiscVal);
    generalDiscountAmount = roundMoney(subTotal * (pct / 100));
  } else {
    generalDiscountAmount = roundMoney(Math.min(subTotal, safeDiscVal));
  }

  const finalNetTotal = Math.max(0, roundMoney(subTotal - generalDiscountAmount));
  const totalNetProfit = roundMoney(
    lines.reduce((sum, r) => sum + r.lineProfit, 0) - generalDiscountAmount
  );
  const overallMargin = finalNetTotal > 0 ? roundMoney((totalNetProfit / finalNetTotal) * 100) : 0;
  const hasLossRow = lines.some(r => r.totalPieces > 0 && r.guardrailStatus === 'loss');
  const tenderedVal = Math.max(0, Number(cashTendered) || 0);
  const changeDue = tenderedVal > 0 ? roundMoney(tenderedVal - finalNetTotal) : 0;

  return {
    lines,
    grossTotal,
    totalLineDiscounts,
    subTotal,
    generalDiscountAmount,
    finalNetTotal,
    totalNetProfit,
    overallMargin,
    hasLossRow,
    changeDue,
  };
}

/**
 * Computes package/piece purchases and distributes the invoice-level discount pro-rata.
 * Matches StockInPage pre-refactor behavior identically.
 */
export function computePurchaseInvoiceSummary(
  rows: PurchaseLineInput[],
  invoiceDiscountType: 'PERCENT' | 'FIXED',
  invoiceDiscountValue: number
): PurchaseInvoiceSummaryResult {
  const purchases = rows.map(r =>
    calculatePackagePurchase({
      mode: r.purchaseMode,
      cartons: r.cartonsCount,
      unitsPerCarton: r.piecesPerCarton,
      cartonPrice: r.cartonPrice,
      pieces: r.piecesCount,
      unitPrice: r.piecePrice,
    })
  );

  const calculationInputs: PurchaseLineCalculationInput[] = rows.map((r, idx) => {
    const purchase = purchases[idx];
    return {
      productId: r.productId,
      productName: r.productName,
      piecesPerCarton: purchase.unitsPerCarton,
      cartonsCount: purchase.cartons,
      loosePiecesCount: 0,
      totalPieces: purchase.totalUnits,
      baseUnitPrice: purchase.unitCost,
      grossLineTotalOverride: purchase.totalPrice,
      lineDiscountType: r.lineDiscountType,
      lineDiscountValue: r.lineDiscountValue,
      salePrice: r.catalogSalePrice,
    };
  });

  const distribution = distributeInvoiceDiscountProRata(
    calculationInputs,
    invoiceDiscountType,
    invoiceDiscountValue
  );

  return { purchases, distribution };
}

/**
 * Resolves effective paid amount, remaining amount, and payment status from UI payment mode.
 */
export function resolveInvoicePayment(
  netTotal: number,
  mode: 'paid' | 'credit' | 'partial',
  partialPaidInput?: number | ''
): { paidAmount: number; remainingAmount: number; status: PaymentStatus } {
  const safeNet = Math.max(0, roundMoney(netTotal));
  const paidAmount =
    mode === 'paid'
      ? safeNet
      : mode === 'credit'
        ? 0
        : roundMoney(Math.max(0, Math.min(safeNet, Number(partialPaidInput) || 0)));
  const remainingAmount = Math.max(0, roundMoney(safeNet - paidAmount));
  const status = calculatePaymentStatus(safeNet, paidAmount);
  return { paidAmount, remainingAmount, status };
}
