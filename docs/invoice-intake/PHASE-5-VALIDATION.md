# Invoice Intelligence Engine — Phase 5: deterministic validation and tax-aware totals

**Scope:** make the numbers the reader understands survive as far as the validator, and
make the validator stop denying arithmetic it cannot see. Every uncertain value is
flagged; nothing is invented to force consistency.

No DB migration, no new posting path. `draft.ts` is still the only arithmetic validator.

## 1. The gap Phase 5 closes

Phase 4 taught the reader that a line total can legitimately include VAT and a
percentage discount. It then **threw that knowledge away at the `RawLine` boundary**:

```
reader sees:  ¥ 5 × 24.00, discount 10%, VAT 14%   →  136.80  ✓ consistent
RawLine gets: { quantity: 5, unitPrice: "24.00", lineTotal: "136.80" }
```

`draft.ts` compared `5 × 24.00 = 120.00` to the printed `136.80` and flagged
**every line of every VAT invoice** as `LINE_TOTAL_MISMATCH`. The same loss produced
`SUBTOTAL_MISMATCH` (the printed subtotal is pre-tax, the line totals are not) and
`TOTAL_MISMATCH` (the net check only knew how to subtract a discount, not add VAT).

This is worse than not reading the tax column: it is a false alarm produced by our own
data loss, and a reviewer who sees every line flagged learns to ignore the flags.

## 2. What landed

| Change | File |
|---|---|
| One place that decides rate-vs-amount, and refuses when it cannot | `src/intake/tax.ts` (new) |
| `resolveLineBasis` — which recipe, if any, reproduces the printed total | `src/intake/tax.ts` |
| `ReceiptLineReading` carries the rate/amount, the basis and the recomputed total | `src/intake/fields.ts` |
| `RawLine` carries `taxText`/`taxRatePercent`/`taxCents`/`totalBasis` | `src/intake/types.ts` |
| `toRawLine` stops discarding them | `src/intake/receipt.ts` |
| `CandidateLine` gets `discountRatePercent`, tax fields, `totalBasis` | `src/intake/types.ts`, `src/intake/candidate.ts` |
| Document-level `taxTotal` read and carried | `src/intake/receipt.ts`, `src/intake/candidate.ts` |
| Line check honours the stated basis | `src/intake/draft.ts` |
| Subtotal check sums lines net of tax when every line states a rate | `src/intake/draft.ts` |
| Net check accepts `subtotal + VAT` | `src/intake/draft.ts` |
| Two new Arabic messages | `src/intake/messages.ts` |
| 25 tests | `tests/intake/tax.test.ts` |

## 3. The decisions that matter

### A cell is a rate or an amount — never both, never a guess

`readPercentOrAmount` classifies on the **ink**, not on intent:

| printed | reading | why |
|---|---|---|
| `14%` | rate only | the sign is explicit |
| `14.00` | amount only | two decimals is money |
| `10` | **both** | on a 100.00 line, 10 pounds and 10 percent both give 90.00 |
| `250` | amount only | above 100 it cannot be a rate |
| `114%` | neither | implausible; `LINE_TAX_RATE_INVALID`, never applied |

`rateOf` returns `null` for `both` and `amountCentsOf` returns `null` for `both` — the
classifier refuses rather than picking the convenient reading.

### A basis is stated only when exactly one recipe fits

`resolveLineBasis` builds every candidate the cells allow and compares each to the
printed total:

- exactly one fits → `stated`, and the basis travels with the line;
- several fit → `ambiguous`, **no basis recorded**, note names the readings;
- none fits → `inconsistent`, a real finding;
- gross unknown → `unknown`, nothing claimed.

An early version deduplicated candidates by basis alone, which collapsed "discount as
money" and "discount as percent" into one and turned a genuine ambiguity into a stated
fact. Candidates now carry `discountReading` as well as `basis`.

### The validator accepts the stated basis — and nothing else

```ts
const expected =
  stated === 'plus_tax' || stated === 'less_discount_plus_tax' ? withTax : discounted;
if (Math.abs(expected - printedCents) > CENT_TOLERANCE) → LINE_TOTAL_MISMATCH
```

The VAT figure does **not** become a wildcard. A line whose basis says `+14%` but which
prints the pre-VAT total still fails, and so does a total of 200.00 on a
`5 × 24 + 14% = 136.80` line. What the basis removes is the false alarm, not the check.

### Document totals are allowed to include VAT

- **Subtotal**: when *every* printed line states a tax rate and its basis includes tax,
  the lines are summed net of that tax and compared to the printed subtotal. If any line
  is missing a rate, the comparison uses printed totals unchanged and any difference is
  reported.
- **Net**: `subtotal − discount` and `subtotal − discount + tax` are both computed; the
  check passes when the printed figure equals either, and the route that matched is
  recorded in `details.reason`.

### One issue code per finding

`LINE_TOTAL_BASIS_UNSTATED` was written and then removed: to a reviewer, "the basis is
unstated" and "the total is wrong" are the same fact — the printed total does not match
the arithmetic. `details.statedBasis` says which flavour without splitting the contract.
Keeping one code also means every existing test of the mismatch keeps its meaning.

### `CandidateTotals` gained `taxCents` deliberately

It is an in-memory candidate shape, never written to the database, so extending it is
safe. The alternative — parsing the tax total back out of `candidate.notes` — would have
been cheaper and wrong.

## 4. Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run test:intake` | **411 / 411** (386 + 25 new) |
| `npm run test:supabase` | 59 / 59 |
| `npm run test:agent` | 116 / 116 |
| `npm run test:intelligence` | 361 / 361 |
| `npm run build` | ✓ 1.76 s |
| `npm run check:bundle` | passed |

End-to-end on the Phase 4 A4 fixture (4 items, 10% discount on one, 14% VAT on all,
subtotal 864.50, VAT 121.03, net 985.53), `validateCandidate` now returns **only**
`LINE_PRODUCT_UNMATCHED` — correct, because that test uses an empty catalog. Zero
arithmetic findings on a correct invoice; the same invoice produced three before.

`npm test` remains red on `main` via `AgentChat.tsx`/jsdom — pre-existing, untouched.

## 5. What is not done

- **No benchmark.** Still no recognition rate claimed. These are fixture tests.
- **VAT is assumed uniform.** Lines are summed net of tax only when *all* of them state
  a rate; a mixed invoice (some lines VAT-inclusive, some not) falls back to the strict
  comparison and reports the difference. Handling mixed rates properly needs a per-line
  tax code, which the domain does not have.
- **No VAT rate validation against a reference.** 14% vs 15% is not checked against the
  tax authority; the reader only checks that the arithmetic is self-consistent.
- **Pack-size conversion is not integrated** with the new basis fields: a carton line
  whose total includes VAT is checked per piece, and the two features have not been
  tested together.
- **`LINE_TAX_UNRESOLVED` is defined and translated but never emitted.** The ambiguous
  case is currently reported through `ReceiptLineReading.assignment` + `noteAr`, which
  reaches the review screen; the issue code would only be needed once line-level tax
  ambiguity is consumed structurally downstream. Stating it plainly rather than
  claiming a code path that does not run.
- Phases 6 (review UX) and 7 (benchmarks) remain unstarted.
