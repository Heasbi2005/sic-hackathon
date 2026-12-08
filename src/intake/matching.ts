/**
 * Deterministic supplier and product matching.
 *
 * Design notes:
 *  - No fuzzy library, no locale collation, no randomness. All ordering uses
 *    explicit numeric scores and then `compareIds` (UTF-16 code units) so two
 *    runs on two machines produce the same answer.
 *  - A "match" is either confident (single candidate, clear margin) or
 *    explicitly ambiguous. We do NOT silently pick the first of two equally
 *    good candidates; ambiguity is a blocker the reviewer must resolve.
 *  - Barcode beats name. An exact SKU beats a name. Nothing beats an exact
 *    barcode match, including a differently-spelled name.
 */

import { compareIds } from '../intelligence/decimal';
import { nameKey, normalizeBarcode, normalizeWords } from './normalize';
import type { CatalogProduct, CatalogSupplier, MatchAlternative, MatchResult } from './types';

/** Minimum score to consider a product a candidate at all. */
export const PRODUCT_MATCH_THRESHOLD = 55;
/** Below this many points of margin over the runner-up, the match is ambiguous. */
export const MATCH_MARGIN = 12;

const none = (alternatives: MatchAlternative[] = []): MatchResult => ({
  id: null,
  method: 'none',
  score: 0,
  alternatives,
});

function byScoreThenId(a: MatchAlternative, b: MatchAlternative): number {
  if (b.score !== a.score) return b.score - a.score;
  return compareIds(a.id, b.id);
}

/** Token overlap score, 0..100. Deterministic and symmetric. */
export function tokenScore(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let shared = 0;
  for (const token of setA) if (setB.has(token)) shared += 1;
  if (!shared) return 0;
  const coverage = shared / Math.min(setA.size, setB.size);
  const precision = shared / setA.size;
  const recall = shared / setB.size;
  // F1-style, floored to an integer so comparisons never depend on float noise.
  const score = (2 * precision * recall) / (precision + recall);
  return Math.floor(coverage * 40 + score * 60);
}

function productAlternative(product: CatalogProduct, score: number): MatchAlternative {
  return { id: product.id, name: product.name, score };
}

/**
 * Match one document line to a catalog product.
 *
 * Order of evidence:
 *  1. exact barcode (including additionalBarcodes)         → 100
 *  2. exact SKU/code                                        → 98
 *  3. exact normalized name                                 → 92
 *  4. name starts with / is contained in the query           → 78 / 72
 *  5. token overlap                                          → 55..88
 *
 * `brand` is used only as a tie-breaker inside the token score.
 */
