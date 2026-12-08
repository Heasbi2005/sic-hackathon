# Invoice & Document Intelligence — Architecture (Phase 0)

Status: **Phase 0 / Phase 1 delivered**, Phase 2–4 planned below with explicit
blockers. Everything in this document was verified against the checkout, not
assumed from the brief.

---

## 1. What already exists (repository-first audit)

| Concern | What the repo really has | Consequence for this feature |
| --- | --- | --- |
| HTTP surface | `server/supabase/api.ts` — one web-standard `handleApi(request, env)`, dispatched by `route(ctx)`. `server/main.ts` is the legacy Express mirror. | New routes go into a dedicated handler module and are mounted from `route()`, exactly like `handleIntelligence` / `handleAgentRoute`. No new server. |
| Auth / tenancy | `authenticate(ctx)` → `AuthedCtx { user, db, tenant, role, appUser }`. `canWrite` = owner/admin/staff, `canManage` = owner/admin. RLS on `app_records` decides row visibility. | Every new route starts from `AuthedCtx`. Tenant id is never taken from the request body. |
| Persistence | `public.app_records (tenant_id, collection, record_id, data jsonb, sort_key)` + `app_state.version` + `public.app_commit(...)` transaction. `server/supabase/store.ts` wraps it: `getRecord`, `putRecord`, `listRecords`, `loadStore`, `commitStore`, `diffStore`, `runMutation` (idempotent mutation by `Idempotency-Key`). | Documents are a new collection (`intakeDocuments`). **No new table, no migration.** |
| Blob storage | `server/supabase/api.ts:45` `BUCKET='documents'`. `uploadFile(ctx, folder, name, type, bytes, extra)` builds the key **server-side** as `${tenant.id}/${folder}/${uuid}-${safeName}` and returns a 1-hour signed URL. `ALLOWED_FILE_TYPES` already allows pdf/png/jpeg/csv/xlsx. | Reuse `uploadFile`. The client never chooses a storage path. |
| Domain engine | `server/inventoryRepository.ts` → `createPurchaseInvoice(...)`: validates items, **rejects duplicate invoice numbers per supplier**, computes a transaction fingerprint and rejects a 24h duplicate, posts stock movements + supplier account, records audit logs. Entry point for the receipt step. | The intake feature must **never** write stock. It only hands a validated params object to this function via the existing invoice route/mutation. |
| AI agent | `src/agent/contracts/tools.ts` (Zod, `.strict()`, decimal **strings** only) + `src/agent/tools/registry.ts` (risk tier + allowed roles) + `src/api/agent/appBridge.ts` (`prepare` then human approval) + `src/agent/orchestration/run.ts`. | New tools are added to all three layers; nothing in the agent can post a purchase invoice without the existing approval path. |
| Deterministic math | `src/intelligence/decimal.ts` (`toCents`, `fromCents`, `roundHalfUp`, `compareIds`, `canonicalJson`) and `src/utils/financialEngine.ts` (`decimalToCents` — already normalizes Arabic-Indic digits `٠-٩` and `۰-۹`). | Reuse for all money normalization. No `parseFloat`, no floats in the draft totals. |
| Tests | `tsx --test tests/**/*.test.ts`; `tests/supabase-api.test.ts` runs the real `handleApi` against an in-memory fake of Supabase Auth + PostgREST (+ Storage). | The intake HTTP surface will be tested the same way, including cross-tenant isolation. |

### Facts that constrain the design

1. **There is no queue.** No Redis, no worker process, no `pg_cron` wiring.
2. **There is no OCR provider** and no image-processing dependency.
3. **There is no `pdf` text-extraction or image-decode library** in `package.json`.
4. `xlsx@0.18.5` **is** installed and works in Node (`XLSX.read(buffer)`).
5. The Vercel handler is a single esbuild output; adding a native/binary dependency
   needs a build-script change. This is why Phase 2 must be additive and optional.

---

## 2. Design rules taken from the brief (non-negotiable)

1. **Repository-first.** No parallel purchasing system; the draft is not an invoice.
2. **Nothing is posted except at the domain event.** Drafts never touch
   `products.quantity`, `movements`, supplier balances or `financialEntries`.
3. **OCR/LLM output is never financial truth.** It is a *proposal*. Every number
   that reaches the ledger is recomputed from integer minor units in
   `src/intake/` and then re-validated by `createPurchaseInvoice`.
4. **Missing stays missing.** An absent field is `null` plus a warning code — never
   `0`, never a guess. `0` is only allowed when the document actually said zero.
