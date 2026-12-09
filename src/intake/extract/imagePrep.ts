/**
 * src/intake/extract/imagePrep.ts — making a bad phone photo readable.
 *
 * ## Why this exists
 *
 * A shop owner photographs a crumpled invoice under a fluorescent tube, at an
 * angle, one-handed. The result is 4000 px wide, 3.8 MB, shadowed on one side and
 * slightly rotated. Sending that to a vision model wastes most of the budget on
 * pixels the model throws away anyway, and — more importantly — it is the case
 * where OCR quietly returns garbage that looks like valid lines.
 *
 * So before anything is sent to a provider:
 *
 *  1. **Downscale** — but only as far as the text stays readable. The old fixed
 *     ~2000 px cap was applied unconditionally, and on a narrow receipt photo it
 *     pushed the glyphs below the legible threshold BEFORE any engine saw them;
 *     that is one of the ways a readable photo became `SOURCE_UNREADABLE`. The cap
 *     is now a *budget*: `planLongEdge` raises it whenever honouring it would cost
 *     legibility (`src/intake/degradation.ts`).
 *  2. **Normalise rotation** from the EXIF orientation tag. Phone cameras record
 *     the sensor's raw orientation; a provider that ignores EXIF reads an
 *     upside-down invoice. We bake it in.
 *  3. **Grayscale + local contrast** (a light unsharp/autocontrast) so shadow
 *     gradients and washed-out thermal paper both end up legible.
 *  4. **Re-encode as high-quality JPEG** — smaller than PNG for photos and the
 *     format every vision provider accepts.
 *
 * ## What it will not do
 *
 * It never "enhances" a number into a different number. Contrast and scaling are
 * shape-preserving operations; nothing here guesses at a digit. If the photo is
 * genuinely unreadable, the pipeline says so and asks for a re-shoot rather than
 * inventing lines.
 *
 * ## Runtime
 *
 * Uses `sharp` when it is installed (fast, native, handles EXIF). When it is not,
 * falls back to the browser-side preprocessing the client already did — i.e. it
 * passes the bytes through and reports `sharp` as unavailable. Neither path is a
 * silent no-op: the outcome is carried on the result so the reviewer can see
 * whether the image was actually improved.
 */

import { planLongEdge, type ResolutionReport } from '../degradation';

export interface PrepOptions {
  /** Long-edge cap in pixels. */
  maxEdge?: number;
  /** JPEG quality 1-100. */
  quality?: number;
  /** Skip grayscale/contrast (some providers prefer colour). */
  keepColor?: boolean;
}

export interface PrepResult {
  bytes: Uint8Array;
  mimeType: string;
  width: number | null;
  height: number | null;
  /** True when a real transformation happened. */
  enhanced: boolean;
  /**
   * The resolution verdict for the ORIGINAL image, when its size was known.
   * `null` when the dimensions could not be sniffed — never a fabricated report.
   */
  resolution: ResolutionReport | null;
  /** Which engine did it: 'sharp' or 'passthrough'. */
  engine: 'sharp' | 'passthrough';
  /** Human-readable notes for the review screen. */
  notes: string[];
  originalBytes: number;
}

export const DEFAULT_MAX_EDGE = 2000;
export const DEFAULT_QUALITY = 82;

/**
 * Lazy import so the app still runs on a deployment where sharp's native binary
 * is missing. Returns null instead of throwing.
 */
async function loadSharp(): Promise<any | null> {
  try {
    // Via a variable so bundlers do not fail the build when sharp is absent: it
    // is an optional native dependency, and the pipeline must still run without it.
    const moduleName = 'sharp';
    const mod: any = await import(/* @vite-ignore */ moduleName);
    return mod?.default ?? mod;
  } catch {
    return null;
  }
}

