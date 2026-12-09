/**
 * src/intake/enhance/apply.ts — the plan's operations, applied in order.
 *
 * This is where the ordering decision lives, and it is not arbitrary:
 *
 *   1. **deskew first.** A rotation resamples the whole plane; doing it after
 *      illumination correction would rotate a gradient that is already gone, and
 *      doing it after thresholding would resample pure black/white and fill the
 *      gaps with mid-greys that no binariser expects.
 *   2. **illumination before CLAHE.** CLAHE equalises per tile; if one side of the
 *      sheet is 90 levels darker, the tiles on that side describe a different
 *      exposure and the seams between them become visible bands. Flatten first so
 *      every tile describes the same paper.
 *   3. **CLAHE before threshold.** Local equalisation raises the gap between thin
 *      print and paper; thresholding a low-contrast page just relocates the problem.
 *   4. **threshold last**, and never followed by another filter.
 *
 * The functions themselves are pure and take/return `GrayImage`, so this file is
 * trivially testable and the same sequence can be run in a browser worker later.
 */

import type { GrayImage } from './gray';
import {
  adaptiveThreshold,
  clahe,
  flattenIllumination,
  rotate,
  unsharp,
  upscale,
} from './operations';
import type { VariantOperation, VariantPlan } from './plan';
import type { QualityReport } from './quality';
import { grayFromRaw, integralImages, type Integral } from './gray';

export interface ApplyOptions {
  /** Skew to correct, in degrees, as reported by `estimateSkew`. */
  skewDeg?: number | null;
  /**
   * Sharpening is never applied by default. On a soft photo it turns grain into
   * punctuation, and the quality report already told the user to re-shoot.
   */
  sharpen?: boolean;
  /**
   * Integer enlargement for the `upscale` operation, measured from a previous read.
   * See `upscaleFactorFor`; 1 means the text is already tall enough.
   */
  upscaleFactor?: number;
}

/** Apply one variant's operations to a grayscale plane. */
export function applyVariant(image: GrayImage, plan: VariantPlan, options: ApplyOptions = {}, report?: QualityReport): GrayImage {
  let current = image;
  for (const operation of plan.operations) {
    current = applyOperation(current, operation, options, report);
  }
  return current;
}

function applyOperation(
  image: GrayImage,
  operation: VariantOperation,
  options: ApplyOptions,
  report?: QualityReport,
): GrayImage {
  switch (operation) {
    case 'deskew': {
      const angle = options.skewDeg ?? report?.skewDeg ?? null;
      // Below the negligible threshold, rotating costs resampling and buys nothing.
      if (angle === null || Math.abs(angle) < 0.6) return image;
      return rotate(image, angle);
    }
    case 'upscale': {
      // The factor must come from a measurement of the *read*, never from a guess
      // about the image: `options.upscaleFactor` is supplied by the cascade after it
      // has word boxes to measure. Mode 'upscale' also implies re-sharpening, since
      // interpolated strokes are exactly what loses a decimal point.
      const factor = options.upscaleFactor ?? 1;
      return factor > 1 ? upscale(image, { factor }) : image;
    }
    case 'illumination':
      return flattenIllumination(image);
    case 'clahe':
      return clahe(image);
    case 'binarize':
      return adaptiveThreshold(image);
    case 'sharpen':
      return options.sharpen ? unsharp(image, { amount: 0.5, radius: 1 }) : image;
    case 'original':
    default:
      return image;
  }
}

/** Bytes per pixel a `GrayImage` occupies, for the pipeline's size accounting. */
export const GRAY_BYTES_PER_PIXEL = 1;

export function grayByteLength(image: GrayImage): number {
  return image.data.length * GRAY_BYTES_PER_PIXEL;
}

/**
 * Re-exported so a caller that only has raw channels can build the plane without
 * importing `gray.ts` as well. One import per call site.
 */
export function planeFromRaw(raw: Uint8Array, width: number, height: number): GrayImage {
  return grayFromRaw(raw, width, height);
}

export type { Integral };
export { integralImages };
