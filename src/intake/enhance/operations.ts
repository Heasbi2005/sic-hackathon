/**
 * src/intake/enhance/operations.ts — the four corrections, as pure pixel functions.
 *
 * Each one is a *shape-preserving* operation on luminance. None of them reads a
 * digit, guesses a digit, or infers text: they change contrast, geometry and local
 * threshold only. That matters because a correction that "improves" a 5 into a 6 is
 * not a correction, it is a fabricated invoice line.
 *
 * Order matters, and it is fixed by `planVariants`, not by these functions:
 * illumination is corrected *before* rotation (the gradient is in image space, and
 * rotating first smears it), and thresholding comes last.
 */

import { integralImages, windowSum, type GrayImage } from './gray';

/**
 * CLAHE — Contrast Limited Adaptive Histogram Equalisation.
 *
 * Global normalise (what Phase 0 did) has one histogram for the whole page, so a
 * receipt lit from the left gets its shadow lifted *and* its bright side blown out.
 * CLAHE equalises per tile instead, and clips the histogram at `clipLimit` before
 * redistributing, which is what stops it amplifying paper grain into fake ink.
 *
 * Defaults: 8×8 tiles, clip 2.5 — the usual starting point for document text.
 */
export interface ClaheOptions {
  tiles?: number;
  clipLimit?: number;
}

export function clahe(image: GrayImage, options: ClaheOptions = {}): GrayImage {
  const tiles = Math.max(2, Math.min(16, Math.round(options.tiles ?? 8)));
  const clipLimit = Math.max(0.5, options.clipLimit ?? 2.5);
  const { width, height } = image;
  const tileWidth = Math.ceil(width / tiles);
  const tileHeight = Math.ceil(height / tiles);
  const maps: Uint8Array[] = [];

  for (let ty = 0; ty < tiles; ty += 1) {
    for (let tx = 0; tx < tiles; tx += 1) {
      const x0 = tx * tileWidth;
      const y0 = ty * tileHeight;
      const x1 = Math.min(width, x0 + tileWidth);
      const y1 = Math.min(height, y0 + tileHeight);
      const bins = new Float64Array(256);
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          bins[image.data[y * width + x]] += 1;
          count += 1;
        }
      }
      // Clip and redistribute the excess evenly: this is the "contrast limited"
      // part, and it is the difference between a lifted shadow and amplified grain.
      const limit = Math.max(1, (clipLimit * count) / 256);
      let excess = 0;
      for (let v = 0; v < 256; v += 1) {
        if (bins[v] > limit) {
          excess += bins[v] - limit;
          bins[v] = limit;
        }
      }
      const spread = excess / 256;
      let cumulative = 0;
      const map = new Uint8Array(256);
      for (let v = 0; v < 256; v += 1) {
        cumulative += bins[v] + spread;
        map[v] = Math.max(0, Math.min(255, Math.round((cumulative / Math.max(1, count)) * 255)));
      }
      maps.push(map);
    }
  }

  // Bilinear blend between neighbouring tile maps removes the tile seams, which
  // would otherwise look like grid lines to a binariser.
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const gy = Math.min(tiles - 1, Math.max(0, (y + 0.5) / tileHeight - 0.5));
    const ty0 = Math.floor(gy);
    const ty1 = Math.min(tiles - 1, ty0 + 1);
    const fy = gy - ty0;
    for (let x = 0; x < width; x += 1) {
      const gx = Math.min(tiles - 1, Math.max(0, (x + 0.5) / tileWidth - 0.5));
      const tx0 = Math.floor(gx);
      const tx1 = Math.min(tiles - 1, tx0 + 1);
      const fx = gx - tx0;
      const value = image.data[y * width + x];
      const top = maps[ty0 * tiles + tx0][value] * (1 - fx) + maps[ty0 * tiles + tx1][value] * fx;
      const bottom = maps[ty1 * tiles + tx0][value] * (1 - fx) + maps[ty1 * tiles + tx1][value] * fx;
      data[y * width + x] = Math.round(top * (1 - fy) + bottom * fy);
    }
  }
  return { width, height, data };
}

/**
 * Illumination flattening: subtract a heavily blurred copy of the page.
 *
 * A shadow is low-frequency; print is high-frequency. Dividing the image by its own
 * blurred version (a homomorphic filter) makes paper luminance roughly constant
 * across the frame, which is exactly what an adaptive binariser needs to choose one
 * threshold for the whole sheet.
 */
