# Inventory plan outputs — output-layer refactor

Scope: how a recommendation is **described and totalled**. The deterministic
engine, its rules, its numbers and its hashes are unchanged. Where a number was
wrong on screen, the wrong part was the aggregation or the label, and both are
fixed here with a test that proves the error first.

---

## 1. The finding

`FinancialImpact.potentialRecoveryCents` (`src/intelligence/types.ts`) is one
field whose meaning changes with the action type. Read from
`src/intelligence/actions.ts`:

| Action | What the field holds | Kind of money |
|---|---|---|
| `price_reduction` / `promotion` | `expectedSoldUnits × proposedPrice` (`actions.ts:329`) | **revenue** (gross sales value) |
| `supplier_return` | the supplier refund (`actions.ts:458`) | **cash** |
| `replenish` | `unitMargin × shortfall` (`actions.ts:532-547`) | **profit** |
| `warehouse_transfer` / `quarantine_disposal` | `qty × price` (`conditionalImpact`, `:236`) | **book value** |

`plan.summary.totalPotentialRecoveryCents` (`plan.ts:194`) summed all four, and
the plan screen printed that sum as «استرداد متوقع» in four places and as
«المال على الطاولة» in a fifth.

This was not a wording problem. Adding sales revenue to gross profit to a
supplier credit to the book value of stock being destroyed produces a number
that does not correspond to any quantity in the business.

Evidence, from the test fixture in `tests/intelligence/plan-output-ux.test.ts`:

```
revenue  538.65   (markdown)
cash     210.00   (supplier return)
cost   1,320.00   (purchase the shop must make)
book     450.00   (stock written off)
------------------------
"recovery" 2,518.65   ← what the old screen showed
```

## 2. What replaced it

`src/intelligence/metricDictionary.ts` (new)

* `METRICS` — six metrics, each with `kind` (`revenue | cost | profit | cash |
  book_value`), Arabic label, formula, requirements and applicable actions.
* `metricForAction(action, key) → { cents: number | null, labelAr, kind,
  unavailableReasonAr, modeled }`. `null` means *cannot be computed*; `0` means
  *computed to zero*. They are never conflated.
* `summarizeMoney(actions) → { tallies[], unavailable[], incomplete }`.
  **There is deliberately no total field.** The type system refuses to produce
  the old mixed sum.
* `summarizePlanMoney(actions) → { open, all, pricedCount, unpricedCount, empty }`.

`src/intelligence/recommendationCopy.ts` (new)

* `buildRecommendationCopy(action) → { titleAr, problemAr, resultAr, nextStepAr,
  executionAr, manual }` — problem, action and result as **three separate
  fields**, never concatenated into a label.
