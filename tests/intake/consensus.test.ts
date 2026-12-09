/**
 * Two readers, one number. The tests pin the refusal to average or pick.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileField, reconcileFields } from '../../src/intake/consensus';

const reading = (engine: string, value: string | null, source = engine) => ({ engine, source, value });

describe('a single reader', () => {
  test('one engine reading alone is single, not agreed', () => {
    const result = reconcileField([reading('gemini', '43.00')]);
    assert.equal(result.status, 'single');
    assert.equal(result.value, '43.00');
    assert.match(String(result.noteAr), /محرك واحد/);
  });

  test('the same engine on two variants is not independent agreement', () => {
    const result = reconcileField([
      { engine: 'tesseract', source: 'tesseract@orig', value: '43.00' },
      { engine: 'tesseract', source: 'tesseract@enhanced', value: '43.00' },
    ]);
    assert.equal(result.status, 'single');
  });
});

describe('two readers', () => {
  test('agreement between different engines is agreed, with nothing to review', () => {
    const result = reconcileField([reading('tesseract', '43.00'), reading('gemini', '43.00')]);
    assert.equal(result.status, 'agreed');
    assert.equal(result.value, '43.00');
    assert.equal(result.noteAr, null);
    assert.equal(result.engineCount, 2);
  });

  test('the same amount written differently is still agreement', () => {
    const result = reconcileField([
      { engine: 'tesseract', source: 'tesseract', value: '43.00' },
      { engine: 'tesseract', source: 'tesseract@enhanced', value: '43.00' },
    ]);
    // Same engine: one opinion, so not "agreed" — but the value is still usable and
    // the reviewer is told it came from one source.
    assert.equal(result.status, 'single');
    assert.equal(result.value, '43.00');
    assert.equal(
      reconcileField([reading('tesseract', '1,250.50'), reading('gemini', '1250.50')]).status,
      'agreed',
    );
  });

  test('a disagreement returns NO value, keeps both candidates, and says so', () => {
    const result = reconcileField([reading('tesseract', '43.00'), reading('gemini', '48.00')]);
    assert.equal(result.value, null, 'the pipeline must not choose');
    assert.equal(result.status, 'conflict');
    assert.equal(result.tally.length, 2);
    assert.match(String(result.noteAr), /43\.00/);
    assert.match(String(result.noteAr), /48\.00/);
    assert.match(String(result.noteAr), /أكّد/);
  });

  test('a conflict is never resolved by majority when one reader is silent', () => {
    const result = reconcileField([
      reading('tesseract', '43.00'),
      { engine: 'gemini', source: 'gemini', value: null },
    ]);
    assert.equal(result.status, 'single');
    assert.equal(result.value, '43.00');
  });
});

describe('nothing read', () => {
  test('no readings is missing, not zero and not empty string', () => {
    const result = reconcileField([reading('tesseract', null), reading('gemini', null)]);
    assert.equal(result.status, 'missing');
    assert.equal(result.value, null);
    assert.equal(result.noteAr, null);
  });

  test('whitespace-only readings count as nothing', () => {
    const result = reconcileField([reading('tesseract', '   ')]);
    assert.equal(result.status, 'missing');
  });
});

describe('reconciling a family of fields', () => {
  test('each field is judged on its own evidence', () => {
    const result = reconcileFields({
      netTotal: [reading('tesseract', '43.00'), reading('gemini', '43.00')],
      invoiceNumber: [reading('tesseract', '1024'), reading('gemini', '1074')],
    });
    assert.equal(result.netTotal.status, 'agreed');
    assert.equal(result.invoiceNumber.status, 'conflict');
    assert.equal(result.invoiceNumber.value, null);
  });
});
