/**
 * src/intake/layout.ts — turning word geometry into invoice rows.
 *
 * ## Why rules and not a table model
 *
 * The input class that actually fails in the field is a narrow thermal receipt:
 * columns drift, there is no ruling, a product name wraps onto the next line, and
 * the quantity/price/total sit at three different x positions from row to row.
 * A grid-detection model sees no table at all there.
 *
 * What *is* stable on these documents is arithmetic and proximity: a row's pieces
 * share a baseline, the numbers in a row are separated by whitespace, and the last
 * number on a row is usually a money amount while an earlier one is a count. So
 * the row builder here is geometric (baseline clustering) and the interpreter that
 * assigns meaning to the cells lives in `fields.ts`, where it can defer to the
 * printed totals when it is unsure.
 *
 * Input is `OcrLine[]` from the OCR contract; output is rows of raw cell strings
 * with their boxes preserved so every later value can point back at evidence.
 *
 * Pure: no I/O, no clock, no provider types.
 */

import type { Box, OcrLine } from './ocr/types';

export interface LayoutWord {
  text: string;
  box: Box;
  /** Engine confidence 0..100, or null when the engine reported none. */
  confidence: number | null;
  /**
   * True when the box was derived from a line box rather than measured, i.e. the
   * geometry is approximate. Provenance matters: a row built from synthetic boxes
   * must never be reported as if an engine had measured its columns.
   */
  synthetic?: boolean;
}

export interface LayoutRow {
  /** 0-based position in reading order. */
  index: number;
  /** Row text, words joined with single spaces, in printed order. */
  text: string;
  box: Box;
  words: LayoutWord[];
  /** Mean word confidence, or null when the engine reported none. */
  confidence: number | null;
}

/**
 * Two words belong to the same row when their vertical centres are within this
 * fraction of the mean word height. Generous on purpose: a receipt printed on
 * wrinkled paper is not horizontally level, and splitting one row into two is
 * worse than merging two short rows — the parser can recover from a merge but
 * never sees a row that was destroyed by a split.
 */
export const ROW_OVERLAP_RATIO = 0.62;

/**
 * A cell break needs a gap that is genuinely a column gap, not the space between
 * two words of a product name.
 *
 * A fixed fraction of the page width cannot do this: on a narrow receipt the word
 * gaps are a couple of percent of the width and the column gaps are five or more,
 * while on a wide page both scale down. So the threshold is derived from the ROW:
 * a break must be at least 2.2× the row's median word gap, and never below a small
 * absolute floor. A row of evenly spaced words therefore stays one cell.
 */
export const COLUMN_GAP_MULTIPLIER = 2.2;
export const COLUMN_GAP_FLOOR_RATIO = 0.012;

const centre = (box: Box) => (box.y0 + box.y1) / 2;
const height = (box: Box) => Math.max(1e-6, box.y1 - box.y0);

export function boxWidth(box: Box): number {
  return Math.max(0, box.x1 - box.x0);
}

export function unionBox(boxes: Box[]): Box {
  if (!boxes.length) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  return boxes.reduce(
    (acc, box) => ({
      x0: Math.min(acc.x0, box.x0),
      y0: Math.min(acc.y0, box.y0),
      x1: Math.max(acc.x1, box.x1),
      y1: Math.max(acc.y1, box.y1),
    }),
    { ...boxes[0] },
  );
}

/**
 * Words, from lines, with a box for each.
 *
 * Two degraded inputs must still work, because most OCR engines produce one of
 * them and the receipt parser is the reason they were called at all:
 *
 *  - a line with no per-word boxes → split it on whitespace and give each word a
 *    SYNTHETIC box laid out left-to-right across the line's box. Without this a
 *    whole row becomes a single word and `qty × price = total` can never be seen;
 *  - a line with no box at all → one word per line, the honest minimum.
 *
 * Synthetic boxes are marked `synthetic: true`, so a caller that needs to know
 * whether geometry was measured (provenance!) can tell. Nothing here invents
 * text: it only distributes widths proportionally to character count.
 */
export function wordsFromLines(lines: OcrLine[]): LayoutWord[] {
  const words: LayoutWord[] = [];
  // A caller that hands us a page with no `lines` array (an engine that only
  // returned flat text) must yield no words, not throw. Geometry is optional in
  // this pipeline; a crash on its absence would turn a readable page into a
  // failed document.
  if (!Array.isArray(lines)) return words;
  for (const line of lines) {
    if (line.words && line.words.length) {
      for (const word of line.words) {
        const text = String(word.text ?? '').trim();
        if (!text) continue;
        // A word with no box cannot be placed; fall back to its line's box so the
        // text is not lost, and keep the confidence so it still ranks low.
        words.push({ text, box: word.box ?? line.box ?? zeroBox(), confidence: word.confidence ?? line.confidence ?? null });
      }
    } else {
      const text = String(line.text ?? '').trim();
      if (!text) continue;
      const tokens = text.split(/[ \t]+/).filter(Boolean);
      const box = line.box ?? zeroBox();
      const measurable = tokens.length > 1 && box.x1 > box.x0;
      if (!measurable) {
        words.push({ text, box, confidence: line.confidence ?? null });
        continue;
      }
      // Distribute the line's width by character count. Approximate, but it keeps
      // the COLUMN ORDER of the row, which is what the cell splitter needs.
      const totalChars = tokens.reduce((sum, token) => sum + token.length, 0) || 1;
      const width = box.x1 - box.x0;
      let cursor = box.x0;
      for (const token of tokens) {
        const share = (token.length / totalChars) * width;
        words.push({
          text: token,
          box: { x0: cursor, y0: box.y0, x1: cursor + share, y1: box.y1 },
          confidence: line.confidence ?? null,
          synthetic: true,
        });
        cursor += share;
      }
    }
  }
  return words;
}