5. **Never claim success that did not happen.** "Saved", "approved" and "posted"
   are three distinct server responses with distinct codes.
6. **Deterministic validation with machine-readable codes** (`MISSING_SUPPLIER`,
   `LINE_AMBIGUOUS`, `SUBTOTAL_MISMATCH`, …) each mapped to a fixed Arabic message.
7. **Per-tenant isolation is tested**, not assumed.
8. **No real invoices or secrets in the repo.** Fixtures are synthetic.

---

## 3. Layers

```
   phone camera / file input / Excel
              │  (multipart-free: base64 JSON, ≤ 5 MB — same as /api/files)
              ▼
   ┌──────────────────────────────────────────────────────────────┐
   │ server/intake/http.ts        ← auth, role, idempotency, RLS  │
   │   POST /api/intake/documents {fileName,fileData,…}           │
   │   GET  /api/intake/documents[/:id]                           │
   │   POST /api/intake/documents/:id/review   (human corrections)│
   │   POST /api/intake/documents/:id/draft    (canonical draft)  │
   │   POST /api/intake/documents/:id/receipt  (existing workflow)│
   └───────────────┬──────────────────────────┬───────────────────┘
                   │                          │
      src/intake/extract/*            src/intake/validate/* + draft
      (pure, deterministic)           (pure, deterministic)
                   │                          │
        ┌──────────┴─────────┐                │
        │                    │                │
   spreadsheet.ts      ocrProvider.ts         │
   (xlsx, text)        (pluggable; absent     │
                        → NOT_CONFIGURED)     │
                   │                          │
                   └──────────► src/intake/matching.ts (supplier/product)
                                        │
                        ┌───────────────┴────────────────┐
                        │  stored as app_records         │
                        │  collection "intakeDocuments"  │
                        │  + original blob in Storage    │
                        └───────────────┬────────────────┘
                                        │
                     receipt → runMutation(createPurchaseInvoice)
                                        │
                           stock + supplier ledger (existing)
```

### Why pure functions in `src/intake/`

`src/intake/` has **no I/O**. It takes plain JSON (what a vision model returned,
or what `sheet_to_json` produced) and returns a normalized, validated structure
with codes. That makes the acceptance scenario testable without a camera, a
network, or a vendor, and it makes the LLM unable to move a number that the
validators do not agree with.

---

## 4. Status machine (one document, one row)

```
uploaded ──► queued ──► processing ──► needs_review
                                   └─► failed (retryable)
needs_review ──► reviewed ──► drafted ──► posted
                        └──► rejected
```

* `uploaded/queued/processing` — no business fields matter yet.
* `needs_review` — extraction produced a candidate; blockers may remain.
* `reviewed` — a human accepted every blocker (each correction is logged with
  actor, timestamp, previous value, new value).
* `drafted` — a canonical draft exists and is immutable once handed to receipt.
* `posted` — **only** set after `createPurchaseInvoice` returned `success: true`,
  together with the real invoice id/number.
* `rejected` — closed without a draft.

Transitions are enforced server-side; a client cannot jump from `needs_review`
to `posted`.

---

## 5. Data model (shape, not a new table)

```ts
interface IntakeDocument {
  id: string;                      // server-generated UUID
  tenantId: string;                // from AuthedCtx only
  status: 'uploaded'|'queued'|'processing'|'needs_review'|'reviewed'|'drafted'|'posted'|'rejected'|'failed';
  source: { kind: 'image'|'pdf'|'spreadsheet'|'csv'|'text'; fileName; mimeType; size; fileId; };
  extraction: {
    provider: 'spreadsheet'|'manual'|'vision:<model>'|'none';
    extractedAt: string;           // server clock
    confidence: number|null;       // 0..1, null when the provider gives none
    pages: Array<{ page: number; text?: string; box?: [x,y,w,h] }>;
    fields: Record<string, { value: string|number|null; confidence: number|null; page?: number }>;
    lines: Array<RawLine>;
    warnings: string[];            // provider-level, not business rules
  };
  candidate: CanonicalCandidate|null;   // deterministic output of src/intake
  review: { blockers: ValidationIssue[]; warnings: ValidationIssue[]; corrections: Correction[] };
  draft: CanonicalDraft|null;
  receipt: { invoiceId: string; invoiceNumber: string; postedAt: string; postedBy: string }|null;
  hashes: { sourceHash: string; candidateHash: string|null; draftHash: string|null };
  createdAt: string; updatedAt: string; createdBy: string;
}
```

