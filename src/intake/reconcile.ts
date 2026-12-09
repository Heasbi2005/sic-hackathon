/**
 * src/intake/reconcile.ts — one document, several readers, one reviewable answer.
 *
 * The pipeline can produce a reading from:
 *   - the rules engine over OCR geometry (`receipt.ts`), and
 *   - a vision model (`extract/visionProvider.ts`),
 * independently. Both feed the same validator, but they can disagree, and a
 * disagreement about a printed total is exactly the situation where a system must
 * not pick a winner quietly.
 *
 * This module merges them field by field:
 *
 *   - where they agree → the value, agreed;
 *   - where one is missing → the other, marked single-source;
 *   - where they disagree → `null` plus BOTH candidates and a review note. The
 *     numbers stay visible; the pipeline refuses to choose the one that makes the
 *     totals add up, because that is precisely how a misread digit becomes stock.
 *
 * Provenance is preserved for every value: which reader(s) produced it, on which
 * page, and at what confidence. Nothing here invents a value.
 *
 * Pure: no I/O, no clock.
 */

import type { ExtractionResult, RawLine } from './types';

export type ReaderName = 'rules' | 'vision' | 'text' | 'spreadsheet' | 'user';

export type FieldStatus = 'agreed' | 'single' | 'conflict' | 'missing';

export interface FieldEvidence {
  reader: ReaderName;
  value: string;
  /** 0..100 when the reader reports one. */
  confidence?: number | null;
  page?: number | null;
}

export interface ReconciledField<T> {
  value: T | null;
  status: FieldStatus;
  evidence: FieldEvidence[];
  /** Arabic explanation when the status is not clean, else null. */
  noteAr: string | null;
}

export interface ReconciledLine {
  /** 1-based printed position, best effort. */
  index: number;
  description: ReconciledField<string>;
  quantity: ReconciledField<string>;
  unitPrice: ReconciledField<string>;
  lineTotal: ReconciledField<string>;
  /** The line as each reader gave it, for the audit trail. */
  sources: Array<{ reader: ReaderName; line: RawLine; page: number | null }>;
  /** True when any field on the line does not have a single agreed value. */
  needsReview: boolean;
}

export interface ReconciledInvoice {
  supplierName: ReconciledField<string>;
  invoiceNumber: ReconciledField<string>;
  date: ReconciledField<string>;
  currency: ReconciledField<string>;
  subtotal: ReconciledField<string>;
  discountTotal: ReconciledField<string>;
  netTotal: ReconciledField<string>;
  lines: ReconciledLine[];
  /** Readers that contributed anything at all. */
  readers: ReaderName[];
  /** Everything that needs a human, in plain language. */
  reviewNotes: string[];
}

function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text || null;
}

/**
 * Comparison key for the same amount written two ways.
 *
 * Arabic-Indic digits → Latin, grouping separators dropped, decimal separator kept:
 * `١٬٢٥٠٫٥٠`, `1,250.50` and `1250.5` are one amount, while `1250` is not.
 */
