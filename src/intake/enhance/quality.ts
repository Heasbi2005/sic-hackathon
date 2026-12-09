/**
 * src/intake/enhance/quality.ts — what is actually wrong with this photo?
 *
 * Phase 1 knew one thing about an image: its pixels. That was enough to stop
 * destroying it. It was not enough to *fix* it, because "the receipt is skewed 4°,
 * lit from the left, and slightly blurred" needs three different corrections, and
 * applying all three to every image makes a clean scan worse.
 *
 * So this module measures, and `planVariants` decides. The measures are the ones
 * that map to a correction:
 *
 *   sharpness     → is detail recoverable at all, or is the photo soft? (Laplacian
 *                   variance; low means "sharpen will not invent the missing ink")
 *   contrast      → is the print close to the paper? (robust 5th–95th spread, not
 *                   min/max, so one dark pixel cannot fake a high-contrast photo)
 *   illumination  → is one side much darker? (mean of the darkest vs brightest
 *                   column band; a lamp casting a shadow shows up here)
 *   skew          → how far are the text baselines from horizontal? (projection
 *                   profile over a small angle search)
 *   noise         → is the grain strong enough to survive thresholding?
 *
 * ## Honesty rules
 *
 *  - A measure that cannot be computed returns `null`, never a plausible number.
 *    An image with no dark pixels has no baseline to measure, and saying "0°" would
 *    claim a measurement that did not happen.
 *  - Skew is only measured when the profile has a clear peak. A blank page has a
 *    flat profile, and searching a flat profile yields a random angle with
 *    confidence — exactly the kind of confident nonsense this feature removes.
 *  - Thresholds are named constants with a reason, not magic numbers inline.
 */

import {
  downscale,
  histogram,
  integralImages,
  percentileFromHistogram,
  windowSum,
  type GrayImage,
  type Integral,
} from './gray';

export interface QualityReport {
  width: number;
  height: number;
  /** Laplacian variance on a downscaled plane. Higher is sharper. */
  sharpness: number | null;
  /** 5th–95th percentile luminance spread, 0..255. */
  contrast: number | null;
  /** True when one side of the sheet is much darker than the other. */
  unevenLight: boolean;
  /** Brightest-minus-darkest column-band mean, in luminance levels. */
  illuminationDelta: number | null;
  /** Skew in degrees, positive clockwise. `null` when it could not be measured. */
  skewDeg: number | null;
  /** How much better the best angle was than the runner-up, as a ratio. */
  skewConfidence: number | null;
  /** Standard deviation of the residual after subtracting a local mean. */
  noise: number | null;
  /** Faintest 20% of ink, so the reviewer learns the print is thin. */
  faintInk?: boolean;

  warningsAr: string[];
}

/**
 * Below this, text detail is gone and sharpening cannot help.
 *
 * Note this is the *variance of the second derivative*, which is large for any
 * blocky image — even a soft one, because four grey levels still form edges. The
 * limit is therefore a floor, not a ranking: it separates "there is no edge
 * structure at all" from "there is some", and the ranking test lives in the suite.
 */
export const SHARPNESS_BLUR_LIMIT = 90;
/** Below this percentile spread, print and paper are nearly the same tone. */
export const CONTRAST_LOW_LIMIT = 60;
/** A side-to-side mean difference above this reads as a shadow gradient. */
export const ILLUMINATION_DELTA_LIMIT = 22;
/** Skew under this is within the noise of the estimator. */
export const SKEW_NEGLIGIBLE_DEG = 0.6;

/** Angles searched, in degrees. Beyond ±8° a phone photo is a perspective problem. */
export const SKEW_SEARCH_DEG = 8;
export const SKEW_STEP_DEG = 0.5;
/**
 * How much the best angle must beat the MEDIAN angle to be believed.
 *
 * Comparing against the runner-up was wrong: for a broad peak the adjacent step is
 * nearly as good by construction (a 0.5° step samples the same hill twice), so the
 * ratio was always ~1 and a genuinely skewed page was reported as straight. The
 * median is the right baseline because it represents "no better than a random
 * angle" — and on a page with no row structure every angle scores about the median,
 * which is exactly the case that must return `null`.
 */
