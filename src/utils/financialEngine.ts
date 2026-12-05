import { expiryDays, inventoryDay, validExpiryDate } from './expiry';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Financial & Math Engine: Bulletproof calculations for FMCG Inventory & Accounts
 * Follows all formulas specified in Master Specification Section 2 & 5:
 * - Exact floating point precision with penny-rounding
 * - Units & pack conversion with bi-directional binding
 * - Supplier true net cost & pro-rata invoice discount distribution
 * - Weighted Average Cost (WAC) tracking
 * - Real-time Anti-Loss Guardrail for sales
 * - Discount-Locked Returns (Customer & Supplier)
 * - Commercial Margin & Break-even Simulator
 */

export interface LineDiscountInput {
  type: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed';
  value: number;
}

export interface PurchaseLineCalculationInput {
  productId?: string;
  productName: string;
  cartonsCount?: number;
  loosePiecesCount?: number;
  piecesPerCarton?: number;
  totalPieces?: number;
  baseUnitPrice: number; // السعر الأساسي للقطعة قبل أي خصم
  grossLineTotalOverride?: number; // إجمالي السطر الدقيق (مثلاً عدد الكراتين × سعر الكرتونة)
  lineDiscountType?: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed';
  lineDiscountValue?: number;
  salePrice?: number;
}

export interface PurchaseLineCalculationResult {
  totalPieces: number;
  cartonsCount: number;
  loosePiecesCount: number;
  piecesPerCarton: number;
  baseUnitPrice: number;
  grossLineTotal: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  lineDiscountPercent: number;
  lineDiscountAmount: number;
  subTotalAfterLineDiscount: number;
  // Filled after invoice-level pro-rata distribution:
  distributedInvoiceDiscountAmount: number;
  finalNetLineTotal: number;
  finalNetUnitPrice: number; // C_net: صافي تكلفة القطعة الفعلي
  effectiveTotalDiscountPercent: number; // r_effective%
  suggestedSellPrice?: number;
  expectedLineProfit?: number;
}

export interface InvoiceDiscountInput {
  type: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed';
  value: number;
}

export interface InvoiceDistributionResult {
  lines: PurchaseLineCalculationResult[];
  grossTotal: number;
  totalLineDiscounts: number;
  subTotalBeforeInvoiceDiscount: number;
  invoiceDiscountAmount: number;
  invoiceDiscountPercent: number;
  finalNetTotal: number;
  totalEffectiveDiscountAmount: number;
  pennyAdjustmentDiscrepancy: number;
  totalExpectedProfit: number;
}

export interface SaleLineCalculationInput {
  productId: string;
  productName: string;
  totalPieces: number;
  cartonsCount?: number;
  loosePiecesCount?: number;
  piecesPerCarton?: number;
  baseSellPrice: number; // سعر البيع الأساسي للقطعة
  grossLineTotalOverride?: number; // يدعم سعراً خاصاً للكرتونة مع قطع فرط في نفس السطر
  lineDiscountType?: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed';
  lineDiscountValue?: number;
  baseBuyPrice: number; // سعر الشراء الأساسي للمورد
  unitCostWAC: number; // صافي تكلفة الشراء الفعلية (WAC)
  supplierDiscountPercent?: number; // نسبة خصم المورد الأصلية
}

export type LossGuardrailStatus = 'profitable' | 'supplier_discount_dependent' | 'loss';

export interface SaleLineCalculationResult {
  totalPieces: number;
  cartonsCount: number;
  loosePiecesCount: number;
  piecesPerCarton: number;
  baseSellPrice: number;
  grossLineTotal: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  lineDiscountPercent: number;
  lineDiscountAmount: number;
  subTotalAfterLineDiscount: number;
  distributedInvoiceDiscountAmount: number;
  finalNetLineTotal: number;
  finalNetUnitPrice: number; // P_net_sell
  effectiveDiscountPercent: number;
  unitCostWAC: number;
  baseBuyPrice: number;
  unitProfit: number; // finalNetUnitPrice - unitCostWAC
  lineProfit: number; // unitProfit * totalPieces
  profitMarginPercent: number; // (lineProfit / finalNetLineTotal) * 100
  guardrailStatus: LossGuardrailStatus;
  guardrailMessage?: string;
}

export interface SaleInvoiceDistributionResult {
  lines: SaleLineCalculationResult[];
  grossTotal: number;
  totalLineDiscounts: number;
  subTotalBeforeInvoiceDiscount: number;
  invoiceDiscountAmount: number;
  invoiceDiscountPercent: number;
  finalNetTotal: number;
  totalCOGS: number;
  totalGrossProfit: number;
  overallProfitMarginPercent: number;
  taxAmount: number;
  extraCharges: number;
  totalPayable: number;
  pennyAdjustmentDiscrepancy: number;
  hasLossWarning: boolean;
}

export interface CustomerReturnCalculationInput {
  returnedPieces: number;
  originalBaseUnitPrice: number;
  originalNetUnitPrice: number; // P_net_sell,orig
  originalUnitCostAtSale?: number; // Cost_orig
  originalDiscountPercent?: number;
  originalSoldPieces?: number;
  alreadyReturnedPieces?: number;
  disposition: 'GOOD_RESTOCK' | 'DAMAGED_LOSS';
}

export interface CustomerReturnCalculationResult {
  eligiblePieces: number;
  lockedNetUnitPrice: number;
  totalRefundAmount: number;
  originalUnitDiscount: number;
  originalDiscountPercent: number;
  profitAdjustmentAmount: number; // Negative value (reduces profit)
  damagedLossAmount: number; // Recorded if disposition === 'DAMAGED_LOSS'
}

export interface SupplierReturnCalculationInput {
  returnedPieces: number;
  originalBaseUnitPrice: number;
  originalNetUnitCost: number; // C_net,orig
  originalSupplierDiscountPercent?: number;
  fromDamagedQuarantine?: boolean;
}

export interface SupplierReturnCalculationResult {
  returnedPieces: number;
  originalBaseUnitPrice: number;
  lockedNetUnitCost: number;
  supplierDiscountPercent: number;
  unitSupplierDiscount: number;
  totalSupplierCredit: number;
  reversedDamagedLossAmount: number;
}

