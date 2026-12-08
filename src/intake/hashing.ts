/**
 * Hashing and identity for intake documents.
 *
 * Two distinct hashes, for the same reason the intelligence engine has two:
 *
 *  - `documentHash` — SHA-256 over the bytes. Used ONLY for "have I seen this
 *    exact file before in this tenant?" (duplicate-upload guard).
 *  - `draftHash` / `candidateHash` — SHA-256 over `canonicalJson` of the
 *    DECISION content. Timestamps, signed URLs, presentation labels and
 *    provider confidence are excluded, so re-opening a document, or receiving it
 *    an hour later, reproduces the same hash. That is what makes "was this
 *    posted from THIS draft?" answerable.
 *
 * Both use WebCrypto (`crypto.subtle`) via the shared helpers, so browser and
 * Node produce identical values.
 */

import { canonicalJson } from '../intelligence/decimal';
import { sha256Hex, stableHashStrong } from '../intelligence/hashing';
import type { Candidate, CanonicalDraft } from './types';

/** SHA-256 of raw bytes, hex. */
export async function hashBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  let out = '';
  for (const byte of new Uint8Array(digest)) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** The decision content of a draft — everything that changes the ledger. */
export function draftContent(draft: CanonicalDraft) {
  return {
    supplierName: draft.supplierName,
    supplierId: draft.supplierId ?? null,
    invoiceNumber: draft.invoiceNumber ?? null,
    date: draft.date,
    currency: draft.currency,
    invoiceDiscountType: draft.invoiceDiscountType,
    invoiceDiscountValue: draft.invoiceDiscountValue,
    items: draft.items.map(item => ({
      productId: item.productId,
      quantityMode: item.quantityMode,
      cartons: item.cartons,
      pieces: item.pieces,
      piecesPerCarton: item.piecesPerCarton,
      unitCost: item.unitCost,
      originalUnitPrice: item.originalUnitPrice,
      cartonPrice: item.cartonPrice ?? null,
      discountType: item.discountType,
      discountValue: item.discountValue,
      expiryDate: item.expiryDate ?? null,
    })),
    totals: draft.totals,
  };
}

export async function sealDraft(draft: CanonicalDraft): Promise<CanonicalDraft> {
  return { ...draft, draftHash: await stableHashStrong(draftContent(draft)) };
}

/** Decision content of a candidate: the fields a reviewer can correct. */
export function candidateContent(candidate: Candidate) {
  return {
    supplierName: candidate.supplierName,
    supplierId: candidate.supplierId,
    invoiceNumber: candidate.invoiceNumber,
    date: candidate.date,
    currency: candidate.currency,
    printed: candidate.printed,
    lines: candidate.lines.map(line => ({
      index: line.index,
      description: line.description,
      barcode: line.barcode,
      quantityMode: line.quantityMode,
      cartons: line.cartons,
      piecesPerCarton: line.piecesPerCarton,
      quantityPieces: line.quantityPieces,
      unitPriceCents: line.unitPriceCents,
      cartonPriceCents: line.cartonPriceCents,
      printedLineTotalCents: line.printedLineTotalCents,
      discountCents: line.discountCents,
      expiryDate: line.expiryDate,
      productId: line.productId,
    })),
  };
}

export async function sealCandidate(candidate: Candidate): Promise<string> {
  return stableHashStrong(candidateContent(candidate));
}

/** SHA-256 of a string, hex (re-exported so callers need one import). */
export async function sha256(value: string): Promise<string> {
  return sha256Hex(value);
}

/** Stable canonical JSON, for logging and fixtures. */
export function toCanonicalJson(value: unknown): string {
  return canonicalJson(value);
}