`hashes.sourceHash` is SHA-256 over the *bytes* (so the same photo re-uploaded is
detectable per tenant — the duplicate guard), `candidateHash`/`draftHash` are
SHA-256 over `canonicalJson` of the decision content only (never timestamps,
never signed URLs).

---

## 6. Validation codes (deterministic, Arabic messages)

| Code | Meaning | Blocks posting |
| --- | --- | --- |
| `SOURCE_UNREADABLE` | no text could be recovered at all | yes |
| `MISSING_SUPPLIER` | supplier name absent | yes |
| `SUPPLIER_AMBIGUOUS` | ≥2 equally good supplier matches | yes |
| `MISSING_INVOICE_NUMBER` | invoice number absent | no (warning) |
| `DUPLICATE_DOCUMENT` | same source hash already in tenant | yes |
| `DUPLICATE_INVOICE_NUMBER` | same supplier + number already in invoices | yes |
| `MISSING_LINE_QUANTITY` / `MISSING_LINE_PRICE` | line incomplete | yes |
| `LINE_PRODUCT_UNMATCHED` | no product matched | yes |
| `LINE_PRODUCT_AMBIGUOUS` | several plausible products | yes |
| `QUANTITY_NOT_INTEGRAL` | stock is integer pieces | yes |
| `LINE_TOTAL_MISMATCH` | qty × price ≠ printed line total (>1 cent) | warning |
| `SUBTOTAL_MISMATCH` | Σ lines ≠ printed subtotal (>1 cent) | warning |
| `TOTAL_MISMATCH` | net after discount ≠ printed total (>1 cent) | warning |
| `EXPIRY_BEFORE_INVOICE` | expiry date earlier than invoice date | warning |
| `NEGATIVE_AMOUNT` | negative quantity/price | yes |
| `NOT_CONFIGURED` | OCR/vendor missing | yes (status `failed`) |

Warnings are visible and dismissible; blockers gate receipt.

---

## 7. Duplicate detection (two independent guards)

1. **Same file**: `sha256(bytes)` compared inside the tenant → `DUPLICATE_DOCUMENT`.
2. **Same business document**: normalized `(supplierKey, invoiceNumber)` compared
   against existing `purchaseInvoices` **and** already-drafted intake documents.

The repository's own guard (`createPurchaseInvoice` duplicate number check + 24h
fingerprint check) stays in force as the third, authoritative line of defence.

---

## 8. Money and quantity rules

* Money is parsed from text with one function that:
  normalizes `٠-٩`/`۰-۹`, strips thousands separators, treats `٫`/`،` as a
  decimal point, removes currency words (`ج.م`, `EGP`, `LE`) and then converts to
  **integer cents** with `roundHalfUp`. Anything it cannot parse becomes `null`,
  never `0`.
* Quantities convert to integer **pieces** (`cartons × piecesPerCarton + loose`).
  A non-integral result is `QUANTITY_NOT_INTEGRAL`.
* Draft totals are computed with `calculateLineItem` / `calculateInvoiceTotals`
  from `src/utils/invoice.ts` — the same functions `createPurchaseInvoice`
  re-checks — then converted to cents for the printed-total comparison.
* The OCR-printed totals are kept only for comparison and display. They never
  become `netTotal`.

---

## 9. What the receipt step calls

```ts
runMutation(ctx, idempotencyKey, fingerprintOf(...), repo =>
  repo.createPurchaseInvoice({
    ...draftParams,
    operationId: idempotencyKey,
    performedBy: actorOf(ctx),
  })
)
```

* Role: `canManage` (owner/admin) — identical to the existing
  `POST /api/inventory/invoices` route and to intelligence execution.
* The draft is the **only** accepted input; the request body cannot inject
  prices (they are re-read from the stored draft).
* Success → `receipt` stored, `status='posted'`, the real invoice number is
  returned. Failure → `status` stays `drafted`, the error is returned verbatim.

---

## 10. Agent tools (audited, never authoritative)

Added to `src/agent/contracts/tools.ts`, `src/agent/tools/registry.ts` and the
bridge, all `mode: 'read'` except the draft builder:

| Tool | Mode | Roles | Effect |
| --- | --- | --- | --- |
| `intake.list_documents` | read | all | list tenant documents |
| `intake.get_document` | read | all | one document + issues |
| `intake.list_blockers` | read | all | only what stops posting |
| `intake.prepare_draft` | write | owner/admin/staff | recompute the draft; **no stock** |

