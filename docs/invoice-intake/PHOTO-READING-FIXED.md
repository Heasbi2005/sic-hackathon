# Reading photographs: what was actually broken

This document exists because the app could not read a photo, and the failure looked
like the photo's fault. It was not. Four independent defects sat between a JPEG and
a parsed receipt, and each one produced a plausible, confident, wrong answer.

The measurements below are from one real photograph (a Mahmoud Elfar receipt,
475×645 JPEG) read by the in-process engine with **no API key and no network**.

## The four defects

### 1. The engine always downloaded its language model

`createLocalTesseractEngine` called:

```ts
module.createWorker(languages.join('+'), 1, { gzip: true })
```

No `langPath`. Tesseract.js therefore fetched `ara.traineddata` and `eng.traineddata`
from a CDN at worker start. On any deployment with restricted egress this fails with
a bare `fetch failed` — inside the worker, not at the call site.

The fix is `resolveTessdataSource`, which finds models on disk in this order:

1. `INTAKE_OCR_LANG_PATH` — an operated directory;
2. `TESSDATA_PREFIX` — the conventional Tesseract variable;
3. the vendored `@tesseract.js-data/<lang>` packages, which ship the model in the npm
   tarball, staged into one directory because `langPath` accepts exactly one.

A directory only counts when **every** configured language is present. A partial match
is worse than none: Tesseract would download the remainder, which is precisely the mix
of local and network behaviour that makes an intermittent bug.

`tesseract.js`, `@tesseract.js-data/ara` and `@tesseract.js-data/eng` are now declared
dependencies, so this is the shipped path rather than an experiment.

### 2. A missing model was reported as a problem with the upload

The catch block returned `PROVIDER_ERROR` for any worker exception, including the
`fetch failed` above. The intake layer mapped that to `PROVIDER_UNAVAILABLE` and the
user was told the service — or worse, the document — had a problem.

A worker that cannot obtain its own model **never looked at the image**. That is now
`ENGINE_UNAVAILABLE`, `retryable: false`, and the code is decided by matching the
failure against model-loading symptoms rather than by assuming.

### 3. Tesseract v6+ returns null for every output except text

`recognize(bytes)` with no third argument returns `data.words = undefined`,
`data.blocks = null`, `data.width = undefined`. The adapter read `data.words`, found
nothing, and emitted a page with **zero lines** and no geometry. Downstream, the parser
received one flat wall of text: every column collapsed, so no row could be
positioned and no number could be attributed.

The call is now `recognize(bytes, {}, { text: true, blocks: true })`, and `collectWords`
flattens `blocks[].paragraphs[].lines[].words[]`, falling back to a flat `words` list
(a pre-v6 shape) and then to text-only. Page size, which v7 no longer reports, is taken
from the union of word boxes — never invented.

### 4. Rows were regrouped by the wrong axis

Two bugs in one function:

- words were grouped by **centre-distance**, which splits one printed row into
  fragments as soon as words differ in height — and Arabic always has ascenders and
  descenders. One row became two or three, and the parser read half a row at a time.
  Now grouped by **vertical overlap** (≥50% of the shorter box), which is invariant to
  height.
- the word list was **sorted by `x0` ascending** before joining, to make the text
  "left to right". Arabic reads right to left, so every phrase was reversed:
  `لورو زيت ذرة 2.25 لتر` came back as `لتر 2.25 ذرة زيت لورو`, putting each
  description at the wrong end of its row. Tesseract already emits words in reading
  order; the sort was removed and geometry is used only for the box.

An existing unit test caught this one. Its expectation (`شيبسي 2 19.00`) was right and
the "fix" was wrong — worth recording, because a plausible-sounding RTL theory briefly
overrode a passing test.

## Two more, found by running it

### 5. `GEMINI_API_KEY` was a single point of failure

With no key the endpoint returned a `NOT_CONFIGURED` blocker immediately, before any
OCR engine was consulted — so a deployment that shipped a working local engine still
answered "cannot read photos". The branch is gone: a missing key produces a synthetic
failure that flows into the **same** fallback and diagnosis path as a provider error,
which picks one of three honest answers (extracted by rules / deployment fault /
genuinely unreadable).

### 6. A rejected job crashed the process

Without an `errorHandler`, Tesseract.js *throws inside the worker message port*:

```js
if (errorHandler) errorHandler(data); else throw Error(data);
```

That throw escapes the event loop. No `try/catch` around `recognize` can see it, so one
corrupt upload killed the request process — strictly worse than rejecting the photo.
Every `createWorker` call now supplies an `errorHandler` that collects the error, and
the awaiting code raises it so the caller gets an ordinary `OcrOutcome`.

## Enlargement, and why it is measured rather than guessed

Tesseract's models expect text roughly 30 px tall. This receipt's glyphs are 13–24 px,
and at that size a decimal point is not misread — it is absent, so `70.00` arrives as
`7000`. That is a factor-of-100 error in a unit price that no downstream validator can
distinguish from a real 7000.

An up-front guess at text height from a row-projection "comb" was implemented, tested
against this photo, and **removed**: an angled shot smears rows together, and the
estimate came back at 43 px for ~10 px glyphs. That is confidently wrong in the exact
direction that disables the correction.

The factor is now taken from a measurement of the **read** (`measuredTextHeightPx`,
lower quartile of the line heights the engine reported, scaled back to source pixels).
Merging and descenders only ever inflate a measured height, so a low quantile biases
towards the smallest text — the text that loses its punctuation. When the height is
below 28 px the engine re-reads the enlarged image and keeps whichever read recovered
more characters. The two reads are never merged digit by digit: there is no defensible
rule for which reading wins, and the reviewer can only audit one set of boxes.

## Results on the real photograph

| | before | after |
|---|---|---|
| `readingModes` | `['spreadsheet','text']` | `['spreadsheet','text','ocr']` |
| upload with no API key | `NOT_CONFIGURED`, nothing read | `needs_review`, 10 lines extracted |
| lines with geometry | 0 | 25 |
| date `1/30/2025` | not found | found |
| cashier `3468` | not found | found |
| item prices exactly right | 0 / 10 | 5 / 10 |
| mean confidence | — | 64 |

Prices recovered: `86.00`, `572.29`, `30.72`, `213.25`, `89.00`.
Prices lost: `70.00`, `60.00`, `35.00`, `46.75`, `30.95`.

## What is still not right

This is a working pixel path, not a working receipt reader. Stated plainly:

- **5 of 10 item prices are lost**, three of them by a dropped decimal point
  (`70.00` → `7000`). The extracted rows are therefore mostly wrong, which is why the
  result is `needs_review` and carries a weak-read warning rather than a confident
  draft.
- **Descriptions are unreliable** (`goof الشوفان`, `ay, و`). Arabic item names in the
  column body are not recovered well enough to match against a catalog.
- **Confidence 64 is low**, and it is reported as-is; nothing clamps or rescales it.
- **`35.00`, `46.75`, `30.95` were never found at all**, not even without the decimal.
  Those rows are in the lower half of the photo, where the perspective compresses the
  text most.
- **No benchmark.** One photograph is a demonstration, not a recognition rate. Nothing
  here justifies a claim about accuracy on phone photos in general.
- The `35.00`/`46.75` block needs a segmentation improvement (deskew by the *table's*
  own vanishing line, not the page edge) before it can be attributed at all.

An honest summary: the app now genuinely reads a JPEG. Its reading of *this* receipt is
too weak to post without review, and saying so is part of the fix.
