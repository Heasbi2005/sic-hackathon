/**
 * A generic "unreadable" is not a diagnosis. These tests pin that each distinct
 * cause gets its own code and its own instruction.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseFailure, toIssueCode } from '../../src/intake/diagnostics';

describe('each failure has its own story', () => {
  test('a truncated image is corrupt, not "unclear"', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/jpeg', undecodable: true });
    assert.equal(diagnosis.code, 'CORRUPT_FILE');
    assert.match(diagnosis.actionAr, /افتح الصورة/);
    assert.equal(diagnosis.retryable, false);
  });

  test('a provider outage blames the service, not the user’s photo', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/jpeg', providerUnavailable: true });
    assert.equal(diagnosis.code, 'PROVIDER_UNAVAILABLE');
    assert.match(diagnosis.messageAr, /مش متاحة/);
    assert.match(diagnosis.messageAr, /مش في صورتك/);
    assert.equal(diagnosis.retryable, true);
  });

  test('a timeout is distinguished from an outage', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/jpeg', providerUnavailable: true, providerCodes: ['TIMEOUT'] });
    assert.equal(diagnosis.code, 'PROVIDER_TIMEOUT');
  });

  test('a tiny image says the image is too small, with its dimensions', () => {
    const diagnosis = diagnoseFailure({
      mimeType: 'image/jpeg',
      pixels: { width: 420, height: 640 },
      glyphHeightPx: 4,
      enginesAttempted: 2,
      recoveredChars: 0,
    });
    assert.equal(diagnosis.code, 'IMAGE_TOO_SMALL');
    assert.match(diagnosis.messageAr, /420×640/);
    assert.match(diagnosis.actionAr, /أقرب/);
  });

  test('our own downscale losing the text is named as our fault', () => {
    const diagnosis = diagnoseFailure({
      mimeType: 'image/jpeg',
      pixels: { width: 4032, height: 3024 },
      glyphHeightPx: 40,
      downscaleDestroysText: true,
      enginesAttempted: 1,
      recoveredChars: 3,
    });
    assert.equal(diagnosis.code, 'PREPROCESSING_ERASED_TEXT');
    assert.match(diagnosis.messageAr, /المعالجة/);
  });

  test('engines ran but found no characters', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/jpeg', enginesAttempted: 2, recoveredChars: 0 });
    assert.equal(diagnosis.code, 'NO_TEXT_DETECTED');
    assert.match(diagnosis.actionAr, /الإضاءة/);
  });

  test('an unsupported type is named instead of attempting OCR', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'application/zip' });
    assert.equal(diagnosis.code, 'UNSUPPORTED_FILE');
    assert.equal(diagnosis.retryable, false);
  });

  test('no engine could run at all', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/png', enginesAttempted: 0 });
    assert.equal(diagnosis.code, 'PROCESSING_FAILED');
  });

  test('text was read but not enough: the plain unreadable case', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/png', enginesAttempted: 2, recoveredChars: 20 });
    assert.equal(diagnosis.code, 'SOURCE_UNREADABLE');
    assert.match(diagnosis.actionAr, /صورة أقرب/);
  });
});

describe('stored documents keep working', () => {
  test('every new code maps onto the existing issue vocabulary', () => {
    for (const code of [
      'UNSUPPORTED_FILE', 'CORRUPT_FILE', 'IMAGE_TOO_SMALL', 'PREPROCESSING_ERASED_TEXT',
      'NO_TEXT_DETECTED', 'PROVIDER_UNAVAILABLE', 'PROVIDER_TIMEOUT', 'PROCESSING_FAILED', 'SOURCE_UNREADABLE',
    ] as const) {
      assert.equal(toIssueCode(code), 'SOURCE_UNREADABLE');
    }
  });

  test('the specific code travels with the diagnosis so support can tell them apart', () => {
    const diagnosis = diagnoseFailure({ mimeType: 'image/jpeg', undecodable: true });
    assert.equal(diagnosis.evidence.undecodable, true);
  });
});