export interface SimulatorInput {
  supplierBasePrice: number; // X
  supplierItemDiscountPercent: number; // Y%
  supplierItemDiscountType?: 'PERCENT' | 'FIXED';
  supplierInvoiceDiscountPercent?: number; // Z%
  supplierInvoiceDiscountType?: 'PERCENT' | 'FIXED';
  customerBaseSellPrice: number; // W
  customerDiscountPercent: number; // K%
  customerDiscountType?: 'PERCENT' | 'FIXED';
  piecesPerCarton?: number;
}

export interface SimulatorResult {
  netCostPerPiece: number;
  netCostPerCarton: number;
  effectiveSupplierDiscountPercent: number;
  netSellPerPiece: number;
  netSellPerCarton: number;
  netProfitPerPiece: number;
  netProfitPerCarton: number;
  profitMarginPercent: number;
  maxAllowedCustomerDiscountPercent: number;
  isProfitable: boolean;
  status: LossGuardrailStatus;
}

// -------------------------------------------------------------
// PRECISION ROUNDING HELPERS
// -------------------------------------------------------------

/**
 * Standard financial rounding to 2 decimal places.
 * Avoids JavaScript floating-point precision quirks.
 */
export function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Precision unit rate rounding to 4 decimal places for unit costs.
 */
export function roundRate(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 10000) / 10000;
}

// -------------------------------------------------------------
// UNIT & PACK CONVERSION
// -------------------------------------------------------------

/**
 * Computes total pieces from cartons and loose pieces with piecesPerCarton (default 1).
 * Q_total = (Q_carton * N_pack) + Q_piece
 */
export function toTotalPieces(
  cartons: number = 0,
  loosePieces: number = 0,
  piecesPerCarton: number = 1
): number {
  const pack = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
  const c = Math.max(0, Math.floor(Number(cartons) || 0));
  const p = Math.max(0, Math.floor(Number(loosePieces) || 0));
  return (c * pack) + p;
}

/**
 * Splits total pieces into cartons and loose pieces.
 */
export function toCartonsAndPieces(
  totalPieces: number,
  piecesPerCarton: number = 1
): { cartons: number; loosePieces: number } {
  const pack = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
  const total = Math.max(0, Math.floor(Number(totalPieces) || 0));
  const cartons = Math.floor(total / pack);
  const loosePieces = total % pack;
  return { cartons, loosePieces };
}

// -------------------------------------------------------------
// DECIMAL-SAFE MONEY (BigDecimal equivalent) & PURCHASE MODES
// -------------------------------------------------------------

/**
 * Converts a monetary value to integer cents without floating-point drift.
 * Supports numbers and decimal strings (including Arabic decimal separators).
 */
export function decimalToCents(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return Math.round((value + Number.EPSILON) * 100);
  }

  const normalized = String(value)
    .trim()
    .replace(/[٠-٩]/g, d => (d.charCodeAt(0) - 1632).toString())
    .replace(/[۰-۹]/g, d => (d.charCodeAt(0) - 1776).toString())
    .replace(/[\s,]/g, '')
    .replace(/[٫،]/g, '.');

  if (!normalized) return 0;

  const match = normalized.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!match) {
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? Math.round((parsed + Number.EPSILON) * 100) : 0;
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fraction = (match[3] || '').padEnd(3, '0');
  let cents = whole * 100n + BigInt(fraction.slice(0, 2));
  if (Number(fraction[2]) >= 5) cents += 1n;

  return Number(sign * cents);
}

/**
 * Converts integer cents back to a monetary number.
 */
export function centsToMoney(cents: number): number {
  return Math.round(Number(cents) || 0) / 100;
}

/**
 * Exact multiplication of a money amount by an integer quantity.
 */
export function multiplyMoneyByQuantity(
  unitPrice: number | string | null | undefined,
  quantity: number
): number {
  const cents = decimalToCents(unitPrice);
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  return centsToMoney(cents * qty);
}

/**
 * Discount calculation using integer cents (no floating-point accumulation).
 */
export function calculateDiscountCents(
  grossCents: number,
  discountType: 'percentage' | 'fixed' = 'percentage',
  discountValue: number = 0
): { discountAmount: number; subtotalNet: number; discountCents: number; netCents: number } {
  const safeGross = Math.max(0, Math.round(Number(grossCents) || 0));
  const safeValue = Math.max(0, Number(discountValue) || 0);

  let discountCents = 0;
  if (discountType === 'percentage') {
    discountCents = Math.round((safeGross * safeValue) / 100);
  } else {
    discountCents = Math.min(safeGross, Math.max(0, decimalToCents(safeValue)));
  }

  discountCents = Math.max(0, Math.min(safeGross, discountCents));
  const netCents = safeGross - discountCents;

  return {
    discountAmount: centsToMoney(discountCents),
    subtotalNet: centsToMoney(netCents),
    discountCents,
    netCents,
  };
}

export type PurchaseQuantityMode = 'cartons' | 'pieces';

export interface PackagePurchaseInput {
  mode?: PurchaseQuantityMode;
  cartons?: number;
  unitsPerCarton?: number;
  cartonPrice?: number;
  pieces?: number;
  unitPrice?: number;
}

export interface PackagePurchaseResult {
  mode: PurchaseQuantityMode;
  requestedMode: PurchaseQuantityMode;
  autoFellBackToPieces: boolean;
  totalUnits: number;
  cartons: number;
  unitsPerCarton: number;
  cartonPrice: number;
  unitCost: number;
  totalPrice: number;
}

/**
 * Resolves a purchase line in either package (carton) mode or single-unit mode.
 *
 * Package mode:
 *   Q_total = Cartons × UnitsPerCarton
 *   UnitCost = CartonPrice ÷ UnitsPerCarton
 *   TotalPrice = Cartons × CartonPrice
 *
 * Single-unit mode:
 *   TotalPrice = Quantity × UnitPrice
 *
 * Carton mode is resolved from the quantity data alone (cartons and pack size).
 * The carton price is optional: a line can show its piece count before the price
 * is typed, and the unit cost simply stays at 0 until a price is provided. When
 * a unit price is supplied instead, the carton price is derived from it.
 *
 * The line only falls back to single-unit mode when the carton quantity itself
 * is incomplete (missing cartons or missing pack size). No default pack size is
 * ever assumed.
 */
