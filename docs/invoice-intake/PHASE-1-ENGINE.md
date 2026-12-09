# Invoice Intelligence Engine — Phase 1 report

**Scope of this phase:** the deterministic, OCR-independent layer, plus the seam that a
real OCR engine plugs into. No new database tables, no new posting path, no prompt-only
fixes, and no accuracy claim.

## 1. Root cause (audit)

The upload path failed for four independent reasons; the full audit table is in
[`ADR-001-IMAGE-AND-OCR-STACK.md`](./ADR-001-IMAGE-AND-OCR-STACK.md) §1. In one line:

> A fixed 2000 px downscale plus grayscale/normalise destroyed ~8 px Arabic glyphs before
> any reader saw them; a single provider was the only reader; six distinct failures
> shared one message; and no reader returned geometry, so a readable supplier name could
> not be separated from an unreadable item line.

## 2. What landed in Phase 1

| Module | Responsibility |
|---|---|
| `src/intake/degradation.ts` | `planLongEdge` / `measureEnhancement`: the legibility floor, the byte budget, and an honest Arabic verdict |
| `src/intake/ocr/types.ts` | `OcrEngine`, `OcrPageResult`, `OcrOutcome`, `OcrErrorCode`, `isRetryable` — geometry-only contract |
| `src/intake/ocr/orchestrator.ts` | `runOcrCascade`: cheap-first, stop-when-good, bounded retry, best-run-not-last |
| `src/intake/layout.ts` | words → rows → cells; synthetic boxes for line-only engines, marked as synthetic |
| `src/intake/labels.ts` | the Arabic/Egyptian label vocabulary (Arabic-Indic digits first-class) |
| `src/intake/fields.ts` | header fields + line readings, with `unitPriceDerived`, `skippedRows`, `letterhead` |
| `src/intake/receipt.ts` | `extractFromOcr` → the existing `ExtractionResult` + diagnostics |
| `src/intake/consensus.ts` | cross-engine agreement for a single value; `conflict` never picks a winner |
| `src/intake/reconcile.ts` | merges a rules reading with a model reading into a `ReconciledInvoice` |
| `src/intake/diagnostics.ts` | nine failure codes + the Arabic copy that tells the user what to do |
| `src/intake/pipeline.ts` | the ten stages and their Arabic progress copy |
| `server/intake/ocrEngine.ts` | HTTP engine adapter + engine selection from the environment |
| `scripts/ocr-service.example.mjs` | reference Tesseract service implementing the contract |

### The two rules the code is built around

1. **Nothing is fabricated and nothing is "fixed".** A line is only `consistent` when
   exactly one assignment satisfies `qty × price = total`. A two-number row is
   `unresolved`, a derived unit price is flagged as derived, a disagreement keeps both
   printed values and returns no value, and a conflict is never resolved by majority.
   `tests/intake/fields.test.ts` asserts that 19.50 is never silently repaired.
2. **Partial success beats total failure.** A page with one contradictory line yields the
   readable lines *plus* a named warning; a model outage falls through to the rules reader;
   a failure that nothing could recover is diagnosed to one of nine codes.

## 3. Wiring changes in existing code

- `src/intake/extract/imagePrep.ts` — uses `planLongEdge`; the cap is now a budget; the
  resolution verdict is returned on `PrepResult.resolution` and reaches the review screen.
- `server/intake/http.ts` — every `SOURCE_UNREADABLE` site now emits
  `diagnoseFailure(...).messageAr` with `details.failureCode` and `details.actionAr`; the
  vision-failure path calls `extractByOcrRules(...)` before giving up, so a configured
  engine still produces a reviewable extraction; an `xlsx` parse error is diagnosed as a
  corrupt/unsupported file instead of a generic unreadable document.

## 4. Test report

```
npm test
  unit            361 pass
  supabase-auth    59 pass
  agent           116 pass
  intelligence    360 pass
  intake          311 pass   (was 209 before this phase)
```

New intake test files: `degradation`, `fields`, `consensus`, `diagnostics`, `reconcile`,
`orchestrator`, `receipt-pipeline`, `ocr-engine`, `fallback` — plus the synthetic
fixtures in `tests/intake/receipt-fixtures.ts` (narrow Arabic thermal receipt with
Arabic-Indic digits, a receipt whose printed line does not add up, a two-number row, an
empty page, a half-read line).

`npx tsc --noEmit` clean · `vite build` ✓ · `check:bundle` 473.9 kB / 620 budget ·
`check:tokens` ✅.

### Defects found by these tests (and fixed)

The tests were written before the modules were trusted, and they earned their keep:

