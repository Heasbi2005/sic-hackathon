/**
 * Merging a rules reading with a model reading.
 *
 * The invariant: a disagreement about a printed number never becomes a value, and
 * neither reader is preferred for being more expensive.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileExtractions, reconcileLines, reconcileScalar } from '../../src/intake/reconcile';
import type { ExtractionResult } from '../../src/intake/types';

function extraction(overrides: Partial<ExtractionResult> = {}): ExtractionResult {
  return {
    provider: 'rules',
    confidence: 70,
    pages: [],
    fields: {},
    lines: [],
    warnings: [],
    ...overrides,
  };
}

describe('one scalar field', () => {
  test('two readers agreeing needs no note', () => {
    const field = reconcileScalar('الإجمالي', [
      { reader: 'rules', value: '43.00' },
      { reader: 'vision', value: '43.00' },
    ]);
    assert.equal(field.status, 'agreed');
    assert.equal(field.value, '43.00');
    assert.equal(field.noteAr, null);
  });

  test('a disagreement keeps both values as evidence and returns none as truth', () => {
    const field = reconcileScalar('الإجمالي', [
      { reader: 'rules', value: '43.00' },
      { reader: 'vision', value: '48.00' },
    ]);
    assert.equal(field.value, null);
    assert.equal(field.status, 'conflict');
    assert.deepEqual(field.evidence.map(e => e.value).sort(), ['43.00', '48.00']);
    assert.match(String(field.noteAr), /القراءات مختلفة/);
  });

  test('the cheaper reader is not overruled for the dearer one', () => {
    const field = reconcileScalar('الإجمالي', [
      { reader: 'rules', value: '43.00', confidence: 40 },
      { reader: 'vision', value: '48.00', confidence: 99 },
    ]);
    assert.equal(field.value, null, 'confidence must not be used to pick a printed number');
  });

  test('the same amount formatted differently is agreement, not conflict', () => {
    const field = reconcileScalar('الإجمالي', [
      { reader: 'rules', value: '1,250.50' },
      { reader: 'vision', value: '١٢٥٠.٥٠' },
    ]);
    assert.equal(field.status, 'agreed');
  });
});

describe('line alignment', () => {
  test('a line only one reader found is kept and marked single', () => {
    const { lines } = reconcileLines([
      { reader: 'rules', lines: [{ description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' }] },
      { reader: 'vision', lines: [] },
    ]);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].description.status, 'single');
    assert.equal(lines[0].needsReview, true);
  });

  test('a quantity conflict makes the line need review, and keeps both numbers', () => {
    const { lines } = reconcileLines([
      { reader: 'rules', lines: [{ description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' }] },
      { reader: 'vision', lines: [{ description: 'شيبسي', quantity: 7, unitPrice: '9.50', lineTotal: '19.00' }] },
    ]);
    assert.equal(lines[0].quantity.status, 'conflict');
    assert.equal(lines[0].quantity.value, null);
    assert.equal(lines[0].needsReview, true);
    assert.deepEqual(lines[0].quantity.evidence.map(e => e.value).sort(), ['2', '7']);
    assert.equal(lines[0].unitPrice.status, 'agreed');
  });

  test('a reader that found fewer lines is reported, not silently shifted', () => {
    const { notes } = reconcileLines([
      { reader: 'rules', lines: [
        { description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' },
        { description: 'عصير', quantity: 3, unitPrice: '4.00', lineTotal: '12.00' },
      ] },
      { reader: 'vision', lines: [{ description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' }] },
    ]);
    assert.ok(notes.some(note => /عدد البنود/ .test(note)));
  });
});

describe('the whole document', () => {
  const rules = extraction({
    fields: { supplierName: 'شركة النيل', invoiceNumber: '1024', netTotal: '43.00' },
    lines: [{ description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' }],
  });
  const vision = extraction({
    provider: 'gemini',
    fields: { supplierName: 'شركة النيل', invoiceNumber: '1024', netTotal: '48.00' },
    lines: [{ description: 'شيبسي', quantity: 2, unitPrice: '9.50', lineTotal: '19.00' }],
  });

  test('agreed fields survive, the disputed total is left for the human', () => {
    const result = reconcileExtractions([
      { reader: 'rules', extraction: rules },
      { reader: 'vision', extraction: vision },
    ]);
    assert.equal(result.supplierName.value, 'شركة النيل');
    assert.equal(result.invoiceNumber.value, '1024');
    assert.equal(result.netTotal.value, null);
    assert.ok(result.reviewNotes.some(note => /الإجمالي/.test(note)));
  });

  test('every reader that contributed is recorded', () => {
    const result = reconcileExtractions([
      { reader: 'rules', extraction: rules },
      { reader: 'vision', extraction: vision },
    ]);
    assert.deepEqual(result.readers, ['rules', 'vision']);
  });

  test('no readers yields an empty document rather than an exception', () => {
    const result = reconcileExtractions([]);
    assert.equal(result.lines.length, 0);
    assert.equal(result.netTotal.status, 'missing');
  });
});