export function calculatePackagePurchase(input: PackagePurchaseInput): PackagePurchaseResult {
  const cartons = Math.max(0, Math.floor(Number(input.cartons) || 0));
  const unitsPerCarton = Math.max(0, Math.floor(Number(input.unitsPerCarton) || 0));
  const cartonPriceCents = Math.max(0, decimalToCents(input.cartonPrice));
  const pieces = Math.max(0, Math.floor(Number(input.pieces) || 0));
  const unitPriceCents = Math.max(0, decimalToCents(input.unitPrice));

  const hasCartonQuantity = cartons > 0 && unitsPerCarton > 0;

  const requestedMode: PurchaseQuantityMode =
    input.mode === 'cartons' || input.mode === 'pieces'
      ? input.mode
      : hasCartonQuantity
        ? 'cartons'
        : 'pieces';

  let mode = requestedMode;
  let autoFellBackToPieces = false;

  if (mode === 'cartons' && !hasCartonQuantity) {
    mode = 'pieces';
    autoFellBackToPieces = true;
  }

  if (mode === 'cartons') {
    const totalUnits = cartons * unitsPerCarton;
    // Allow a missing carton price to be derived from a known unit price.
    const effectiveCartonPriceCents =
      cartonPriceCents > 0
        ? cartonPriceCents
        : unitPriceCents > 0
          ? unitPriceCents * unitsPerCarton
          : 0;
    const totalPriceCents = cartons * effectiveCartonPriceCents;
    const unitCostTenThousandths =
      unitsPerCarton > 0
        ? Math.round((effectiveCartonPriceCents * 100) / unitsPerCarton)
        : 0;

    return {
      mode,
      requestedMode,
      autoFellBackToPieces,
      totalUnits,
      cartons,
      unitsPerCarton,
      cartonPrice: centsToMoney(effectiveCartonPriceCents),
      unitCost: unitCostTenThousandths / 10000,
      totalPrice: centsToMoney(totalPriceCents),
    };
  }

  // In explicit pieces mode the piece count is the source of truth. Carton
  // fields may still hold values from a previous mode, so never derive the
  // received quantity from them behind the user's back.
  const totalUnits = pieces;

  let effectiveUnitPriceCents = unitPriceCents;
  if (effectiveUnitPriceCents <= 0 && cartonPriceCents > 0 && unitsPerCarton > 0) {
    effectiveUnitPriceCents = Math.round(cartonPriceCents / unitsPerCarton);
  }

  return {
    mode: 'pieces',
    requestedMode,
    autoFellBackToPieces,
    totalUnits,
    cartons: 0,
    unitsPerCarton: unitsPerCarton > 0 ? unitsPerCarton : 1,
    cartonPrice: 0,
    unitCost: centsToMoney(effectiveUnitPriceCents),
    totalPrice: centsToMoney(totalUnits * effectiveUnitPriceCents),
  };
}

// -------------------------------------------------------------
// PURCHASE INVOICE & PRO-RATA DISCOUNT CALCULATION
// -------------------------------------------------------------

/**
 * Calculates preliminary item metrics before invoice-level discount.
 */
export function calculatePreliminaryPurchaseLine(
  input: PurchaseLineCalculationInput
): PurchaseLineCalculationResult {
  const pack = Math.max(1, Math.floor(Number(input.piecesPerCarton) || 1));
  
  let totalPieces = 0;
  let cartonsCount = 0;
  let loosePiecesCount = 0;

  if (input.cartonsCount !== undefined || input.loosePiecesCount !== undefined) {
    cartonsCount = Math.max(0, Math.floor(Number(input.cartonsCount) || 0));
    loosePiecesCount = Math.max(0, Math.floor(Number(input.loosePiecesCount) || 0));
    totalPieces = input.totalPieces !== undefined && input.totalPieces >= 0
      ? Math.max(0, Math.floor(Number(input.totalPieces) || 0))
      : (cartonsCount * pack) + loosePiecesCount;
    if (totalPieces === 0 && (cartonsCount > 0 || loosePiecesCount > 0)) {
      totalPieces = (cartonsCount * pack) + loosePiecesCount;
    }
  } else if (input.totalPieces !== undefined && input.totalPieces > 0) {
    totalPieces = Math.max(0, Math.floor(Number(input.totalPieces) || 0));
    const unpacked = toCartonsAndPieces(totalPieces, pack);
    cartonsCount = unpacked.cartons;
    loosePiecesCount = unpacked.loosePieces;
  } else {
    cartonsCount = Math.max(0, Math.floor(Number(input.cartonsCount) || 0));
    loosePiecesCount = Math.max(0, Math.floor(Number(input.loosePiecesCount) || 0));
    totalPieces = (cartonsCount * pack) + loosePiecesCount;
    if (totalPieces === 0) totalPieces = 1; // Default minimum 1
  }

  const baseUnitPrice = roundMoney(Math.max(0, Number(input.baseUnitPrice) || 0));
  const grossLineTotal = input.grossLineTotalOverride !== undefined
    ? roundMoney(Math.max(0, Number(input.grossLineTotalOverride) || 0))
    : roundMoney(totalPieces * baseUnitPrice);

  const rawType = String(input.lineDiscountType || 'PERCENT').toUpperCase();
  const lineDiscountType: 'PERCENT' | 'FIXED' = rawType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const lineDiscountValue = Math.max(0, Number(input.lineDiscountValue) || 0);

  let lineDiscountAmount = 0;
  let lineDiscountPercent = 0;

  if (lineDiscountType === 'PERCENT') {
    // A percentage discount can never exceed the full line value.
    lineDiscountPercent = Math.min(100, roundMoney(lineDiscountValue));
    lineDiscountAmount = roundMoney(grossLineTotal * (lineDiscountPercent / 100));
  } else {
    lineDiscountAmount = roundMoney(Math.min(grossLineTotal, lineDiscountValue));
    lineDiscountPercent = grossLineTotal > 0 ? roundMoney((lineDiscountAmount / grossLineTotal) * 100) : 0;
  }

  const subTotalAfterLineDiscount = Math.max(0, roundMoney(grossLineTotal - lineDiscountAmount));

  return {
    totalPieces,
    cartonsCount,
    loosePiecesCount,
    piecesPerCarton: pack,
    baseUnitPrice,
    grossLineTotal,
    lineDiscountType,
    lineDiscountValue,
    lineDiscountPercent,
    lineDiscountAmount,
    subTotalAfterLineDiscount,
    distributedInvoiceDiscountAmount: 0,
    finalNetLineTotal: subTotalAfterLineDiscount,
    finalNetUnitPrice: totalPieces > 0 ? roundRate(subTotalAfterLineDiscount / totalPieces) : baseUnitPrice,
    effectiveTotalDiscountPercent: lineDiscountPercent,
    suggestedSellPrice: input.salePrice ? roundMoney(input.salePrice) : undefined,
  };
}

