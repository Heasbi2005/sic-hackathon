/**
 * src/intelligence/bulkFix.ts — fixing many blocked products without lying.
 *
 * ## The problem
 *
 * Six products with no purchase cost is six dialogs, each asking for one number.
 * That is the kind of chore that never gets done, and the plan stays blocked.
 *
 * ## The trap in "fix them all at once"
 *
 * The obvious bulk UI — one box for price, one for cost, apply to all — is wrong
 * here, and dangerously so:
 *
 *  - Products need DIFFERENT fields. Product A has no price, product B has no
 *    cost. Offering one box and writing it to both fields corrupts the field the
 *    product already had right.
 *  - Prices are per-product facts. One price applied to six products is a pricing
 *    error that silently changes what the shop charges.
 *
 * So this module only ever asks for what is genuinely missing, per product, and
 * keeps a per-row value that starts empty. Nothing is pre-filled from another
 * product. Where a row cannot be filled in bulk (it needs a value we don't have),
 * the row says so and the user is sent to the single-product dialog instead.
 *
 * The one thing that IS safe to share is a *cost* across products that share a
 * supplier — but the app does not know that reliably, so it is offered as an
 * explicit "copy into the empty rows" action the user takes deliberately, never
 * as a default.
 *
 * Pure: no I/O, no React, no clock.
 */

import { parseMoneyInputToCents, type FixableField } from './warningFix';

export interface BulkRow {
  productId: string;
  productName: string;
  /** Fields this product is missing, in display order. */
  fields: FixableField[];
  /** Codes that produced this row, for the "why" line. */
  codes: string[];
}

export interface BulkFixState {
  rows: BulkRow[];
  /** `${productId}:${field}` → what the user typed. Never pre-filled. */
  values: Record<string, string>;
}

export interface BulkRowResult {
  productId: string;
  /** Payload in the repository's contract: EGP decimals. */
  payload: Record<string, number>;
  /** True when this row has every requirement met and may be saved. */
  ready: boolean;
  /** Per-field errors, keyed by field. */
  errors: Partial<Record<FixableField, string>>;
}

export interface BulkFixValidation {
  rows: BulkRowResult[];
  readyCount: number;
  /** Rows the user has not filled yet — not an error, just not ready. */
  emptyCount: number;
  /** Rows with a typed value that is wrong. These block the save. */
  invalidCount: number;
  /** Products that can be saved right now, for the "save N" button label. */
  saveable: BulkRowResult[];
  /** True only when every row is valid and at least one has a value. */
  canSave: boolean;
}

export const bulkKey = (productId: string, field: FixableField): string => `${productId}:${field}`;

/**
 * Build the rows from the fix groups the plan already computed.
 * Order is preserved (the caller supplies them already ordered by severity).
 */
export function buildBulkRows(
  groups: ReadonlyArray<{ productId: string; productName: string; codes: string[]; fields: Array<{ field: FixableField }> }>,
): BulkRow[] {
  const seen = new Set<string>();
  const rows: BulkRow[] = [];
  for (const group of groups) {
    if (seen.has(group.productId)) continue;
    if (group.fields.length === 0) continue;
    seen.add(group.productId);
    rows.push({
      productId: group.productId,
      productName: group.productName,
      fields: group.fields.map(field => field.field),
      codes: group.codes,
    });
  }
  return rows;
}

/**
 * Validate every row.
 *
 * A row with no value typed is "empty" — the user may be working through them in
 * any order, so empty rows do not block saving the ones that are ready. A row
 * with a WRONG value does block, because the user typed it and expects it to save.
 */
export function validateBulkFix(rows: ReadonlyArray<BulkRow>, values: Readonly<Record<string, string>>): BulkFixValidation {
  const results: BulkRowResult[] = [];
  let readyCount = 0;
  let emptyCount = 0;
  let invalidCount = 0;
  const saveable: BulkRowResult[] = [];

  for (const row of rows) {
    const payload: Record<string, number> = {};
    const errors: Partial<Record<FixableField, string>> = {};
    let filled = 0;

    for (const field of row.fields) {
      const raw = (values[bulkKey(row.productId, field)] ?? '').trim();
      if (raw === '') continue;
      const parsed = parseMoneyInputToCents(raw);
      if ('error' in parsed) {
        errors[field] = parsed.error;
        continue;
      }
      filled += 1;
      // EGP decimals — the repository contract, matching the single dialog.
      payload[field === 'priceCents' ? 'salePrice' : 'costPrice'] = Number((parsed.cents / 100).toFixed(2));
    }

    const hasErrors = Object.keys(errors).length > 0;
    const ready = filled > 0 && !hasErrors;

    if (hasErrors) invalidCount += 1;
    else if (filled === 0) emptyCount += 1;
    else readyCount += 1;

    const result: BulkRowResult = { productId: row.productId, payload, ready, errors };
    results.push(result);
    if (ready) saveable.push(result);
  }

  return {
    rows: results,
    readyCount,
    emptyCount,
    invalidCount,
    saveable,
    canSave: saveable.length > 0 && invalidCount === 0,
  };
}

/**
 * Copy one typed value into every EMPTY row that needs the same field.
 *
 * Deliberately never overwrites a value the user typed for a specific product —
 * that would silently discard a deliberate per-product price. Only truly empty
 * cells are filled, and only for rows that actually need that field.
 */
export function copyValueToEmptyRows(
  rows: ReadonlyArray<BulkRow>,
  values: Readonly<Record<string, string>>,
  field: FixableField,
  sourceProductId: string,
): Record<string, string> {
  const source = values[bulkKey(sourceProductId, field)] ?? '';
  if (source.trim() === '') return { ...values };

  const next = { ...values };
  for (const row of rows) {
    if (row.productId === sourceProductId) continue;
    if (!row.fields.includes(field)) continue;
    const key = bulkKey(row.productId, field);
    if ((next[key] ?? '').trim() !== '') continue;
    next[key] = source;
  }
  return next;
}

/** How many rows still need a value, for a progress line like "3 من 6". */
export function bulkProgress(validation: BulkFixValidation): { done: number; total: number } {
  return { done: validation.readyCount, total: validation.rows.length };
}