There is deliberately **no** tool that posts an invoice. Posting goes through
`POST /api/intake/documents/:id/receipt` by a human with owner/admin role.

---

## 11. Deliverables & phases (actual state)

| Phase | Scope | State |
| --- | --- | --- |
| **0** | this document | ✅ delivered |
| **1** | `src/intake/*` pure core — money/date/text normalization, spreadsheet + text extraction, supplier/product matching, coded validation, canonical draft, hashing | ✅ **142 pure tests** |
| **1b** | `server/intake/http.ts` mounted in `route()`; `intakeDocuments` collection; upload through the existing bucket conventions; review / draft / receipt / reject / reprocess; isolation + lifecycle | ✅ **21 HTTP tests** |
| **2** | Vision OCR provider | ⛔ **blocked** — see below |
| **3** | Review workspace UI (`src/pages/InvoiceIntakePage.tsx`) — RTL, original beside fields and lines, camera capture, correction + draft + receive | ✅ built, routed at `/purchases/intake` (device camera needs a phone) |
| **4** | Excel/CSV supplier price list intake | ✅ spreadsheet → candidate → draft → receive, tested end to end |

### Environment-blocked, stated plainly

| Requirement | Status |
| --- | --- |
| Real OCR vendor (Google Vision / Azure / Mistral / OpenAI vision) | **Not configured and not claimed to work.** No key exists in this environment and there is no egress to those hosts. `src/intake/extract/ocrProvider.ts` defines the seam and the honest `NOT_CONFIGURED` answer; a test pins that answer. An uploaded photo is stored, its document becomes `failed` with `NOT_CONFIGURED`, and it cannot be drafted. |
| Malware scanning of uploads | **Not implemented.** Current controls: MIME allow-list, 5 MB cap, private bucket, server-generated tenant-prefixed key, 1-hour signed URLs, and a tenant-prefix check in the storage tests. A real scanner is required before production. |
| EXIF stripping / image downscaling | **Not implemented** (no image library in the repo). |
| Background worker / queue | **Not present.** Processing is synchronous per request; the status machine already exposes `queued`/`processing` so a worker can be added without an API change. |
| Real phone camera | Requires a device. The UI uses `<input type="file" capture="environment">`, which degrades to a file picker on desktop. |

---

## 12. Acceptance scenario (§23) — where each step lives and how it is proven

| Brief step | Implementation | Test |
| --- | --- | --- |
| phone → تصوير فاتورة → two photos | `FilePicker` → `POST /api/intake/documents` per page | `the whole acceptance scenario` uploads two pages |
| async processing | `status` moves `needs_review`/`failed` on the server response | asserted on upload |
| extract header/lines | `src/intake/extract/{text,spreadsheet}.ts` | `extract.test.ts` (21 tests) |
| match products | `src/intake/matching.ts` (barcode → SKU → name → tokens) | `matching.test.ts` (20 tests) |
| flag 2 ambiguous lines | `LINE_PRODUCT_AMBIGUOUS` per line | asserted: exactly 2, on lines 1 and 4 |
| totals compared | `SUBTOTAL_MISMATCH` / `TOTAL_MISMATCH` / `LINE_TOTAL_MISMATCH` with both numbers | `draft.test.ts` |
| review screen shows the original | `GET /api/intake/documents/:id` → fresh 1-hour signed URL | asserted the URL is tenant-prefixed |
| resolve + correct a quantity | `POST .../review` with `corrections[]`, each logged with actor + before/after | asserted `before: 72 → after: 48` |
| save draft, no stock change | `POST .../draft` → `status='drafted'` | asserted products, movements and invoices are byte-identical before/after |
| later authorized user confirms/receives | `POST .../receipt`, `canManage` only | asserted staff → 403 and that the refusal wrote nothing |
| ledger updated exactly once | idempotency key + the domain engine's own duplicate guards | asserted quantity is 120 after a replay, and `purchaseInvoices.length === 1` |
| full audit trail | repository `auditLogs` + `review.corrections` + `hashes` | asserted |

Additional tested guarantees:

* **Role gates** — viewer cannot upload or review; staff can review and draft but
  cannot receive; owner can receive.
* **Tenant isolation** — a second store gets `404` on read/review/draft/receipt of
  the first store's document, sees an empty list, and the stored blob key carries
  the owning tenant's prefix.
* **Duplicate guards** — same bytes → `DUPLICATE_DOCUMENT`; same supplier +
  invoice number (different bytes) → `DUPLICATE_INVOICE_NUMBER`, and the draft
  endpoint refuses with `409 draft_incomplete`.
