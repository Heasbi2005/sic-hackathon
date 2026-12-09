/**
 * The enhancement path as the upload handler uses it, with and without a codec.
 *
 * The rule being pinned: a missing or failing image codec must degrade to "we read
 * the original and said so", never to "the document failed". The original bytes are
 * always a valid OCR input, and a correction that cannot be produced is a warning.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { enhanceImage, toStoredQuality } from '../../server/intake/imageEnhance';

function pngHeader(width: number, height: number): Uint8Array {
  const buffer = Buffer.alloc(33);
  buffer.writeUInt8(0x89, 0);
  buffer.write('PNG', 1);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return new Uint8Array(buffer);
}

describe('a truncated upload', () => {
  test('returns the original and says the analysis could not run', async () => {
    const outcome = await enhanceImage(pngHeader(1200, 1600), 'image/png');
    assert.equal(outcome.variants.length, 1);
    assert.equal(outcome.variants[0].variant, 'original');
    assert.equal(outcome.variants[0].original, true);
    // Whatever the cause, the reviewer is told the image was read as-is.
    assert.ok(outcome.warningsAr.some(warning => /كما هي|قُرئت/.test(warning)));
    // And the failure is named for support rather than swallowed.
    assert.ok(outcome.degraded);
    assert.ok(outcome.degradedReason);
  });

  test('assessment only measures and produces no extra images', async () => {
    const outcome = await enhanceImage(pngHeader(2000, 3000), 'image/png', { assessOnly: true });
    assert.equal(outcome.variants.length, 1);
    assert.equal(outcome.variants[0].variant, 'original');
  });

  test('the stored projection carries no pixel data', async () => {
    const outcome = await enhanceImage(pngHeader(900, 1200), 'image/png');
    const stored = toStoredQuality(outcome);
    if (!stored) return; // no codec in this environment: nothing was measured, which is honest
    assert.ok(stored.width > 0 && stored.height > 0);
    assert.deepEqual(Object.keys(stored).sort(), [
      'contrast',
      'degraded',
      'degradedReason',
      'faintInk',
      'height',
      'illuminationDelta',
      'noise',
      'sharpness',
      'skewDeg',
      'unevenLight',
      'variants',
      'width',
    ]);
  });
});

/**
 * With a real codec present, the same entry point must actually correct an image.
 * Skipped cleanly when `sharp` is not installed, because a deployment without it is
 * a supported configuration, not a broken test.
 */
describe('with a codec', () => {
  /**
   * Probe by importing, not by `require.resolve`: the module is loaded through a
   * variable specifier at runtime, so resolution from a test file is not the
   * question — whether the import works is.
   */
  async function loadSharp(): Promise<any | null> {
    try {
      const moduleName = 'sharp';
      const module: any = await import(/* @vite-ignore */ moduleName);
      return module?.default ?? module;
    } catch {
      return null;
    }
  }

  test('a shadowed, tilted photo yields a corrected copy AND keeps the original', async (t) => {
    const sharp = await loadSharp();
    if (!sharp) return t.skip('sharp is not installed in this environment');

    // 900x1200 photo: text rows, a left-to-right shadow, rotated by 4 degrees.
    const width = 900;
    const height = 1200;
    const plane = Buffer.alloc(width * height, 225);
    for (let row = 0; row < 20; row += 1) {
      const y0 = 60 + row * 50;
      for (let word = 0; word < 3; word += 1) {
        const length = 60 + ((row * 37 + word * 53) % 120);
        const x0 = 60 + word * 160;
        for (let y = y0; y < y0 + 22; y += 1) {
          for (let x = x0; x < Math.min(width - 40, x0 + length); x += 1) plane[y * width + x] = 120;
        }
      }
    }
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        plane[y * width + x] = Math.max(0, plane[y * width + x] - Math.round(95 * (1 - x / width)));
      }
    }
    const jpeg = new Uint8Array(
      await sharp(plane, { raw: { width, height, channels: 1 } })
        .rotate(4, { background: { r: 225, g: 225, b: 225 } })
        .jpeg({ quality: 70 })
        .toBuffer(),
    );

    const outcome = await enhanceImage(jpeg, 'image/jpeg', { maxEdge: 2000 });

    // The measurements found what was planted.
    assert.ok(outcome.quality);
    assert.equal(outcome.quality!.unevenLight, true, 'the shadow was not detected');
    assert.ok(outcome.quality!.skewDeg !== null, 'the tilt was not measured');
    assert.ok(
      Math.abs(Math.abs(outcome.quality!.skewDeg!) - 4) <= 1,
      `measured ${outcome.quality!.skewDeg}° for a 4° tilt`,
    );

    // The original is always sent, and the correction is a separate variant.
    assert.equal(outcome.variants[0].variant, 'original');
    assert.ok(outcome.variants.length >= 2, 'no corrected variant was produced');
    assert.equal(outcome.plan!.requiresOriginalToo, true);
    assert.equal(outcome.degraded, false);

    // The corrected copy is a real image, in a sane format and size.
    const corrected = outcome.variants[1];
    assert.notEqual(corrected.bytes.length, 0);
    assert.equal(corrected.mimeType, 'image/jpeg');
    assert.ok(corrected.reasonAr.length > 5);
    // A corrected photo must not be an order of magnitude heavier than the original.
    assert.ok(
      corrected.bytes.length < jpeg.length * 4,
      `corrected copy is ${Math.round(corrected.bytes.length / jpeg.length)}x the original`,
    );

    // The reviewer is told both copies were read.
    assert.ok(outcome.warningsAr.some(warning => /نسختين/.test(warning)));
  });
});