function compareKey(value: string): string {
  const normalized = value
    .trim()
    .replace(/[\u0660-\u0669]/g, char => String(char.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, char => String(char.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',')
    .replace(/\s+/g, '')
    .replace(/,/g, '');
  // Trailing zeros are formatting, not value: 1250.5 and 1250.50 agree.
  return normalized.replace(/^([-+]?\d*\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/**
 * Reconcile one scalar field.
 *
 * `labelAr` is used to build the note, so the reviewer reads
 * «الإجمالي: قراءة القواعد 114.00 وقراءة النموذج 174.00» rather than a field path.
 */
export function reconcileScalar(
  labelAr: string,
  readings: FieldEvidence[],
): ReconciledField<string> {
  const usable = readings
    .map(reading => ({ ...reading, value: asText(reading.value) }))
    .filter((reading): reading is FieldEvidence => reading.value !== null);

  if (!usable.length) {
    return { value: null, status: 'missing', evidence: [], noteAr: null };
  }

  const groups = new Map<string, FieldEvidence[]>();
  for (const reading of usable) {
    const key = compareKey(reading.value);
    groups.set(key, [...(groups.get(key) ?? []), reading]);
  }

  if (groups.size === 1) {
    const only = [...groups.values()][0];
    const readers = new Set(only.map(reading => reading.reader));
    return {
      value: only[0].value,
      status: readers.size > 1 ? 'agreed' : 'single',
      evidence: only,
      noteAr: readers.size > 1 ? null : `${labelAr} مقروء من مصدر واحد فقط. راجعه.`,
    };
  }

  const printed = [...groups.values()].map(group => `«${group[0].value}»`).join(' / ');
  return {
    value: null,
    status: 'conflict',
    evidence: usable,
    noteAr: `${labelAr}: القراءات مختلفة (${printed}). لم نختر واحدة — أكّد القيمة الصحيحة.`,
  };
}

/**
 * Align the lines from each reader.
 *
 * Readers see different numbers of lines (a rules engine drops a row it could not
 * read where a model invents a plausible one), so alignment is by index within the
 * page, and a missing line is explicitly missing rather than silently shifted. We
 * do NOT do fuzzy sequence alignment here: a shifted-but-plausible alignment is
 * worse than an obvious gap, because it pairs the wrong price with the wrong item.
 */
export function reconcileLines(
  sources: Array<{ reader: ReaderName; lines: RawLine[] }>,
): { lines: ReconciledLine[]; notes: string[] } {
  const notes: string[] = [];
  const max = sources.reduce((count, source) => Math.max(count, source.lines.length), 0);
  const lines: ReconciledLine[] = [];

  for (let index = 0; index < max; index += 1) {
    const present = sources
      .map(source => ({ reader: source.reader, line: source.lines[index] }))
      .filter((entry): entry is { reader: ReaderName; line: RawLine } => Boolean(entry.line));

    if (!present.length) continue;

    const field = (pick: (line: RawLine) => unknown, labelAr: string) =>
      reconcileScalar(labelAr, present.map(entry => ({ reader: entry.reader, value: asText(pick(entry.line)) ?? '' })));

    const description = field(line => line.description, `وصف السطر ${index + 1}`);
    const quantity = field(line => line.quantity, `كمية السطر ${index + 1}`);
    const unitPrice = field(line => line.unitPrice, `سعر السطر ${index + 1}`);
    const lineTotal = field(line => line.lineTotal, `إجمالي السطر ${index + 1}`);

    if (present.length > 1 && present.some(entry => asText(entry.line.description) === null)) {
      notes.push(`السطر ${index + 1}: أحد القراء لم يقرأ وصفاً، والآخر قرأ «${present[0].line.description ?? ''}».`);
    }

    lines.push({
      index: index + 1,
      description,
      quantity,
      unitPrice,
      lineTotal,
      sources: present.map(entry => ({ reader: entry.reader, line: entry.line, page: entry.line.page ?? null })),
      needsReview:
        description.status !== 'agreed' ||
        quantity.status !== 'agreed' ||
        unitPrice.status !== 'agreed' ||
        lineTotal.status === 'conflict',
    });
  }

  const counts = sources.map(source => `${source.reader}: ${source.lines.length}`);
  if (new Set(sources.map(source => source.lines.length)).size > 1) {
    notes.push(`عدد البنود المقروءة مختلف بين المصادر (${counts.join('، ')}). البنود الفارغة ظاهرة كمراجعة.`);
  }

  return { lines, notes };
}

/**
 * Merge the per-reader extractions into one reviewable document.
 *
 * The reconciled result is NOT a `Candidate`: it is the evidence the review screen
 * shows and the reviewer confirms. Turning it into a candidate happens only after
 * the human (or the confidence policy) settles the conflicts, so a conflict can
 * never reach the validator disguised as an agreed value.
 */
export function reconcileExtractions(
  sources: Array<{ reader: ReaderName; extraction: ExtractionResult }>,
): ReconciledInvoice {
  if (!sources.length) {
    return {
      supplierName: reconcileScalar('المورد', []),
      invoiceNumber: reconcileScalar('رقم الفاتورة', []),
      date: reconcileScalar('التاريخ', []),
      currency: reconcileScalar('العملة', []),
      subtotal: reconcileScalar('الإجمالي قبل الخصم', []),
      discountTotal: reconcileScalar('الخصم', []),
      netTotal: reconcileScalar('الإجمالي', []),
      lines: [],
      readers: [],
      reviewNotes: [],
    };
  }

  const field = (labelAr: string, pick: (extraction: ExtractionResult) => unknown) =>
    reconcileScalar(
      labelAr,
      sources.map(source => ({
        reader: source.reader,
        value: asText(pick(source.extraction)) ?? '',
        confidence: source.extraction.confidence,
      })),
    );

  const { lines, notes } = reconcileLines(
    sources.map(source => ({ reader: source.reader, lines: source.extraction.lines })),
  );

  const reviewNotes: string[] = [];
  const collect = (label: string, value: ReconciledField<string>) => {
    if (value.status === 'conflict') reviewNotes.push(value.noteAr ?? `${label}: قراءات متعارضة.`);
  };

  const supplierName = field('المورد', e => e.fields.supplierName);
  const invoiceNumber = field('رقم الفاتورة', e => e.fields.invoiceNumber);
  const date = field('التاريخ', e => e.fields.date);
  const currency = field('العملة', e => e.fields.currency);
  const subtotal = field('الإجمالي قبل الخصم', e => e.fields.subtotal);
  const discountTotal = field('الخصم', e => e.fields.discountTotal);
  const netTotal = field('الإجمالي', e => e.fields.netTotal);

  collect('المورد', supplierName);
  collect('رقم الفاتورة', invoiceNumber);
  collect('التاريخ', date);
  collect('الإجمالي قبل الخصم', subtotal);
  collect('الخصم', discountTotal);
  collect('الإجمالي', netTotal);

  const conflictingLines = lines.filter(line => line.needsReview);
  if (conflictingLines.length) {
    reviewNotes.push(
      `${conflictingLines.length} بند محتاج تأكيد منك (${conflictingLines.map(line => line.index).join('، ')}). الأرقام كما قرأها كل مصدر ظاهرة جنب بعضها.`,
    );
  }
  reviewNotes.push(...notes);

  return {
    supplierName,
    invoiceNumber,
    date,
    currency,
    subtotal,
    discountTotal,
    netTotal,
    lines,
    readers: sources.map(source => source.reader),
    reviewNotes,
  };
}
