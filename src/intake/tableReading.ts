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

import { cellOf, type ColumnRole, type TableRowReading } from './columns';
import { looksNumeric, numericValue, type ReceiptLineReading } from './fields';

/** Arithmetic agreement tolerance, in currency units. Same rule as the receipt path. */
const NEAR = 0.02;

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= NEAR;
}

export interface TableRowOptions {
  /** Text a wrapped description contributed from the rows above this one. */
  extraDescription?: string;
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
   * A percentage sign is part of the cell's meaning, not noise. «14%» is not a VAT
   * amount of 14 pounds, and «10%» is not a discount of 10 pounds — treating them as
   * money is how a 985.53 invoice reads as inconsistent on every line.
   */
  const quantity = numberOf(quantityCell);
  const unitPrice = numberOf(priceCell);
  const lineTotal = numberOf(totalCell);
  const discount = numberOf(discountCell);
  const tax = numberOf(taxCell);

  const base: ReceiptLineReading = {
    rowIndex: reading.rowIndex,
    description,
    numbers: reading.cells
      .filter(cell => cell.role !== 'description' && cell.role !== 'barcode' && cell.role !== 'expiry' && cell.role !== 'unit')
      .map(cell => cell.text),
    quantity: quantity !== null && quantity > 0 && Number.isInteger(quantity) ? quantity : null,
    unitPriceText: priceCell ? priceCell.text : null,
    lineTotalText: totalCell ? totalCell.text : null,
    assignment: 'unresolved',
    unitPriceDerived: false,
    noteAr: null,
  };

  /**
   * A quantity that is printed but not a whole positive number is not silently
   * rounded: 2.5 cartons is a real thing on a supplier invoice, and rounding it to 3
   * changes the goods received. It stays as printed and the line needs review.
   */
  if (quantity !== null && !(quantity > 0 && Number.isInteger(quantity))) {
    return {
      ...base,
      assignment: 'inconsistent',
      noteAr: `الكمية المطبوعة (${quantityCell!.text}) مش عدد صحيح — راجعها كما هي، ما اتعملهاش تقريب.`,
    };
  }

  // The decisive case: all three columns present. There is exactly one assignment to
  // check, and it either holds or it does not.
  if (quantity !== null && unitPrice !== null && lineTotal !== null) {
    const gross = quantity * unitPrice;
    /**
     * What the printed total can legitimately be, given the discount and tax columns:
     *
     *   preTaxMoney   gross − discount(money)
     *   preTaxPercent gross × (1 − discount%/100)
     *   withVat       preTax × (1 + tax%/100)
     *
     * A VAT column whose cell carries a `%` is a RATE, so it says how the total was
     * built, not what it should equal. A VAT column holding a money amount is treated
     * as informational only: the amount could be per line or for the whole invoice, and
     * deciding which would be inventing a business rule.
     */
    const taxRate = isPercent(taxCell) && tax !== null && tax > 0 && tax <= 100 ? tax : null;

    const candidates: Array<{ label: string; value: number }> = [];
    if (discount === null) {
      candidates.push({ label: 'الإجمالي كما هو', value: gross });
    } else if (isPercent(discountCell)) {
      // An explicit `%` settles it: this is a rate.
      candidates.push({ label: 'بعد خصم نسبة', value: gross * (1 - discount / 100) });
    } else {
      /**
       * A bare number could be money OR a percentage — the same printed «10» on a
       * 100.00 line gives 90.00 either way. Both readings are therefore counted, and
       * if both reconcile the line is `unresolved`. An earlier version asked only
       * "does it have a % sign" and picked money, which turned a genuine ambiguity
       * into a claim.
       */
      candidates.push({ label: 'بعد خصم مبلغ', value: gross - discount });
      if (discount > 0 && discount <= 100) {
        candidates.push({ label: 'بعد خصم نسبة', value: gross * (1 - discount / 100) });
      }
    }
    // The VAT-inclusive reading is only offered when the VAT column is a RATE. Adding
    // it unconditionally would let a document with an unexplained 14% column "fit"
    // whichever total it printed.
    const withTax = taxRate !== null
      ? candidates.map(candidate => ({ label: `${candidate.label} + ضريبة ${taxRate}٪`, value: candidate.value * (1 + taxRate / 100) }))
      : [];
    const all = [...candidates, ...withTax];

    const fitting = all.filter(candidate => near(candidate.value, lineTotal));
    if (fitting.length === 1) {
      return {
        ...base,
        assignment: 'consistent',
        noteAr:
          fitting[0].label === 'الإجمالي كما هو'
            ? null
            : `الإجمالي المطبوع ${totalCell!.text} متسق على أساس «${fitting[0].label}».`,
      };
    }
    if (fitting.length > 1) {
      // Two readings fit the same printed number: the column cannot be resolved, and
      // picking one would be a preference rather than a fact.
      return {
        ...base,
        assignment: 'unresolved',
        noteAr: `أرقام السطر تنفع بأكتر من تفسير (${fitting.map(candidate => candidate.label).join(' / ')}). ما اخترناش واحد؛ راجع نوع الخصم والضريبة.`,
      };
    }
    return {
      ...base,
      assignment: 'inconsistent',
      noteAr: `الكمية × سعر الوحدة مش مطابقة لإجمالي السطر المطبوع${taxRate !== null ? ' حتى بعد حساب الضريبة' : ''}. راجع الأرقام قبل الحفظ.`,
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
