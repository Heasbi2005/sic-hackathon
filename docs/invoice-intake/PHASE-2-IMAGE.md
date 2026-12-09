# Invoice Intelligence Engine — Phase 2 report: the image

**Scope:** measure what is wrong with a photo, correct only what is measurably wrong,
and send the original alongside any correction. No DB migration, no new posting path,
no accuracy claim.

Phase 1 stopped the pipeline from destroying evidence. It could not *fix* anything:
the single correction it applied (grayscale + normalise) was applied to every image,
which is why a clean scan and a shadowed receipt got the same treatment.

## 1. What Phase 2 adds

| Module | Responsibility |
|---|---|
| `src/intake/enhance/gray.ts` | the luminance plane, box downscale, from-scratch Otsu, integral images |
| `src/intake/enhance/quality.ts` | sharpness, contrast, uneven light, skew, noise, faint ink — each with a refusal mode |
| `src/intake/enhance/operations.ts` | CLAHE, illumination flattening, adaptive threshold, rotation, unsharp, box blur |
| `src/intake/enhance/plan.ts` | `planVariants`: which corrections this photo needs, capped at 3 images |
| `src/intake/enhance/apply.ts` | the ordering: deskew → illumination → CLAHE → threshold |
| `server/intake/imageEnhance.ts` | the codec edge (`sharp`), variant encoding, stored projection |

All of `src/intake/enhance/*` is **pure**: a plane in, a plane out, no I/O, no native
dependency, no clock. Only `server/intake/imageEnhance.ts` touches a JPEG.

## 2. Decisions, and the measurements behind them

### The original is always one of the variants

Established in Phase 1 for downscaling, kept for every correction. `planVariants`
always emits `original` first and sets `requiresOriginalToo` whenever any correction
runs. A correction that could change a printed digit must be *compared against* the
uncorrected image, not replace it.

### Corrections are chosen, not applied

| Measurement | Threshold | Correction it enables |
|---|---|---|
| sharpness (Laplacian variance) | `< 90` | none — sharpening a blurred photo invents punctuation; the user is told to re-shoot |
| contrast (5th–95th percentile spread) | `< 60` | CLAHE |
| illumination (darkest vs brightest band mean) | `> 22` levels | flatten, then CLAHE |
| skew (projection-profile variance) | `> 0.6°` and confidence `> 1.8×` the median | rotate |
| faint ink | print < 60 levels darker than paper | binarised variant, **only** combined with low contrast or uneven light |

A clean page gets one variant — the original — and no work. The tests assert this, so
a future change cannot quietly start "enhancing" every upload.

### Skew is refused when it cannot be measured

The estimator searches ±8° in 0.5° steps and scores each angle by the variance of the
row-ink projection. It returns `null` — correct nothing — when:

- there is effectively no ink (`< 0.2%`) or the frame is mostly ink (`> 60%`);
- the best angle does not beat the **median** angle by 1.8×.

Two wrong versions were written and thrown away, both recorded in the code:

1. **Runner-up comparison.** Comparing the winner to the adjacent 0.5° sample always
   gave a ratio near 1, because a 0.5° step samples the same hill twice. Every real
   tilt was reported as straight.
2. **Parabolic peak refinement.** Fitting a parabola through the peak pulled a 3.5°
   tilt to 3.8°, because the score is not symmetric around the true angle — blockier
   rows score higher at the same offset. A coarse angle that is right beats a fine
   angle that is wrong, so the grid value is reported.

Verified behaviour on a blurred, unevenly spaced page: tilts of 0°/1°/2°/3.5°/5° are
reported as 0.5°/1.5°/1.5°/3°/4.5° in the straightening direction, and a second pass on
each corrected page returns 0°. The error is within one grid step and biased towards
under-correcting, which is the safe direction.

### Encoding is chosen by content

Measured, not assumed: a corrected *photo* written as PNG was **401 KB against 41 KB**
as JPEG — a 10× payload on a phone connection for quality far beyond what a recogniser
resolves. Corrected photos are therefore JPEG (`quality 92`, 4:4:4, no chroma smear on
thin strokes); binarised pages are PNG, because JPEG ringing around pure black/white
strokes creates grey haloes that read as punctuation.

