# ADR-001 — Image preprocessing and the OCR stack

- **Status:** accepted, Phase 1 implemented
- **Date:** 2026-12-08
- **Context owner:** Invoice & Document Intelligence
- **Supersedes:** the implicit decision embedded in `src/intake/extract/imagePrep.ts` before this change

## 1. The problem this ADR answers

Shop owners upload phone photos of invoices. The app told them «تعذر قراءة المستندات»
— one sentence for at least six different failures. A narrow, wrinkled Arabic thermal
receipt was the worst case, and it is the common case.

An audit of the existing path (`server/intake/http.ts` → `extractForUpload` → Gemini)
found four independent causes. None of them was "the prompt is bad", and none of them
can be fixed by paying for a better vision model.

| # | Cause | Evidence |
|---|-------|----------|
| 1 | **Preprocessing destroyed the evidence.** A fixed `DEFAULT_MAX_EDGE = 2000` was applied to *every* image, plus grayscale + `normalise()`. A 3024×4032 phone photo of a receipt that occupies a third of the frame left ~8 px Arabic glyphs, and stretching merged dots and loops (٨→٠, ٥→٦) *before any reader saw them*. | `imagePrep.ts` old lines 130–140; reproduced with `planLongEdge` (`degradation.ts`) and pinned in `tests/intake/degradation.test.ts` |
| 2 | **One reader, one failure mode.** Any provider error, timeout or unparsable JSON became a single blocker. No fallback engine, no partial result, no per-field gaps. | `extractForUpload`, old lines 390–400 |
| 3 | **`SOURCE_UNREADABLE` conflated six causes**: corrupt file, unsupported MIME, xlsx parse error, provider down, image too small, our own downscale. | three separate sites in `server/intake/http.ts` |
| 4 | **No geometry anywhere.** No word boxes, so one unreadable line could not be isolated from a readable supplier name. | no `bbox` in `OcrPageResult`-equivalent types |

## 2. Decision — preprocessing

**The cap is a budget, not a rule.** `planLongEdge()` (`src/intake/degradation.ts`) makes
the decision from the source's own dimensions:

- it estimates glyph height from the long edge with a **single conservative prior**
  (`1/90` of the long edge) and refuses to reduce below a legibility floor of 18 px;
- when honouring the byte budget would push glyphs under the floor, the floor wins and
  the reduction is reported (`budgetWouldDestroyText`);
- when the *source* is already under the floor, it says so (`sourceTooSmall`) so the
  user is told to re-shoot instead of being told the file is unsupported;
- the verdict travels on `PrepResult.resolution` and reaches the review screen.

**Aspect ratio cannot infer the document shape.** An attempt to distinguish a receipt
from an A4 page by "taller than wide" failed: a 2480×3508 scan and a 3024×4032 phone
photo are both taller than wide. That heuristic is gone; `DocumentShape` is still
reported but never drives the legibility decision.

**The original is never overwritten and is never discarded.** `prepareImageForVision`
returns prepared bytes plus the resolution verdict; the untouched bytes remain the
upload of record in storage, and the cascade can send either variant.

### Rejected alternatives

- **Raise `DEFAULT_MAX_EDGE` to 4000 everywhere.** Triples latency and payload for the
  A4 case where 2000 px was already sufficient, and still destroys the one case that
  matters (a narrow receipt inside a big frame). Legibility, not size, is the correct
  control variable.
- **Ship `sharp` as a hard dependency now.** (Phase 1 decision; **superseded in
  Phase 2**.) It was deferred while the pipeline only needed to stop destroying
  evidence. Phase 2 needs real pixels for skew, illumination and thresholding, so
  `sharp` is now a declared dependency — still optional at runtime, with `passthrough`
  reported honestly when it is absent. See `PHASE-2-IMAGE.md` §2.

## 3. Decision — readers are engines, meaning is rules

The pipeline is split at a hard line:

```
bytes ──► prep ──► OcrEngine(s) ──► OcrPageResult (text + boxes + confidence)
                                   │
                                   ├─► src/intake/layout.ts     rows, cells, columns
                                   ├─► src/intake/fields.ts     header fields + line readings
                                   └─► src/intake/receipt.ts    ExtractionResult  ← the EXISTING contract
                                                                      │
                          buildCandidate → validateCandidate → draft → human → posting
```

- **An engine returns geometry only.** `OcrEngine` (`src/intake/ocr/types.ts`) may not
  interpret: no totals, no "supplier" fields, no arithmetic.
- **Meaning lives in pure, deterministic rules** (`layout.ts`, `labels.ts`, `fields.ts`).
  Every extracted value carries its row index, and a derived unit price is flagged
  `unitPriceDerived: true` so it is never presented as printed.
