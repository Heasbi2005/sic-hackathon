/**
 * src/intake/provenance.ts — where every number on the review screen came from.
 *
 * The spec's non-negotiable is that every value has provenance: file, page, box,
 * method, confidence. Phase 1 and 2 built the pieces — engines return geometry,
 * `layout.ts` keeps boxes, `fields.ts` keeps row indices — but nothing recorded WHICH
 * engine and WHICH image produced the reading that was kept.
 *
 * This module is that record, and it is pure data: the pipeline builds it, the server
 * stores it, the reviewer reads it. Nothing here re-derives a value.
 *
 * ## What it is for
 *
 *  - **Review**: "this total was read from the enhanced copy by tesseract at 71%"
 *    is a different claim from "this total was typed by you".
 *  - **Ops**: when a supplier complains a figure is wrong, the trace says which
 *    variant and which engine produced it, without re-running anything.
 *  - **Honesty**: a value whose engine reported no confidence says `null`, not 100.
 */

import type { OcrLine } from './ocr/types';

/** How a value reached the screen. Ordered by trust, strongest first. */
export type ProvenanceMethod =
  /** Typed or corrected by a person in the review screen. */
  | 'user'
  /** Matched label + value in the reconstructed table. */
  | 'layout'
  /** Derived from other printed numbers (e.g. unit price from total ÷ qty). */
  | 'derived'
  /** Taken from a single OCR line because no layout rule applied. */
  | 'text_line'
  /** Not read at all. */
  | 'absent';

export interface ProvenanceSource {
  /** Engine that produced the winning read, when OCR was involved. */
  engine: string | null;
  /** Which image variant it read: `original`, `enhanced`, `binarized`, or null for the vision provider. */
  variant: string | null;
  /** Provider name for a model read (`gemini`, `rules`, ...). */
  provider: string | null;
}

export interface FieldProvenance {
  field: string;
  method: ProvenanceMethod;
  /** 1-based page number, when known. */
  page: number | null;
  /** Normalised 0..1 box of the source line, when the engine measured one. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  /** The engine's own confidence for that line, 0..100, or null if it reported none. */
  confidence: number | null;
  /** The line's text, so the reviewer can check the reading without the image. */
  text: string | null;
  source: ProvenanceSource;
}

export interface LineProvenance extends FieldProvenance {
  /** 1-based printed line number, matching `CandidateLine.index`. */
  line: number;
}

export interface ProvenanceRecord {
  /** What produced the extraction overall. */
  source: ProvenanceSource;
  fields: FieldProvenance[];
  lines: LineProvenance[];
  /** Every engine attempt, in order, so a failure can be read off the record. */
  attempts: Array<{ engine: string; variant: string; ok: boolean; code: string; chars: number; durationMs: number }>;
  /**
   * True when a human has since changed at least one value. A corrected figure is no
   * longer the engine's claim, and the record must say so.
   */
  userCorrected: boolean;
}

/**
 * Find the OCR line that best supports a value.
 *
 * Exact (after normalisation) first, then containment: a header value like `1024` is
 * often one cell of a longer line («فاتورة رقم 1024»). A loose fuzzy match would
 * attach a value to a line that merely looks similar, which is worse than recording
 * no box at all — so anything below a contained substring match returns null.
 */
export function locateLine(lines: OcrLine[], value: string | null | undefined): OcrLine | null {
  const needle = normaliseForMatch(value);
  if (!needle) return null;
  let contained: OcrLine | null = null;
  for (const line of lines ?? []) {
    const haystack = normaliseForMatch(line.text);
    if (!haystack) continue;
    if (haystack === needle) return line;
    if (!contained && haystack.includes(needle)) contained = line;
  }
  return contained;
}

/** Digits and letters only, Arabic-Indic mapped to Latin: matching, not display. */
function normaliseForMatch(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0660-\u0669]/g, char => String(char.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, char => String(char.charCodeAt(0) - 0x06F0))
    .replace(/[^\p{L}\p{N}.]/gu, '')
    .toLowerCase()
    .trim();
}