export function matchProduct(
  input: { description?: string | null; barcode?: string | null; code?: string | null },
  products: CatalogProduct[],
  options: { threshold?: number; margin?: number } = {},
): MatchResult {
  const threshold = options.threshold ?? PRODUCT_MATCH_THRESHOLD;
  const margin = options.margin ?? MATCH_MARGIN;
  const active = products.filter(product => !product.isArchived);

  const barcode = normalizeBarcode(input.barcode);
  if (barcode) {
    const exact = active.filter(product => {
      if (normalizeBarcode(product.barcode) === barcode) return true;
      return (product.additionalBarcodes || []).some(value => normalizeBarcode(value) === barcode);
    });
    if (exact.length === 1) {
      return { id: exact[0].id, method: 'barcode', score: 100, alternatives: [productAlternative(exact[0], 100)] };
    }
    if (exact.length > 1) {
      return none(exact.map(product => productAlternative(product, 100)).sort(byScoreThenId));
    }
  }

  const codeKey = (input.code || '').trim().toUpperCase().replace(/^0+/, '');
  if (codeKey) {
    const exact = active.filter(product => (product.code || '').trim().toUpperCase().replace(/^0+/, '') === codeKey);
    if (exact.length === 1) {
      return { id: exact[0].id, method: 'code', score: 98, alternatives: [productAlternative(exact[0], 98)] };
    }
    if (exact.length > 1) {
      return none(exact.map(product => productAlternative(product, 98)).sort(byScoreThenId));
    }
  }

  const queryWords = normalizeWords(input.description || '');
  const queryKey = queryWords.join(' ');
  if (!queryKey) return none();

  const scored: MatchAlternative[] = [];
  let method: 'name' | 'tokens' = 'tokens';

  for (const product of active) {
    const productWords = normalizeWords(product.name || '');
    const productKey = productWords.join(' ');
    if (!productKey) continue;

    let score = 0;
    let productMethod: 'name' | 'tokens' = 'tokens';

    if (productKey === queryKey) {
      score = 92;
      productMethod = 'name';
    } else if (productKey.length >= 6 && (queryKey.startsWith(productKey) || productKey.startsWith(queryKey))) {
      score = 78;
      productMethod = 'name';
    } else if (productKey.length >= 8 && (queryKey.includes(productKey) || productKey.includes(queryKey))) {
      score = 72;
      productMethod = 'name';
    } else {
      score = tokenScore(queryWords, productWords);
      // Brand agreement can only add a small, bounded amount.
      const brandWords = normalizeWords(product.brand || '');
      if (score > 0 && brandWords.length && brandWords.every(word => queryWords.includes(word))) score += 4;
      if (score > 88) score = 88;
    }

    if (score >= threshold) {
      scored.push(productAlternative(product, score));
      if (productMethod === 'name' && method === 'tokens') method = 'name';
    }
  }

  scored.sort(byScoreThenId);
  if (!scored.length) return none();

  const best = scored[0];
  const runnerUp = scored[1];
  if (runnerUp && best.score - runnerUp.score < margin) {
    return { id: null, method, score: best.score, alternatives: scored.slice(0, 5) };
  }
  return { id: best.id, method: best.score >= 92 ? 'name' : 'tokens', score: best.score, alternatives: scored.slice(0, 5) };
}

/** Match a printed supplier name to a registered supplier. */
export function matchSupplier(
  input: string | null | undefined,
  suppliers: CatalogSupplier[],
  options: { threshold?: number; margin?: number } = {},
): MatchResult {
  const threshold = options.threshold ?? 60;
  const margin = options.margin ?? MATCH_MARGIN;
  const queryKey = nameKey(input || '');
  if (!queryKey) return none();
  const queryWords = queryKey.split(' ');

  const scored: MatchAlternative[] = [];
  let anyExact = false;

  for (const supplier of suppliers) {
    const supplierKey = nameKey(supplier.name);
    if (!supplierKey) continue;
    let score = 0;
    if (supplierKey === queryKey) {
      score = 100;
      anyExact = true;
    } else if (supplierKey.length >= 6 && (queryKey.startsWith(supplierKey) || supplierKey.startsWith(queryKey))) {
      score = 82;
    } else if (supplierKey.length >= 8 && (queryKey.includes(supplierKey) || supplierKey.includes(queryKey))) {
      score = 74;
    } else {
      score = tokenScore(queryWords, supplierKey.split(' '));
    }
    if (score >= threshold) scored.push({ id: supplier.id, name: supplier.name, score });
  }

  scored.sort(byScoreThenId);
  if (!scored.length) return none();

  const best = scored[0];
  const runnerUp = scored[1];
  if (anyExact && best.score === 100) {
    // Two suppliers with the same normalized name is a real (bad) data state.
    if (runnerUp && runnerUp.score === 100) {
      return { id: null, method: 'name', score: 100, alternatives: scored.slice(0, 5) };
    }
    return { id: best.id, method: 'name', score: 100, alternatives: scored.slice(0, 5) };
  }
  if (runnerUp && best.score - runnerUp.score < margin) {
    return { id: null, method: 'name', score: best.score, alternatives: scored.slice(0, 5) };
  }
  return { id: best.id, method: 'name', score: best.score, alternatives: scored.slice(0, 5) };
}