### `sharp` is a declared dependency, not a hidden one

`sharp` is now in `dependencies`. It is still **optional at runtime**: a build without
it decodes nothing, measures nothing, and sends the original — which is reported as a
warning, never as a failed document. Three states, all explicit:

| State | `engine` | `degraded` | What the reviewer sees |
|---|---|---|---|
| codec present, image decoded | `sharp` | `false` | measurements + the corrected copy if one was planned |
| codec absent | `passthrough` | `true` / `no_image_codec` | "the server could not adjust the image; it was read as-is" |
| codec present, bytes undecodable | `sharp` | `true` / `decode_failed` | same, and support sees the real reason |

## 3. What reaches the user

- `ImageQualityPanel` in `src/pages/InvoiceIntakePage.tsx`: sharpness, print contrast,
  tilt, lighting and ink strength, each in the shop owner's words, with a single
  verdict line. A clean photo says one sentence and shows no numbers.
- When a corrected copy was the one that produced a winning OCR read, the extraction
  says so: «النسخة المعدّلة من الصورة هي التي قُرئت بنجاح… المشكلة كانت في التصوير».
- The measurements are stored on the document as `imageQuality` (numbers only). The
  image itself stays in storage under its own key; no pixel data is copied into records.

## 4. What this does NOT do

- **No perspective correction.** A page photographed at an angle needs a quadrilateral
  corner estimate; rotation alone cannot undo it. Phase 4 at the earliest.
- **No benchmark.** Still no labelled sample of real receipts, so no recognition rate is
  claimed. The thresholds above are documented priors, not tuned values.
- **No debayering/denoise beyond a box blur** — a real denoiser needs a proper filter
  and a benchmark to justify it.
- **`sharp` in the browser bundle**: no. The pure half is browser-safe; the codec edge is
  server-only by construction.

## 5. Verification

```
npm test → unit 361 · supabase 59 · agent 116 · intelligence 360 · intake 338   all pass
           (intake was 311 at the end of Phase 1)
npx tsc --noEmit → clean
vite build → ✓ · check:bundle → 473.9 kB / 620 · check:tokens → ✅
```

New tests: `tests/intake/enhance.test.ts` (23 tests over synthetic pixels with known
answers — a planted 3.5° tilt, a planted shadow, a planted faint print, a flat area that
must not gain structure) and `tests/intake/enhance-upload.test.ts` (the codec edge, both
with and without `sharp`; the with-codec case builds a real 900×1200 shadowed, 4°-tilted
JPEG and asserts the measurements find what was planted).

### Defects these tests found

| Defect | Fix |
|---|---|
| Otsu returned the last dark level, so a solid dark band was classified as paper | return `best + 1` |
| Skew confidence compared against the runner-up; every tilt read as straight | compare against the median |
| Parabolic refinement biased the angle by 0.3–0.5° on blocky text | report the grid value |
| Corrected photos were encoded as PNG (10× the payload) | encode by content |
| `downscale` import left unused in `unsharp` after refactor | removed |

## 6. Deployment

```bash
npm install            # brings sharp in; nothing else changes
# optional knobs
INTAKE_VISION_MAX_EDGE=2000   # the byte budget the enhancement plan starts from
```

No migration. Existing documents keep working: `imageQuality` is simply absent on them,
and the panel does not render.

## 7. Ops runbook (Phase 2 additions)

| Symptom | Check | Meaning |
|---|---|---|
| `imageQuality.degraded = true`, reason `no_image_codec` | `node -e "require('sharp')"` on the server | the build lost its native dependency |
| `imageQuality.degraded = true`, reason `decode_failed` | the stored original opens in a viewer? | corrupt upload, not an OCR problem |
| Every upload has `skewDeg: null` | is the photo mostly blank? | the estimator refused because there is no row structure |
| A corrected variant is never produced for visibly bad photos | `plan.skippedAr` | the plan decided the correction would not help — by design |
| Latency regression on uploads | number of variants in `imageQuality.variants` | more than one variant means more than one OCR call |