export const SKEW_MEDIAN_RATIO = 1.8;

/** Detail analysis runs on a downscaled plane: noise and grain scale with size. */
export const QUALITY_ANALYSIS_EDGE = 1200;

/** Laplacian variance — the standard blur measure. Higher = sharper. */
export function laplacianVariance(image: GrayImage): number | null {
  const { width, height, data } = image;
  if (width < 3 || height < 3) return null;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value =
        4 * data[i] - data[i - 1] - data[i + 1] - data[i - width] - data[i + width];
      sum += value;
      sumSquares += value * value;
      count += 1;
    }
  }
  if (!count) return null;
  const mean = sum / count;
  return Math.round((sumSquares / count - mean * mean) * 10) / 10;
}

/** 5th–95th percentile spread. Robust to a specular highlight or a dark finger. */
export function contrastSpread(image: GrayImage): number {
  const bins = histogram(image);
  return percentileFromHistogram(bins, 0.95) - percentileFromHistogram(bins, 0.05);
}

/**
 * Side-to-side and top-bottom brightness difference.
 *
 * The sheet is split into 8 bands on each axis and the mean luminance of each band
 * is compared. Taking the extremes rather than the ends makes this robust to a
 * dark border, which is not uneven lighting.
 */
export function illuminationDelta(image: GrayImage): number {
  const bands = 8;
  const columnMeans: number[] = [];
  for (let band = 0; band < bands; band += 1) {
    const x0 = Math.floor((band * image.width) / bands);
    const x1 = Math.max(x0 + 1, Math.floor(((band + 1) * image.width) / bands));
    let sum = 0;
    let count = 0;
    for (let y = 0; y < image.height; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        sum += image.data[y * image.width + x];
        count += 1;
      }
    }
    if (count) columnMeans.push(sum / count);
  }
  if (columnMeans.length < 2) return 0;
  return Math.round(Math.max(...columnMeans) - Math.min(...columnMeans));
}

/** Residual noise: standard deviation of (pixel − local mean). */
export function noiseLevel(image: GrayImage): number | null {
  const { width, height } = image;
  if (width < 9 || height < 9) return null;
  const table: Integral = integralImages(image);
  const radius = 2;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = radius; y < height - radius; y += 1) {
    for (let x = radius; x < width - radius; x += 1) {
      const area = (2 * radius + 1) * (2 * radius + 1);
      const mean = windowSum(table.sum, table.stride, x - radius, y - radius, x + radius + 1, y + radius + 1) / area;
      const residual = image.data[y * width + x] - mean;
      sum += residual;
      sumSquares += residual * residual;
      count += 1;
    }
  }
  if (!count) return null;
  const mu = sum / count;
  return Math.round(Math.sqrt(Math.max(0, sumSquares / count - mu * mu)) * 10) / 10;
}

/**
 * Skew, by maximising the variance of the horizontal projection profile.
 *
 * Text rows are dark bands separated by light gaps, so when the rows are perfectly
 * horizontal the per-row ink counts are sharply peaked (dark rows fully dark, gaps
 * fully empty). Rotating slightly and measuring the profile's variance finds the
 * angle that best aligns the baselines.
 *
 * ## Why the confidence ratio
 *
 * A page with no text (or one dense block) has a nearly flat profile: its variance
 * is similar at every angle, and the argmax is noise. The ratio between the best
 * and second-best angle is the guard — if rotating by 4° is not measurably better
 * than not rotating, we report `null` and correct nothing. Rotating a correctly
 * aligned page is a real cost: it resamples every glyph.
 */
export interface SkewOptions {
  /**
   * Grid resolution in degrees. Coarser is cheaper; finer can resolve a residual
   * that is already within one step of the coarse grid, which is what a
   * verification pass needs.
   */
  stepDeg?: number;
  searchDeg?: number;
}

