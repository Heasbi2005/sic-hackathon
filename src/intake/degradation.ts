/**
 * src/intake/degradation.ts — did the pipeline destroy the evidence?
 *
 * ## The bug this exists for
 *
 * `extract/imagePrep.ts` grayscales and `normalise()`s every invoice photo
 * before the vision model sees it, and hard-caps the long edge at
 * `DEFAULT_MAX_EDGE = 2000` px. The cap is the problem: a modern phone photo is
 * ~4000 px wide. A narrow thermal receipt photographed so that the paper is only
 * about two thirds of the frame is ~2600 px of paper, which after the downscale
 * leaves roughly 1300 px for a column of ~8 px Arabic glyphs. The model then
 * returns nothing useful, `extractForUpload` maps that to `SOURCE_UNREADABLE`,
 * and the shop owner is told "we could not read any data" as if the photo were
 * blank — when in fact the pipeline had already thrown the detail away.
 *
 * So: downscaling is only safe while it stays above the resolution at which the
 * glyphs stop resolving. That threshold is a *measurable property of this image*,
 * not a constant, so it is computed here and the prep stage uses it.
 *
 * Everything in this file is pure integer arithmetic over a descriptor — no
 * pixels, no `sharp`, no I/O — so the decision that can throw evidence away is
 * itself testable without an image library installed.
 */

/**
 * Pixels of text height (x-height of a digit, not the em box) below which a
 * general-purpose OCR engine stops resolving Arabic glyphs reliably. Arabic needs
 * more than Latin at the same point size because the distinguishing features are
 * dots and small loops.
 */
export const MIN_TEXT_HEIGHT_PX = 18;

/**
 * Mean glyph height as a fraction of the image's LONG edge.
 *
 * One ratio, not one per document type: aspect ratio cannot tell an A4 page from a
 * receipt (both are taller than wide), so a shape-specific prior would be a guess
 * dressed as a measurement. This single prior is deliberately conservative — it
 * assumes the text is small — because under-estimating glyph size only costs a
 * larger upload, while over-estimating silently destroys detail before any engine
 * sees the page.
 */
export const GLYPH_HEIGHT_RATIO = 1 / 90;

export type DocumentShape = 'page' | 'receipt';

export interface ImageDescriptor {
  width: number;
  height: number;
  /** Declared or sniffed MIME type. */
  mimeType: string;
  /**
   * Fraction of the frame that is paper, when known (0..1). A receipt shot on a
   * table fills maybe 0.5 of the frame; a document scanner fills 0.95.
   */
  paperFraction?: number | null;
}

export interface ResolutionReport {
  /** Estimated glyph height in the ORIGINAL image, in pixels. */
  glyphHeightPx: number;
  /** Longest edge after the downscale we would apply. */
  targetLongEdge: number;
  /** Estimated glyph height AFTER the downscale. */
  glyphHeightAfterPx: number;
  /**
   * True when the requested budget alone would have pushed glyphs under
   * MIN_TEXT_HEIGHT_PX — i.e. the naive resize was the thing destroying the
   * evidence. This is the condition `diagnoseFailure` needs; the planner prevents
   * it by raising `targetLongEdge`, so it is not the same as "text was lost".
   */
  budgetWouldDestroyText: boolean;
  /** True when the planned downscale still leaves glyphs under the floor. */
  downscaleDestroysText: boolean;
  /** True when the ORIGINAL is already too small to read, so scaling up is futile. */
  sourceTooSmall: boolean;
  shape: DocumentShape;
  /** Why the verdict is what it is, for the diagnostics log. */
  reasonAr: string;
}

/** A receipt is tall and narrow; anything else is treated as a page. */
export function inferShape(descriptor: ImageDescriptor): DocumentShape {
  const { width, height } = descriptor;
  const ratio = height / Math.max(1, width);
  return ratio >= 1.35 ? 'receipt' : 'page';
}

/**
 * The largest long edge we can use without dropping glyphs below the readable
 * threshold — capped by what the caller is willing to send.
 *
 * `Math.floor(glyph * MIN/conservative)` would be circular; instead we invert the
 * ratio directly: we need `glyphAfter >= MIN`, and `glyphAfter = glyphBefore *
 * scale`, so `scale >= MIN / glyphBefore`, so the long edge can be at most
 * `longEdge / scale`.
 */