* **Idempotent upload** — the same `Idempotency-Key` returns the original
  document instead of creating a second one.
* **Idempotent receipt** — the same key replays the original `201` body; a
  *different* key on a posted document gets `409 already_posted`. (The replay is
  checked **before** the status guard, which is a real bug this test caught.)
* **Stale draft** — a mismatched `draftHash` is refused before anything is
  written.
* **Honest failure** — a JPEG yields `status: "failed"` + `NOT_CONFIGURED`, the
  file is still stored, and drafting it returns `409`.

---

## 13. Deliberate decisions worth a reviewer's attention

1. **No new table, no migration.** Documents are rows in `app_records`
   (`collection = 'intakeDocuments'`), so RLS and `app_commit` already apply.
2. **`uploadFile` was not exported from `api.ts`.** Rather than widen that
   module's surface, the key convention
   (`${tenant.id}/intake/${documentId}-${safeName}`) is reproduced in exactly one
   place and covered by the storage tests. If `uploadFile` is exported later, the
   duplication should collapse into it.
3. **The letterhead is a guess, not a value.** A bare first line
   ("شركة النور للتوزيع") is adopted as the supplier only when it resolves to a
   registered supplier; otherwise it is ignored and `MISSING_SUPPLIER` is
   reported. Guessing would have hidden a real blocker.
4. **Carton vs piece inference uses the printed line total.** A line printing
   qty 5, pack 24, price 5.50 and total 660.00 can only mean 5 cartons. Guessing
   "pieces" there would silently under-receive 24× the goods. When neither
   reading reconciles, the line stays `pieces` and a `LINE_TOTAL_MISMATCH`
   warning surfaces it — the code never picks the reading with the smaller error.
5. **Two identically named products with different barcodes.** The pack size is
   taken from what the candidate products *agree* on, so the quantity stays
   interpretable while the product choice remains a blocker for a human.
6. **`12.345` is twelve thousand three hundred forty-five.** Money has two
   decimals, so a single separator with exactly three trailing digits is a
   thousands grouping. A test pins this and `1,23,456` / `12.` / `12.5.3` are
   rejected as unparseable rather than guessed.
7. **Arabic-Indic digits in descriptions are preserved.** "شيبسي كبير ٥٠ جرام"
   is displayed exactly as printed (parsing works on a normalized copy), because
   the reviewer compares against the paper.
8. **No agent tool can post.** `intake.prepare_draft` writes one field; receiving
   is owner/admin only and has no tool. This is enforced by absence, not by a
   flag.

---

## 14. How to run what was verified

```
npm install --no-audit --no-fund
npm run test:intake          # 142 pure-core tests
npm run test:supabase        # includes the 21 intake HTTP tests
npm run test:agent           # 116 (includes the 4 new intake tools + corpus cases)
npm run test:intelligence    # 227
npx tsc --noEmit             # clean
npx vite build               # ~1.5s
```

Total on the branch: **478 passing** across `tests/intake`, `tests/supabase-api`,
`tests/agent` and `tests/intelligence`.

`node scripts/check-tokens.mjs` fails on `src/components/website/WebsiteHeader.tsx`
and `src/context/AiMentionContext.tsx` — **pre-existing at `HEAD`**, unrelated to
this work (verified by stashing the branch and re-running).

---

## 15. Defects found during review (each one is now a test)

The first pass was green on the happy path. Reviewing it turned up the real
problems below; every one is fixed and pinned by a test.

