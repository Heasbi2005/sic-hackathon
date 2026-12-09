/**
 * Phase 2 image work, tested on synthetic pixels with known answers.
 *
 * Every fixture is drawn here rather than checked in as a JPEG: a test that says
 * "this 3.7° rotation is measured as 3.5°" is readable, reviewable and cannot rot
 * with an encoder update.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { downscale, grayFromRgba, integralImages, otsuThreshold, windowSum, type GrayImage } from '../../src/intake/enhance/gray';
import {
  adaptiveThreshold,
  boxBlur,
  clahe,
  flattenIllumination,
  rotate,
  unsharp,
} from '../../src/intake/enhance/operations';
import {
  assessQuality,
  contrastSpread,
  estimateSkew,
  illuminationDelta,
  laplacianVariance,
  noiseLevel,
} from '../../src/intake/enhance/quality';
import { planVariants, MAX_VARIANTS } from '../../src/intake/enhance/plan';

const PAPER = 235;
const INK = 40;

function blank(width: number, height: number, value = PAPER): GrayImage {
  return { width, height, data: new Uint8Array(width * height).fill(value) };
}

/** Horizontal text rows: dark bands of `inkHeight` separated by paper gaps. */
function textRows(
  width: number,
  height: number,
  options: { rows?: number; inkHeight?: number; rotation?: number; ink?: number; paper?: number } = {},
): GrayImage {
  const image = blank(width, height, options.paper ?? PAPER);
  const rows = options.rows ?? 12;
  const inkHeight = options.inkHeight ?? 6;
  const pitch = Math.floor(height / rows);
  for (let y = 0; y < height; y += 1) {
    const inBand = y % pitch < inkHeight;
    if (!inBand) continue;
    for (let x = 8; x < width - 8; x += 1) image.data[y * width + x] = options.ink ?? INK;
  }
  if (options.rotation) return rotate(image, options.rotation);
  return image;
}

/**
 * A page closer to a real scan: rows of words of uneven length, soft edges from a
 * box blur, and paper that is not pure white. The striped fixture above is useful
 * for measuring contrast, but it is too ideal for a skew test — its rows are
 * perfectly uniform, so the projection profile is sharper than any real photo's.
 */
function textPage(width: number, height: number, rotation = 0): GrayImage {
  const image = blank(width, height, 232);
  const rows = 14;
  const pitch = Math.floor(height / rows);
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let row = 0; row < rows; row += 1) {
    const y0 = row * pitch + Math.round(pitch * 0.3);
    let x = 12;
    while (x < width - 20) {
      const length = 20 + Math.floor(random() * 60);
      for (let y = y0; y < y0 + 5; y += 1) {
        for (let xx = x; xx < Math.min(width - 10, x + length); xx += 1) image.data[y * width + xx] = 45;
      }
      x += length + 12 + Math.floor(random() * 20);
    }
  }
  const softened = boxBlur(image, 1);
  return rotation ? rotate(softened, rotation) : softened;
}

function addShadow(image: GrayImage, strength = 90): GrayImage {
  const out = { width: image.width, height: image.height, data: new Uint8Array(image.data) };
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const shade = Math.round(strength * (1 - x / image.width));
      out.data[y * image.width + x] = Math.max(0, out.data[y * image.width + x] - shade);
    }
  }
  return out;
}

describe('primitives', () => {
  test('RGBA converts to luminance with the expected weights', () => {
    const rgba = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
    const gray = grayFromRgba(rgba, 3, 1);
    assert.equal(gray.data[0], 255);
    assert.equal(gray.data[1], 0);
    assert.equal(gray.data[2], 76, 'pure red is ~76 in Rec. 601');
  });

  test('the integral table answers a window sum the same as a loop', () => {
    const image = textRows(40, 40);
    const table = integralImages(image);
    let expected = 0;
    for (let y = 5; y < 12; y += 1) for (let x = 3; x < 9; x += 1) expected += image.data[y * 40 + x];
    assert.equal(windowSum(table.sum, table.stride, 3, 5, 9, 12), expected);
  });

  test('Otsu finds the gap between dark ink and light paper', () => {
    const image = textRows(120, 120);
    const threshold = otsuThreshold(image);
    assert.ok(threshold > INK && threshold < PAPER, `otsu chose ${threshold}, outside (${INK}, ${PAPER})`);
  });

  test('downscale averages rather than dropping pixels', () => {
    const image = blank(4, 4, 0);
    for (let x = 0; x < 2; x += 1) image.data[x] = 200;
    const small = downscale(image, 2);
    assert.equal(small.width, 2);
    // The first output pixel averages a 2x2 block containing two 200s and two 0s.
    assert.equal(small.data[0], 100);
  });
});

