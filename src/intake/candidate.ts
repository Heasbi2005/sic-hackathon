/**
 * Extraction → Candidate: deterministic normalization and matching.
 *
 * This is the step that turns whatever the spreadsheet reader or vision model
 * produced into ONE canonical shape. It never invents a value:
 *   - an unparseable number stays `null`,
 *   - a missing supplier stays `null`,
 *   - an ambiguous match keeps its alternatives and no id.
 *
 * The candidate is displayable and reviewable; it is NOT postable. Posting
 * requires `buildDraft` (draft.ts) to succeed, which requires every blocker to
 * be resolved.
 */

import { matchProduct, matchSupplier } from './matching';
import {
  cleanText,
  invoiceNumberKey,
  normalizeBarcode,
  parseAmountCents,
  parseDocumentDate,
  parseQuantity,
} from './normalize';
import type {
  Candidate,
  CandidateLine,
  CandidateTotals,
  Catalog,
  CatalogProduct,
  ExtractedPage,
  ExtractionResult,
  RawLine,
} from './types';

const MAX_LINES = 500;

function printedCents(value: unknown): number | null {
  const parsed = parseAmountCents(value);
  return parsed.cents === null ? null : parsed.cents;
}

/**
 * A VAT rate is only a rate between 0 and 100.
 *
 * A printed «114%» is a misread or an amount; either way it must not scale every total
 * on the invoice, so an implausible rate becomes null and validation reports it.
 */
function normaliseRate(value: unknown): number | null {
  const rate =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(/[%٪\s]/g, '')) : NaN;
  if (!Number.isFinite(rate)) return null;
  return rate >= 0 && rate <= 100 ? rate : null;
}

/**
 * Infer the printed quantity unit when the document does not say.
 *
 * Evidence, strongest first. The printed LINE TOTAL is real evidence: an invoice
 * that prints qty 5, pack 24, price 5.50 and total 660.00 can only mean 5
 * CARTONS (5 × 24 × 5.50 = 660). Guessing "pieces" there would silently
 * under-receive 24× the goods.
 *
 * If neither reading reconciles with the printed total, we keep `pieces` and let
 * the LINE_TOTAL_MISMATCH warning surface the inconsistency — we never pick the
 * reading that happens to produce a smaller error.
 */
function inferQuantityMode(line: RawLine, pack: number | null): 'cartons' | 'pieces' {
  if (line.quantityMode === 'cartons' || line.quantityMode === 'pieces') return line.quantityMode;

  const unit = cleanText(line.unit, 20);
  if (unit && /(كرتون|كرتونه|كرتونة|شوال|صندوق)/.test(unit)) return 'cartons';

  const qty = parseQuantity(line.quantity).value;
  const price = parseAmountCents(line.unitPrice).cents;
  const cartonPrice = parseAmountCents(line.cartonPrice).cents;
  const total = parseAmountCents(line.lineTotal).cents;

  const fits = (expected: number) => total !== null && Math.abs(expected - total) <= 1;

  if (qty !== null && qty > 0 && pack && pack > 1) {
    if (price !== null && fits(price * qty * pack) && !fits(price * qty)) return 'cartons';
    if (cartonPrice !== null && fits(cartonPrice * qty) && !(price !== null && fits(price * qty))) return 'cartons';
  }
  // A carton price with no piece price and a usable pack size is a carton line.
  if (cartonPrice !== null && price === null && pack && pack > 1) return 'cartons';
  return 'pieces';
}

/**
 * Normalize one raw line against the catalog.
 * `fallbackPack` is the product's `piecesPerCarton` once matched.
 */