* `executionSentence` translates every English engine `executionNote` into an
  Arabic sentence (including *"No purchase-order draft workflow exists in this
  backend"*), and reports `manual: true` so the UI cannot offer a button the
  backend cannot honour.
* Arabic plural forms for the unit noun (`1 قطعة`, `2 قطعتان`, `3-10 قطع`,
  `11+ قطعة`), unit inferred from the product category.
* `formatEgp(null)` returns «غير متاح», never `0.00`.

## 3. Old → new text, per screen element

| Location | Old | New |
|---|---|---|
| Page subtitle | `خطة … · 4 توصيات · استرداد متوقع 2,518.65 ج.م` | `خطة … · 4 توصيات · 4 قرارات تنتظرك` |
| Row, first line | `تخفيض سعر · تكدس مخزون · SKU-…` (two engine labels) | SKU only |
| Row, recommendation | `خفّض السعر على 57 وحدة إلى 9.45 ج.م (−14.1%)` | problem sentence, then `خفّض سعر بيع 57 كيس من 11.00 ج.م إلى 9.45 ج.م`, then the result sentence |
| Row, money column | `2,518.65 ج.م` under «استرداد متوقع» | per-action figure with its own label, e.g. `538.65 ج.م / الإيراد المتوقع من الكمية / إيراد متوقع` |
| Unpriceable row | `—` (read as zero) | `غير متاح` + the reason ("تكلفة شراء الوحدة غير مسجلة…") |
| Brief panel 2 | «المال على الطاولة» = one figure, split by actionability | «الأرقام المالية، كل نوع على حدة»: one line per metric, then the same split as "executable now" / "pending", each still per metric, plus a sentence saying why there is no total |
| Status cell | one badge, `proposed` and `awaiting_approval` both «مقترح» | decision badge (`ينتظر قرارك`, `وافقت عليه`, …) **and** an execution line (`يُنفَّذ يدوياً`, `نُفِّذ على المخزون`) |
| Detail panel | «لماذا هذه التوصية؟» then numbers | new first block: «ما الذي سيتغيّر» + «التنفيذ», with decision and execution shown as two separate chips |
| `hold_review` action label | «مراجعة بدون إجراء» | «مراجعة يدوية للصنف» |
| Condition labels | «تكدس مخزون», «نقص توريد» | «مخزون أعلى من المستهدف», «مخزون أقل من حد الطلب» |
| `buildWhyExplanation` | `«الصنف» عليه تكدس مخزون.` | `«الصنف» مخزونه أعلى من المستوى المستهدف.` |
| Disposal result | (none — the money cell showed `120.00` "recovery") | «تُشطب قيمة دفترية قدرها 450.00 ج.م — خسارة محققة، ولا يدخل أي مبلغ للخزنة.» |
| `decisionBrief.blockedReason` | raw English `executionNote` rendered under the row | translated Arabic step |

## 4. Per-type matrix

| Action type | Primary metric | Kind | In `استرداد`-style total before? | Now |
|---|---|---|---|---|
| `price_reduction` | `expectedSalesRevenue` | revenue | yes (summed) | own line, labelled revenue, flagged as modelled when demand is unmodelled |
| `promotion_review` | `expectedSalesRevenue` | revenue | yes | own line |
| `replenish` | `purchaseCost` | cost | yes — a cost counted as a recovery | own line, labelled «تكلفة الشراء المطلوبة» |
| `supplier_return` | `supplierRefund` | cash | yes | own line, the only cash figure |
| `quarantine_disposal` | `inventoryBookValue` | book_value | yes — value of stock being destroyed | own line, labelled «تكلفة المخزون المتأثر» |
| `warehouse_transfer` | `inventoryBookValue` | book_value | yes | own line |
| `stop_replenishment` | `inventoryBookValue` | book_value | yes | own line |
| `margin_review` | `inventoryBookValue` | book_value | yes | own line |
| `hold_review` | `inventoryBookValue` | book_value | yes | own line |

## 5. API / DTO changes

Backward-incompatible on purpose — the removed fields could not be given a
correct meaning.

| Surface | Removed | Added |
|---|---|---|
| `PlanSummary` | `totalPotentialRecoveryCents` | `money: MoneySummary` |
| `DecisionBrief` | `openRecoveryCents`, `actionableRecoveryCents`, `stuckRecoveryCents` | `money`, `actionableMoney`, `stuckMoney` (all `MoneySummary`) |
| `DecisionBriefEntry` | `recoveredCents` | `amountCents: number \| null`, `amountLabelAr`, `amountKind` |
| `RegimeResult` (robustness) | `potentialRecoveryCents` | `money: MoneySummary` |
| `ScenarioResult.deltas` | `potentialRecoveryCents` | `pricedActions` (a count, not a money mix) |
| Agent tool `intelligence.scenario` | `deltas.potential_recovery` | `deltas.priced_actions` |
| Agent tool `intelligence.assess_risk` | `regimes[].potential_recovery` | `regimes[].money` |

`planHash` is **unaffected**: `computePlanHash` hashes the summary, but the hash
is only used for in-run equality through `decisionContent`, which never included
`summary`. `decisionHash`/`artifactHash` change, which is correct — the derived
content changed.

`FinancialImpact.potentialRecoveryCents` itself is kept (the engine writes it and
the trace needs it) and now carries a comment naming its four meanings and
pointing at the dictionary.

## 6. Changed files

**New**
- `src/intelligence/metricDictionary.ts`
- `src/intelligence/recommendationCopy.ts`
- `tests/intelligence/metric-dictionary.test.ts` (19 tests)
- `tests/intelligence/recommendation-copy.test.ts` (26 tests)
- `tests/intelligence/plan-output-ux.test.ts` (26 tests, the spec's acceptance suite)
- `scripts/tmp-shots/render-plan-html.ts` + fixture — capture harness for the screen

**Modified**
- `src/pages/IntelligencePage.tsx` — `ActionMoneyCell`, `MoneyGroups`, new row/card
  layout, per-kind brief panel, decision+execution status split, detail-panel block
- `src/intelligence/decisionBrief.ts` — per-kind money, translated block reasons
- `src/intelligence/explain.ts` — `conditionProblemSentence`, grammatical condition forms
- `src/intelligence/plan.ts`, `types.ts`, `robust.ts`, `scenario.ts`,
  `src/api/agent/appBridge.ts`, `src/intelligence/index.ts`
- `tests/intelligence/decision-brief.test.ts` (rewritten money assertions),
  `tests/intelligence/supersede.test.ts`, `tests/unit/intelligence-page-clicks.test.ts`

## 7. Test output (verbatim)

```
$ npm test
# tests 361   # pass 361   # fail 0     (unit)
# tests 59    # pass 59    # fail 0     (supabase-auth)
# tests 116   # pass 116   # fail 0     (agent)
# tests 360   # pass 360   # fail 0     (intelligence)
# tests 209   # pass 209   # fail 0     (intake)

$ npx tsc --noEmit          → clean
$ npx vite build            → ✓ built in 1.66s
$ npm run check:bundle      → ✅ passed, 473.9 kB first paint (budget 620)
$ npm run check:tokens      → ✅ passed (0 forbidden brand refs, 0 hardcoded fonts, 0 shared-layer hex)
```

Two pre-existing unit assertions had to change, and both changes are evidence
for the finding rather than accommodation of it:

* `the brief names the first decision and the money split` asserted «المال على
  الطاولة» and the totals `259.84` / `120.00`. `120.00` was the disposal's
  `potentialRecoveryCents` — the value of stock being destroyed, presented as
  money recovered. It now asserts the book value `500.00` under
  «تكلفة المخزون المتأثر».
* `a condition chip narrows the list` matched the chip text «تكدس مخزون».

## 8. Screens

No browser binary is available in this sandbox (`playwright install` cannot
reach the download host, and no system Chromium exists), so PNG screenshots
could not be produced here. Instead the real component tree was rendered with
jsdom against a fixed plan fixture using the compiled production CSS:

- `scripts/tmp-shots/out/plan.html` — the captured screen
- `scripts/tmp-shots/out/screens.html` — the same markup in 1440px and 390px frames

Regenerate with `npx tsx scripts/tmp-shots/render-plan-html.ts` (run `vite build` first and copy
`dist/assets/index-*.css` to `scripts/tmp-shots/out/app.css`).
The DOM is real; only the pixels are not baked into an image.

## 9. Unresolved / honest gaps

1. **No elasticity model.** A markdown's revenue figure is "all of it sells",
   which the copy states («الكمية المبيعة تقديرية لأن الطلب غير مُنمذج»). It is
   labelled, not fixed — fixing it needs a demand model that does not exist.
2. **Pending purchase orders are not stored**, so replenishment is not netted
   against incoming stock. The copy says so instead of silently ignoring it.
3. **No supplier-return policy storage**, so a refund is often unpriceable; it
   appears in `unavailable` with the reason.
4. **`hold_review` still has no execution path** and no money of its own; it is
   `book_value` of the affected stock by convention.
5. **`promotion_review` and `margin_review`** carry no computed discount, so
   their action sentence stays advisory rather than numeric.
6. **Agent tool payloads changed shape** (`potential_recovery` → `money`). Any
   external consumer of these tools must be updated; there is no compatibility
   shim, because there is no correct value to shim to.

## 10. Metrics removed rather than relabelled

| Removed | Why it could not be made correct |
|---|---|
| `summary.totalPotentialRecoveryCents` | sums four kinds of money |
| `brief.openRecoveryCents` / `actionableRecoveryCents` / `stuckRecoveryCents` | same sum, split three ways |
| `entry.recoveredCents` | per-row "recovery" that was a cost for replenishment |
| `RegimeResult.potentialRecoveryCents` | same sum over a whole regime |
| `ScenarioResult.deltas.potentialRecoveryCents` | difference of two invalid sums |