export function planLongEdge(descriptor: ImageDescriptor, ceiling: number): ResolutionReport {
  const shape = inferShape(descriptor);
  const longEdge = Math.max(descriptor.width, descriptor.height);
  const paper = descriptor.paperFraction ?? (shape === 'receipt' ? 0.62 : 0.9);
  // Glyph height scales with the paper's extent in the frame.
  const glyphHeightPx = Math.max(1, Math.round(longEdge * GLYPH_HEIGHT_RATIO * paper));

  // The SMALLEST long edge that keeps glyphs at or above the readable floor: if we
  // shrink below this, the text is gone no matter which engine reads it.
  const minScale = MIN_TEXT_HEIGHT_PX / glyphHeightPx;
  const legibilityFloorEdge = Math.floor(longEdge * Math.min(1, Math.max(minScale, 0)));
  // The edge we would *like* to use: the caller's budget, never above the original
  // (upscaling invents no detail and only costs bytes).
  const desiredEdge = Math.min(ceiling, longEdge);
  // Legibility wins over budget.
  const targetLongEdge = Math.min(longEdge, Math.max(desiredEdge, legibilityFloorEdge));

  const scale = targetLongEdge / Math.max(1, longEdge);
  const glyphHeightAfterPx = Math.round(glyphHeightPx * scale);
  const glyphAtBudget = Math.round(glyphHeightPx * (desiredEdge / Math.max(1, longEdge)));

  const sourceTooSmall = glyphHeightPx < MIN_TEXT_HEIGHT_PX;
  const budgetWouldDestroyText = desiredEdge < longEdge && glyphAtBudget < MIN_TEXT_HEIGHT_PX;
  const downscaleDestroysText = targetLongEdge < longEdge && glyphHeightAfterPx < MIN_TEXT_HEIGHT_PX;

  let reasonAr: string;
  if (sourceTooSmall) {
    reasonAr =
      'الصورة نفسها صغيرة جداً: ارتفاع الحروف فيها أقل من الحد المقروء، فلا يفيد تكبيرها. أعد التصوير من مسافة أقرب.';
  } else if (targetLongEdge >= longEdge) {
    reasonAr = 'الصورة أُرسلت بدقتها الأصلية — التصغير كان سيهدر تفاصيل الحروف.';
  } else if (budgetWouldDestroyText) {
    reasonAr = `التصغير المخطَّط (${desiredEdge}px) كان سيهبط بحجم الحروف إلى ${glyphAtBudget}px تحت الحد المقروء، فرفعناه إلى ${targetLongEdge}px.`;
  } else if (downscaleDestroysText) {
    reasonAr = 'التصغير المخطَّط كان سيهبط بحجم الحروف تحت الحد المقروء، فتم الاحتفاظ بدقة أعلى.';
  } else {
    reasonAr = 'صُغّرت الصورة مع الحفاظ على حجم حرف أكبر من الحد المقروء.';
  }

  return {
    glyphHeightPx,
    targetLongEdge,
    glyphHeightAfterPx,
    budgetWouldDestroyText,
    downscaleDestroysText,
    sourceTooSmall,
    shape,
    reasonAr,
  };
}

/**
 * Did enhancement change the picture in a way that could change a DIGIT?
 *
 * `prepareImageForVision` grayscales + `normalise()`s, which stretches the
 * histogram: faint thermal print becomes real ink, and real ink can merge into a
 * blob where `8` was. That is acceptable *as one variant*, but it must never be
 * the only variant, and the record must say it happened. This compares cheap
 * pixel statistics so the pipeline can decide "send both" instead of "send the
 * processed one and hope".
 *
 * `sample` is a grayscale 0..255 luminance plane. Returns null when it cannot be
 * computed (empty sample), never a fabricated score.
 */
export interface EnhancementDelta {
  /** Mean absolute luminance change per sampled pixel, 0..255. */
  meanAbsDelta: number;
  /** Share of sampled pixels that moved by more than 40 levels, 0..1. */
  clippedShare: number;
  /** True when the change is large enough that the original must also be sent. */
  requiresOriginalToo: boolean;
  reasonAr: string;
}

export const ENHANCEMENT_DELTA_LIMIT = 24;
export const ENHANCEMENT_CLIP_LIMIT = 0.18;

export function measureEnhancement(before: Uint8Array | number[], after: Uint8Array | number[]): EnhancementDelta | null {
  const n = Math.min(before.length, after.length);
  if (n === 0) return null;
  let sum = 0;
  let clipped = 0;
  for (let i = 0; i < n; i += 1) {
    const delta = Math.abs(Number(after[i]) - Number(before[i]));
    sum += delta;
    if (delta > 40) clipped += 1;
  }
  const meanAbsDelta = sum / n;
  const clippedShare = clipped / n;
  const requiresOriginalToo = meanAbsDelta > ENHANCEMENT_DELTA_LIMIT || clippedShare > ENHANCEMENT_CLIP_LIMIT;
  return {
    meanAbsDelta: Math.round(meanAbsDelta * 10) / 10,
    clippedShare: Math.round(clippedShare * 1000) / 1000,
    requiresOriginalToo,
    reasonAr: requiresOriginalToo
      ? 'التحسين غيّر وضوح الحروف بدرجة قد تغيّر رقماً مطبوعاً — تُرسل الصورة الأصلية أيضاً للمقارنة.'
      : 'التحسين طفيف ولا يغيّر قراءة الأرقام.',
  };
}