/**
 * Distributes invoice-level general discount pro-rata across all lines with penny-rounding adjustment.
 * Allocates any penny discrepancy to the highest-value line item so the total matches 100% exactly.
 */
export function distributeInvoiceDiscountProRata(
  items: PurchaseLineCalculationInput[],
  invoiceDiscountType: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed' = 'PERCENT',
  invoiceDiscountValue: number = 0
): InvoiceDistributionResult {
  if (!items || items.length === 0) {
    return {
      lines: [],
      grossTotal: 0,
      totalLineDiscounts: 0,
      subTotalBeforeInvoiceDiscount: 0,
      invoiceDiscountAmount: 0,
      invoiceDiscountPercent: 0,
      finalNetTotal: 0,
      totalEffectiveDiscountAmount: 0,
      pennyAdjustmentDiscrepancy: 0,
      totalExpectedProfit: 0,
    };
  }

  // 1. Calculate preliminary lines
  const preliminaryLines = items.map(it => calculatePreliminaryPurchaseLine(it));

  const grossTotal = roundMoney(preliminaryLines.reduce((acc, l) => acc + l.grossLineTotal, 0));
  const totalLineDiscounts = roundMoney(preliminaryLines.reduce((acc, l) => acc + l.lineDiscountAmount, 0));
  const subTotalBeforeInvoiceDiscount = Math.max(0, roundMoney(grossTotal - totalLineDiscounts));

  // 2. Compute total invoice discount amount
  const rawType = String(invoiceDiscountType || 'PERCENT').toUpperCase();
  const discType: 'PERCENT' | 'FIXED' = rawType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const rawVal = Math.max(0, Number(invoiceDiscountValue) || 0);

  let invoiceDiscountAmount = 0;
  let invoiceDiscountPercent = 0;

  if (discType === 'PERCENT') {
    // Clamp to 100% so a typo cannot create a discount larger than the invoice.
    invoiceDiscountPercent = Math.min(100, roundMoney(rawVal));
    invoiceDiscountAmount = roundMoney(subTotalBeforeInvoiceDiscount * (invoiceDiscountPercent / 100));
  } else {
    invoiceDiscountAmount = roundMoney(Math.min(subTotalBeforeInvoiceDiscount, rawVal));
    invoiceDiscountPercent = subTotalBeforeInvoiceDiscount > 0
      ? roundMoney((invoiceDiscountAmount / subTotalBeforeInvoiceDiscount) * 100)
      : 0;
  }

  // 3. Pro-rata distribution
  let distributedSharesSum = 0;
  let maxShareIndex = 0;
  let maxSubtotal = -1;

  const lines: PurchaseLineCalculationResult[] = preliminaryLines.map((line, idx) => {
    if (line.subTotalAfterLineDiscount > maxSubtotal) {
      maxSubtotal = line.subTotalAfterLineDiscount;
      maxShareIndex = idx;
    }

    let share = 0;
    if (subTotalBeforeInvoiceDiscount > 0 && invoiceDiscountAmount > 0) {
      share = roundMoney(invoiceDiscountAmount * (line.subTotalAfterLineDiscount / subTotalBeforeInvoiceDiscount));
    }
    distributedSharesSum = roundMoney(distributedSharesSum + share);

    return {
      ...line,
      distributedInvoiceDiscountAmount: share,
    };
  });

  // 4. Penny rounding adjustment
  const pennyDiscrepancy = roundMoney(invoiceDiscountAmount - distributedSharesSum);
  if (Math.abs(pennyDiscrepancy) > 0 && lines.length > 0) {
    lines[maxShareIndex].distributedInvoiceDiscountAmount = roundMoney(
      lines[maxShareIndex].distributedInvoiceDiscountAmount + pennyDiscrepancy
    );
  }

  // 5. Final line values
  let totalExpectedProfit = 0;
  for (const line of lines) {
    const finalNetLineTotal = Math.max(
      0,
      roundMoney(line.subTotalAfterLineDiscount - line.distributedInvoiceDiscountAmount)
    );
    const finalNetUnitPrice = line.totalPieces > 0
      ? roundRate(finalNetLineTotal / line.totalPieces)
      : line.baseUnitPrice;

    const effectiveTotalDiscountPercent = line.grossLineTotal > 0
      ? roundMoney(((line.grossLineTotal - finalNetLineTotal) / line.grossLineTotal) * 100)
      : 0;

    let expectedLineProfit = 0;
    if (line.suggestedSellPrice && line.suggestedSellPrice > 0) {
      const lineExpectedSell = roundMoney(line.suggestedSellPrice * line.totalPieces);
      expectedLineProfit = roundMoney(lineExpectedSell - finalNetLineTotal);
      totalExpectedProfit = roundMoney(totalExpectedProfit + expectedLineProfit);
    }

    line.finalNetLineTotal = finalNetLineTotal;
    line.finalNetUnitPrice = finalNetUnitPrice;
    line.effectiveTotalDiscountPercent = effectiveTotalDiscountPercent;
    line.expectedLineProfit = expectedLineProfit;
  }

  const finalNetTotal = Math.max(0, roundMoney(subTotalBeforeInvoiceDiscount - invoiceDiscountAmount));
  const totalEffectiveDiscountAmount = roundMoney(grossTotal - finalNetTotal);

  return {
    lines,
    grossTotal,
    totalLineDiscounts,
    subTotalBeforeInvoiceDiscount,
    invoiceDiscountAmount,
    invoiceDiscountPercent,
    finalNetTotal,
    totalEffectiveDiscountAmount,
    pennyAdjustmentDiscrepancy: pennyDiscrepancy,
    totalExpectedProfit,
  };
}