export interface BuildProvenanceInput {
  source: ProvenanceSource;
  attempts?: Array<{ engine: string; variant: string; ok: boolean; code: string; chars: number; durationMs: number }>;
  /** Fields as extracted, keyed by the same names the review screen uses. */
  fields: Record<string, string | number | null | undefined>;
  /** Per-page OCR lines, keyed by 1-based page number. */
  linesByPage?: Record<number, OcrLine[]>;
  /** Line readings with their row index, for the item table. */
  lineReadings?: Array<{ index: number; description: string; text?: string | null; rowIndex?: number }>;
  /** Fields the reviewer corrected, so the record stops claiming they are the engine's. */
  correctedFields?: string[];
}

const FIELD_ORDER = [
  'supplierName',
  'invoiceNumber',
  'date',
  'subtotal',
  'discountTotal',
  'taxTotal',
  'netTotal',
  'totalPieces',
  'currency',
  'letterhead',
];

export function buildProvenance(input: BuildProvenanceInput): ProvenanceRecord {
  const pages = Object.keys(input.linesByPage ?? {}).map(Number).sort((a, b) => a - b);
  const corrected = new Set(input.correctedFields ?? []);
  const fields: FieldProvenance[] = [];

  for (const field of FIELD_ORDER) {
    const raw = input.fields[field];
    if (raw === null || raw === undefined || String(raw).trim() === '') continue;
    const value = String(raw);

    // A corrected field is the reviewer's claim, not the engine's. It keeps the page
    // it was read from (useful context) but must not present the engine's confidence
    // as if it still applied to the new value.
    if (corrected.has(field)) {
      fields.push({
        field,
        method: 'user',
        page: null,
        box: null,
        confidence: null,
        text: value,
        source: { engine: null, variant: null, provider: 'user' },
      });
      continue;
    }

    let found: { page: number; line: OcrLine } | null = null;
    for (const page of pages) {
      const line = locateLine(input.linesByPage![page], value);
      if (line) {
        found = { page, line };
        break;
      }
    }

    fields.push({
      field,
      method: found ? 'layout' : 'absent',
      page: found ? found.page : null,
      box: found?.line.box ?? null,
      confidence: found?.line.confidence ?? null,
      text: found?.line.text ?? value,
      source: found ? input.source : { engine: null, variant: null, provider: input.source.provider },
    });
  }

  const lines: LineProvenance[] = (input.lineReadings ?? []).map(reading => {
    const page = pages.length ? pages[0] : null;
    const candidate = page !== null ? locateLine(input.linesByPage![page], reading.text ?? reading.description) : null;
    return {
      field: 'line',
      line: reading.index,
      method: reading.text ? 'layout' : 'derived',
      page,
      box: candidate?.box ?? null,
      confidence: candidate?.confidence ?? null,
      text: candidate?.text ?? reading.text ?? reading.description,
      source: candidate ? input.source : { engine: null, variant: null, provider: input.source.provider },
    };
  });

  return {
    source: input.source,
    fields,
    lines,
    attempts: input.attempts ?? [],
    userCorrected: corrected.size > 0,
  };
}

/** One line of Arabic explaining a reading's origin, for the review screen. */
export function describeProvenanceAr(record: FieldProvenance | LineProvenance): string {
  if (record.method === 'user') return 'قيمة أدخلتها أنت أو صحّحتها.';
  if (record.method === 'derived') return 'قيمة محسوبة من أرقام مطبوعة أخرى — مش مطبوعة بنفسها.';
  if (record.method === 'absent') return 'مفيش سطر في الصورة يطابق القيمة دي.';

  const source = record.source;
  const where = record.page !== null ? `صفحة ${record.page}` : 'الصفحة';
  const who = source.engine ?? source.provider ?? 'المحرك';
  const which =
    source.variant === 'original'
      ? 'النسخة الأصلية من الصورة'
      : source.variant === 'enhanced'
        ? 'النسخة المعدّلة (مستقيمة/متساوية الإضاءة)'
        : source.variant === 'binarized'
          ? 'النسخة عالية التباين'
          : 'الصورة';
  const confidence = record.confidence !== null ? `، بثقة ${Math.round(record.confidence)}٪` : '، من غير نسبة ثقة من المحرك';
  return `مقروءة من ${which} (${where}) بمحرك ${who}${confidence}.`;
}