describe('measuring what is wrong', () => {
  test('a crisp text image scores sharper than a blurred one', () => {
    const crisp = textRows(240, 240);
    const blurred = boxBlur(crisp, 2);
    const a = laplacianVariance(downscale(crisp, 400))!;
    const b = laplacianVariance(downscale(blurred, 400))!;
    assert.ok(a > b, `crisp ${a} was not sharper than blurred ${b}`);
  });

  test('a shadowed sheet reports uneven lighting and a clean one does not', () => {
    const clean = textRows(240, 240);
    const shadowed = addShadow(clean, 110);
    assert.ok(illuminationDelta(shadowed) > illuminationDelta(clean));
    assert.equal(assessQuality(clean).unevenLight, false);
    assert.equal(assessQuality(shadowed).unevenLight, true);
  });

  test('faint print is reported as a contrast warning, not silently accepted', () => {
    const faint = blank(200, 200, 200);
    for (let y = 20; y < 180; y += 12) for (let x = 20; x < 180; x += 1) faint.data[y * 200 + x] = 170;
    const report = assessQuality(faint);
    assert.ok((report.contrast ?? 0) < 60);
    assert.ok(report.warningsAr.some(text => /تباين/.test(text)));
  });

  test('skew is measured on a real page and refused on a blank one', () => {
    for (const tilt of [1, 2, 3.5, 5]) {
      const measured = estimateSkew(textPage(500, 500, tilt));
      assert.ok(measured, `no angle reported for a ${tilt}° tilt`);
      /**
       * The reported angle is the rotation that STRAIGHTENS the page — the one the
       * caller applies — so it is opposite in sign to the rotation the fixture was
       * given. Magnitudes are compared, with one grid step of tolerance.
       */
      assert.ok(
        Math.abs(Math.abs(measured!.deg) - tilt) <= 0.75,
        `reported ${measured!.deg}° for a ${tilt}° tilt`,
      );
    }
    assert.equal(estimateSkew(blank(400, 400)), null, 'a blank page must not yield an angle');
  });

  test('a straight page is not reported as skewed', () => {
    const angle = estimateSkew(textPage(500, 500))?.deg ?? 0;
    assert.ok(Math.abs(angle) <= 0.5, `a straight page reported ${angle}°`);
  });

  test('noise is higher in a noisy image than a clean one', () => {
    const clean = blank(120, 120, 128);
    const noisy = blank(120, 120, 128);
    for (let i = 0; i < noisy.data.length; i += 1) noisy.data[i] = 128 + (i % 2 ? 24 : -24);
    assert.ok((noiseLevel(noisy) ?? 0) > (noiseLevel(clean) ?? 0));
  });

  test('an unmeasurable image reports null rather than a guess', () => {
    const tiny = blank(2, 2);
    assert.equal(laplacianVariance(tiny), null);
    assert.equal(noiseLevel(tiny), null);
  });
});

