/**
 * src/intake/tableReading.ts — turning positional cells into line readings.
 *
 * `columns.ts` answers "which column is this word in". This file answers "what does
 * that make the row": a `ReceiptLineReading` that the existing `receipt.ts` and the
 * existing validator already understand. The point of the layering is that a table
 * read and a receipt read produce the SAME object, so nothing downstream branches on
 * how the document looked.
 *
 * ## The advantage, stated precisely
 *
 * On a receipt row the parser has to *search* for the quantity/price/total
 * assignment. Here the header already said which column is which, so `5 | 24.00 |
 * 120.00` is read, not inferred. That means:
 *
 *  - a `discount` or `tax` column can never be mistaken for a line total;
 *  - a row whose numbers do not multiply out is `inconsistent` immediately, without
 *    trying other assignments — because there is nothing to try;
 *  - a row missing a cell is reported as incomplete rather than "resolved" by
 *    guessing the missing column.
 *
 * ## What it still refuses to do
 *
 * It never derives a quantity, converts a percentage discount into money, or fills a
 * missing total from `qty × price` and calls it printed. Those are `derived` and are
 * flagged as such, exactly as the receipt path does.
 */

import { cellOf, matchText, type ColumnRole, type TableRowReading } from './columns';
import { NON_ITEM_WORDS } from './labels';
import { amountCentsOf, classifyCell, rateOf, readPercentOrAmount, resolveLineBasis, BASIS_LABELS_AR } from './tax';
import { looksNumeric, numericValue, type ReceiptLineReading } from './fields';

/** Arithmetic agreement tolerance, in currency units. Same rule as the receipt path. */
const NEAR = 0.02;

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= NEAR;
}

export interface TableRowOptions {
  /** Text a wrapped description contributed from the rows above this one. */
  extraDescription?: string;
  /**
   * Discount rows printed UNDER this item, as text («خصم خاص (3.00)»).
   *
   * On a supermarket receipt the discount is not a column, it is its own row beneath
   * the item. Parsing it here is what lets the line reconcile: without it the printed
   * total looks larger than `quantity × price` on every discounted line.
   */
  discountRows?: string[];
  /** 1-based page number, for provenance. */
  page?: number | null;
}

/**
 * Read one positioned row as an invoice line.
 *
 * Returns null when the row carries no usable value at all — a blank spacer row, or a
 * description with no numbers and no role (a note printed under the table).
 */