// -------------------------------------------------------------
// WEIGHTED AVERAGE COST (WAC)
// -------------------------------------------------------------

/**
 * Calculates updated Weighted Average Cost (WAC) when receiving new inventory.
 * WAC_updated = ((Q_old * WAC_old) + (Q_new * C_net,new)) / (Q_old + Q_new)
 */
export function calculateWeightedAverageCost(
  oldQuantity: number,
  oldWAC: number,
  newQuantity: number,
  newNetCost: number
): number {
  const qOld = Math.max(0, Number(oldQuantity) || 0);
  const wOld = Math.max(0, Number(oldWAC) || 0);
  const qNew = Math.max(0, Number(newQuantity) || 0);
  const cNew = Math.max(0, Number(newNetCost) || 0);

  const totalQty = qOld + qNew;
  if (totalQty <= 0) return roundMoney(cNew > 0 ? cNew : wOld);

  const totalValue = (qOld * wOld) + (qNew * cNew);
  return roundMoney(totalValue / totalQty);
}

// -------------------------------------------------------------
// SALES & ANTI-LOSS GUARDRAIL
// -------------------------------------------------------------

/**
 * Computes a sales line item with real-time Anti-Loss Guardrail checks.
 */
export function calculateSaleLineItemWithGuardrail(
  input: SaleLineCalculationInput,
  distributedInvoiceDiscount: number = 0
): SaleLineCalculationResult {
  const pack = Math.max(1, Math.floor(Number(input.piecesPerCarton) || 1));
  let totalPieces = 0;
  let cartonsCount = 0;
  let loosePiecesCount = 0;

  if (input.cartonsCount !== undefined || input.loosePiecesCount !== undefined) {
    cartonsCount = Math.max(0, Math.floor(Number(input.cartonsCount) || 0));
    loosePiecesCount = Math.max(0, Math.floor(Number(input.loosePiecesCount) || 0));
    totalPieces = input.totalPieces !== undefined && input.totalPieces >= 0
      ? Math.max(1, Math.floor(Number(input.totalPieces) || 1))
      : Math.max(1, (cartonsCount * pack) + loosePiecesCount);
  } else if (input.totalPieces !== undefined && input.totalPieces > 0) {
    totalPieces = Math.max(1, Math.floor(Number(input.totalPieces) || 1));
    const unpacked = toCartonsAndPieces(totalPieces, pack);
    cartonsCount = unpacked.cartons;
    loosePiecesCount = unpacked.loosePieces;
  } else {
    cartonsCount = Math.max(0, Math.floor(Number(input.cartonsCount) || 0));
    loosePiecesCount = Math.max(0, Math.floor(Number(input.loosePiecesCount) || 0));
    totalPieces = Math.max(1, (cartonsCount * pack) + loosePiecesCount);
  }

  const baseSellPrice = roundMoney(Math.max(0, Number(input.baseSellPrice) || 0));
  const grossOverride = Number(input.grossLineTotalOverride);
  const grossLineTotal = Number.isFinite(grossOverride) && grossOverride >= 0
    ? roundMoney(grossOverride)
    : roundMoney(totalPieces * baseSellPrice);

  const rawType = String(input.lineDiscountType || 'PERCENT').toUpperCase();
  const lineDiscountType: 'PERCENT' | 'FIXED' = rawType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const lineDiscountValue = Math.max(0, Number(input.lineDiscountValue) || 0);

  let lineDiscountAmount = 0;
  let lineDiscountPercent = 0;

  if (lineDiscountType === 'PERCENT') {
    // Clamp sale-side percentages for the same reason as purchase lines.
    lineDiscountPercent = Math.min(100, roundMoney(lineDiscountValue));
    lineDiscountAmount = roundMoney(grossLineTotal * (lineDiscountPercent / 100));
  } else {
    lineDiscountAmount = roundMoney(Math.min(grossLineTotal, lineDiscountValue));
    lineDiscountPercent = grossLineTotal > 0 ? roundMoney((lineDiscountAmount / grossLineTotal) * 100) : 0;
  }

  const subTotalAfterLineDiscount = Math.max(0, roundMoney(grossLineTotal - lineDiscountAmount));
  const distributedInvoiceDiscountAmount = roundMoney(Math.max(0, Number(distributedInvoiceDiscount) || 0));
  const finalNetLineTotal = Math.max(0, roundMoney(subTotalAfterLineDiscount - distributedInvoiceDiscountAmount));
  const finalNetUnitPrice = totalPieces > 0 ? roundMoney(finalNetLineTotal / totalPieces) : baseSellPrice;

  const effectiveDiscountPercent = grossLineTotal > 0
    ? roundMoney(((grossLineTotal - finalNetLineTotal) / grossLineTotal) * 100)
    : 0;

  const unitCostWAC = roundMoney(Math.max(0, Number(input.unitCostWAC) || 0));
  const baseBuyPrice = roundMoney(Math.max(0, Number(input.baseBuyPrice) || unitCostWAC));

  const unitProfit = roundMoney(finalNetUnitPrice - unitCostWAC);
  const lineProfit = roundMoney(unitProfit * totalPieces);
  const profitMarginPercent = finalNetLineTotal > 0 ? roundMoney((lineProfit / finalNetLineTotal) * 100) : 0;

  // Real-Time Anti-Loss Guardrail Status & Messages
  let guardrailStatus: LossGuardrailStatus = 'profitable';
  let guardrailMessage: string | undefined = undefined;

  if (finalNetUnitPrice < unitCostWAC) {
    guardrailStatus = 'loss';
    const unitLoss = roundMoney(unitCostWAC - finalNetUnitPrice);
    guardrailMessage = `⚠️ تحذير خسارة! صافي البيع بعد الخصم (${finalNetUnitPrice.toFixed(2)}) أقل من صافي تكلفتك الفعلية (${unitCostWAC.toFixed(2)}) بـ ${unitLoss.toFixed(2)} ج.م للقطعة!`;
  } else if (finalNetUnitPrice < baseBuyPrice) {
    guardrailStatus = 'supplier_discount_dependent';
    guardrailMessage = `💡 تنبيه: أنت تبيع بأقل من سعر المورد الأساسي (${baseBuyPrice.toFixed(2)}) وتعتمد في ربحك على خصم المورد فقط. صافي ربحك في القطعة هو ${unitProfit.toFixed(2)} ج.م`;
  }

  return {
    totalPieces,
    cartonsCount,
    loosePiecesCount,
    piecesPerCarton: pack,
    baseSellPrice,
    grossLineTotal,
    lineDiscountType,
    lineDiscountValue,
    lineDiscountPercent,
    lineDiscountAmount,
    subTotalAfterLineDiscount,
    distributedInvoiceDiscountAmount,
    finalNetLineTotal,
    finalNetUnitPrice,
    effectiveDiscountPercent,
    unitCostWAC,
    baseBuyPrice,
    unitProfit,
    lineProfit,
    profitMarginPercent,
    guardrailStatus,
    guardrailMessage,
  };
}