| Defect | Fix |
|---|---|
| `targetLongEdge` discarded the legibility floor (`Math.min(ceiling, Math.max(longEdge, floor))`) | the floor now wins over the budget |
| Per-shape glyph-height priors were fiction (aspect ratio cannot separate a receipt from A4) | one conservative `1/90` prior |
| Rows above the column header were mined for items → «تليفون: 01001234567» became «شارع الجيش» | the item region starts after the header row |
| A two-number row was reported as a `consistent` reading with a computed unit price | `unresolved` + `unitPriceDerived` |
| `looksNumeric` accepted `9.50.` as a number | anchored `NUMBER_TOKEN` |
| Column-gap detection used a fixed page fraction, bundling whole rows into one cell | minimum gap × multiplier with an absolute floor |
| One engine agreeing with itself across two variants counted as "agreed" | only distinct engines confirm |
| `1,250.50` vs `1250.50` in different engines was reported as a conflict | comparison key normalises Arabic-Indic digits and grouping, keeps the decimal point |
| A page with lines-but-no-boxes was fused into a single row (or threw) | unmeasured words form their own rows; `wordsFromLines` distributes synthetic boxes |
| A line-only engine response produced zero items | the adapter splits flat text into lines (marked synthetic) |
| Every engine was asked `isAvailable()` before the stop check, so a clean primary read still touched the fallback | the stop check runs at the top of each engine |

## 5. Known limitations (explicit)

- **No OCR engine is configured by default.** The layered path ends at a precise
  `NOT_CONFIGURED` message; `INTAKE_OCR_URL` + `scripts/ocr-service.example.mjs` turns it on.
- **No benchmark.** There is no measured recognition rate on real receipts, and this
  document does not claim one. §27 of the specification asks for benchmark metrics; they
  need a labelled sample of real uploads, which does not exist yet.
- **No PDF rasterisation.** PDFs still go to the vision provider only.
- **Rotated/deskewed phone photos** are handled by EXIF rotation only; there is no
  perspective correction or deskew (that is Phase 2, and it needs a real image library).
- **Supplier matching** remains tenant-scoped and unchanged; a letterhead is a hint that
  `buildCandidate` adopts only when it resolves to a registered supplier.

## 6. Phases and what remains

| Phase | Content | State |
|---|---|---|
| 1 | Engine-independent deterministic core + diagnosis + engine seam | **this phase** |
| 2 | Image quality assessment, perspective/deskew, CLAHE, adaptive threshold, multi-variant emission (`requiresOriginalToo`) | **done — see `PHASE-2-IMAGE.md`** |
| 3 | Real engine deployment: in-process Tesseract + HTTP service, engine readiness probe, geometry provenance persisted on the document | **done — see `PHASE-3-ENGINES-AND-PROVENANCE.md`** |
| 4 | Layout reconstruction for tabular invoices (multi-column A4), column header inference | partially: receipt-grade only |
| 5 | Review UI surfacing geometry, per-field provenance and «لماذا؟» affordances | **done (provenance + image quality) — see Phase 3 report** |
| 6 | Supplier/product matching with pack-size conversion (`Box → Piece`) | not started (existing matching untouched) |
| 7 | Benchmarks: labelled sample, precision/recall per field, latency budget, regression gate | not started |

## 7. Deployment

Nothing new is required for the default deployment — behaviour stays as before, with
better messages. To enable the layered reader:

```bash
npm i tesseract.js && apt-get install -y tesseract-ocr tesseract-ocr-ara
OCR_PORT=8081 OCR_LANG=ara+eng npm run ocr:service
# then, for the app:
INTAKE_OCR_URL=http://127.0.0.1:8081/ocr
INTAKE_OCR_TIMEOUT_MS=20000
# optional independent second opinion:
# INTAKE_OCR_FALLBACK_URL=...
```

Health check: `GET /health` on the service. The app needs no restart ordering: an
unreachable engine is diagnosed as `PROVIDER_UNAVAILABLE`, never as a bad document.

## 8. Ops runbook

| Symptom | Check | Meaning |
|---|---|---|
| «خدمة قراءة المستندات مش متاحة» | engine `/health`, `INTAKE_OCR_URL` reachable | service down — the photo is fine |
| «المعالجة ما اشتغلتش لأي محرك» | `INTAKE_OCR_URL` unset | nothing configured; vision fallback also absent |
| «مفيش أي حروف ظهرت» | `details.failureCode = NO_TEXT_DETECTED` | engine ran, image yielded nothing — re-shoot advice is correct |
| «الصورة صغيرة جداً» | `planned.glyphHeightAfterPx` in the diagnosis evidence | the source itself is low-res |
| Vision provider failing, engine working | `extraction.warnings` contains «محرك قراءة بديل» | the rules reader took over; numbers still need review |
| Duplicate posting scare | `intakeOperations` idempotency key + `sourceHash` | unchanged by this phase |

Support triage is `details.failureCode`; users never see a raw provider code.