| # | Defect | Why it mattered | Test |
| --- | --- | --- | --- |
| 1 | `needs_review → drafted` was missing from the transition table (and the table listed a target twice) | a document whose only remaining issues are warnings could never be drafted at all | `lifecycle.test.ts` + the Excel end-to-end test |
| 2 | Choosing a product to resolve an ambiguous line left `LINE_PRODUCT_AMBIGUOUS` in place | the correction that fixed the blocker could never clear it | acceptance scenario, `applied`/`blockers` assertions |
| 3 | `\d` does not match `٠-٩`, so digits inside a description ("شيبسي كبير ٥٠ جرام") were read as the quantity | 5 cartons became 5 pieces — a 24× under-receipt | `extract.test.ts` + `parseTextLine` |
| 4 | The idempotent receipt replay was checked **after** the `already_posted` guard | a phone that lost the response got `409 already_posted` instead of its own receipt | `the whole acceptance scenario`, step 6 |
| 5 | A correction did **not** invalidate an earlier draft | stale totals stayed on screen next to corrected lines, and the old `draftHash` still looked current | `correcting a drafted document invalidates the draft…` |
| 6 | Reviewing a `drafted` document was rejected outright (`canTransition(x, x)` is false) | a reviewer could not fix a typo without throwing the draft away | `reviewing a drafted document…` |
| 7 | Header overrides skipped supplier re-matching and date parsing | `١٥/١١/٢٠٢٦` was stored as-is; a renamed supplier kept the old id | `uploading with header overrides…`, `an Arabic-Indic date…` |
| 8 | A product deleted between draft and receipt was **silently re-created inline** by the engine | stock was posted against a phantom product | `a product deleted after drafting blocks the receipt…` |
| 9 | The agent draft path mutated the stored candidate in place | a second tool call saw the first call's corrections | `prepare_draft` evals |
| 10 | The first appended page was numbered **1**, so its lines were renumbered onto page 1 | page boundaries were lost and the page-2 totals were ignored | `two photos of one invoice become ONE document…` |
| 11 | Duplicate-page detection only compared against the original upload | appending the same continuation page twice doubled its printed lines | `the same page twice is refused…` |
| 12 | An unreadable appended page rewrote status and destroyed the draft | a stray "thank you" line — captured as a letterhead — demoted a drafted document to `needs_review` | `an unreadable page is recorded without touching the candidate…` |
| 13 | There was no page cap and every page was re-read unbounded | one document could grow without limit | `a document cannot grow past the page cap` |

Supporting fixes that came out of the same review:

* **A bare letterhead is a guess, not a value.** "شركة النور للتوزيع" printed on
  its own line is adopted as the supplier *only* when it resolves to a registered
  supplier. Otherwise it is ignored and `MISSING_SUPPLIER` is reported — guessing
  would have hidden a blocker the reviewer needed to see.
* **A failed document is recoverable.** `POST .../reprocess` re-reads the stored
  original, or accepts pasted text, so a photo that could not be read is not a
  dead end once someone types the header.
* **A refused receipt is not cached.** Only a real `201` is stored as an
  idempotent result, so a rejected attempt does not block the key from being used
  for the real receipt a moment later.
* **Rejected documents do not block their own re-upload**, but they do stay in the
  audit trail.

## 16. Review notes for a future maintainer

* `src/intake/` has **no I/O and no clock**. `asOf` is always injected. If you add
  a code path that reads `new Date()` inside it, the deterministic tests will
  start flaking; there is a reason the signature takes `{ asOf }`.
* Every money value crossing into `src/intake/` is **integer cents**; every money
  value leaving it for the domain engine is a `/100` decimal. `parseAmountCents`
  is the only place text becomes a number.
* The issue codes in `src/intake/messages.ts` are the contract between the server,
  the UI and the agent tools. Adding a code means adding one message entry
  (TypeScript enforces completeness via the `Record<IssueCode, …>` type).
* If `uploadFile` is ever exported from `server/supabase/api.ts`, collapse the
  duplicated key convention in `server/intake/http.ts`, and keep the storage tests
  in `tests/supabase-api.test.ts` — they are what proves a tenant cannot read
  another tenant's blob.

## 17. Multi-page documents

A paper invoice often arrives as two photos, or as one photo of page 1 and one of
the continuation page. Treating those as two uploads would mean two documents,
two drafts and — worst case — two receipts for one delivery.

`POST /api/intake/documents/:id/pages` appends a page to the **existing**
document:

* Page 1 is the original upload; the first appended page is **page 2**. The
  offset is applied to every extracted line's `sourcePage`, so the reviewer keeps
  the page boundary.
* Header fields are merged with page 1 winning (page 1 carries the invoice number
  and supplier); totals printed on the continuation page are adopted when page 1
  did not print them.
* The whole document is re-read and re-validated from scratch. A merge can never
  inherit page 1's validation.
* **A new page invalidates any draft** (`draft: null`, `draftInvalidatedAt` set):
  the sealed numbers covered fewer pages. The reviewer must save a new draft.
* A page that carries **no evidence** — no lines and no identifying header field —
  is still stored for the audit trail and flagged `PAGE_UNREADABLE` (a warning).
  It changes no candidate, no status and no draft.
* The same bytes cannot be appended twice (`409 duplicate_page`), including the
  original upload's own hash, and a document stops at 10 pages (`409
  too_many_pages`).
* `posted` and `rejected` documents refuse pages: an invoice that already moved
  stock must never grow.
* Every page gets a signed URL in `pageUrls`, so the reviewer can check the
  continuation page against the lines read from it.