export function normalizeLine(
  line: RawLine,
  index: number,
  catalog: Catalog,
  fallbackPack: number | null = null,
): CandidateLine {
  const description = cleanText(line.description, 300) || '';
  const barcode = normalizeBarcode(line.barcode);
  const match = matchProduct({ description, barcode }, catalog.products);

  const matchedProduct = match.id ? catalog.products.find(product => product.id === match.id) ?? null : null;
  const packFromDocument = parseQuantity(line.piecesPerCarton);

  /**
   * Pack size, strongest evidence first:
   *   1. a pack printed on the document,
   *   2. the matched product's pack,
   *   3. the pack the products in question AGREE on. This matters when the line
   *      is ambiguous between two identically named items: they usually differ
   *      by barcode or price but share the pack, and the printed line total often
   *      only reconciles with the carton reading. Using the shared pack keeps the
   *      quantity interpretable while the product choice stays blocked.
   */
  const agreeingPack = (): number | null => {
    const candidates = match.alternatives.length
      ? match.alternatives.map(alt => catalog.products.find(product => product.id === alt.id)).filter(Boolean)
      : [];
    const packs = new Set(
      (candidates as CatalogProduct[])
        .map(product => product.piecesPerCarton)
        .filter((value): value is number => typeof value === 'number' && value > 0),
    );
    return packs.size === 1 ? [...packs][0] : null;
  };

  const pack =
    packFromDocument.value !== null && packFromDocument.value > 0
      ? packFromDocument.value
      : matchedProduct && matchedProduct.piecesPerCarton && matchedProduct.piecesPerCarton > 0
        ? matchedProduct.piecesPerCarton
        : agreeingPack() ?? fallbackPack;

  const mode = inferQuantityMode(line, pack ?? null);
  const quantity = parseQuantity(line.quantity);

  let cartons: number | null = null;
  let quantityPieces: number | null = null;
  if (quantity.value !== null) {
    if (mode === 'cartons') {
      cartons = quantity.value;
      quantityPieces = pack && pack > 0 ? quantity.value * pack : null;
    } else {
      cartons = 0;
      quantityPieces = quantity.value;
    }
  }

  const piecePrice = parseAmountCents(line.unitPrice);
  const cartonPrice = parseAmountCents(line.cartonPrice);
  const lineTotal = parseAmountCents(line.lineTotal);

  /**
   * Discount: a money amount OR a percentage, never silently converted.
   *
   * `line.discount` arrives as «10%» or «10.00». A rate is stored as a rate — turning
   * it into an amount here would put a number on the record that the paper never
   * printed, and the reviewer would have no way to tell.
   */
  const discountPercentMatch = typeof line.discount === 'string' ? /([%٪])\s*$/.test(line.discount.trim()) : false;
  const discountAmount = discountPercentMatch ? { cents: null } : parseAmountCents(line.discount);
  const discountRateRaw = discountPercentMatch
    ? parseAmountCents(String(line.discount).replace(/[%٪]/g, '').trim()).cents
    : null;
  const discountRatePercent = discountRateRaw === null ? null : discountRateRaw / 100;

  // VAT arrives already classified by the reader: `taxRatePercent` and `taxCents` are
  // mutually exclusive, and both being null means the cell could not be read as either.
  const taxRatePercent = normaliseRate(line.taxRatePercent);
  const taxCents = typeof line.taxCents === 'number' && Number.isFinite(line.taxCents) ? Math.round(line.taxCents) : null;

  const expectedLineTotal = parseAmountCents(line.expectedLineTotal);

  return {
    index,
    description,
    barcode,
    quantityMode: mode,
    cartons,
    piecesPerCarton: pack ?? null,
    quantityPieces,
    unitPriceCents: piecePrice.cents,
    cartonPriceCents: cartonPrice.cents,
    printedLineTotalCents: lineTotal.cents,
    discountCents: discountAmount.cents,
    discountRatePercent,
    taxText: line.taxText ?? null,
    taxRatePercent,
    taxCents,
    totalBasis: line.totalBasis ?? null,
    expectedLineTotalCents: expectedLineTotal.cents,
    expiryDate: parseDocumentDate(line.expiryDate),
    unit: cleanText(line.unit, 20),
    productId: match.id,
    productName: matchedProduct ? matchedProduct.name : null,
    match,
    sourcePage: typeof line.page === 'number' && Number.isFinite(line.page) ? line.page : null,
    rawText: cleanText(
      [line.description, line.quantity, line.unitPrice, line.cartonPrice, line.lineTotal]
        .filter(value => value !== null && value !== undefined && String(value).trim() !== '')
        .join(' | '),
      500,
    ) || description,
  };
}

/**
 * Build the candidate from an extraction.
 *
 * `asOf` is injected (never `new Date()`), so the same extraction always yields
 * the same candidate — including the date fallback.
 */
export function buildCandidate(
  extraction: ExtractionResult,
  catalog: Catalog,
  options: { asOf: string; pages?: ExtractedPage[] },
): Candidate {
  let supplierName = cleanText(extraction.fields.supplierName, 200);
  let supplierMatch = matchSupplier(supplierName, catalog.suppliers);

  // A letterhead is only a guess. Adopt it when, and only when, it resolves to a
  // registered supplier — otherwise leave the supplier missing (a blocker the
  // reviewer must fix) rather than inventing one.
  if (!supplierName) {
    const letterhead = cleanText(extraction.fields.letterhead, 200);
    if (letterhead) {
      const guess = matchSupplier(letterhead, catalog.suppliers);
      if (guess.id) {
        supplierName = letterhead;
        supplierMatch = guess;
      }
    }
  }
  const invoiceNumber = cleanText(extraction.fields.invoiceNumber, 60);
  const date = parseDocumentDate(extraction.fields.date) ?? null;

  const rawLines = Array.isArray(extraction.lines) ? extraction.lines.slice(0, MAX_LINES) : [];
  const lines = rawLines.map((line, i) => normalizeLine(line, i + 1, catalog));

  const totals: CandidateTotals = {
    subtotalCents: printedCents(extraction.fields.subtotal),
    discountCents: printedCents(extraction.fields.discountTotal),
    taxCents: printedCents(extraction.fields.taxTotal),
    netTotalCents: printedCents(extraction.fields.netTotal),
    totalPieces: parseQuantity(extraction.fields.totalPieces).value,
  };

  const unreadable = !supplierName && !invoiceNumber && lines.length === 0 && !date;

  return {
    supplierName,
    supplierId: supplierMatch.id,
    supplierMatch,
    invoiceNumber,
    date,
    currency: cleanText(extraction.fields.currency, 10),
    lines,
    printed: totals,
    provider: extraction.provider,
    confidence: typeof extraction.confidence === 'number' && Number.isFinite(extraction.confidence)
      ? Math.max(0, Math.min(1, extraction.confidence))
      : null,
    status: unreadable ? 'unreadable' : 'extracted',
    notes: cleanText(extraction.fields.notes, 1000),
  };
}

/** Comparison key for the duplicate business-document guard. */
export function documentKey(supplierName: string | null, invoiceNumber: string | null): string {
  return `${(supplierName || '').trim().toUpperCase()}#${invoiceNumberKey(invoiceNumber)}`;
}
