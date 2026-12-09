# Invoice Intelligence Engine — Phase 3: deployed engines and provenance

**Scope:** make the layered reader actually runnable in a deployment, give every value a
recorded origin, and stop the client from depending on one paid provider being present.
No DB migration, no new posting path, no accuracy claim.

## 1. The gap Phase 3 closes

At the end of Phase 2 the pipeline was correct but inert: `resolveOcrEngines` only read a
URL, so an ordinary deployment had **no OCR engine at all**, and the layered path ended at
a `NOT_CONFIGURED` message. Two further gaps mattered:

- **No engine provenance.** The record said a value came from the engine, but not *which*
  engine, *which* image variant, or *which* line. A reviewer could not tell an original-copy
  read from a corrected-copy read.
- **The client gated the camera on the paid provider.** A deployment with a working local
  OCR engine still hid the camera button — a working capability presented as absent.

## 2. What landed

| Change | File |
|---|---|
| In-process Tesseract adapter (optional module, real timeouts, normalised boxes) | `server/intake/ocrEngine.ts` |
| Engine selection: `local` / `http` / `auto`, plus a fallback URL | `server/intake/ocrEngine.ts` |
| `describeOcrEngines` readiness probe — names *why* an engine is unavailable | `server/intake/ocrEngine.ts` |
| `/api/intake/config` now reports `ocrConfigured`, `ocrEngines`, `readingModes` | `server/intake/http.ts` |
| Only *available* engines are used; absence is `NOT_CONFIGURED`, not a photo verdict | `server/intake/http.ts` |
| Provenance record built from what the cascade actually did | `src/intake/provenance.ts`, `server/intake/http.ts` |
| Provenance stored on the document as `provenance` (numbers + boxes, no pixels) | `server/intake/http.ts` |
| «مصدر كل رقم» panel in the review screen | `src/pages/InvoiceIntakePage.tsx` |
| Camera offered when **either** reader exists | `src/components/agent/InvoiceUploadCard.tsx` |

## 3. Decisions

### Local first, remote second

`INTAKE_OCR_ENGINE=auto` (default) tries in-process Tesseract, then any configured URL.
Rationale: the local path has no per-call cost, no network latency and no data leaving the
deployment, and for a receipt it is usually enough. The URL engine is the second opinion for
the cases where it is not.

Honest failure modes, all distinct codes:

| Situation | Code | Retried |
|---|---|---|
| `tesseract.js` not installed | `ENGINE_UNAVAILABLE` (`tesseract_js_not_installed`) | no |
| engine crashed / 5xx | `PROVIDER_ERROR` | yes |
| engine exceeded `INTAKE_OCR_TIMEOUT_MS` | `TIMEOUT` | yes |
| engine returned no characters | `NO_TEXT` | no |
| **nothing configured** | `NOT_CONFIGURED` (before any engine runs) | n/a |

The last row is the important one: "this server cannot read pixels" is a statement about the
deployment, and saying it about the shop owner's photo would be a lie.

### Boxes are normalised at the adapter, never in the parser

Tesseract returns pixel boxes; the contract is 0..1. Normalising in the adapter keeps the
pure parser free of the notion that engines disagree about coordinate systems — and a box
outside 0..1 is a unit bug the parser could never detect. A word the engine cannot place
keeps its text and gets `null` geometry: an invented position is worse than no position.

### Provenance is built from what happened, not from what was requested

The record is assembled in `extractByOcrRules` from the winning attempt, and it distinguishes:

- `layout` — a label/value pair matched in the reconstructed table (with page + box);
- `derived` — computed from other printed numbers (never presented as printed);
- `text_line` — taken from a line without a layout rule;
- `absent` — **no supporting line exists**; the value is still shown, but marked;
- `user` — the reviewer corrected it, so the engine is no longer the author.

`confidence: null` means *the engine reported none*. It is never rendered as a percentage,
and it is never silently promoted to 100.

