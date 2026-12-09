# Real-receipt findings — a phone photo of an Egyptian supermarket receipt

**Source:** a photograph supplied by the user, `tests/intake/fixtures/mansour-receipt.jpeg`
— a crumpled thermal receipt from «أسواق» (Mansour Group), 2021-04-25, photographed
one-handed with a thumb over the left edge.

**Why it matters:** it is the first fixture in this project that was *not* written by the
same person who wrote the parser. The synthetic fixtures shared the parser's assumptions;
this receipt disagreed with six of them at once.

Geometry measured from the image lives in `tests/intake/mansour-receipt.ts`; the
assertions are in `tests/intake/real-receipt.test.ts`.

## 1. What the user reported

An upload produced:

- a blocker `SOURCE_UNREADABLE` whose text read «خدمة قراءة المستندات مش متاحة دلوقتي —
  المشكلة في الخدمة، مش في صورتك»
- two warnings, one about a missing image library, one `NOT_CONFIGURED`

So the message said "not your image" while the **code** said the source was unreadable,
and nothing at all was read from a photograph of a perfectly clean receipt.

## 2. Nine defects found, all fixed

Each is now a test. Ordered by how much they cost.

### 2.1 The issue code contradicted its own message

`server/intake/http.ts` hardcoded `code: 'SOURCE_UNREADABLE'` for *every* failure while
the message came from `diagnoseFailure`, which correctly distinguishes a deployment
problem from a document problem. The reviewer saw a red blocker blaming their photo with
a subtitle saying the opposite — and the code is what they quote to support.

`PROVIDER_UNAVAILABLE` is now its own issue code with its own Arabic message, and the
details carry `blamesDocument: false`.

### 2.2 A parenthesised amount was read as POSITIVE

`(3.00)` — accounting parentheses, i.e. minus three — parsed to **+3**. On this receipt
every discount is printed that way, so each discount became a surcharge, no discounted
line could ever reconcile, and the discounts were invisible to the totals.

### 2.3 A scale weight was not a number

`0.1800` — 180 g of cold cuts — was rejected by a two-decimal number pattern, so the
quantity was empty on the weighed line. Four decimals are now accepted.

### 2.4 The quantity column was unrecognised

The column is labelled «عدد/الوزن» (count/weight), because a scale either counts items or
weighs them and the two share one column. Not in the vocabulary, so **every** line had no
quantity, and the reader then took the pack size («500 جم») as the price.

### 2.5 Per-item discounts were consumed as the document discount

Each discount is a **row beneath its item**, not a column. `matchLabel` consumed the first
one as the document's `discountTotal` — taking the wrong number *and* marking the row
consumed, so the item above never received its discount.

Discount rows are now detected (discount wording **and** exactly one negative amount),
attached to the item above, and never treated as a document total.

### 2.6 A discount row did not change what the line should total

The printed line total is the **gross**; the discount is a memo on the next row and the
net is only computed at the bottom. Feeding the row discount into the basis resolver made
it expect 37.95 against a printed 40.95 — four false `inconsistent` verdicts on a receipt
that is arithmetically perfect.

A discount in a **column** is a term in the total. A discount on its own **row** is
recorded and carried, but does not change the expectation.

### 2.7 The column header supplied a labelled value

«الصنف عدد/الوزن السعر الإجمالي» matched the «الإجمالي» label, and the net total became
the string «السعر عدد/الوزن الصنف» — a column heading recorded as an amount. The header
row is now excluded from label matching.

### 2.8 The value was searched only AFTER the label

Arabic receipts print the amount to the **left** of its label. For «93.19 المجموع الكلى»
nothing follows the label, so the match failed and the search fell through to the shorter
«المجموع», recording a subtotal of «الكلى». The value is now taken from before the label
*when the label ends the row* — so «المجموع قبل الضريبة 864.50» still yields the amount,
because its trailing words belong to the same phrase.

### 2.9 Label ranking used length, then position — in the wrong order

A row can contain two labels («المجموع قبل الضريبة» holds both «المجموع» and «الضريبة»).
Sorting by length matched the longer «الضريبة» first and recorded the subtotal as the tax.
Ranking is now **earliest position first**, then length.

Two smaller ones alongside: `«نقدى مستحق 6.80»` (change due) became a fifth line item
because the table reader never consulted `NON_ITEM_WORDS`, and the weighing tolerance of
one cent was too tight for a line whose weight and amount are both rounded (0.18 × 128.99
= 23.2182, printed 23.22).

## 3. Result

All four items are read, each reconciles, and the totals agree with the paper:

| item | qty | price | printed | discount |
|---|---|---|---|---|
| بريدثون جينة فيتا 500 جم | 1 | 40.95 | 40.95 | (3.00) |
| المراعي أين كامل الدسم 1 لتر | 1 | 16.25 | 16.25 | (2.00) |
| جينة تيدر مستورد 1 كجم | **0.1800** | 128.99 | 23.22 | (5.22) |
| المراعي زبادي طبيعي 105 جم | 1 | 32.50 | 32.50 | (9.51) |

gross 112.92 − discounts 19.73 = **93.19**, which is the printed «المجموع الكلى», and
the printed «توفير 19.73» equals the discount sum exactly.

## 4. What is still not right

- **This is a transcription, not an OCR benchmark.** The fixture supplies the text and
  measured geometry; it does not prove the OCR engine can read that photograph. The
  end-to-end pixel path is still unmeasured (Phase 7).
- **The barcode/SKU and cashier identifiers are not extracted.** «10035485» and «12» are
  read as text but only the invoice number is a field.
- **`paid` still carries its label word** on this receipt («100.00 نقدى») — cosmetic, and
  the amount is right, but the string is not clean.
- **The «توفير» (saving) line is reported as skipped**, not as a field. It equals the
  discount sum and could be cross-checked.
- The five images below the fold (delivery number, returns policy) are skipped, correctly,
  but are not distinguished from data we failed to read — `TableReport.skippedRows` mixes
  both.

## 5. Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run test:intake` | **440 / 440** (420 + 20 real-receipt) |
| `npm run test:supabase` | 59 / 59 |
| `npm run test:agent` | 116 / 116 |
| `npm run test:intelligence` | 361 / 361 |
| `npm run build` | ✓ 1.72 s |
| `npm run check:bundle` | passed |
