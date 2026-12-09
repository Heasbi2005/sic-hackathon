/**
 * Provenance: where a number came from, stated no more confidently than it is known.
 *
 * The failure this prevents is subtle but serious: a screen that shows "43.00" with a
 * green tick, when the engine reported no confidence and the value came from a
 * corrected copy of a blurred photo. The reviewer then trusts it for the wrong reason.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildProvenance, describeProvenanceAr, locateLine } from '../../src/intake/provenance';
import type { OcrLine } from '../../src/intake/ocr/types';

function line(text: string, confidence: number | null, box: OcrLine['box'] = null): OcrLine {
  return { text, confidence, box, words: [] };
}

const page1: OcrLine[] = [
  line('سوبر ماركت النور', 92, { x0: 0.1, y0: 0.02, x1: 0.6, y1: 0.05 }),
  line('فاتورة رقم 1024', 88, { x0: 0.1, y0: 0.08, x1: 0.5, y1: 0.11 }),
  line('التاريخ ٢٠٢٦-١٢-٠٧', 71, { x0: 0.1, y0: 0.14, x1: 0.6, y1: 0.17 }),
  line('الإجمالي 43.00', null, { x0: 0.1, y0: 0.9, x1: 0.5, y1: 0.93 }),
];

describe('locating the line behind a value', () => {
  test('an exact normalised match wins', () => {
    assert.equal(locateLine(page1, '1024')?.text, 'فاتورة رقم 1024');
  });

  test('Arabic-Indic digits match Latin ones, because they are the same number', () => {
    assert.equal(locateLine(page1, '2026-12-07')?.text, 'التاريخ ٢٠٢٦-١٢-٠٧');
  });

  test('nothing similar means no line, rather than the closest one', () => {
    assert.equal(locateLine(page1, 'منتجات أخرى'), null);
    assert.equal(locateLine(page1, null), null);
  });
});

describe('the record', () => {
  const record = buildProvenance({
    source: { engine: 'tesseract', variant: 'enhanced', provider: 'rules' },
    fields: { supplierName: 'سوبر ماركت النور', invoiceNumber: '1024', date: '2026-12-07', netTotal: '43.00' },
    linesByPage: { 1: page1 },
    attempts: [{ engine: 'tesseract', variant: 'enhanced', ok: true, code: 'OK', chars: 140, durationMs: 410 }],
  });

  test('every field carries page, box and confidence', () => {
    const total = record.fields.find(field => field.field === 'netTotal')!;
    assert.equal(total.page, 1);
    assert.deepEqual(total.box, { x0: 0.1, y0: 0.9, x1: 0.5, y1: 0.93 });
    assert.equal(total.source.engine, 'tesseract');
    assert.equal(total.source.variant, 'enhanced');
  });

  test('a field the engine gave no confidence for says null, never a default', () => {
    const total = record.fields.find(field => field.field === 'netTotal')!;
    assert.equal(total.confidence, null);
    assert.match(describeProvenanceAr(total), /من غير نسبة ثقة/);
  });

  test('a field with no supporting line is marked absent instead of borrowing one', () => {
    const record2 = buildProvenance({
      source: { engine: 'tesseract', variant: 'original', provider: 'rules' },
      fields: { netTotal: '999.00' },
      linesByPage: { 1: page1 },
    });
    const total = record2.fields.find(field => field.field === 'netTotal')!;
    assert.equal(total.method, 'absent');
    assert.equal(total.page, null);
    assert.match(describeProvenanceAr(total), /مفيش سطر/);
  });

  test('a corrected field stops being the engine claim', () => {
    const corrected = buildProvenance({
      source: { engine: 'tesseract', variant: 'original', provider: 'rules' },
      fields: { netTotal: '43.50' },
      linesByPage: { 1: page1 },
      correctedFields: ['netTotal'],
    });
    const total = corrected.fields.find(field => field.field === 'netTotal')!;
    assert.equal(total.method, 'user');
    assert.equal(total.confidence, null);
    assert.equal(corrected.userCorrected, true);
    assert.match(describeProvenanceAr(total), /صحّحتها|أدخلتها/);
  });

  test('the attempts are kept, so a failure reads off the record without re-running', () => {
    assert.equal(record.attempts.length, 1);
    assert.equal(record.attempts[0].variant, 'enhanced');
  });

  test('the Arabic explanation names the variant, the engine and the confidence', () => {
    const invoice = record.fields.find(field => field.field === 'invoiceNumber')!;
    const text = describeProvenanceAr(invoice);
    assert.match(text, /النسخة المعدّلة/);
    assert.match(text, /tesseract/);
    assert.match(text, /88٪/);
    // No raw provider codes in user-facing copy.
    assert.doesNotMatch(text, /[A-Z_]{4,}/);
  });
});

describe('nothing to report', () => {
  test('an empty extraction yields an empty record, not an error', () => {
    const record = buildProvenance({ source: { engine: null, variant: null, provider: 'none' }, fields: {} });
    assert.deepEqual(record.fields, []);
    assert.deepEqual(record.lines, []);
    assert.equal(record.userCorrected, false);
  });

  test('a null field is omitted rather than recorded as an empty value', () => {
    const record = buildProvenance({
      source: { engine: null, variant: null, provider: 'none' },
      fields: { supplierName: null, invoiceNumber: '  ', netTotal: '43.00' },
    });
    assert.deepEqual(record.fields.map(field => field.field), ['netTotal']);
  });
});
