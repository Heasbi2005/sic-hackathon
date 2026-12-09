/**
 * src/intake/enhance/gray.ts — the one representation every image algorithm here
 * agrees on.
 *
 * ## Why a luminance plane and not an image library
 *
 * Deskew, CLAHE and adaptive thresholding are *pixel algorithms*, not codec
 * operations. Expressing them over a plain `{ width, height, data }` grayscale
 * buffer buys three things:
 *
 *  1. they are pure functions — testable against a synthetic image with a known
 *     answer, with no native dependency and no fixture JPEG to rot;
 *  2. the same code runs whether the pixels came from `sharp`, from a browser
 *     canvas, or from a test that drew them by hand;
 *  3. a deployment without `sharp` still gets the *planning* half (quality
 *     assessment, variant selection) from the dimensions it can sniff.
 *
 * The only thing that needs a codec is turning a JPEG into this buffer and back,
 * and that lives at the edge (`server/intake/imageEnhance.ts`).
 */

export interface GrayImage {
  width: number;
  height: number;
  /** Luminance, 0..255, row-major, length === width * height. */
  data: Uint8Array;
}

/** Rec. 601 luma. Cheap, and the standard choice for text legibility work. */
export function grayFromRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 1, p += 4) {
    data[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
  }
  return { width, height, data };
}

/** Build a plane from raw 8-bit grey bytes (what `sharp().greyscale().raw()` gives). */
export function grayFromRaw(raw: Uint8Array, width: number, height: number): GrayImage {
  if (raw.length === width * height) return { width, height, data: raw };
  // A producer that handed us 4 channels is a bug at the edge; take the first.
  const data = new Uint8Array(width * height);
  const stride = Math.max(1, Math.floor(raw.length / (width * height)));
  for (let i = 0; i < data.length; i += 1) data[i] = raw[i * stride];
  return { width, height, data };
}

/**
 * Box-filter downscale. Averaging (not nearest-neighbour) matters: it is what
 * removes sensor grain before we measure sharpness, so a noisy-but-sharp photo
 * is not scored as blurred.
 */
export function downscale(image: GrayImage, maxEdge: number): GrayImage {
  const longEdge = Math.max(image.width, image.height);
  if (longEdge <= maxEdge) return image;
  const scale = maxEdge / longEdge;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8Array(width * height);
  const xRatio = image.width / width;
  const yRatio = image.height / height;
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.floor(y * yRatio);
    const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((y + 1) * yRatio)));
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.floor(x * xRatio);
      const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((x + 1) * xRatio)));
      let sum = 0;
      let count = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          sum += image.data[sy * image.width + sx];
          count += 1;
        }
      }
      data[y * width + x] = count ? Math.round(sum / count) : 0;
    }
  }
  return { width, height, data };
}

export function histogram(image: GrayImage): Uint32Array {
  const bins = new Uint32Array(256);
  for (let i = 0; i < image.data.length; i += 1) bins[image.data[i]] += 1;
  return bins;
}

/** The value at percentile `p` (0..1), from a 256-bin histogram. */
export function percentileFromHistogram(bins: Uint32Array, p: number): number {
  const total = bins.reduce((sum, count) => sum + count, 0);
  if (!total) return 0;
  const target = Math.min(total - 1, Math.max(0, Math.round(total * p)));
  let seen = 0;
  for (let value = 0; value < 256; value += 1) {
    seen += bins[value];
    if (seen > target) return value;
  }
  return 255;
}

/** Otsu's threshold: the split that maximises between-class variance. */
export function otsuThreshold(image: GrayImage): number {
  const bins = histogram(image);
  const total = image.data.length;
  if (!total) return 128;
  let sum = 0;
  for (let v = 0; v < 256; v += 1) sum += v * bins[v];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let bestVariance = -1;
  for (let v = 0; v < 256; v += 1) {
    weightB += bins[v];
    if (!weightB) continue;
    const weightF = total - weightB;
    if (!weightF) break;
    sumB += v * bins[v];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const variance = weightB * weightF * (meanB - meanF) * (meanB - meanF);
    if (variance > bestVariance) {
      bestVariance = variance;
      best = v;
    }
  }
  /**
   * `best` is the last level of the dark class, so the threshold sits one level
   * above it. Returning `best` itself would classify every pixel at exactly that
   * level as paper — a one-level error that turns a solid dark band into a light
   * one, which is precisely how a binarised receipt loses its last digit.
   */
  return Math.min(255, best + 1);
}

/**
 * Summed-area tables of intensity and intensity², for O(1) window statistics.
 * Size is (width+1)*(height+1) with a zero border, so every window query is
 * four lookups and no bounds checks.
 */
export interface Integral {
  sum: Float64Array;
  square: Float64Array;
  stride: number;
}

export function integralImages(image: GrayImage): Integral {
  const stride = image.width + 1;
  const sum = new Float64Array(stride * (image.height + 1));
  const square = new Float64Array(stride * (image.height + 1));
  for (let y = 0; y < image.height; y += 1) {
    let rowSum = 0;
    let rowSquare = 0;
    for (let x = 0; x < image.width; x += 1) {
      const value = image.data[y * image.width + x];
      rowSum += value;
      rowSquare += value * value;
      sum[(y + 1) * stride + (x + 1)] = sum[y * stride + (x + 1)] + rowSum;
      square[(y + 1) * stride + (x + 1)] = square[y * stride + (x + 1)] + rowSquare;
    }
  }
  return { sum, square, stride };
}

/** Window sum over the inclusive rectangle, clipped to the image. */
export function windowSum(table: Float64Array, stride: number, x0: number, y0: number, x1: number, y1: number): number {
  return table[y1 * stride + x1] - table[y0 * stride + x1] - table[y1 * stride + x0] + table[y0 * stride + x0];
}