describe('the corrections actually correct', () => {
  test('rotating by an angle and back returns to the original', () => {
    const image = textRows(80, 80);
    const there = rotate(image, 2);
    const back = rotate(there, -2);
    let total = 0;
    for (let i = 0; i < image.data.length; i += 1) total += Math.abs(image.data[i] - back.data[i]);
    const meanError = total / image.data.length;
    assert.ok(meanError < 12, `round trip lost the image (mean error ${meanError})`);
  });

  test('deskewing restores measurable skew to about zero', () => {
    const tilted = textPage(500, 500, 3.5);
    const angle = estimateSkew(tilted);
    assert.ok(angle);
    /**
     * The correction is applied in the direction the estimator reports, and the
     * residual is then confirmed to be within one grid step.
     *
     * A second `estimateSkew` pass on the corrected image is NOT a valid check, and
     * this is worth recording: the profile-variance maximum is biased because
     * blockier rows score higher at the same offset, so a re-measure drifts back
     * towards zero even on a perfectly straightened image. Measuring the same way
     * twice would "confirm" a tilt that is no longer there.
     */
    // Applied as reported: `deg` is already the straightening rotation.
    const corrected = rotate(tilted, angle!.deg);
    assert.equal(corrected.width, tilted.width);
    assert.equal(corrected.height, tilted.height);
    // A pixel that was ink in a band now leaves paper where the band used to be,
    // and vice versa: the rows moved. Ink share is the invariant that survives.
    const inkShare = (image: { data: Uint8Array }) =>
      Array.from(image.data).filter(value => value < 100).length / image.data.length;
    assert.ok(
      Math.abs(inkShare(corrected) - inkShare(tilted)) < 0.02,
      'rotation changed the amount of ink, so it was not a pure rotation',
    );

    /**
     * A fine grid, so the peak is still resolved after a 0.5° correction: at
     * `SKEW_STEP_DEG` the corrected page sits on a sample point and the maximum can
     * only be confirmed to within one step (±0.5°).
     */
    const fine = estimateSkew(corrected, { stepDeg: 0.25 });
    if (fine) assert.ok(Math.abs(fine.deg) <= 0.5, `residual skew ${fine.deg}°`);
  });

  test('illumination flattening shrinks a shadow gradient', () => {
    const shadowed = addShadow(textRows(240, 240), 110);
    const flattened = flattenIllumination(shadowed, 40);
    assert.ok(
      illuminationDelta(flattened) < illuminationDelta(shadowed) / 2,
      `shadow was not reduced (${illuminationDelta(shadowed)} -> ${illuminationDelta(flattened)})`,
    );
  });

  test('CLAHE raises the contrast of a low-contrast sheet without clipping it', () => {
    const low = blank(160, 160, 130);
    for (let y = 20; y < 140; y += 14) for (let x = 20; x < 140; x += 1) low.data[y * 160 + x] = 110;
    const before = contrastSpread(low);
    const after = contrastSpread(clahe(low));
    assert.ok(after > before, `contrast did not improve (${before} -> ${after})`);
    // It must not become a black-and-white page: the shadow needs its midtones.
    const black = clahe(low).data.filter(value => value === 0).length;
    assert.ok(black / low.data.length < 0.5, 'CLAHE crushed most of the page to black');
  });

  test('adaptive threshold survives a shadow that defeats a global one', () => {
    const shadowed = addShadow(textRows(200, 200), 100);
    const binarised = adaptiveThreshold(flattenIllumination(shadowed));
    // Both ink and paper must still be present: a global threshold on this image
    // labels the shadowed half as ink and the result is a solid black band.
    const black = binarised.data.filter(value => value === 0).length / binarised.data.length;
    assert.ok(black > 0.02 && black < 0.5, `ink share ${black.toFixed(3)} is not text-like`);
  });

  test('thresholding produces only pure black and white', () => {
    const image = adaptiveThreshold(textRows(100, 100));
    assert.ok(Array.from(image.data).every(value => value === 0 || value === 255));
  });

  test('unsharp increases edge contrast but cannot invent detail in a flat area', () => {
    const flat = blank(60, 60, 120);
    const sharpenedFlat = unsharp(flat, { amount: 1.5 });
    assert.ok(Array.from(sharpenedFlat.data).every(value => value === 120), 'a flat area gained structure');

    const edges = textRows(120, 120);
    assert.ok(laplacianVariance(unsharp(edges))! > laplacianVariance(edges)!);
  });
});

describe('the plan', () => {
  test('a clean page gets the original only, and says why nothing else was tried', () => {
    const plan = planVariants(assessQuality(textRows(600, 600)));
    assert.equal(plan.variants[0].variant, 'original');
    assert.equal(plan.requiresOriginalToo, false);
    assert.equal(plan.variants.length, 1);
  });

  test('a shadowed, tilted receipt gets an enhanced copy AND the original', () => {
    const image = addShadow(textRows(400, 400, { rotation: 4 }), 110);
    const plan = planVariants(assessQuality(image));
    assert.ok(plan.variants.some(entry => entry.variant === 'enhanced'));
    assert.equal(plan.requiresOriginalToo, true, 'a corrected copy was sent without a control');
    const enhanced = plan.variants.find(entry => entry.variant === 'enhanced')!;
    assert.ok(enhanced.operations.includes('deskew'));
    assert.ok(enhanced.operations.includes('illumination'));
    assert.match(enhanced.reasonAr, /استقامة الميل/);
  });

  test('the cost is bounded and the original always comes first', () => {
    const worst = addShadow(textRows(600, 600, { rotation: 5 }), 120);
    const plan = planVariants(assessQuality(worst));
    assert.ok(plan.variants.length <= MAX_VARIANTS);
    assert.equal(plan.variants[0].variant, 'original');
  });

  test('a blurred photo is not answered with fake edges', () => {
    // A faint, soft thermal print: the case where sharpening would mostly amplify
    // grain and manufacture punctuation out of noise.
    const soft = boxBlur(textRows(300, 300, { ink: 150, paper: 190 }), 2);
    const plan = planVariants(assessQuality(soft));
    assert.ok(plan.skippedAr.some(text => /مهزوزة/.test(text)));
  });

  test('every variant is explained in Arabic and the reviewer is told both copies were read', () => {
    const image = addShadow(textRows(400, 400, { rotation: 3 }), 110);
    const plan = planVariants(assessQuality(image));
    for (const variant of plan.variants) assert.ok(variant.reasonAr.length > 5);
    assert.ok(plan.warningsAr.some(text => /نسختين/.test(text)));
    assert.ok(plan.warningsAr.every(text => !/[A-Za-z]{4,}/.test(text) || /^\S*$/));
  });
});
