# Invoice Intelligence Engine — Phase 4: reading a column table

**Scope:** make an A4 supplier invoice readable. The receipt reader assumed one item per
row with its numbers adjacent in reading order; a multi-column invoice declares its
columns once, wraps descriptions across rows, and prints extra columns. Phase 4 reads the
page **positionally** — the header says where each column is, cells are assigned by
position, and anything that cannot be placed is reported.

No DB migration, no new posting path, no new arithmetic validator, no accuracy claim.

## 1. The gap Phase 4 closes

The receipt path (`src/intake/fields.ts` → `readLine`) reads a row by taking its numbers
and searching for a `qty × price = total` assignment. On a thermal receipt that is
exactly right: «شيبسي 2 9.50 19.00» has nothing declared, so the assignment is the only
structure available.

On an A4 invoice the same search is confidently wrong, in four ways:

| Printed | Receipt reader does | Why it is wrong |
|---|---|---|
| Columns in a different order (total before qty) | takes the first number as the quantity | the header already said which is which |
| Description wrapped onto the next line | emits a phantom item with no numbers | the wrap belongs to the item above |
| A VAT column of `14%` | counts `14` as money | a rate is not an amount |
| Barcode / expiry / unit columns | mines them for line arithmetic | they are not part of the arithmetic |

Adding more cases to the assignment search is the approach that was rejected. The
information needed is already printed in the header; the reader has to use it.

## 2. What landed

| Change | File |
|---|---|
| Header vocabulary, specificity ordering, diacritic-insensitive matching | `src/intake/columns.ts` |
| `findTableHeader` — a table is declared or it is not | `src/intake/columns.ts` |
| `columnBands` — boundaries at the **midpoint** between headers | `src/intake/columns.ts` |
| `readTableRow` — assign a word only when its centre is in exactly one band | `src/intake/columns.ts` |
| `mergeContinuations` — wrapped descriptions attach **backwards** | `src/intake/columns.ts` |
| `looksLikeFooter` — a greeting is not a wrapped name | `src/intake/columns.ts` |
| `readTableLine` — positional cells → `ReceiptLineReading` | `src/intake/tableReading.ts` |
| `findTableHeader` tried first, receipt parser as the fallback | `src/intake/fields.ts` |
| `TableReport` on `ExtractedFields` (roles, unknown headers, unplaced, merges) | `src/intake/fields.ts` |
| Totals labels no longer leak words into the value | `src/intake/fields.ts` |
| 26 tests over three fixture invoices | `tests/intake/table.test.ts`, `tests/intake/table-fixtures.ts` |

## 3. The decisions that matter

### A table is declared, not inferred

`findTableHeader` returns a header only when the row declares **at least one name column
and at least two numeric columns**. A receipt printed with the word «الكمية» on it does
not qualify, so the receipt path keeps its job. There is no "best guess" mode: no header
means no positional read.

### Bands meet at midpoints, not at header edges

A column's printed width is not its header's width — «الإجمالي» is far wider than the
word above it. Measuring header `x0/x1` and using those as the band bounds cut real
totals in half. The boundaries are therefore the **midpoints between adjacent header
centres**, first band from 0 and last to 1, so the bands tile the page with no gap and
the widest column keeps its full width.

### A word is placed, or it is reported

`readTableRow` assigns a word only when its box exists and its centre lands in exactly
one non-ambiguous band. A word with no measured box, or a centre that falls in an overlap
between two declared columns, goes to `unplaced` and is reported. It is never snapped to
the nearest column — a snapped number is a fabricated number.

Overlapping header cells (two OCR words claiming the same column) mark both columns
`ambiguous` and nothing is read from them, rather than ordering them arbitrarily.

### Wrapped text attaches backwards

A description that wraps is printed **below** its item. The first implementation attached
text-only rows forwards, producing «مقاس 90 جرام عصير» — one line made from two different
products. That is worse than losing the text, because it looks like a correctly read name.
Continuations now append to the item above, and `readTableLine` prints name-then-tail so
the description reads in printed order.

The test for "is this a continuation" is **no numbers in any numeric column**, not "no
structured cells". The weaker test counted a real item row («2 عصير 3 45.50») as a
continuation and folded it into the item above: three of four lines silently vanished
while the output looked clean.