### Stored, not recomputed

`provenance` is written onto the document at extraction time. Re-deriving it on read would
need the OCR geometry, which is deliberately not kept on the document — so the record would
have been silently weaker for every old document.

## 4. Review-screen behaviour

«مصدر كل رقم» lists each header value with:

- the value as read;
- the image variant that produced it («النسخة الأصلية» / «النسخة المعدّلة» / «النسخة عالية التباين»);
- the page number;
- the engine name;
- the engine's own confidence, or «المحرك ما أبلغش بنسبة ثقة»;
- a summary line counting values that are weak (`null` confidence, `< 60%`, or `absent`).

Engine names are visible **here only**. This panel is for the person accountable for the
figure; the rest of the UI still never shows a raw provider code.

## 5. What this does NOT do

- **No benchmark.** Still no labelled sample, so no recognition rate is claimed. The engine
  is deployed; its accuracy is unmeasured.
- **No PDF rasterisation.** PDFs still require the vision provider.
- **No batching.** One engine call per variant, sequentially.
- **No per-tenant engine override.** Engine selection is deployment-wide.
- **`tesseract.js` and its language data are not installed in this repository.** The adapter
  loads them optionally and reports the exact missing piece; enabling it is a deployment
  step (below), and the tests prove both the installed and missing paths with a stub module.

## 6. Verification

```
npm test → unit 361 · supabase 59 · agent 116 · intelligence 360 · intake 360   all pass
           (intake was 338 at the end of Phase 2)
npx tsc --noEmit → clean
vite build → ✓ · check:bundle → 473.9 kB / 620 · check:tokens → ✅
```

New tests: `tests/intake/provenance.test.ts` (11) and `tests/intake/engine-status.test.ts` (5),
plus 6 new cases in `tests/intake/ocr-engine.test.ts` covering the local adapter with a stub
module, box normalisation, unplaceable words, and the readiness probe.

One pre-existing assertion was updated, not weakened: `tests/unit/invoice-upload-card.test.ts`
required the words «غير مربّطة» specifically about the vision provider. That copy became
false once a local engine can also read a photo, so it now requires the new reason
(«محرك قراءة» / «خدمة قراءة مستندات»), the statement that nothing is configured, and the
Excel alternative — the same three guarantees, expressed against the new contract.

## 7. Deployment

Nothing is required to keep the current behaviour. To enable the layered reader:

```bash
# Option A — in-process (no extra service)
npm i tesseract.js
# language data: ara + eng must be available to the worker
INTAKE_OCR_ENGINE=local npm start

# Option B — a separate service (reference implementation included)
OCR_PORT=8081 OCR_LANG=ara+eng npm run ocr:service
INTAKE_OCR_ENGINE=http INTAKE_OCR_URL=http://127.0.0.1:8081/ocr npm start

# Optional second opinion, used only when the first read is weak
INTAKE_OCR_FALLBACK_URL=https://ocr-2.internal/run
```

Check readiness without uploading a photo:

```bash
curl -H "authorization: Bearer <jwt>" /api/intake/config
# → { ocrConfigured, ocrEngines: [{name, kind, available, reason, languages}], readingModes }
```

## 8. Ops runbook (Phase 3 additions)

| Symptom | Check | Meaning |
|---|---|---|
| `/config` → `ocrConfigured: false`, reason `tesseract_js_not_installed` | `node -e "require('tesseract.js')"` | the optional module is missing from the image |
| `ocrConfigured: false` with a URL set | engine `/health` | the service is down; the photo is fine |
| Uploads say «مش مُعدّة» | `readingModes` in `/config` | no reader at all; the vision fallback is also absent |
| Every field shows `absent` provenance | the winning attempt's `chars` | the engine returned text that matches none of the values — treat as unreadable |
| A field shows `method: user` unexpectedly | `provenance.userCorrected` | the record is working: the value is no longer the engine's claim |
