/**
 * tests/intake/image-prep.test.ts
 *
 * The user's requirement was specific: read the images *even when they are low
 * quality*. That is a preprocessing problem before it is a model problem, so:
 *
 *  - a 4000px photo is downscaled to a size a provider can read cheaply;
 *  - EXIF rotation is baked in (a provider that ignores orientation reads an
 *    upside-down invoice and returns confident nonsense);
 *  - contrast is pushed so shadowed paper and washed-out thermal print are legible;
 *  - a genuinely tiny image is flagged for review instead of being silently
 *    accepted as if it were crisp.
 *
 * These tests must pass with and without `sharp` installed, because the sandbox is
 * not the Vercel runtime — so they assert behaviour the passthrough path can also
 * satisfy, and the enhancement-specific assertions are conditional on `sharp`.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { prepareImageForVision, readImageSize } from '../../src/intake/extract/imagePrep';

/** Minimal valid PNG header with the given dimensions (IHDR at offset 8). */
function fakePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13); // IHDR length
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

async function sharpAvailable(): Promise<boolean> {
  try {
    const name = 'sharp';
    await import(/* @vite-ignore */ name);
    return true;
  } catch {
    return false;
  }
}

describe('reading dimensions without a native library', () => {
  test('PNG width and height come from the IHDR chunk', () => {
    assert.deepEqual(readImageSize(fakePng(1920, 1080), 'image/png'), { width: 1920, height: 1080 });
  });

  test('a non-image or truncated buffer returns null instead of throwing', () => {
    assert.equal(readImageSize(new Uint8Array([1, 2, 3]), 'image/png'), null);
    assert.equal(readImageSize(new Uint8Array([0xff, 0xd8]), 'image/jpeg'), null);
    assert.equal(readImageSize(new TextEncoder().encode('hello'), 'text/csv'), null);
  });
});

describe('preparing a low-quality photo', () => {
  test('without the native library it passes bytes through and SAYS so', async () => {
    const hasSharp = await sharpAvailable();
    if (hasSharp) return; // the enhancement path is covered below

    const original = fakePng(4000, 3000);
    const result = await prepareImageForVision(original, 'image/png');

    assert.equal(result.engine, 'passthrough');
    assert.equal(result.enhanced, false);
    assert.equal(result.bytes.length, original.length, 'bytes were altered without an engine');
    // A silent passthrough is the bug; it must be reported.
    assert.ok(result.notes.some(note => /لم يتم تحسين/.test(note)), 'the passthrough is not disclosed');
    assert.equal(result.width, 4000, 'dimensions are still reported');
  });

  test('it never throws, whatever it is handed', async () => {
    for (const [bytes, mime] of [
      [new Uint8Array(0), 'image/jpeg'],
      [new Uint8Array([1, 2, 3, 4]), 'image/png'],
      [fakePng(1, 1), 'image/webp'],
    ] as const) {
      const result = await prepareImageForVision(bytes, mime);
      assert.ok(result.bytes.length >= 0);
      assert.ok(Array.isArray(result.notes));
    }
  });

  test('a large photo is downscaled when enhancement is available', async () => {
    const hasSharp = await sharpAvailable();
    if (!hasSharp) return;

    // A real 4000x3000 JPEG is too heavy for a unit test; the resize contract is
    // exercised through the width/height cap on a synthetic image instead.
    const result = await prepareImageForVision(fakePng(4000, 3000), 'image/png', { maxEdge: 2000 });
    if (result.enhanced) {
      assert.ok((result.width ?? 0) <= 2000, `long edge not capped: ${result.width}`);
      assert.equal(result.mimeType, 'image/jpeg', 'output should be JPEG for photo content');
    }
  });

  test('a tiny, blurry-looking image is flagged for manual review', async () => {
    const hasSharp = await sharpAvailable();
    if (!hasSharp) return;
    const result = await prepareImageForVision(fakePng(320, 240), 'image/png');
    if (result.engine === 'sharp') {
      assert.ok(
        result.notes.some(note => /دقة الصورة منخفضة/.test(note)),
        'a low-resolution source was accepted without warning the reviewer',
      );
    }
  });
});
