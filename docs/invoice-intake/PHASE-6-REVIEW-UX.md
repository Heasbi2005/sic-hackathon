# Invoice Intelligence Engine — Phase 6: review UX

**Scope:** make the review screen show a reviewer what the software *did* — which reader
ran, what it could not use, and why a total looks unlike `quantity × price` — and let them
correct the header, not just the lines.

No DB migration, no new posting path. Stock still changes only through the existing
authorised posting workflow.

## 1. What was already there

Honest starting point: most of the spec's review screen existed before this phase.

| Spec item | State before Phase 6 |
|---|---|
| Original document viewer | present (`originalUrl`, image or PDF embed) |
| Editable extraction form | **lines only** — quantity and product |
| Line-item matching UI | present (product select per line, fed by `match.alternatives`) |
| Field-level warnings | present (`IssueList`, blockers + warnings) |
| Partial extraction recovery | present (add-page, per-page unreadable handling) |
| Draft + posting integration | present (draft → receive, admin-only, idempotent) |

Two gaps were real, and both were the same kind: **the screen showed conclusions but not
their basis.**

## 2. Gap 1 — the reviewer could not correct the header

`reviewDocument` in `server/intake/http.ts` has accepted `supplierName`, `invoiceNumber`
and `date` corrections since it was written, re-matching the supplier through the same
override path as upload and re-validating the date. The screen rendered those three values
as a read-only `<dl>`.

The consequence: a photo whose invoice number failed to read dead-ended the reviewer.
They could see the number was missing, and the only offered remedy was to re-shoot and
re-upload the invoice — discarding three correct line items to fix one header string.

**Fix:** the header block is now three inputs feeding the existing correction endpoint.

The form deliberately only ever **adds** a value. An empty field means "not edited", not
"clear it": the server treats an explicit null as a real clear, and blanking a supplier by
accident has no undo. A value identical to what is already stored is skipped rather than
logged, so the audit trail records human changes and not tab-throughs.

## 3. Gap 2 — the screen never said how the page was read

Phases 4 and 5 taught the reader to resolve columns positionally and to explain a line
total via a stated basis. None of it reached the screen:

- which columns were recognised,
- which header cells were **not** recognised,
- which printed rows produced no item,
- which numbers fitted **no column at all**,
- how many wrapped descriptions were joined,
- why a line's printed total differs from `quantity × price`.

A reviewer shown only the extracted lines is looking at an inference presented as a
transcription. Someone who can see «قيم لم تناسب أي عمود ولم تُستخدم: 77» knows to check
the image. Someone who cannot has no reason to — and that number is in none of the totals.

**Fix, three parts:**

1. `ReceiptExtraction.diagnostics.pages` — a per-page `ReadReport` naming the reader and
   what it could not place (`src/intake/receipt.ts`).
2. Persisted on the document at both write sites as `extraction.readReport`
   (`server/intake/http.ts`). Stored, not recomputed — the geometry it comes from is
   deliberately not kept, same rule as provenance. Optional, so documents created earlier
   still load.
3. `ReadMethodPanel` renders it, and the line table gained a **basis** column showing
   `+ ضريبة`, `بعد الخصم + ضريبة`, the VAT rate and the discount rate.

### Absent is not "receipt"

`readReport` is `undefined` on documents read before this phase. The panel says *«هذا
المستند قُرئ قبل تسجيل طريقة القراءة، لذا الطريقة غير معروفة»* rather than defaulting to
"read as a receipt". A page read as a receipt and a page whose method is unknown are
different facts, and only one of them is a claim about the software.

## 4. What landed

| Change | File |
|---|---|
| `ReadReport` type + per-page reports in diagnostics | `src/intake/receipt.ts` |
| `extraction.readReport` on the persisted document | `src/intake/types.ts` |
| Persisted at upload and at re-review | `server/intake/http.ts` |
| `ReadMethodPanel` — reader, columns, unplaced, skipped, unread labels | `src/pages/InvoiceIntakePage.tsx` |
| Editable header fields wired to the existing corrections endpoint | `src/pages/InvoiceIntakePage.tsx` |
| Basis / VAT% / discount% column in the line table | `src/pages/InvoiceIntakePage.tsx` |
| Bilingual copy for all of it | `src/i18n/invoiceIntakeCopy.ts` |
| 9 tests | `tests/intake/read-report.test.ts` |

## 5. Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run test:intake` | **420 / 420** (411 + 9 new) |
| `npm run test:supabase` | 59 / 59 |
| `npm run test:agent` | 116 / 116 |
| `npm run test:intelligence` | 361 / 361 |
| `npm run build` | ✓ 1.73 s |
| `npm run check:bundle` | passed |
| `npm run check:tokens` | exit 0 |

`npm test` remains red on `main` via `AgentChat.tsx`/jsdom — pre-existing, untouched.

## 6. What is not done

- **No screenshot or manual walkthrough.** The UI changes compile, build and are covered
  by the type system, but **no test renders the page**, and I have not opened it in a
  browser. Claiming the panel "works" would be claiming more than was verified. This is
  the weakest point of the phase and should be closed before release.
- **No pixel-to-field overlay.** The spec's "original/enhanced document viewer" is
  satisfied by the existing original image and page links, but clicking a line does not
  highlight its box on the image. The provenance record holds boxes; nothing draws them.
- **Correcting the `date` sends the raw string** and relies on the server's validation to
  reject it — the field is not a date picker, so a bad date is a round-trip error rather
  than an inline one.
- **The basis column reads from a loosely-typed cast.** `IntakeDoc['candidate'].lines`
  does not yet declare `totalBasis`/tax fields, so the UI narrows them locally. That
  should be promoted into the shared type when the API contract is next touched.
- **Clearing a header value is not offered**, by design; it requires re-uploading.
- Roadmap Phase 7 (hardening and benchmarks) remains unstarted, and there is still **no
  benchmark, so no accuracy claim.**
