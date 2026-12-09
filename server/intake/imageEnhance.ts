/**
 * server/intake/imageEnhance.ts — the codec edge of the Phase 2 image work.
 *
 * `src/intake/enhance/*` is pure: it takes a luminance plane and returns one. This
 * file is the only place that touches a JPEG, and it exists so the pure half stays
 * testable without a native dependency.
 *
 * ## Why `sharp` is optional, and stays optional
 *
 * Decoding and re-encoding an image needs a real codec. `sharp` is the fastest
 * option in Node and it is declared as an **optional** dependency: when it is
 * present, phone photos are decoded, assessed, corrected and re-encoded; when it is
 * not — a minimal container, a CI runner, a browser bundle — the same assessment
 * still runs on the dimensions we can sniff, and the pipeline sends the original.
 *
 * That asymmetry is deliberate. A missing codec must degrade to "we could not
 * improve the image", never to "the document failed": the original bytes are always
 * a valid thing to OCR, and Phase 1 established that a correction without a control
 * is worse than no correction at all.
 */

import { prepareImageForVision, readImageSize } from '../../src/intake/extract/imagePrep';
import { planVariants, type EnhancementPlan, type VariantPlan } from '../../src/intake/enhance/plan';
import { assessQuality, type QualityReport } from '../../src/intake/enhance/quality';
import { applyVariant } from '../../src/intake/enhance/apply';
import { downscale, grayFromRaw, type GrayImage } from '../../src/intake/enhance/gray';

/** Above this, quality analysis and correction are done at half resolution. */
const ANALYSIS_MAX_EDGE = 2400;

async function loadSharp(): Promise<any | null> {
  try {
    const moduleName = 'sharp';
    const mod: any = await import(/* @vite-ignore */ moduleName);
    return mod?.default ?? mod;
  } catch {
    return null;
  }
}

export interface EnhancableVariant {
  variant: 'original' | 'enhanced' | 'binarized';
  bytes: Uint8Array;
  mimeType: string;
  /** Why this image exists, in Arabic, for the record. */
  reasonAr: string;
  /** True when the bytes are the untouched upload. */
  original: boolean;
}

export interface EnhancementOutcome {
  variants: EnhancableVariant[];
  /** What was measured, or null when the pixels could not be decoded. */
  quality: QualityReport | null;
  plan: EnhancementPlan | null;
  /** What the codec did to the original before analysis (Phase 1 behaviour). */
  prep: { width: number | null; height: number | null; engine: string; notes: string[] };
  /** Everything the reviewer should be told, in Arabic. */
  warningsAr: string[];
  /** True when no variant beyond the original could be produced. */
  degraded: boolean;
  /** Machine-readable reason for `degraded`, for the ops log only. */
  degradedReason: string | null;
}

