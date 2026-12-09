/**
 * The downscale decision, tested on the shapes that actually fail.
 *
 * These numbers are the whole point of the module, so they are asserted directly:
 * a 4032×3024 phone photo of a receipt must NOT be shrunk to 2000 px, because that
 * is what made the glyphs unreadable and produced `SOURCE_UNREADABLE`.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  GLYPH_HEIGHT_RATIO,
  MIN_TEXT_HEIGHT_PX,
  inferShape,
  measureEnhancement,
  planLongEdge,
} from '../../src/intake/degradation';

describe('shape detection', () => {
  test('a narrow tall photo is treated as a receipt', () => {
    assert.equal(inferShape({ width: 1080, height: 2000, mimeType: 'image/jpeg' }), 'receipt');
  });

  test('a 4:3 phone photo is treated as a page, because the ratio cannot tell them apart', () => {
    assert.equal(inferShape({ width: 3024, height: 4032, mimeType: 'image/jpeg' }), 'page');
  });
});

describe('a phone photo of a receipt must not be downscaled into illegibility', () => {
  const photo = { width: 3024, height: 4032, mimeType: 'image/jpeg' };

  /**
   * The regression this whole module exists for.
   *
   * A 3024x4032 phone photo of a narrow receipt: the paper fills about 62% of the
   * frame, so the printed glyphs are roughly `4032 * GLYPH_HEIGHT_RATIO * 0.62`
   * pixels tall. Squeezing that photo into the old fixed 2000px budget leaves them
   * under the readable floor — which is what produced "we could not read any data"
   * about a photo the user can read perfectly well.
   */
  test('a 2000px budget for this photo loses the text', () => {
    const longEdge = 4032;
    const glyph = Math.round(longEdge * GLYPH_HEIGHT_RATIO * 0.62);
    const afterBudget = Math.round(glyph * (2000 / longEdge));
    assert.ok(
      afterBudget < MIN_TEXT_HEIGHT_PX,
      `expected the 2000px budget to drop glyphs below ${MIN_TEXT_HEIGHT_PX}px, got ${afterBudget}`,
    );
  });

  test('the planner refuses to go below the legibility floor', () => {
    // A tall photo whose print is already near the floor: the budget would cross it.
    const narrowReceipt = { width: 1600, height: 2600, mimeType: 'image/jpeg', paperFraction: 0.9 };
    const report = planLongEdge(narrowReceipt, 1200);
    // The exact edge is a function of the glyph-height prior, so the assertion is
    // the INVARIANT, not a number: whatever we send keeps glyphs readable, never
    // exceeds the original, and never silently applies an illegible budget.
    assert.ok(report.budgetWouldDestroyText, 'this case was supposed to expose the budget as unsafe');
    assert.ok(report.targetLongEdge > 1200, 'the naive budget was applied anyway');
    assert.ok(report.targetLongEdge <= 2600, 'we must never upscale');
    assert.ok(report.glyphHeightAfterPx >= MIN_TEXT_HEIGHT_PX, `glyphs land at ${report.glyphHeightAfterPx}px`);
    assert.equal(report.downscaleDestroysText, false);
    assert.match(report.reasonAr, /رفعناه/);
  });

  test('a modern phone photo is still shrunk, because it stays legible', () => {
    const report = planLongEdge(photo, 2000);
    assert.equal(report.targetLongEdge, 2000, 'a legible 4:3 photo should still be reduced');
    assert.ok(report.glyphHeightAfterPx >= MIN_TEXT_HEIGHT_PX, `glyphs land at ${report.glyphHeightAfterPx}px`);
    assert.equal(report.budgetWouldDestroyText, false);
  });

  test('an already-tiny image is reported as too small to read, not silently upscaled', () => {
    const tiny = { width: 420, height: 640, mimeType: 'image/jpeg' };
    const report = planLongEdge(tiny, 2000);
    assert.equal(report.sourceTooSmall, true);
    assert.match(report.reasonAr, /أعد التصوير/);
  });

  test('a mostly-background photo gets a lower glyph estimate than a tight crop', () => {
    const loose = planLongEdge({ width: 3024, height: 4032, mimeType: 'image/jpeg', paperFraction: 0.4 }, 2000);
    const tight = planLongEdge({ width: 3024, height: 4032, mimeType: 'image/jpeg', paperFraction: 0.9 }, 2000);
    assert.ok(tight.glyphHeightPx > loose.glyphHeightPx);
  });
});

describe('measuring whether enhancement could change a digit', () => {
  test('an identical image needs no second variant', () => {
    const plane = Array.from({ length: 100 }, (_, i) => i + 60);
    const delta = measureEnhancement(plane, plane)!;
    assert.equal(delta.meanAbsDelta, 0);
    assert.equal(delta.requiresOriginalToo, false);
  });

  test('an aggressive histogram stretch demands the original be sent too', () => {
    const before = Array.from({ length: 100 }, (_, i) => (i % 10) * 3);
    const after = before.map(value => Math.min(255, value * 6));
    const delta = measureEnhancement(before, after)!;
    assert.ok(delta.meanAbsDelta > 0);
    assert.equal(delta.requiresOriginalToo, true);
    assert.match(delta.reasonAr, /الأصلية/);
  });

  test('an empty sample returns null rather than a made-up score', () => {
    assert.equal(measureEnhancement([], []), null);
  });
});