export function distributeSaleInvoiceDiscountProRata(
  items: SaleLineCalculationInput[],
  invoiceDiscountType: 'PERCENT' | 'FIXED' | 'percentage' | 'fixed' = 'PERCENT',
  invoiceDiscountValue: number = 0,
  taxRatePercent: number = 0,
  extraCharges: number = 0
): SaleInvoiceDistributionResult {
  if (!items || items.length === 0) {
    return {
      lines: [],
      grossTotal: 0,
      totalLineDiscounts: 0,
      subTotalBeforeInvoiceDiscount: 0,
      invoiceDiscountAmount: 0,
      invoiceDiscountPercent: 0,
      finalNetTotal: 0,
      totalCOGS: 0,
      totalGrossProfit: 0,
      overallProfitMarginPercent: 0,
      taxAmount: 0,
      extraCharges: roundMoney(extraCharges || 0),
      totalPayable: roundMoney(extraCharges || 0),
      pennyAdjustmentDiscrepancy: 0,
      hasLossWarning: false,
    };
  }

  // 1. Calculate preliminary lines with zero invoice discount
  const preliminaryLines = items.map(it => calculateSaleLineItemWithGuardrail(it, 0));

  const grossTotal = roundMoney(preliminaryLines.reduce((acc, l) => acc + l.grossLineTotal, 0));
  const totalLineDiscounts = roundMoney(preliminaryLines.reduce((acc, l) => acc + l.lineDiscountAmount, 0));
  const subTotalBeforeInvoiceDiscount = Math.max(0, roundMoney(grossTotal - totalLineDiscounts));

  // 2. Compute total invoice discount
  const rawType = String(invoiceDiscountType || 'PERCENT').toUpperCase();
  const discType: 'PERCENT' | 'FIXED' = rawType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const rawVal = Math.max(0, Number(invoiceDiscountValue) || 0);

  let invoiceDiscountAmount = 0;
  let invoiceDiscountPercent = 0;

  if (discType === 'PERCENT') {
    // Clamp to 100% so a typo cannot create a discount larger than the invoice.
    invoiceDiscountPercent = Math.min(100, roundMoney(rawVal));
    invoiceDiscountAmount = roundMoney(subTotalBeforeInvoiceDiscount * (invoiceDiscountPercent / 100));
  } else {
    invoiceDiscountAmount = roundMoney(Math.min(subTotalBeforeInvoiceDiscount, rawVal));
    invoiceDiscountPercent = subTotalBeforeInvoiceDiscount > 0
      ? roundMoney((invoiceDiscountAmount / subTotalBeforeInvoiceDiscount) * 100)
      : 0;
  }

  // 3. Pro-rata distribution
  let distributedSharesSum = 0;
  let maxShareIndex = 0;
  let maxSubtotal = -1;

  const shares = preliminaryLines.map((line, idx) => {
    if (line.subTotalAfterLineDiscount > maxSubtotal) {
      maxSubtotal = line.subTotalAfterLineDiscount;
      maxShareIndex = idx;
    }

    let share = 0;
    if (subTotalBeforeInvoiceDiscount > 0 && invoiceDiscountAmount > 0) {
      share = roundMoney(invoiceDiscountAmount * (line.subTotalAfterLineDiscount / subTotalBeforeInvoiceDiscount));
    }
    distributedSharesSum = roundMoney(distributedSharesSum + share);
    return share;
  });

  // Penny adjustment allocated to the highest line
  const pennyDiscrepancy = roundMoney(invoiceDiscountAmount - distributedSharesSum);
  if (Math.abs(pennyDiscrepancy) > 0 && maxShareIndex >= 0 && maxShareIndex < shares.length) {
    shares[maxShareIndex] = roundMoney(shares[maxShareIndex] + pennyDiscrepancy);
  }

  // 4. Re-calculate lines with exact distributed invoice discount
  const lines: SaleLineCalculationResult[] = items.map((it, idx) => {
    return calculateSaleLineItemWithGuardrail(it, shares[idx]);
  });

  const finalNetTotal = roundMoney(lines.reduce((acc, l) => acc + l.finalNetLineTotal, 0));
  const totalCOGS = roundMoney(lines.reduce((acc, l) => acc + (l.totalPieces * l.unitCostWAC), 0));
  const totalGrossProfit = roundMoney(finalNetTotal - totalCOGS);
  const overallProfitMarginPercent = finalNetTotal > 0 ? roundMoney((totalGrossProfit / finalNetTotal) * 100) : 0;

  const safeTaxRate = Math.max(0, Number(taxRatePercent) || 0);
  const taxAmount = roundMoney(finalNetTotal * (safeTaxRate / 100));
  const safeExtra = roundMoney(Math.max(0, Number(extraCharges) || 0));
  const totalPayable = roundMoney(finalNetTotal + taxAmount + safeExtra);
  const hasLossWarning = lines.some(l => l.guardrailStatus === 'loss');

  return {
    lines,
    grossTotal,
    totalLineDiscounts,
    subTotalBeforeInvoiceDiscount,
    invoiceDiscountAmount,
    invoiceDiscountPercent,
    finalNetTotal,
    totalCOGS,
    totalGrossProfit,
    overallProfitMarginPercent,
    taxAmount,
    extraCharges: safeExtra,
    totalPayable,
    pennyAdjustmentDiscrepancy: pennyDiscrepancy,
    hasLossWarning,
  };
}