function zeroBox(): Box {
  return { x0: 0, y0: 0, x1: 0, y1: 0 };
}

/**
 * Group words into rows by baseline proximity.
 *
 * Sorted top-to-bottom, then each word joins the row whose running centre is
 * closest and within `ROW_OVERLAP_RATIO` of the mean height. Rows are re-sorted
 * left-to-right (by box start) afterwards, because OCR engines return words in
 * their own order and an RTL row comes back reversed often enough to matter:
 * we sort by geometry, so a reversed engine does not reverse the row.
 */
export function groupIntoRows(words: LayoutWord[]): LayoutRow[] {
  /**
   * A word with no measured box at all belongs to its OWN row: an engine that
   * returned only flat text gives every line the same zero box, and clustering
   * those by centre would fuse the whole page into one unreadable row. Grouping
   * them separately is not a guess — it is exactly the information we have.
   */
  const flat = words.filter(word => !(word.box.x1 > word.box.x0 || word.box.y1 > word.box.y0));
  if (flat.length) {
    const grouped = flat.map((word, index) => ({
      index,
      text: word.text,
      box: word.box,
      words: [word],
      confidence: word.confidence,
    }));
    const measured = words.filter(word => !flat.includes(word));
    return measured.length
      ? [...grouped, ...groupIntoRows(measured)].map((row, index) => ({ ...row, index }))
      : grouped;
  }
  const placed = words.filter(word => word.box.x1 > word.box.x0 || word.box.y1 > word.box.y0);
  const usable = placed.length ? placed : words;
  const sorted = [...usable].sort((a, b) => centre(a.box) - centre(b.box) || a.box.x0 - b.box.x0);

  const groups: LayoutWord[][] = [];
  const heights = usable.map(word => height(word.box)).sort((a, b) => a - b);
  const medianHeight = heights.length ? heights[Math.floor(heights.length / 2)] : 0.02;
  const tolerance = Math.max(1e-4, medianHeight * ROW_OVERLAP_RATIO);

  for (const word of sorted) {
    let target: LayoutWord[] | null = null;
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      const group = groups[i];
      const groupCentre = group.reduce((sum, w) => sum + centre(w.box), 0) / group.length;
      if (Math.abs(centre(word.box) - groupCentre) <= tolerance) {
        target = group;
        break;
      }
      // Groups are ordered, so once we are clearly past, stop looking back.
      if (groupCentre < centre(word.box) - tolerance * 4) break;
    }
    if (target) target.push(word);
    else groups.push([word]);
  }

  const rows = groups.map(group => {
    const ordered = [...group].sort((a, b) => a.box.x0 - b.box.x0);
    const confident = ordered.filter(word => typeof word.confidence === 'number');
    return {
      text: ordered.map(word => word.text).join(' ').replace(/\s+/g, ' ').trim(),
      box: unionBox(ordered.map(word => word.box)),
      words: ordered,
      confidence: confident.length
        ? confident.reduce((sum, word) => sum + (word.confidence as number), 0) / confident.length
        : null,
    };
  });

  return rows
    .sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
    .map((row, index) => ({ index, ...row }));
}

/**
 * Split a row's words into cells wherever the horizontal gap is wider than a
 * column gap. On a receipt this is what separates "شيبسي 12 9.50 114.00" into
 * cells; on a wrapped product name it correctly yields ONE cell, so the caller can
 * tell the two apart by cell count rather than by a fragile layout heuristic.
 */
export function splitRowIntoCells(row: LayoutRow): LayoutWord[][] {
  if (row.words.length <= 1) return row.words.length ? [[row.words[0]]] : [];
  const totalWidth = boxWidth(row.box) || 1;

  // Gaps between consecutive words, ignoring overlap (negative) which OCR emits on
  // touching glyphs.
  const gaps: number[] = [];
  for (let i = 1; i < row.words.length; i += 1) {
    gaps.push(Math.max(0, row.words[i].box.x0 - row.words[i - 1].box.x1));
  }
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  // The NARROWEST gap on the row is the word-space baseline: on a receipt row the
  // two words of a product name always touch closer than the columns do. A median
  // is not usable because a five-word row has only a handful of gaps, half of which
  // ARE the column gaps — the median lands between the two classes and nothing ever
  // splits.
  const wordGap = sortedGaps[0] ?? 0;
  const floor = totalWidth * COLUMN_GAP_FLOOR_RATIO;
  const gapLimit = Math.max(floor, wordGap * COLUMN_GAP_MULTIPLIER);

  const cells: LayoutWord[][] = [[row.words[0]]];
  for (let i = 1; i < row.words.length; i += 1) {
    const gap = Math.max(0, row.words[i].box.x0 - row.words[i - 1].box.x1);
    if (gap > gapLimit) cells.push([row.words[i]]);
    else cells[cells.length - 1].push(row.words[i]);
  }
  return cells;
}

export interface ReconstructedTable {
  rows: LayoutRow[];
  /** Per row, the cells it split into. Index-aligned with `rows`. */
  cells: LayoutWord[][][];
  /** Rows with one cell are candidate continuations of the row above. */
  continuationRows: number[];
}

/**
 * Build the table, then flag rows that look like a wrapped continuation of the
 * previous one (single cell, directly below, no numbers of its own).
 */
export function reconstructTable(lines: OcrLine[]): ReconstructedTable {
  const rows = groupIntoRows(wordsFromLines(lines));
  const cells = rows.map(splitRowIntoCells);
  const continuationRows = rows
    .filter((row, i) => i > 0 && cells[i].length === 1 && !/\d/.test(row.text))
    .map(row => row.index);
  return { rows, cells, continuationRows };
}
