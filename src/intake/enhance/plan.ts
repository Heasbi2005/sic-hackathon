/**
 * src/intake/enhance/plan.ts — which corrections does THIS photo need?
 *
 * Phase 1 measured one thing: is there enough resolution. Phase 2 measures five,
 * and turns them into a *short list* of variants rather than one "enhanced" image.
 *
 * ## Why a list and not a better single image
 *
 * Every correction here is a guess about what the reader needs: binarisation helps
 * Tesseract on a shadowed receipt and destroys a clean colour scan; sharpening helps
 * a soft photo and turns grain into punctuation. Sending one processed image bets
 * the whole document on those guesses being right.
 *
 * So the plan says: send the ORIGINAL whenever a correction could plausibly have
 * changed a digit (the same rule Phase 1 established for downscaling), plus at most
 * one targeted variant. The cascade picks by result, not by hope.
 *
 * ## Bounded cost
 *
 * At most `MAX_VARIANTS` images per document, and the original is always first,
 * because every additional variant is a full OCR call on a phone connection.
 */

import type { QualityReport } from './quality';

export type VariantOperation =
  | 'original'
  | 'upscale'
  | 'deskew'
  | 'illumination'
  | 'clahe'
  | 'binarize'
  | 'sharpen';

export interface VariantPlan {
  /** Which corrections to apply, in application order. Empty = the original. */
  operations: VariantOperation[];
  /** Stable identifier used in traces. */
  variant: 'original' | 'enhanced' | 'binarized';
  /** Why this variant exists, for the reviewer and the ops log. */
  reasonAr: string;
}

export interface EnhancementPlan {
  variants: VariantPlan[];
  /** True when the original must be sent alongside any processed variant. */
  requiresOriginalToo: boolean;
  /** The corrections refused because they would not help, and why. */
  skippedAr: string[];
  /** Everything the reviewer should know, in Arabic, deduplicated. */
  warningsAr: string[];
}

/** Hard cap on images sent per document. Cost is per-image, and phones are slow. */
export const MAX_VARIANTS = 3;

/**
 * A sharpness below this means sharpening recovers edge slope but not the ink that
 * was never sampled, so it is offered only when contrast is still healthy.
 */
const SHARPEN_MIN_CONTRAST = 55;


export function planVariants(report: QualityReport): EnhancementPlan {
  const variants: VariantPlan[] = [];
  const skippedAr: string[] = [];
  const skew = report.skewDeg !== null && report.skewConfidence !== null && Math.abs(report.skewDeg) > 0.6
    ? report.skewDeg
    : null;

  const lowContrast = report.contrast !== null && report.contrast < 60;
  const blurred = report.sharpness !== null && report.sharpness < 90;
  const noisy = report.noise !== null && report.noise > 18;

  // The original is always a variant. Correcting without a control was exactly the
  // Phase 1 defect (an "enhanced" image that destroyed the digits).
  variants.push({
    operations: [],
    variant: 'original',
    reasonAr: 'الصورة الأصلية كما وصلت، بدون أي تعديل.',
  });

  /**
   * Variant 2 — the document-shaped copy: straighten, flatten the light, then
   * equalise locally. This is the one that makes a shadowed, slightly tilted
   * receipt readable by a normal OCR engine.
   */
  const documentOps: VariantOperation[] = [];
  if (skew !== null) documentOps.push('deskew');
  if (report.unevenLight) documentOps.push('illumination');
  if (lowContrast || report.unevenLight) documentOps.push('clahe');

  if (documentOps.length) {
    variants.push({
      operations: documentOps,
      variant: 'enhanced',
      reasonAr: [
        skew !== null ? `استقامة الميل ${Math.abs(skew)}°` : '',
        report.unevenLight ? 'تسوية الإضاءة' : '',
        lowContrast || report.unevenLight ? 'رفع التباين الموضعي' : '',
      ].filter(Boolean).join(' + ') + '.',
    });
  }

  /**
   * Variant 3 — the binary copy for a thermal receipt with weak print. Only when
   * the print is actually faint: binarising a healthy scan throws away the
   * anti-aliasing that makes a small glyph legible.
   */
  const needsBinary = report.faintInk === true && (lowContrast || report.unevenLight);
  if (needsBinary) {
    variants.push({
      operations: ['illumination', 'clahe', 'binarize'],
      variant: 'binarized',
      reasonAr: 'نسخة عالية التباين (أبيض/أسود) لأن الطباعة باهتة في أجزاء من الورقة.',
    });
  } else if (report.faintInk) {
    skippedAr.push('ما استخدمناش النسخة الأبيض/الأسود لأن الطباعة واضحة بما يكفي، والتحويل كان هيضيّع تفاصيل الحروف.');
  }

  /**
   * Enlargement is not planned here, and that is deliberate.
   *
   * It was tempting to decide it up front from a row-projection estimate of text
   * height, but measured on a real angling-shot receipt that estimate said 43 px for
   * ~10 px glyphs — confidently wrong, in the direction that disables the fix. The
   * factor can only come from a read, so it is applied by the intake cascade after the
   * first read: see `needsUpscale` / `upscaleFactorFor`, and the `upscale` step in
   * `applyOperation`. Planning it blind would have been a guess wearing a measurement's
   * clothes.
   */

  if (blurred) {
    if (report.contrast !== null && report.contrast >= SHARPEN_MIN_CONTRAST && !noisy) {
      skippedAr.push('الصورة مهزوزة شوية؛ التحسين الحاد مش هيرجّع التفاصيل المفقودة، فالأفضل تصوير أوضح.');
    } else {
      skippedAr.push('الصورة مهزوزة؛ مش هنضيف حواف وهمية بالتحسين الحاد لأن ده بيقلب الأرقام.');
    }
  }

  const trimmed = variants.slice(0, MAX_VARIANTS);

  /**
   * When any correction ran, the original goes too. That is the Phase 1 rule
   * carried forward: a correction that cannot change a digit costs one extra call;
   * a correction that CAN change a digit without a control is a fabricated invoice.
   */
  const requiresOriginalToo = trimmed.some(entry => entry.operations.length > 0);

  const warningsAr = [...report.warningsAr];
  if (trimmed.length > 1) {
    warningsAr.push(
      `قُرئت الفاتورة بنسختين (الأصلية والمعدّلة) للمقارنة، لأن التعديل ممكن يغيّر شكل رقم.`,
    );
  }

  return { variants: trimmed, requiresOriginalToo, skippedAr, warningsAr };
}