// -------------------------------------------------------------
// DISCOUNT-LOCKED RETURNS ENGINE
// -------------------------------------------------------------

/**
 * Calculates Customer Return strictly locking the refund rate to the historical net selling rate.
 * Prevents merchant from losing a single penny by never refunding at base price!
 */
export function calculateDiscountLockedCustomerReturn(
  input: CustomerReturnCalculationInput
): CustomerReturnCalculationResult {
  const reqPieces = Math.max(0, Math.floor(Number(input.returnedPieces) || 0));
  const origSold = input.originalSoldPieces !== undefined ? Math.max(0, Number(input.originalSoldPieces)) : reqPieces;
  const alreadyRet = Math.max(0, Number(input.alreadyReturnedPieces) || 0);
  const maxReturnable = Math.max(0, origSold - alreadyRet);
  const eligiblePieces = Math.min(reqPieces, maxReturnable > 0 ? maxReturnable : reqPieces);

  const basePrice = roundMoney(Math.max(0, Number(input.originalBaseUnitPrice) || 0));
  const lockedNetUnitPrice = roundMoney(Math.max(0, Number(input.originalNetUnitPrice) || basePrice));
  const totalRefundAmount = roundMoney(eligiblePieces * lockedNetUnitPrice);

  const unitDiscount = roundMoney(Math.max(0, basePrice - lockedNetUnitPrice));
  const discountPercent = basePrice > 0 ? roundMoney((unitDiscount / basePrice) * 100) : 0;

  // Reverses the profit originally made on these returned pieces:
  const costAtSale = input.originalUnitCostAtSale !== undefined ? Number(input.originalUnitCostAtSale) : 0;
  const originalUnitProfit = Math.max(0, roundMoney(lockedNetUnitPrice - costAtSale));
  const profitAdjustmentAmount = -roundMoney(eligiblePieces * originalUnitProfit);

  // If damaged, record damage loss
  let damagedLossAmount = 0;
  if (input.disposition === 'DAMAGED_LOSS') {
    damagedLossAmount = roundMoney(eligiblePieces * costAtSale);
  }

  return {
    eligiblePieces,
    lockedNetUnitPrice,
    totalRefundAmount,
    originalUnitDiscount: unitDiscount,
    originalDiscountPercent: discountPercent,
    profitAdjustmentAmount,
    damagedLossAmount,
  };
}

/**
 * Calculates Supplier Return strictly locking the credit to original net buy cost.
 * Cancels uncompensated damaged loss if returned from damaged quarantine.
 */
export function calculateDiscountLockedSupplierReturn(
  input: SupplierReturnCalculationInput
): SupplierReturnCalculationResult {
  const pieces = Math.max(0, Math.floor(Number(input.returnedPieces) || 0));
  const baseBuyPrice = roundMoney(Math.max(0, Number(input.originalBaseUnitPrice) || 0));
  const lockedNetUnitCost = roundMoney(Math.max(0, Number(input.originalNetUnitCost) || baseBuyPrice));
  const totalSupplierCredit = roundMoney(pieces * lockedNetUnitCost);

  const unitSupplierDiscount = roundMoney(Math.max(0, baseBuyPrice - lockedNetUnitCost));
  const supplierDiscountPercent = baseBuyPrice > 0 ? roundMoney((unitSupplierDiscount / baseBuyPrice) * 100) : 0;

  const reversedDamagedLossAmount = input.fromDamagedQuarantine ? totalSupplierCredit : 0;

  return {
    returnedPieces: pieces,
    originalBaseUnitPrice: baseBuyPrice,
    lockedNetUnitCost,
    supplierDiscountPercent,
    unitSupplierDiscount,
    totalSupplierCredit,
    reversedDamagedLossAmount,
  };
}

// -------------------------------------------------------------
// COMMERCIAL MARGIN & BREAK-EVEN SIMULATOR
// -------------------------------------------------------------

/**
 * Built-in commercial deal simulator.
 * Calculates net cost, net sell, profit per piece/carton, margin %, and break-even max discount.
 */