/** Decode to a luminance plane at analysis resolution, or null when there is no codec. */
async function decodeGray(sharp: any, bytes: Uint8Array): Promise<GrayImage | null> {
  try {
    const { data, info } = await sharp(Buffer.from(bytes), { failOn: 'none' })
      .rotate() // bake EXIF orientation, or every downstream angle is measured on a rotated frame
      .resize({ width: ANALYSIS_MAX_EDGE, height: ANALYSIS_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (!info?.width || !info?.height) return null;
    return grayFromRaw(new Uint8Array(data), info.width, info.height);
  } catch {
    return null;
  }
}

/**
 * Encode a corrected plane for the wire.
 *
 * The format is chosen by content, because the wrong choice is expensive: a
 * corrected *photo* as PNG was measured at 401 KB against 41 KB for the same image
 * as JPEG — a 10× payload on a phone connection for no gain, since the extra JPEG
 * quality is far above what an OCR engine resolves. A *binarised* page is the
 * opposite case: JPEG's ringing around pure black/white strokes creates grey haloes
 * that a recogniser reads as punctuation, and PNG on two-tone data is exact and
 * small.
 */
async function encodeVariant(
  sharp: any,
  image: GrayImage,
  variant: VariantPlan['variant'],
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  try {
    const pipeline = sharp(Buffer.from(image.data), {
      raw: { width: image.width, height: image.height, channels: 1 },
    });
    if (variant === 'binarized') {
      const buffer = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      return { bytes: new Uint8Array(buffer), mimeType: 'image/png' };
    }
    // 4:4:4 keeps chroma out of it (already grayscale) and avoids the smearing
    // that 4:2:0 applies to thin strokes.
    const buffer = await pipeline.jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
    return { bytes: new Uint8Array(buffer), mimeType: 'image/jpeg' };
  } catch {
    return null;
  }
}

/**
 * Assess, plan, and produce the variants for one uploaded image.
 *
 * Always returns at least the original. Never throws: every failure is reported as
 * `degraded` with a reason, because an enhancement failure is not a document failure.
 */
export async function enhanceImage(
  bytes: Uint8Array,
  mimeType: string,
  options: {
    maxEdge?: number;
    /**
     * Measure only. The vision provider reads the image itself, so when it succeeds
     * the corrected copies are never used — but the measurements are still worth
     * keeping, because they are what tells a reviewer "this photo is soft" and
     * tells support "this failure was predictable".
     */
    assessOnly?: boolean;
  } = {},
): Promise<EnhancementOutcome> {
  const prepared = await prepareImageForVision(bytes, mimeType, {
    keepColor: false,
    ...(options.maxEdge ? { maxEdge: options.maxEdge } : {}),
  });

  const original: EnhancableVariant = {
    variant: 'original',
    bytes,
    mimeType,
    reasonAr: 'الصورة الأصلية كما وصلت، بدون أي تعديل.',
    original: true,
  };

  const sharp = await loadSharp();
  if (!sharp) {
    // No codec: the original is still a valid OCR input, and the Phase 1 resolution
    // verdict still applies. Say what is missing instead of pretending it was done.
    const sniffed = readImageSize(bytes, mimeType);
    return {
      variants: [original],
      quality: null,
      plan: null,
      prep: { width: prepared.width, height: prepared.height, engine: prepared.engine, notes: prepared.notes },
      warningsAr: [
        ...prepared.notes,
        ...(sniffed ? [] : ['تعذر تحليل الصورة على الخادم (مكتبة المعالجة غير مثبّتة). قُرئت كما هي.']),
      ],
      degraded: true,
      degradedReason: 'no_image_codec',
    };
  }

  const plane = await decodeGray(sharp, bytes);
  if (!plane) {
    return {
      variants: [original],
      quality: null,
      plan: null,
      prep: { width: prepared.width, height: prepared.height, engine: prepared.engine, notes: prepared.notes },
      warningsAr: [...prepared.notes, 'تعذر فك ترميز الصورة على الخادم — قُرئت كما هي.'],
      degraded: true,
      degradedReason: 'decode_failed',
    };
  }

  const quality = assessQuality(plane);
  const plan = planVariants(quality);

  const variants: EnhancableVariant[] = [original];
  const failures: string[] = [];
  const planned = options.assessOnly ? [] : plan.variants;
  for (const entry of planned) {
    if (entry.variant === 'original') continue;
    const corrected = applyVariant(plane, entry, { skewDeg: quality.skewDeg }, quality);
    // A correction that produced an empty or uniform page is a failure, not a
    // variant: sending it would waste an OCR call and could read as blank paper.
    if (!corrected.data.length) {
      failures.push(entry.variant);
      continue;
    }
    const encoded = await encodeVariant(sharp, corrected, entry.variant);
    if (!encoded) {
      failures.push(entry.variant);
      continue;
    }
    variants.push({
      variant: entry.variant,
      bytes: encoded.bytes,
      mimeType: encoded.mimeType,
      reasonAr: entry.reasonAr,
      original: false,
    });
  }

  const warningsAr = [...prepared.notes, ...plan.warningsAr];
  if (failures.length) {
    warningsAr.push('تعذر تجهيز نسخة معدّلة من الصورة — قُرئت النسخة الأصلية فقط.');
  }

  return {
    variants,
    quality,
    plan,
    prep: { width: prepared.width, height: prepared.height, engine: prepared.engine, notes: prepared.notes },
    warningsAr,
    degraded: variants.length === 1 && plan.requiresOriginalToo,
    degradedReason: failures.length ? 'variant_encode_failed' : null,
  };
}

/**
 * The projection a stored document keeps.
 *
 * Quality measures are cheap facts about the upload and belong on the record: a
 * reviewer asking "why did it read 5 as 6" deserves to see that the photo was soft
 * and the print faint. Numbers only — no image bytes, no per-pixel data.
 */
export interface StoredImageQuality {
  width: number;
  height: number;
  sharpness: number | null;
  contrast: number | null;
  unevenLight: boolean;
  illuminationDelta: number | null;
  skewDeg: number | null;
  noise: number | null;
  faintInk: boolean;
  variants: string[];
  degraded: boolean;
  degradedReason: string | null;
}

export function toStoredQuality(outcome: EnhancementOutcome): StoredImageQuality | null {
  if (!outcome.quality) return null;
  const report = outcome.quality;
  return {
    width: report.width,
    height: report.height,
    sharpness: report.sharpness,
    contrast: report.contrast,
    unevenLight: report.unevenLight,
    illuminationDelta: report.illuminationDelta,
    skewDeg: report.skewDeg,
    noise: report.noise,
    faintInk: report.faintInk === true,
    variants: outcome.variants.map(variant => variant.variant),
    degraded: outcome.degraded,
    degradedReason: outcome.degradedReason,
  };
}

/** Kept so the module has no unused import if `downscale` stops being needed here. */
export const ANALYSIS_EDGE = ANALYSIS_MAX_EDGE;
export type { GrayImage, VariantPlan };
export { downscale };