export function flattenIllumination(image: GrayImage, radius?: number): GrayImage {
  const { width, height, data } = image;
  const r = Math.max(4, Math.round(radius ?? Math.max(width, height) / 24));
  const table = integralImages(image);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const local = windowSum(table.sum, table.stride, x0, y0, x1, y1) / area;
      // Additive correction, clamped: multiplicative division by a near-zero local
      // mean would turn a black shadow into white paper with white text on it.
      const corrected = data[y * width + x] - local + 128;
      out[y * width + x] = Math.max(0, Math.min(255, Math.round(corrected)));
    }
  }
  return { width, height, data: out };
}

/**
 * Adaptive (local-mean) threshold → 1-bit image, stored as 0/255 luminance.
 *
 * A global Otsu threshold fails on every receipt that has a shadow: it is one
 * number for two different exposures. The local version compares each pixel to the
 * mean of its neighbourhood minus a constant, which tracks the shadow.
 *
 * `c` is that constant. Higher = more pixels classified as paper = thinner, cleaner
 * strokes but a risk of eating faint digits. 10 is the OpenCV starting default.
 */
export function adaptiveThreshold(image: GrayImage, options: { radius?: number; c?: number } = {}): GrayImage {
  const { width, height, data } = image;
  const r = Math.max(3, Math.round(options.radius ?? Math.max(8, Math.min(width, height) / 40)));
  const c = options.c ?? 10;
  const table = integralImages(image);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const local = windowSum(table.sum, table.stride, x0, y0, x1, y1) / area;
      out[y * width + x] = data[y * width + x] < local - c ? 0 : 255;
    }
  }
  return { width, height, data: out };
}

/**
 * Rotate by an arbitrary angle, filling uncovered corners with paper white.
 *
 * Bilinear sampling with the paper fill is deliberate: a black fill would become a
 * huge dark region that every binariser reads as ink. The undershoot is clamped so
 * bilinear ringing cannot create dark haloes around strokes.
 */
export function rotate(image: GrayImage, degrees: number, fill = 255): GrayImage {
  if (!degrees || Math.abs(degrees) < 0.01) return image;
  const { width, height, data } = image;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const out = new Uint8Array(width * height);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Inverse mapping: which source pixel lands here.
      const dx = x - cx;
      const dy = y - cy;
      const sx = cos * dx + sin * dy + cx;
      const sy = -sin * dx + cos * dy + cy;
      if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) {
        out[y * width + x] = fill;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const value =
        data[y0 * width + x0] * (1 - fx) * (1 - fy) +
        data[y0 * width + x1] * fx * (1 - fy) +
        data[y1 * width + x0] * (1 - fx) * fy +
        data[y1 * width + x1] * fx * fy;
      out[y * width + x] = Math.max(0, Math.min(255, Math.round(value)));
    }
  }
  return { width, height, data: out };
}

/**
 * Box blur. Used by the quality fixtures and by `unsharp`'s low-pass, never as a
 * "correction": blurring is what we are trying to recover FROM.
 */
export function boxBlur(image: GrayImage, radius = 1): GrayImage {
  const r = Math.max(1, Math.round(radius));
  const { width, height, data } = image;
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        for (let dx = -r; dx <= r; dx += 1) {
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          sum += data[sy * width + sx];
          count += 1;
        }
      }
      out[y * width + x] = Math.round(sum / Math.max(1, count));
    }
  }
  return { width, height, data: out };
}

/**
 * Unsharp mask, limited to what is actually there.
 *
 * This sharpens existing edges; it cannot recover ink that was never captured. The
 * quality report decides whether to call it at all — sharpening a blurred photo
 * mostly amplifies its grain, which then reads as punctuation.
 */
export function unsharp(image: GrayImage, options: { amount?: number; radius?: number } = {}): GrayImage {
  const amount = options.amount ?? 0.6;
  const { width, height, data } = image;
  // A small box blur is the low-pass here: at glyph scale that is all the detail
  // there is, and an integral table would cost more than it saves.
  const r = Math.max(1, Math.round(options.radius ?? 1));
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        for (let dx = -r; dx <= r; dx += 1) {
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          sum += data[sy * width + sx];
          count += 1;
        }
      }
      const local = sum / Math.max(1, count);
      const value = data[y * width + x] + amount * (data[y * width + x] - local);
      out[y * width + x] = Math.max(0, Math.min(255, Math.round(value)));
    }
  }
  return { width, height, data: out };
}