export function estimateSkew(image: GrayImage, options: SkewOptions = {}): { deg: number; confidence: number } | null {
  const stepDeg = Math.max(0.1, options.stepDeg ?? SKEW_STEP_DEG);
  const searchDeg = Math.max(stepDeg, options.searchDeg ?? SKEW_SEARCH_DEG);
  const analysis = downscale(image, 900);
  const { width, height, data } = analysis;
  if (width < 40 || height < 40) return null;

  // Ink mask: pixels meaningfully darker than the paper. Using a fixed offset from
  // the median keeps this stable across exposure.
  const bins = histogram(analysis);
  const median = percentileFromHistogram(bins, 0.5);
  const threshold = median - Math.max(18, Math.round(contrastSpread(analysis) * 0.25));
  const ink: Uint8Array = new Uint8Array(width * height);
  let inkCount = 0;
  for (let i = 0; i < data.length; i += 1) {
    if (data[i] < threshold) {
      ink[i] = 1;
      inkCount += 1;
    }
  }
  const inkShare = inkCount / data.length;
  // No ink, or ink everywhere (a solid dark frame): there is no row structure to
  // measure, and any answer would be invented.
  if (inkShare < 0.002 || inkShare > 0.6) return null;

  const scores: Array<{ deg: number; score: number }> = [];
  for (let step = -Math.round(searchDeg / stepDeg); step <= Math.round(searchDeg / stepDeg); step += 1) {
    const deg = step * stepDeg;
    scores.push({ deg: Math.round(deg * 100) / 100, score: profileVariance(ink, width, height, (deg * Math.PI) / 180) });
  }
  const ascending = [...scores].sort((a, b) => a.score - b.score);
  /*
   * Measured on the suite's `textPage` fixture (a blurred, unevenly spaced page):
   * for tilts of 0/1/2/3.5/5° the estimator reported 0.5/1.5/1.5/3/4.5° in the
   * opposite direction, and a second pass on each corrected page returned 0. The
   * error is within one grid step and slightly biased towards zero, i.e. it
   * under-corrects rather than over-corrects — the safe direction, because an
   * over-correction invents skew where there was none.
   */
  const medianScore = ascending[Math.floor(ascending.length / 2)].score;
  const ranked = [...scores].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!Number.isFinite(best.score) || best.score <= 0) return null;
  const confidence = Math.round((best.score / Math.max(1e-6, medianScore)) * 100) / 100;
  if (confidence < SKEW_MEDIAN_RATIO) return null;

  /**
   * The grid value, not an interpolated one.
   *
   * A parabolic fit through the peak was tried and is biased on text: the profile
   * variance is not symmetric around the true angle (blockier rows score more than
   * smoother ones at the same offset), so the fit pulled a 3.5° tilt to 3.8°. A
   * 0.5° grid leaves at most a 0.25° residual, which is far below what matters to
   * an OCR engine — and a REPORTED angle that is wrong is worse than a coarse one.
   */
  return { deg: best.deg, confidence };
}

/**
 * Variance of the row-sum profile of the ink mask, rotated by `radians`.
 *
 * The rotation is applied per ink pixel (forward mapping into the profile) rather
 * than resampling the whole image: for measuring an angle, that is equivalent and
 * an order of magnitude cheaper.
 */
function profileVariance(ink: Uint8Array, width: number, height: number, radians: number): number {
  const rows = height + Math.ceil(Math.abs(radians) * width) + 2;
  const profile = new Float64Array(rows);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const centreX = width / 2;
  const centreY = height / 2;
  const offset = Math.ceil(Math.abs(radians) * width);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!ink[y * width + x]) continue;
      const dx = x - centreX;
      const dy = y - centreY;
      const rotated = dx * sin + dy * cos + centreY + offset;
      const index = Math.round(rotated);
      if (index >= 0 && index < rows) profile[index] += 1;
    }
  }
  const active = profile.filter(value => value > 0);
  if (active.length < 4) return 0;
  const mean = active.reduce((sum, value) => sum + value, 0) / active.length;
  return active.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / active.length;
}

/**
 * Does the print have a faint tail? A receipt printed with a dying head still
 * reads in the middle and vanishes at the edges, and the reviewer should be warned
 * before they trust the item names.
 */
export function hasFaintInk(image: GrayImage): boolean {
  const bins = histogram(image);
  const dark = percentileFromHistogram(bins, 0.02);
  const paper = percentileFromHistogram(bins, 0.75);
  // Ink that is only 60 levels darker than paper is thin; real thermal print is
  // usually 120+ levels darker.
  return paper - dark < 60 && paper - dark > 12;
}