### A percentage is a rate, never an amount

`looksNumeric('14%')` is false by design — accepting it is how a VAT rate becomes 14
pounds. But the rate still has to be read, so `readTableLine` strips the sign for
arithmetic and keeps the money interpretation blocked. A line whose total includes VAT is
`consistent` with the basis **stated in the note**: «الإجمالي المطبوع 136.80 متسق على أساس
«الإجمالي كما هو + ضريبة 14٪»». A total that fits both with and without VAT is
`unresolved`, not "probably with VAT".

### An ambiguous discount is not resolved

A discount printed as a bare `10` on a 100.00 line gives 90.00 whether it is 10 pounds or
10 percent. Both readings are counted; if both reconcile the line is **`unresolved`** with
a note naming both and asking the reviewer to confirm. Only an explicit `%` settles it.

### The output shape is unchanged

`readTableLine` returns the same `ReceiptLineReading` the receipt path returns, and
`draft.ts` remains the only arithmetic validator. Nothing downstream branches on layout.
A table read that cannot place a cell does not get a parallel record type to carry it —
the gap goes into `noteAr` and `tableReport`.

### Footers are skipped, not attached

«شكراً لزيارتكم» has no numbers, so the continuation rule would append it to the last
item and produce a product called «نسكافيه شكراً». Greetings, thanks, return terms,
addresses and phone numbers are recognised as footers and reported in `skippedRows`,
matching what the receipt path already does.

## 4. What the fixtures prove

`tests/intake/table-fixtures.ts` builds pages as geometry, not as strings, so the reader is
tested on positions rather than on a convenient layout.

| Fixture | Proves |
|---|---|
| `A4_INVOICE` | 7 columns, 4 items, one wrapped name, a percentage discount, a VAT rate, a totals block |
| `A4_COLUMNS_REORDERED` | total before quantity before price — header decides, not reading order |
| `A4_BAD_ROW` | 5 × 24.00 ≠ 130.00 → `inconsistent`, printed numbers kept, no back-solved price |
| `A4_AMBIGUOUS_DISCOUNT` | 10 as money and 10% both give 90.00 → `unresolved` |
| `A4_UNPLACED_NUMBER` | a number with no geometry → reported in `TableReport.unplacedRows` |
| `A4_HEADER_ONLY` | a header with no rows is a table with no items, not an empty page |

On `A4_INVOICE` every line reconciles, the four quantities are `[5, 3, 10, 2]`, the
descriptions are «شيبسي مقاس 90 جرام» / «عصير جهينة» / «نسكافيه» / «زيت», and
`netTotalText` is `985.53` with `subtotalText` `864.50` and `taxText` `121.03`.

## 5. Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run test:intake` | **386 / 386** (360 pre-existing + 26 new) |
| `npm run test:supabase` | 59 / 59 |
| `npm run test:agent` | 116 / 116 |
| `npm run test:intelligence` | 361 / 361 |
| `npm run build` | ✓ 1.69 s |
| `npm run check:bundle` | first paint 486.8 kB (budget 620) |
| `npm run check:tokens` | exit 0 (pre-existing advisory list unchanged) |

`npm test` itself is still red on `main` (`thread.scrollTo is not a function` in
`AgentChat.tsx` under jsdom) — pre-existing, not caused by this work, and not touched here.

## 6. What is not done

- **No benchmark.** Nothing here is a recognition rate. These are fixture tests with
  synthetic geometry; a real scanned invoice has skew, bleed-through and merged cells that
  the fixtures do not reproduce.
- **No per-column confidence.** A cell read at 31% confidence from a smudged column is
  reported like any other. Phase 7 (benchmarks) is where that becomes measurable.
- **Column detection is per header row only.** A table that changes columns on page 2, or
  a two-line header («الكمية» above «العدد»), is not handled.
- **No multi-page table stitching.** Each page is read independently.
- **`TableReport` is not yet surfaced in the UI.** The reviewer sees per-line notes; the
  roles/unplaced/merges summary is on the record for the ops log, and the review screen
  does not show it yet (Phase 5 work).
- Phases 6 (pack-size conversion) and 7 (benchmarks) remain unstarted.