- **Arithmetic validation stays in the existing `draft.ts`.** The model is never the
  calculator, and this change adds no second validator.
- **`receipt.ts` emits the existing `ExtractionResult`**, so the OCR reader and the
  vision reader produce the same object shape and everything downstream is unchanged.

### Reader cascade

`runOcrCascade` (`src/intake/ocr/orchestrator.ts`):

1. engines are tried cheap-first; a run that is already good enough stops the cascade
   *before the next engine is even asked whether it is available*;
2. retries apply only to transient codes (`TIMEOUT`, `RATE_LIMITED`, `PROVIDER_ERROR`),
   with `backoffMs × attempt + jitter`; a `CORRUPT_INPUT` is never retried;
3. the winner is **best-by-quality, not last** — a short fallback read never overwrites
   a longer primary read;
4. a run that produced no characters is not a winner, and exhaustion is reported with
   the per-attempt record so the failure can be diagnosed rather than guessed.

### Rejected alternatives

- **A bundled in-process engine as a JS dependency.** Tesseract needs a native binary
  plus `ara.traineddata`; a JS package that ships neither produces the exact confident
  nonsense this feature exists to remove. Deployment selects the engine instead.
- **A single "smart" model call as the only reader.** That is the defect being fixed.

## 4. Decision — the engine seam is HTTP

`server/intake/ocrEngine.ts` implements `OcrEngine` over one small JSON contract
(`POST { mimeType, languages, variant, base64 }` → `{ pages: [...] }`), and
`scripts/ocr-service.example.mjs` implements that contract on Tesseract so the layered
path is runnable, not theoretical. Failure taxonomy is explicit and drives user copy:

| Transport outcome | Code | Retried? | What the user is told |
|---|---|---|---|
| timeout / abort | `TIMEOUT` | yes | the service was slow, not your photo |
| 5xx | `PROVIDER_ERROR` | yes | the service is down, not your photo |
| 429 | `RATE_LIMITED` | yes | the service is busy, not your photo |
| 4xx / 415 | `UNSUPPORTED_TYPE` | no | this file type cannot be read |
| 200 + unreadable body | `PROVIDER_ERROR` | yes | a service problem |
| 200 + zero characters | `NO_TEXT` | no | re-shoot flatter and closer |

A confidence outside 0..100 is discarded, not clamped: an engine returning 140 has a
bug, and clamping hides it.

## 5. Decision — one diagnosis table, no new vocabulary in the database

`diagnoseFailure()` (`src/intake/diagnostics.ts`) turns collected evidence into one of
nine specific codes plus **Arabic copy that says what happened and what to do next**.
`toIssueCode()` maps every one of them onto the existing `SOURCE_UNREADABLE` with the
specific code in `details.failureCode`, so **no migration and no new UI vocabulary** are
required, while support can still tell the six causes apart.

Priority order is deliberate: a file we could not decode is a corrupt-file story, not an
OCR story — telling someone their photo is unclear when the JPEG is truncated sends
them to re-shoot a perfectly good photo.

## 6. Consequences

**Good**

- The receipt case stops failing on preprocessing, and when it does fail the user is
  told which of six things went wrong.
- A model outage no longer fails an upload: the rules reader runs over the configured
  engine and returns a partial, reviewable extraction — and says so on the record.
- Every number on the screen is traceable to a row, and nothing is silently repaired.
- No new database columns, no parallel posting path, no second validator.

**Costs / limits**

- The default deployment has **no OCR engine configured**, so the layered path currently
  ends at a precise `NOT_CONFIGURED` message rather than at a reading. The engine is
  pluggable and the reference service exists; turning it on is a deployment step.
- Estimated glyph height is a prior, not a measurement. It is used only to decide
  legibility, never to report a figure.
- **No accuracy benchmark has been run against real receipts.** The tests prove the
  control flow, the arithmetic invariants and the failure taxonomy; they do not prove a
  recognition rate, and none is claimed.
- PDF rasterisation is still not implemented; PDFs continue through the vision provider.

## 7. Verification

| Gate | Result |
|---|---|
| `npm test` | 361 unit, 59 supabase, 116 agent, 360 intelligence, **311 intake — all pass** |
| `npx tsc --noEmit` | clean |
| `vite build` | ✓ |
| `check:bundle` | 473.9 kB first paint (budget 620) |
| `check:tokens` | ✅ 0 forbidden brand refs |

The behaviour this ADR promises is pinned by
`tests/intake/{degradation,fields,consensus,diagnostics,reconcile,orchestrator,receipt-pipeline,ocr-engine,fallback}.test.ts`.
