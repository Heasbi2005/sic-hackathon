/**
 * Candidate → issues → canonical draft.
 *
 * Three separate jobs, in this order, because they have different trust levels:
 *
 *   1. `validateCandidate`   — what is wrong with this document? (pure, coded)
 *   2. `buildDraft`          — recompute the invoice from integer cents using the
 *                              SAME helpers the domain engine re-checks
 *                              (`calculateLineItem` / `calculateInvoiceTotals`),
 *   3. `compareDraft`        — keep the printed totals for display and report the
 *                              difference. The printed total NEVER becomes the
 *                              draft total. OCR is not financial truth.
 */

import { calculateInvoiceTotals, calculateLineItem, round2 } from '../utils/invoice';
import { issueOf } from './messages';
import { documentKey } from './candidate';
import { invoiceNumberKey, nameKey, parseDocumentDate } from './normalize';
import type {
  Candidate,
  CanonicalDraft,
  Catalog,
  DraftComparison,
  DraftItem,
  DraftTotals,
  ValidationContext,
  ValidationIssue,
  ValidationResult,
} from './types';

const CENT_TOLERANCE = 1; // one cent — rounding noise only

function lineHasNumber(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Deterministic validation. Every issue is machine-readable; the Arabic text is
 * resolved from `messages.ts` so it can never drift from the code.
 */
export function validateCandidate(
  candidate: Candidate,
  context: ValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const catalog: Catalog = context.catalog;

  // ---- document level -----------------------------------------------------
  if (candidate.status === 'unreadable') {
    issues.push(issueOf('SOURCE_UNREADABLE'));
  }
  if (!candidate.lines.length) {
    issues.push(issueOf('NO_LINES', { field: 'lines' }));
  }

  if (!candidate.supplierName) {
    issues.push(issueOf('MISSING_SUPPLIER', { field: 'supplierName' }));
  } else if (candidate.supplierId) {
    // matched
  } else if (candidate.supplierMatch.alternatives.length > 1) {
    issues.push(issueOf('SUPPLIER_AMBIGUOUS', {
      field: 'supplierName',
      details: { candidates: candidate.supplierMatch.alternatives },
    }));
  } else {
    const registered = catalog.suppliers.some(
      supplier => nameKey(supplier.name) === nameKey(candidate.supplierName || ''),
    );
    if (!registered) {
      issues.push(issueOf('SUPPLIER_UNKNOWN', {
        field: 'supplierName',
        details: { nearest: candidate.supplierMatch.alternatives },
      }));
    }
  }

  if (!candidate.invoiceNumber) {
    issues.push(issueOf('MISSING_INVOICE_NUMBER', { field: 'invoiceNumber' }));
  }
  if (!candidate.date) {
    issues.push(issueOf('MISSING_DATE', { field: 'date' }));
  }

  // ---- duplicate source file (same bytes in this tenant) ------------------
  if (context.sourceHash && (context.knownSourceHashes || []).includes(context.sourceHash)) {
    issues.push(issueOf('DUPLICATE_DOCUMENT', {
      field: 'source',
      details: { sourceHash: context.sourceHash },
    }));
  }

  // ---- duplicate business document ---------------------------------------
  const candidateKey = documentKey(candidate.supplierName, candidate.invoiceNumber);
  if (candidate.invoiceNumber) {
    const numberKey = invoiceNumberKey(candidate.invoiceNumber);
    const supplierKey = nameKey(candidate.supplierName || '');
    const existing = (context.existingInvoices || []).find(invoice => {
      if (invoiceNumberKey(invoice.invoiceNumber) !== numberKey) return false;
      if (supplierKey && nameKey(invoice.supplierName) === supplierKey) return true;
      return !!candidate.supplierId && invoice.supplierId === candidate.supplierId;
    });
    if (existing) {
      issues.push(issueOf('DUPLICATE_INVOICE_NUMBER', {
        field: 'invoiceNumber',
        details: { existingInvoiceId: existing.id, existingInvoiceNumber: existing.invoiceNumber, date: existing.date },
      }));
    }
    const otherDoc = (context.otherDocuments || []).find(doc =>
      doc.status !== 'rejected' &&
      doc.status !== 'failed' &&
      candidateKey === documentKey(doc.supplierName ?? null, doc.invoiceNumber ?? null) &&
      doc.invoiceNumber,
    );
    if (otherDoc) {
      issues.push(issueOf('DUPLICATE_INVOICE_NUMBER', {
        field: 'invoiceNumber',
        details: { existingDocumentId: otherDoc.id, source: 'intake' },
      }));
    }
  }

  // ---- lines --------------------------------------------------------------
  let computedLineSum = 0;
  let computedAllPieces = 0;
  let anyLineTotalPrinted = false;

  for (const line of candidate.lines) {
    const at = (field: string) => ({ field: `lines[${line.index}].${field}`, lineIndex: line.index });

    if (!line.description && !line.barcode) {
      issues.push(issueOf('MISSING_LINE_DESCRIPTION', at('description')));
    }

    if (line.quantityPieces === null) {
      issues.push(issueOf('MISSING_LINE_QUANTITY', {
        ...at('quantity'),
        details: { quantityMode: line.quantityMode, piecesPerCarton: line.piecesPerCarton },
      }));
    } else if (line.quantityMode === 'cartons' && line.piecesPerCarton === null) {
      // Cartons with no pack size can never become pieces.
      issues.push(issueOf('QUANTITY_NOT_INTEGRAL', {
        ...at('piecesPerCarton'),
        details: { reason: 'missing_pack_size' },
      }));
    }

    if (!lineHasNumber(line.unitPriceCents) && !lineHasNumber(line.cartonPriceCents)) {
      issues.push(issueOf('MISSING_LINE_PRICE', at('unitPrice')));
    }

    if (line.quantityPieces !== null && line.quantityPieces < 0) {
      issues.push(issueOf('NEGATIVE_AMOUNT', at('quantity')));
    }
    if (lineHasNumber(line.unitPriceCents) && line.unitPriceCents < 0) {
      issues.push(issueOf('NEGATIVE_AMOUNT', at('unitPrice')));
    }
    if (lineHasNumber(line.cartonPriceCents) && line.cartonPriceCents < 0) {
      issues.push(issueOf('NEGATIVE_AMOUNT', at('cartonPrice')));
    }

    // ---- product match ---------------------------------------------------
    if (!line.match.id) {
      if (line.match.alternatives.length > 1) {
        issues.push(issueOf('LINE_PRODUCT_AMBIGUOUS', {
          ...at('productId'),
          details: { candidates: line.match.alternatives },
        }));
      } else {
        issues.push(issueOf('LINE_PRODUCT_UNMATCHED', {
          ...at('productId'),
          details: { description: line.description, barcode: line.barcode, nearest: line.match.alternatives },
        }));
      }
    }

    // ---- printed line total vs computed ---------------------------------
    /**
     * Two ways a printed line total can be legitimate:
     *
     *  - it equals `quantity × unit price` (minus any discount), or
     *  - the reader STATED the basis it was built on — «+ 14% VAT» — and the total
     *    equals that recomputation.
     *
     * The second case is not a relaxation of the check: `expectedLineTotalCents` is
     * only present when exactly one basis reproduced the printed number, and that
     * basis is recorded. What it replaces is a false alarm: without it, every
     * VAT-inclusive line on an A4 invoice was reported as a mismatch, because the
     * comparison ignored the VAT column entirely.
     *
     * When the basis is unknown the comparison stays strict, and the issue says so.
     */
    if (lineHasNumber(line.printedLineTotalCents) && line.quantityPieces !== null) {
      const unitCents = effectiveUnitPriceCents(line);
      if (unitCents !== null) {
        anyLineTotalPrinted = true;
        const computed = Math.round(unitCents * line.quantityPieces);
        const discountCents = lineHasNumber(line.discountCents) ? line.discountCents : 0;
        const discountRate = lineHasNumber(line.discountRatePercent) ? line.discountRatePercent : null;
        const discounted =
          discountRate !== null ? Math.round(computed * (1 - discountRate / 100)) : computed - discountCents;

        const taxRate = lineHasNumber(line.taxRatePercent) ? line.taxRatePercent : null;
        const taxCents = lineHasNumber(line.taxCents) ? line.taxCents : null;
        const withTax =
          taxRate !== null
            ? Math.round(discounted * (1 + taxRate / 100))
            : taxCents !== null
              ? discounted + taxCents
              : discounted;

        /**
         * The set of totals this line can legitimately print. A basis is only accepted
         * when the READER stated it (`totalBasis`), so an incidental match — a discount
         * rate that happens to land on the printed number — cannot excuse a bad total.
         */
        const stated = line.totalBasis;
        const printedCents = line.printedLineTotalCents;
        /**
         * The stated basis decides which recomputation must hold — not a list of
         * everything that could match. Adding the VAT figure to the acceptable set
         * "just in case" would let a genuinely wrong total pass whenever a VAT rate
         * happened to be present.
         */
        const expected =
          stated === 'plus_tax' || stated === 'less_discount_plus_tax'
            ? withTax
            : discounted;

        if (Math.abs(expected - printedCents) > CENT_TOLERANCE) {
          /**
           * ONE code for this finding, whatever the basis was. «Unstated basis» and
           * «wrong total» are the same fact to the reviewer — the printed total does
           * not match the arithmetic — and `details.statedBasis` says which flavour
           * without splitting the contract.
           */
          issues.push(issueOf('LINE_TOTAL_MISMATCH', {
            ...at('lineTotal'),
            details: {
              printedCents,
              computedCents: discounted,
              withTaxCents: withTax,
              taxRatePercent: taxRate,
              discountRatePercent: discountRate,
              statedBasis: stated,
              deltaCents: printedCents - expected,
            },
          }));
        }

        // A rate outside 0..100 never reaches the maths above (it is normalised to
        // null), so its presence is itself the finding.
        if (line.taxRatePercent === null && line.taxText && /[%٪]/.test(line.taxText)) {
          issues.push(issueOf('LINE_TAX_RATE_INVALID', {
            ...at('taxRatePercent'),
            details: { printed: line.taxText },
          }));
        }
      }
    }

    if (expiryBeforeInvoice(line.expiryDate, candidate.date)) {
      issues.push(issueOf('EXPIRY_BEFORE_INVOICE', {
        ...at('expiryDate'),
        details: { expiryDate: line.expiryDate, invoiceDate: candidate.date },
      }));
    }

    if (line.quantityPieces !== null && line.quantityPieces > 0) {
      computedAllPieces += line.quantityPieces;
      const unitCents = effectiveUnitPriceCents(line);
      if (unitCents !== null) {
        const gross = Math.round(unitCents * line.quantityPieces);
        const afterDiscount = lineHasNumber(line.discountRatePercent)
          ? Math.round(gross * (1 - line.discountRatePercent / 100))
          : gross - (lineHasNumber(line.discountCents) ? line.discountCents : 0);
        /**
         * The sum this feeds is compared to a printed SUBTOTAL, which is normally
         * pre-tax. A line whose stated basis INCLUDES tax is therefore added net of
         * that tax — but only when the rate is known. When it is not, the line is added
         * as-is and any resulting discrepancy is reported against the subtotal, which
         * is the honest outcome: we did not know the number, so we did not invent one.
         */
        const includesTax = line.totalBasis === 'plus_tax' || line.totalBasis === 'less_discount_plus_tax';
        const netOfTax =
          includesTax && lineHasNumber(line.taxRatePercent)
            ? Math.round(afterDiscount / (1 + line.taxRatePercent / 100))
            : afterDiscount;
        computedLineSum += netOfTax;
      }
    }
  }

  // ---- document totals vs printed ---------------------------------------
  const printedSubtotal = candidate.printed.subtotalCents;
  if (printedSubtotal !== null && anyLineTotalPrinted) {
    /**
     * Compare against the PRINTED line totals (not the computed ones) so that a single
     * mis-read line is reported once, on its own line.
     *
     * On a VAT invoice the printed subtotal is usually PRE-tax while the line totals
     * include it, so the printed line totals are not directly summable. When every
     * line's basis includes tax and states a rate, the lines are summed net of that
     * tax and the subtotal is compared to that. When any line is missing a rate the
     * comparison uses the printed totals unchanged — the discrepancy is then reported
     * rather than hidden behind a guess.
     */
    const linesAllIncludeTax = candidate.lines.every(
      line =>
        !lineHasNumber(line.printedLineTotalCents) ||
        ((line.totalBasis === 'plus_tax' || line.totalBasis === 'less_discount_plus_tax') &&
          lineHasNumber(line.taxRatePercent)),
    );
    const printedLinesSum = candidate.lines.reduce((sum, line) => {
      if (!lineHasNumber(line.printedLineTotalCents)) return sum;
      if (linesAllIncludeTax && lineHasNumber(line.taxRatePercent)) {
        return sum + Math.round(line.printedLineTotalCents / (1 + line.taxRatePercent / 100));
      }
      return sum + line.printedLineTotalCents;
    }, 0);
    const subtotalDelta = printedSubtotal - printedLinesSum;
    if (Math.abs(subtotalDelta) > CENT_TOLERANCE) {
      issues.push(issueOf('SUBTOTAL_MISMATCH', {
        field: 'subtotal',
        details: {
          printedCents: printedSubtotal,
          linesSumCents: printedLinesSum,
          deltaCents: subtotalDelta,
          linesNetOfTax: linesAllIncludeTax,
        },
      }));
    }
  }

  const printedNet = candidate.printed.netTotalCents;
  const printedDiscount = candidate.printed.discountCents;

  /**
   * Document-level VAT: when the invoice prints a subtotal AND a VAT figure, the net
   * total must be their sum.
   *
   * Checked separately from the discount-bearing `TOTAL_MISMATCH` because the two tell
   * the reviewer different things: «the discount is wrong» vs «the VAT line does not
   * add up». `printed.taxCents` is a CANDIDATE field only — it is never written to a
   * draft, and the draft's own totals are still recomputed by `buildDraft`.
   */
  const printedTax = candidate.printed.taxCents;
  if (printedSubtotal !== null && candidate.printed.netTotalCents !== null && printedTax !== null) {
    const expectedNet = printedSubtotal + printedTax - (printedDiscount ?? 0);
    if (Math.abs(expectedNet - candidate.printed.netTotalCents) > CENT_TOLERANCE) {
      issues.push(issueOf('TOTAL_MISMATCH', {
        field: 'taxTotal',
        details: {
          printedNetCents: candidate.printed.netTotalCents,
          printedSubtotalCents: printedSubtotal,
          printedDiscountCents: printedDiscount,
          printedTaxCents: printedTax,
          expectedNetCents: expectedNet,
          reason: 'subtotal_plus_tax',
        },
      }));
    }
  }

  if (printedNet !== null && printedSubtotal !== null) {
    /**
     * The net total must be reachable from the subtotal, and on a VAT invoice that
     * includes the VAT line. Both routes are computed and the check passes when the
     * printed figure equals either one — but WHICH route matched is recorded, so the
     * reviewer can see whether VAT was part of the total.
     *
     * Before this, a correct 864.50 + 121.03 = 985.53 invoice was reported as
     * `TOTAL_MISMATCH` purely because the validator only knew how to subtract a
     * discount.
     */
    const afterDiscount = printedSubtotal - (printedDiscount ?? 0);
    const candidates: Array<{ reason: string; cents: number }> = [{ reason: 'subtotal_minus_discount', cents: afterDiscount }];
    if (printedTax !== null) {
      candidates.push({ reason: 'subtotal_plus_tax', cents: afterDiscount + printedTax });
    }
    const matched = candidates.find(candidate => Math.abs(candidate.cents - printedNet) <= CENT_TOLERANCE);
    if (!matched) {
      issues.push(issueOf('TOTAL_MISMATCH', {
        field: 'netTotal',
        details: {
          printedNetCents: printedNet,
          printedSubtotalCents: printedSubtotal,
          printedDiscountCents: printedDiscount,
          printedTaxCents: printedTax,
          expectedNetCents: afterDiscount,
          deltaCents: printedNet - afterDiscount,
        },
      }));
    }
  }

  if (candidate.printed.totalPieces !== null && computedAllPieces > 0 && candidate.printed.totalPieces !== computedAllPieces) {
    issues.push(issueOf('TOTAL_MISMATCH', {
      field: 'totalPieces',
      details: { printedPieces: candidate.printed.totalPieces, computedPieces: computedAllPieces },
    }));
  }

  return dedupe(issues);
}

/** Unit price in cents per PIECE, from whichever price the document printed. */
function effectiveUnitPriceCents(line: Candidate['lines'][number]): number | null {
  if (lineHasNumber(line.unitPriceCents)) return line.unitPriceCents;
  if (lineHasNumber(line.cartonPriceCents) && line.piecesPerCarton && line.piecesPerCarton > 0) {
    return Math.round(line.cartonPriceCents / line.piecesPerCarton);
  }
  return null;
}

function dedupe(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  const out: ValidationIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.field || ''}|${issue.lineIndex ?? ''}|${JSON.stringify(issue.details ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  return out;
}

/** Convenience: the two slices a UI/app needs. */
export function splitIssues(issues: ValidationIssue[]) {
  return {
    blockers: issues.filter(issue => issue.severity === 'blocker'),
    warnings: issues.filter(issue => issue.severity === 'warning'),
  };
}

/**
 * Build the canonical draft — the ONLY input `POST .../receipt` accepts.
 *
 * Returns `{ draft: null, issues }` when any blocker remains, so the caller can
 * never hand a half-read document to the ledger.
 */
export function buildDraft(
  candidate: Candidate,
  context: ValidationContext,
  options: { asOf: string; issues?: ValidationIssue[] },
): { draft: CanonicalDraft | null; issues: ValidationIssue[]; totalPieces: number } {
  const issues = options.issues ?? validateCandidate(candidate, context);
  const blockers = issues.filter(issue => issue.severity === 'blocker');
  if (blockers.length) return { draft: null, issues, totalPieces: 0 };
  if (!candidate.lines.length) {
    return { draft: null, issues: [...issues, issueOf('NO_LINES')], totalPieces: 0 };
  }

  const items: DraftItem[] = [];
  let totalPieces = 0;

  for (const line of candidate.lines) {
    const product = context.catalog.products.find(entry => entry.id === line.productId);
    if (!product || line.quantityPieces === null) {
      return {
        draft: null,
        issues: [...issues, issueOf('DRAFT_INCOMPLETE', { lineIndex: line.index })],
        totalPieces: 0,
      };
    }
    const pack = line.piecesPerCarton && line.piecesPerCarton > 0 ? line.piecesPerCarton : 1;
    const unitCents = effectiveUnitPriceCents(line);
    if (unitCents === null || unitCents < 0) {
      return {
        draft: null,
        issues: [...issues, issueOf('DRAFT_INCOMPLETE', { lineIndex: line.index })],
        totalPieces: 0,
      };
    }

    // The domain engine consumes money as a decimal number of the base currency
    // and re-checks integrality itself, so convert cents back with /100 here
    // (exact for <= 2 decimals) — never parse the OCR text again.
    const unitCost = unitCents / 100;
    const quantity = line.quantityPieces;
    const discountValue = lineHasNumber(line.discountCents) ? line.discountCents / 100 : 0;
    // Keep the printed carton price when there was one; otherwise derive it from
    // the per-piece price so a reviewer can switch the line to cartons without
    // re-reading the document.
    const cartonPrice = lineHasNumber(line.cartonPriceCents)
      ? line.cartonPriceCents / 100
      : Math.round(unitCents * pack) / 100;

    items.push({
      productId: product.id,
      productName: product.name,
      productCode: product.code || '',
      barcode: product.barcode || '',
      unit: product.unit || '\u0642\u0637\u0639\u0629',
      quantityMode: line.quantityMode,
      cartons: line.quantityMode === 'cartons' ? (line.cartons ?? 0) : 0,
      pieces: quantity,
      piecesPerCarton: pack,
      unitCost,
      originalUnitPrice: unitCost,
      cartonPrice,
      discountType: 'fixed' as const,
      discountValue,
      ...(line.expiryDate ? { expiryDate: line.expiryDate } : {}),
    });
    totalPieces += quantity;
  }

  // Totals through the SAME function the domain engine uses to re-check.
  const totalsInput = items.map((item, idx) => {
    const line = candidate.lines[idx];
    const lineCalc = calculateLineItem(item.pieces, item.originalUnitPrice, item.discountType, item.discountValue);
    return lineCalc;
  });
  const invoiceTotals = calculateInvoiceTotals(totalsInput, 'fixed', 0);

  const draftTotals: DraftTotals = {
    totalGross: invoiceTotals.totalGross,
    totalItemsDiscount: invoiceTotals.totalItemsDiscount,
    invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
    totalDiscounts: invoiceTotals.totalDiscounts,
    netTotal: invoiceTotals.netTotal,
    totalPieces,
  };

  const comparison = compareDraft(candidate, draftTotals);

  return {
    draft: {
      supplierName: String(candidate.supplierName),
      ...(candidate.supplierId ? { supplierId: candidate.supplierId } : {}),
      ...(candidate.invoiceNumber ? { invoiceNumber: candidate.invoiceNumber } : {}),
      date: candidate.date || options.asOf,
      currency: candidate.currency || 'EGP',
      items,
      invoiceDiscountType: 'fixed',
      invoiceDiscountValue: 0,
      totals: draftTotals,
      comparison,
    },
    issues,
    totalPieces,
  };
}

/** Printed totals vs computed totals — display and warning only. */
export function compareDraft(candidate: Candidate, totals: DraftTotals): DraftComparison {
  const computedSubtotalCents = Math.round(round2(totals.totalGross) * 100);
  const computedNetCents = Math.round(round2(totals.netTotal) * 100);
  return {
    printedSubtotalCents: candidate.printed.subtotalCents,
    printedDiscountCents: candidate.printed.discountCents,
    printedNetTotalCents: candidate.printed.netTotalCents,
    subtotalDeltaCents:
      candidate.printed.subtotalCents === null ? null : candidate.printed.subtotalCents - computedSubtotalCents,
    netTotalDeltaCents:
      candidate.printed.netTotalCents === null ? null : candidate.printed.netTotalCents - computedNetCents,
  };
}

/** One call for the server: validate, then try to draft. */
export function reviewCandidate(
  candidate: Candidate,
  context: ValidationContext,
  options: { asOf: string },
): ValidationResult {
  const issues = validateCandidate(candidate, context);
  const { blockers, warnings } = splitIssues(issues);
  let draft: CanonicalDraft | null = null;
  if (!blockers.length) {
    draft = buildDraft(candidate, context, { asOf: options.asOf, issues }).draft;
  }
  return { candidate, issues, blockers, warnings, draft };
}

/** Recompute the printed-date guard: an expiry before the invoice date. */
export function expiryBeforeInvoice(expiry: string | null, invoiceDate: string | null): boolean {
  if (!expiry || !invoiceDate) return false;
  const left = parseDocumentDate(expiry);
  const right = parseDocumentDate(invoiceDate);
  if (!left || !right) return false;
  return left < right;
}