export function readTableLine(reading: TableRowReading, options: TableRowOptions = {}): ReceiptLineReading | null {
  /**
   * Item name first, then the wrapped tail. The tail is printed BELOW the name, so
   * «شيبسي» + «مقاس 90 جرام» reads in that order — putting the continuation first
   * produced «مقاس 90 جرام شيبسي», which is not how the invoice reads.
   */
  const description = [reading.description, options.extraDescription]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const quantityCell = cellOf(reading, 'quantity');
  const priceCell = cellOf(reading, 'unitPrice');
  const totalCell = cellOf(reading, 'lineTotal');
  const discountCell = cellOf(reading, 'discount');
  const taxCell = cellOf(reading, 'tax');
  const barcodeCell = cellOf(reading, 'barcode');
  const unitCell = cellOf(reading, 'unit');

  const isPercent = (cell: { text: string } | null): boolean => Boolean(cell && /%|٪/.test(cell.text));
  /**
   * A cell's number, with a percentage sign removed first.
   *
   * `looksNumeric('14%')` is false — deliberately, because «14%» is not an amount and
   * accepting it as one is how a VAT rate becomes 14 pounds. But the RATE still has to
   * be read, so the sign is stripped here and the money interpretation stays blocked
   * by `isPercent`.
   */
  const numberOf = (cell: { text: string } | null): number | null => {
    if (!cell) return null;
    const stripped = cell.text.replace(/[%٪]/g, '').trim();
    return looksNumeric(stripped) ? numericValue(stripped) : null;
  };


  // A barcode column holds digits, and digits are numbers: it must never be read as
  // a quantity. If the description is empty and the only text is a barcode, this is
  // not a line we can price.
  const hasAnyPrice = [quantityCell, priceCell, totalCell].some(cell => numberOf(cell) !== null);
  if (!hasAnyPrice) return null;
  if (!description && !barcodeCell) return null;

  /**
   * A totals or payment row is not an item.
   *
   * The receipt path has always rejected these; the table path did not, so on a real
   * receipt «نقدى مستحق 6.80» (change due) became a fifth line item — a product with a
   * total and no price, sitting above the real totals.
   *
   * The test is deliberately the same one `readLine` uses: EVERY word must be a known
   * non-item word, so a product that merely mentions «كاشير» or «فاتورة» survives.
   */
  if (description) {
    const words = description.split(/\s+/).filter(Boolean);
    const allNonItem =
      words.length > 0 &&
      words.every(word => NON_ITEM_WORDS.some(bad => matchText(bad) === matchText(word)));
    if (allNonItem) return null;
  }

  const quantity = numberOf(quantityCell);
  const unitPrice = numberOf(priceCell);
  const lineTotal = numberOf(totalCell);

  /**
   * A discount printed on its own row under the item.
   *
   * Only unambiguous cases are taken: exactly one amount, and it is negative (which is
   * how a parenthesised «(3.00)» parses). Anything else — two amounts, a positive one,
   * text without a number — stays in the description and the line is marked unresolved
   * rather than having a discount invented for it.
   */
  const rowDiscounts = (options.discountRows || [])
    .map(text => {
      const amounts = text.split(/\s+/).map(token => numericValue(token)).filter((value): value is number => value !== null);
      return amounts.length === 1 ? amounts[0] : null;
    })
    .filter((value): value is number => value !== null);
  const rowDiscountTotal = rowDiscounts.length ? rowDiscounts.reduce((sum, value) => sum + value, 0) : null;
  /**
   * A discount from a ROW BENEATH the item is informational, not a term in the total.
   *
   * On this receipt the printed line total is the GROSS (1 × 40.95 = 40.95) and the
   * discount «(3.00)» is printed on the next line as a separate memo — the net is only
   * computed at the bottom of the receipt. Feeding the discount into the basis resolver
   * made it expect 37.95 against a printed 40.95, so EVERY discounted line came back
   * inconsistent and the reviewer saw five false alarms on a receipt that is perfect.
   *
   * So: a discount from a COLUMN is a term in the total (the line prints the net);
   * a discount from a ROW is recorded and carried, but does not change what the line
   * total is expected to be.
   */
  const discountFromColumn = discountCell !== null && discountCell !== undefined;
  const effectiveDiscountCell = discountFromColumn
    ? discountCell
    : rowDiscountTotal !== null
      ? { text: rowDiscountTotal.toFixed(2) }
      : null;
  /**
   * Discount and VAT are read by `tax.ts`, which decides rate-vs-amount ONCE for the
   * whole pipeline and refuses to pick when the cell could be either.
   */
  const discountReading = readPercentOrAmount(effectiveDiscountCell);
  const basisDiscount = discountFromColumn ? discountReading : readPercentOrAmount(null);
  const taxReading = readPercentOrAmount(taxCell);

  const base: ReceiptLineReading = {
    rowIndex: reading.rowIndex,
    description,
    numbers: reading.cells
      .filter(cell => cell.role !== 'description' && cell.role !== 'barcode' && cell.role !== 'expiry' && cell.role !== 'unit')
      .map(cell => cell.text),
    quantity: quantity !== null && quantity > 0 ? quantity : null,
    unitPriceText: priceCell ? priceCell.text : null,
    lineTotalText: totalCell ? totalCell.text : null,
    assignment: 'unresolved',
    unitPriceDerived: false,
    discountText: effectiveDiscountCell ? effectiveDiscountCell.text : null,
    discountRatePercent: rateOf(discountReading),
    discountCents: amountCentsOf(discountReading),
    taxLineText: taxCell ? taxCell.text : null,
    taxRatePercent: rateOf(taxReading),
    taxCents: amountCentsOf(taxReading),
    unitText: unitCell ? unitCell.text : null,
    expiryText: cellOf(reading, 'expiry')?.text ?? null,
    barcodeText: barcodeCell ? barcodeCell.text : null,
    // Explicit nulls, not omissions: a line whose total could not be explained and a
    // line that was never checkable must still emit the same key set as any other.
    totalBasis: null,
    expectedLineTotalText: null,
    noteAr: null,
  };

  /**
   * A quantity that is printed but not a whole positive number is NOT rounded.
   *
   * 2.5 cartons is real on a supplier invoice, and a supermarket scale prints weighable
   * goods as «0.1800» of a kilo. The rule that matters is that we never round it — but
   * the number itself is a legitimate printed quantity and must be CARRIED so the line
   * can be checked and shown to the reviewer.
   *
   * An earlier version dropped it entirely (`quantity: null`) and marked the line
   * inconsistent, which lost the weight on every weighed item and made the line
   * unpriceable. The note now says what needs deciding rather than discarding the value:
   * a fraction that reconciles with the printed total is the scale being honest.
   */
  if (quantity !== null && !(quantity > 0)) {
    return {
      ...base,
      assignment: 'inconsistent',
      noteAr: `الكمية المطبوعة (${quantityCell!.text}) مش رقم موجب — راجعها كما هي، ما اتعملهاش تقريب.`,
    };
  }
  const fractional = quantity !== null && !Number.isInteger(quantity);

  // The decisive case: all three columns present.
  if (quantity !== null && unitPrice !== null && lineTotal !== null) {
    const gross = quantity * unitPrice;
    /**
     * Ask `tax.ts` which basis, if any, reproduces the printed total.
     *
     * It returns `stated` only when exactly one basis fits. When two fit — a bare
     * discount «10» on a 100.00 line reads as 10 pounds or 10 percent — the result is
     * `ambiguous` and no basis is recorded. Nothing here chooses the explanation that
     * happens to work.
     */
    const basis = resolveLineBasis({
      grossCents: Math.round(gross * 100),
      printedTotalCents: Math.round(lineTotal * 100),
      discount: basisDiscount,
      tax: taxReading,
    });

    if (basis.status === 'stated' && basis.basis) {
      return {
        ...base,
        assignment: 'consistent',
        totalBasis: basis.basis,
        expectedLineTotalText: (basis.expectedCents! / 100).toFixed(2),
        noteAr: fractional
          ? `الكمية المطبوعة (${quantityCell!.text}) كمية بالوزن، من غير تقريب، والإجمالي يطابقها.`
          : basis.basis === 'net'
            ? null
            : `الإجمالي المطبوع ${totalCell!.text} متسق على أساس «${BASIS_LABELS_AR[basis.basis]}».`,
      };
    }

    if (basis.status === 'ambiguous') {
      return {
        ...base,
        assignment: 'unresolved',
        noteAr: `أرقام السطر تنفع بأكتر من تفسير (${basis.matches
          .map(match => BASIS_LABELS_AR[match.basis])
          .join(' / ')}). ما اخترناش واحد؛ راجع نوع الخصم والضريبة.`,
      };
    }

    // A VAT cell that could be a rate OR an amount blocks the whole line: the same
    // printed total is reachable two ways and the paper does not say which.
    if (classifyCell(taxReading) === 'both') {
      return {
        ...base,
        assignment: 'unresolved',
        noteAr: `خانة الضريبة «${taxReading.text}» تنفع نسبة أو مبلغ، وما فيش حاجة في السطر تحدد أي واحد. راجعها قبل الحفظ.`,
      };
    }

    return {
      ...base,
      assignment: 'inconsistent',
      noteAr: `الكمية × سعر الوحدة مش مطابقة لإجمالي السطر المطبوع${
        rateOf(taxReading) !== null ? ' حتى بعد حساب الضريبة' : ''
      }. راجع الأرقام قبل الحفظ.`,
    };
  }

  /**
   * Two of the three columns. The missing one is NOT invented: `derived` says so and
   * the note explains which figure was calculated.
   */
  if (quantity !== null && unitPrice !== null && lineTotal === null) {
    const computed = quantity * unitPrice;
    return {
      ...base,
      lineTotalText: null,
      unitPriceDerived: false,
      assignment: 'unresolved',
      noteAr: `خانة الإجمالي فاضية في السطر. الحساب (${computed.toFixed(2)}) محسوب مش مطبوع — راجع الفاتورة الورقية.`,
    };
  }
  if (quantity !== null && lineTotal !== null && unitPrice === null) {
    if (quantity > 0 && lineTotal % quantity === 0) {
      const unit = lineTotal / quantity;
      return {
        ...base,
        unitPriceText: Number.isInteger(unit) ? String(unit) : unit.toFixed(2),
        unitPriceDerived: true,
        assignment: 'unresolved',
        noteAr: `سعر الوحدة (${Number.isInteger(unit) ? unit : unit.toFixed(2)}) محسوب من الإجمالي ${totalCell!.text} ÷ الكمية ${quantityCell!.text}، ومش مطبوع.`,
      };
    }
    return {
      ...base,
      assignment: 'unresolved',
      noteAr: 'سعر الوحدة مش مطبوع، والقسمة مش عدد صحيح — راجع السطر كما هو.',
    };
  }
  if (unitPrice !== null && lineTotal !== null && quantity === null) {
    return {
      ...base,
      assignment: 'unresolved',
      noteAr: 'خانة الكمية فاضية — ما استنتجناش كمية من السعر والإجمالي.',
    };
  }

  return {
    ...base,
    assignment: 'unresolved',
    noteAr: 'السطر فيه رقم واحد بس من غير عمود واضح يكفيه — راجعه كما هو.',
  };
}

/** Column roles that were found in the header but never once read, for the log. */
export function unusedColumns(rows: TableRowReading[], columns: Array<{ role: ColumnRole }>): ColumnRole[] {
  const used = new Set<ColumnRole>();
  for (const row of rows) for (const cell of row.cells) used.add(cell.role);
  return columns.map(column => column.role).filter(role => !used.has(role));
}