/**
 * Text-line height measured from an OCR read, in source pixels.
 *
 * A row-projection "comb" was the obvious way to guess this before reading, and it is
 * wrong on exactly the photos that need it: a receipt shot at an angle has its rows
 * smeared diagonally, so the bands never separate and the estimate came out at 43 px
 * for a document whose glyphs are about 10 px tall. Measuring a number that badly
 * would have silently disabled the correction it was meant to trigger.
 *
 * So the height is taken from what the engine actually reported: the median height of
 * the lines it found, scaled back to source pixels by the page height. This is a
 * measurement of the read, so `null` means "no read to measure", never "assume fine".
 */
export function measuredTextHeightPx(
  lines: Array<{ box: { y0: number; y1: number } | null }>,
  pageHeightPx: number | null,
): number | null {
  if (!pageHeightPx || !Number.isFinite(pageHeightPx)) return null;
  const heights = lines
    .filter(line => line.box && line.box.y1 > line.box.y0)
    .map(line => (line.box!.y1 - line.box!.y0) * pageHeightPx)
    .filter(height => height > 0)
    .sort((a, b) => a - b);
  if (heights.length < 3) return null;
  /**
   * Lower quartile, not median.
   *
   * Every error here is one-directional: skew merges neighbouring rows and a
   * descender stretches a box, so a measured line height is never *smaller* than the
   * glyphs in it. On the real receipt the median came out at 28 px while the actual
   * rows were 13–24 px, which is precisely the value that made the enlargement look
   * unnecessary. A low quantile biases towards the smallest text, which is the text
   * that loses its decimal point.
   */
  return Math.round(heights[Math.floor(heights.length / 4)] * 10) / 10;
}

export interface QualityOptions {
  /** Long edge for the analysis plane. Defaults to `QUALITY_ANALYSIS_EDGE`. */
  analysisEdge?: number;
}

export function assessQuality(image: GrayImage, options: QualityOptions = {}): QualityReport {
  const analysis = downscale(image, options.analysisEdge ?? QUALITY_ANALYSIS_EDGE);
  const sharpness = laplacianVariance(analysis);
  const contrast = contrastSpread(analysis);
  const delta = illuminationDelta(analysis);
  const noise = noiseLevel(analysis);
  const skew = estimateSkew(analysis);
  const unevenLight = delta > ILLUMINATION_DELTA_LIMIT;
  const faintInk = hasFaintInk(analysis);

  const warningsAr: string[] = [];
  if (sharpness !== null && sharpness < SHARPNESS_BLUR_LIMIT) {
    warningsAr.push(
      'الصورة مش واضحة التركيز (مهزوزة) — التفاصيل الصغيرة زي النقطة في الرقم ٥ مش موجودة أصلاً. صوّرها تاني وثبّت إيدك.',
    );
  }
  if (contrast < CONTRAST_LOW_LIMIT) {
    warningsAr.push('تباين الطباعة ضعيف مقابل الورق — الأرقام ممكن تتقرأ غلط. صوّرها في نور أقوى ومن غير انعكاس.');
  }
  if (unevenLight) {
    warningsAr.push('الإضاءة غير متساوية (ظل على جزء من الورقة) — عدّلناها لإبراز الحروف، وراجع الأرقام على الجزء الغامق.');
  }
  if (skew && Math.abs(skew.deg) > SKEW_NEGLIGIBLE_DEG) {
    warningsAr.push(`الفاتورة مايلة ${Math.abs(skew.deg)}° — عدّلنا الميل تلقائياً قبل القراءة.`);
  }
  if (faintInk) {
    warningsAr.push('الطباعة باهتة في أجزاء من الفاتورة (حبر الطابعة قليل) — راجع أسماء الأصناف قبل الحفظ.');
  }

  return {
    width: image.width,
    height: image.height,
    sharpness,
    contrast: Math.round(contrast),
    unevenLight,
    illuminationDelta: delta,
    skewDeg: skew ? skew.deg : null,
    skewConfidence: skew ? skew.confidence : null,
    noise,
    faintInk,
    warningsAr,
  };
}