/** Cheap dimension sniff so we can report size without sharp. */
export function readImageSize(bytes: Uint8Array, mimeType: string): { width: number; height: number } | null {
  try {
    if (mimeType === 'image/png' && bytes.length > 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      // PNG IHDR: width/height are big-endian uint32 at offsets 16 and 20.
      if (bytes[0] === 0x89 && bytes[1] === 0x50) {
        return { width: view.getUint32(16), height: view.getUint32(20) };
      }
    }
    if (mimeType === 'image/jpeg') {
      // Walk JPEG segments to the SOFn marker.
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1];
        const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
          const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
          return { width, height };
        }
        offset += 2 + length;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Prepare image bytes for a vision provider.
 *
 * Never throws: a failure to enhance falls back to the original bytes, because a
 * readable-but-unsharp invoice beats a hard error in front of a shop owner.
 */
export async function prepareImageForVision(
  bytes: Uint8Array,
  mimeType: string,
  options: PrepOptions = {},
): Promise<PrepResult> {
  const maxEdge = options.maxEdge ?? DEFAULT_MAX_EDGE;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const notes: string[] = [];
  const originalBytes = bytes.length;
  const sniffed = readImageSize(bytes, mimeType);

  /**
   * The effective long edge. `maxEdge` is a budget, not a rule: if trimming to it
   * would leave the glyphs unreadable, the image keeps the resolution it needs.
   * Computed BEFORE any work so the passthrough path reports the same verdict.
   */
  const resolution: ResolutionReport | null = sniffed
    ? planLongEdge({ width: sniffed.width, height: sniffed.height, mimeType }, maxEdge)
    : null;
  const effectiveMaxEdge = resolution ? Math.max(maxEdge, resolution.targetLongEdge) : maxEdge;
  // Only a verdict worth reading belongs on the screen; the ordinary "we reduced
  // it safely" case is noise next to the real warnings.
  if (resolution && (resolution.sourceTooSmall || resolution.budgetWouldDestroyText)) {
    notes.push(resolution.reasonAr);
  }

  const sharp = await loadSharp();
  if (!sharp) {
    return {
      bytes,
      mimeType,
      width: sniffed?.width ?? null,
      height: sniffed?.height ?? null,
      enhanced: false,
      engine: 'passthrough',
      resolution,
      notes: ['لم يتم تحسين الصورة على الخادم (مكتبة المعالجة غير مثبّتة). أُرسلت كما هي.'],
      originalBytes,
    };
  }

  try {
    let pipeline = sharp(Buffer.from(bytes), { failOn: 'none' })
      // Bake EXIF rotation in: a provider that ignores orientation would read an
      // upside-down invoice and return confident nonsense.
      .rotate()
      .resize({ width: effectiveMaxEdge, height: effectiveMaxEdge, fit: 'inside', withoutEnlargement: true });

    if (!options.keepColor) {
      // Grayscale + normalise lifts shadowed paper and washed-out thermal print
      // into the same contrast band, which is what OCR needs.
      pipeline = pipeline.grayscale().normalise();
    }

    const output = await pipeline
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:4:4' })
      .toBuffer({ resolveWithObject: true });

    const after: PrepResult = {
      bytes: new Uint8Array(output.data),
      mimeType: 'image/jpeg',
      width: output.info?.width ?? null,
      height: output.info?.height ?? null,
      enhanced: true,
      engine: 'sharp',
      resolution,
      notes,
      originalBytes,
    };

    if (sniffed) {
      const scaleWanted = Math.max(sniffed.width, sniffed.height) > effectiveMaxEdge;
      if (scaleWanted) {
        notes.push(`صُغّرت الصورة من ${sniffed.width}×${sniffed.height} إلى ${after.width}×${after.height} للحفاظ على حجم الحروف.`);
      }
      if (resolution?.sourceTooSmall) {
        notes.push(
          'دقة الصورة منخفضة — قد تحتاج مراجعة أدق للبنود. إن ظهرت أرقام غير مقروءة، أعد التصوير من قريب وبإضاءة أقوى.',
        );
      }
    }
    notes.push('حُسّن التباين وحُوّل إلى تدرّج رمادي لرفع وضوح الطباعة.');

    const ratio = after.bytes.length / Math.max(1, originalBytes);
    if (ratio < 0.95) {
      notes.push(`قلّ حجم الملف إلى ${Math.round(ratio * 100)}٪ من الأصل.`);
    }
    return after;
  } catch {
    // Do not fail the upload because enhancement failed.
    return {
      bytes,
      mimeType,
      width: sniffed?.width ?? null,
      height: sniffed?.height ?? null,
      enhanced: false,
      engine: 'passthrough',
      resolution,
      notes: ['تعذر تحسين الصورة — أُرسلت كما هي.'],
      originalBytes,
    };
  }
}