export function simulateMarginAndBreakEven(input: SimulatorInput): SimulatorResult {
  const pack = Math.max(1, Math.floor(Number(input.piecesPerCarton) || 1));
  const buyBase = Math.max(0, Number(input.supplierBasePrice) || 0);
  const suppItemDisc = Math.max(0, Number(input.supplierItemDiscountPercent) || 0);
  const suppInvDisc = Math.max(0, Number(input.supplierInvoiceDiscountPercent) || 0);

  const normalizeDiscountType = (raw?: string): 'PERCENT' | 'FIXED' =>
    String(raw || 'PERCENT').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENT';
  const applyDiscount = (
    base: number,
    discountType: 'PERCENT' | 'FIXED',
    discountValue: number
  ): number => {
    const value = Math.max(0, Number(discountValue) || 0);
    const discountAmount =
      discountType === 'FIXED' ? Math.min(base, value) : base * (value / 100);
    return roundMoney(Math.max(0, base - discountAmount));
  };

  // Supplier cost: item discount, then invoice/cash discount on the remainder
  const afterItemDisc = applyDiscount(
    buyBase,
    normalizeDiscountType(input.supplierItemDiscountType),
    suppItemDisc
  );
  const netCostPerPiece = applyDiscount(
    afterItemDisc,
    normalizeDiscountType(input.supplierInvoiceDiscountType),
    suppInvDisc
  );
  const netCostPerCarton = roundMoney(netCostPerPiece * pack);

  const effectiveSupplierDiscountPercent = buyBase > 0
    ? roundMoney(((buyBase - netCostPerPiece) / buyBase) * 100)
    : 0;

  // Customer sell: percentage or fixed cash discount off the base sell price
  const sellBase = Math.max(0, Number(input.customerBaseSellPrice) || 0);
  const custDisc = Math.max(0, Number(input.customerDiscountPercent) || 0);
  const netSellPerPiece = applyDiscount(
    sellBase,
    normalizeDiscountType(input.customerDiscountType),
    custDisc
  );
  const netSellPerCarton = roundMoney(netSellPerPiece * pack);

  const netProfitPerPiece = roundMoney(netSellPerPiece - netCostPerPiece);
  const netProfitPerCarton = roundMoney(netProfitPerPiece * pack);
  const profitMarginPercent = netSellPerPiece > 0 ? roundMoney((netProfitPerPiece / netSellPerPiece) * 100) : 0;

  // Maximum allowed discount before break-even (where netSell === netCost):
  // sellBase * (1 - maxDisc/100) = netCost => maxDisc = (1 - netCost / sellBase) * 100
  let maxAllowedCustomerDiscountPercent = 0;
  if (sellBase > 0) {
    maxAllowedCustomerDiscountPercent = roundMoney(Math.max(0, (1 - (netCostPerPiece / sellBase)) * 100));
  }

  let status: LossGuardrailStatus = 'profitable';
  if (netSellPerPiece < netCostPerPiece) {
    status = 'loss';
  } else if (netSellPerPiece < buyBase) {
    status = 'supplier_discount_dependent';
  }

  return {
    netCostPerPiece,
    netCostPerCarton,
    effectiveSupplierDiscountPercent,
    netSellPerPiece,
    netSellPerCarton,
    netProfitPerPiece,
    netProfitPerCarton,
    profitMarginPercent,
    maxAllowedCustomerDiscountPercent,
    isProfitable: netProfitPerPiece > 0,
    status,
  };
}

// -------------------------------------------------------------
// BATCH EXPIRATION & FEFO (FIRST-EXPIRED, FIRST-OUT) ENGINE
// -------------------------------------------------------------

export type ShelfLifeTier = 'safe' | 'warning' | 'critical' | 'expired';

export interface ShelfLifeStatus {
  status: ShelfLifeTier;
  daysRemaining: number;
  label: string;
  badgeClass: string;
  textClass: string;
  bgClass: string;
  isUrgent: boolean;
}

/**
 * Calculates shelf life and expiration urgency tier
 */
export function calculateShelfLifeStatus(expiryDateStr?: string, alertDays=30): ShelfLifeStatus {
  if (!expiryDateStr || !String(expiryDateStr).trim()) {
    return {
      status: 'safe',
      daysRemaining: 9999,
      label: 'غير محدد',
      badgeClass: 'text-slate-600 bg-slate-100',
      textClass: 'text-slate-600',
      bgClass: 'bg-slate-50',
      isUrgent: false,
    };
  }

  const expDate = new Date(expiryDateStr);
  if (isNaN(expDate.getTime())) {
    return {
      status: 'safe',
      daysRemaining: 9999,
      label: 'تاريخ غير صالح',
      badgeClass: 'text-slate-600 bg-slate-100',
      textClass: 'text-slate-600',
      bgClass: 'bg-slate-50',
      isUrgent: false,
    };
  }

  const diffDays = expiryDays(expiryDateStr) ?? 9999;

  if (diffDays < 0) {
    const passed = Math.abs(diffDays);
    return {
      status: 'expired',
      daysRemaining: diffDays,
      label: `منتهي منذ ${passed} ${passed === 1 ? 'يوم' : 'يوماً'}`,
      badgeClass: 'text-rose-700 bg-rose-50 border border-rose-200',
      textClass: 'text-rose-700 font-bold',
      bgClass: 'bg-rose-50/60',
      isUrgent: true,
    };
  }

  if (diffDays <= alertDays) {
    return {
      status: 'critical',
      daysRemaining: diffDays,
      label: `حرج: يتبقى ${diffDays} يوم`,
      badgeClass: 'text-red-700 bg-red-50 border border-red-200',
      textClass: 'text-red-700 font-bold',
      bgClass: 'bg-red-50/50',
      isUrgent: true,
    };
  }

  if (diffDays <= 90) {
    return {
      status: 'warning',
      daysRemaining: diffDays,
      label: `تنبيه: يتبقى ${diffDays} يوم`,
      badgeClass: 'text-amber-700 bg-amber-50 border border-amber-200',
      textClass: 'text-amber-700 font-semibold',
      bgClass: 'bg-amber-50/40',
      isUrgent: true,
    };
  }

  return {
    status: 'safe',
    daysRemaining: diffDays,
    label: `صالح: يتبقى ${diffDays} يوم`,
    badgeClass: 'text-emerald-700 bg-emerald-50 border border-emerald-200',
    textClass: 'text-emerald-700',
    bgClass: 'bg-white',
    isUrgent: false,
  };
}

/**
 * Returns the best active batch using FEFO (First-Expired, First-Out)
 */
export function isBatchSellable(batch: { remainingQuantity: number; expiryDate?: string; status?: string }, asOf = new Date()): boolean {
  if (!Number.isFinite(batch.remainingQuantity) || batch.remainingQuantity <= 0 || ['depleted','quarantine','expired'].includes(batch.status || '')) return false;
  if (!batch.expiryDate) return true;
  const expiry = new Date(batch.expiryDate);
  return validExpiryDate(batch.expiryDate.slice(0,10)) && Number.isFinite(expiry.getTime()) && batch.expiryDate.slice(0,10) >= inventoryDay(asOf);
}

export function findBestFEFOBatch<T extends { remainingQuantity: number; expiryDate?: string; status?: string }>(
  batches?: T[], asOf = new Date()
): T | undefined {
  if (!Array.isArray(batches) || batches.length === 0) return undefined;

  const validBatches = batches.filter(
    b => isBatchSellable(b, asOf)
  );

  if (validBatches.length === 0) return undefined;

  // Sort: batches with expiry dates first, ascending
  return [...validBatches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) {
      return new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime();
    }
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return 0;
  })[0];
}
