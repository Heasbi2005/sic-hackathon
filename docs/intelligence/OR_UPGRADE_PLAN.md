# Operations Research Upgrade Plan

Status: **Phases 0–6 implemented, plus the §2.2 fill-rate metric** (`engine-1.4.0`,
`math-1.4.0`, `rules-2026-12-09.3`, `config-2026-12-09.3`). MILP is deferred until
freight tiers exist in the data; nothing else in this plan is open.
Scope: `src/intelligence/*`, `server/supabase/intelligence.ts`, `src/agent/*`, `docs/intelligence/*`.
Baseline audited: `engine-1.0.0`, `math-1.0.0`, `rules-2026-12-05.1` on commit `4a734d8`.

## Implementation status

| Phase | Item | Status |
| --- | --- | --- |
| **0** | §4.1 `compareIds` (locale-free ordering), §4.4 integer margin floor, §4.3 full `decisionHash` / `artifactHash` split (SHA-256) | ✅ **done** |
| **1** | §2.1 demand distribution (`σ`, CV, XYZ), §2.2 statistical safety stock `z·σ·√L` + service level + explicit fallback | ✅ **done** |
| **2** | §5 agent intelligence tools + untraceable-number guard | ✅ **done** |
| **3** | §7 walk-forward backtest harness | ✅ **done** |
| **4** | §2.5 robust quantile scenarios | ✅ **done** |
| **5** | §2.3 elasticity + newsvendor markdown (from the realised-price history already in invoices) | ✅ **done** |
| **6** | §2.4 EOQ / `(s,S)` (opt-in per tenant), MILP only if freight tiers arrive | ✅ **done** |

### §2.2 completed — fill rate as a service promise (engine-1.4.0)

§2.2 asked for **two** named service-level definitions, because buyers mean the
second one: "a cycle service level says 95% of cycles end clean; a fill rate says
95% of the units requested are served". Only the cycle service level was built in
Phase 1, so this closes the gap.

- `decimal.ts` — `normalPdf` and `normalLoss` (`L(z) = φ(z) − z·(1 − Φ(z))`),
  verified against published tables and the identity `L(z) − L(−z) = −z`.
- `metrics.ts::safetyStockForFillRate` — solves `L(z*) = (1 − β)·Q/σ` by bisection.
  `L` is continuous, convex and strictly decreasing, so the root is unique; the
  iteration count and bracket are fixed, so the result is exactly reproducible.
- **The order quantity is now an input.** A fill rate is a *per-unit* promise, so
  `β = 1 − σ·L(z)/Q` depends on how much is ordered — larger orders satisfy the
  same promise with a smaller buffer. That is the substantive difference from a
  cycle service level, and it is why `safetyStockMilli` gained
  `orderQuantityMilli` and `computeProductMetrics` estimates Q before the buffer.
- **Opt-in, default `cycle`.** `replenishment.serviceLevelMetric` defaults to
  `'cycle'`, so no stored plan changes meaning.
- **Unreachable targets are rejected.** `β = 1` is unattainable for any finite
  buffer (`L(z) → 0` only as `z → ∞`), so the failure is reported as a policy
  fallback rather than silently returning a buffer that misses the promise.
- **The right number is quoted.** `ProductMetrics` now carries
  `serviceLevelMetric` and `effectiveFillRatePct`. Before this, a fill-rate plan
  reported the *cycle* service level — 50% for a plan keeping a 95% fill rate —
  because only one metric existed. The evidence row and trace name the metric,
  since a 95% cycle service level and a 95% fill rate give different reorder
  points by design.

### Determinism audit (engine-1.3.0 final)

Four defects found by re-auditing rather than trusting the previous pass:

1. **`localeCompare` had re-entered the engine.** `pricing.ts` sorted price
   buckets with `String.prototype.localeCompare`, the exact call `decimal.ts`
   documents as forbidden: ICU builds differ between runtimes, so the bucket
   order (and therefore the fitted coefficient) could differ by host. Replaced
   with `compareIds`.
2. **`canonicalJson` sorted keys with the default comparator.** Key order feeds
   every hash. `Object.keys(...).sort()` stringifies, and for non-ASCII ids the
   order is not the code-unit order the rest of the engine guarantees. Now
   `sort(compareIds)`. Same for `lastStockInAt`.
3. **`artifactHash` changed on every run.** It hashed `createdAt`, `snapshotAt`
   and the stage durations, so two runs on identical inputs produced different
   hashes — a "verification" hash that can never verify anything. Volatile fields
   are now excluded via an explicit `VOLATILE_PLAN_FIELDS` list, and a test
   asserts two independent runs agree while `createdAt` still differs.
4. **`decisionHash`/`artifactHash` were never exposed.** `summaryOf` returned only
   `planHash`, so a client could not check that a recomputation reproduced the
   same decisions. Both are now in the plan summary.

Also removed: unused imports I had introduced (`priceAfterDiscountCents`,
`QTY_SCALE`, `RATE_SCALE`) and a dead `seen` set in the config validator.

**A drawdown action was built and then deleted.** The reasoning for it was sound —
expiry risk only offered "mark down" or "dump", and disposal is scored with zero
recovery — but probing the engine showed the assumption-based markdown *already*
proposes the margin floor for every `expiry_risk` case. A separate
`price_reduction_drawdown` candidate duplicated it at a lower preference and could
never be selected. Deleted rather than shipped as dead code.

### Phase 5 delivered — elasticity + newsvendor markdown

**The price log already existed.** `OR_UPGRADE_PLAN.md` §6.1 assumed a price event
log had to be captured first. It did not: every confirmed invoice line stores the
realised `netUnitPrice`, so a product sold at different prices over weeks is
already a natural experiment. Waiting for new data capture was unnecessary.

- `src/intelligence/pricing.ts` — `fitElasticity` (log-log least squares on
  revenue-weighted weekly buckets), `fitElasticities` (per product, with
  rejections), `optimizeMarkdown` / `markdownDecision` (newsvendor).
- **The regression is not part of the plan.** `generatePlan` runs a
  `Fit price elasticities (frozen)` stage and freezes the coefficients into
  `config.pricing.elasticityByProduct`. The decide path only reads frozen
  numbers, so a plan stays a pure function of (snapshot, frozen coefficients,
  config).
- **Rejection is a result, not a failure.** Five distinct rejections —
  `too_few_buckets`, `no_price_variation`, `degenerate_fit`, `low_r2`,
  `implausible_elasticity` — each with a sentence the UI can show. A positive
  slope is rejected explicitly: for an ordinary SKU that is seasonality or supply
  movement, and reporting it as an elasticity would justify "raise the price to
  sell more".
- **Newsvendor markdown.** `CR = (p − c)/(p − v)`, empirical CDF by nearest rank,
  expected contribution maximised over the integer-cent grid. The old behaviour
  (largest discount the margin floor tolerates) is gone.
- **The elasticity shifts the level, not the spread.** A discount that only moves
  the mean must not look like a discount that removes uncertainty, so the bucket
  probabilities are untouched and the reported sell-through stays below 1.
- **Horizon scaling is moment-matched, not multiplied.** A batch with `H` days
  left faces the *sum* of `H` daily demands: `E = H·μ`, `Var = H·σ²`. The first
  draft multiplied every observation by `H`, which inflates variance by `H²`,
  collapses `E[min(S, d)]` and makes every markdown look worthless. Caught by a
  test that asserted a longer horizon still clears the stock.
- **No elasticity ⇒ assumption, stated as one.** The model can never justify a cut
  without an elasticity (price cuts do not raise modelled demand), so "no action"
  would be an artefact of missing evidence. The deepest permitted discount is
  offered instead, labelled `basis: 'assumption'`, with `benefitBasis:
  'conditional_unknown_demand'` — the money is never presented as modelled. It is
  also only offered when expected leftover at the current price is positive.
- The markdown is evaluated against the whole expiring batch, not the slice the
  allocation ledger assigned to one finding: a price change is a product
  price update, so it moves all of those units.
- Exposed as the read-only tool `intelligence.price_elasticity` and the REST
  service `computePriceElasticity`.

### Phase 6 delivered — EOQ and the `(s, S)` policy

- `src/intelligence/eoq.ts` — `economicOrderQuantity` (`Q* = √(2KD/h)`), total
  annual cost, and `orderUpToUnits`.
- **`S = s + Q*`, not `max(s, Q*)`.** The first draft used `max`, and a test
  caught it: with `S = max(s, Q*)` the order size is `Q* − s`, so the "economic"
  quantity is never actually ordered. `S = s + Q*` is the continuous-review
  `(Q, R)` policy written as a fill-up-to rule, and it is the only reading under
  which `Q*` means anything.
- The coverage convention `μ_d × targetCoverDays` becomes a **floor**, never a
  cap. Switching the economic model on must not silently reduce target stock
  (that would trade service level for cost without anyone deciding to); a second
  test caught the draft doing exactly that by dropping a 1500-unit coverage
  requirement to 900. `coverageFloorBinding` reports when the floor — not the
  economics — set the target.
- **Opt-in and off by default.** `replenishment.orderingCostCents: 0` keeps the
  old coverage target byte-for-byte, so no stored plan changes meaning. Both
  paths are pinned in `engine.test.ts`.
- The reorder point `s` is untouched: `(s, S)` changes how much to order, never
  the service-level trigger.
- `maximumStockMilli` now uses the active policy's target, so a product sitting
  at its economic target is not reported as overstock.
- When the model does not apply (`K = 0`, zero demand, unknown unit cost, zero
  holding cost) the engine keeps the coverage target and **says why** in the
  evidence: an uncomputed EOQ must never look like a computed one.

### Phase 0 (tail) delivered — plan identity (§4.2, §4.3)

- `src/intelligence/hashing.ts` — `sha256Hex` via WebCrypto, `stableHashStrong`
  (async, canonical JSON) for audit claims; `stableHashFast` (FNV-1a 64) stays
  for in-run identity only and is never used in an audit claim.
- `sealPlan` stamps `decisionHash` (decisions only — no evidence, trace or
  assumptions, actions sorted by id) and `artifactHash` (everything). A copy edit
  or a reworded evidence row changes the artifact hash and **not** the decision
  hash, which is the point.
- Applied at both plan-persistence sites and in the agent bridge; freshness
  checks compare `decisionHash`, falling back to `planHash` for older plans.

### Phase 4 delivered

- `src/intelligence/robust.ts` — quantile regimes (p10 / expected / p90) from
  each product's **censored** demand series, re-planned as complete scenarios.
- **Minimax regret by true cross-evaluation**: each candidate plan is evaluated
  under *every* regime, not only its own. The first implementation only compared
  a plan against its own outcome, which measures value dispersion rather than
  regret and reported a spurious 70 000-cent regret on a product where no
  alternative was actually better.
- Regret is per product and never summed across products (different scales).
- Products without variance evidence get **no** low/high regime: no invented
  upside. Zero-variance demand is not given a fake range.
- Exposed as the read-only tool `intelligence.assess_risk`.
- `SnapshotInput.demandRateOverrides` is the one scenario hook, and it enters the
  snapshot hash so two runs with different overrides can never collide.

### Phase 3 delivered

- `src/intelligence/backtest.ts` — walk-forward evaluation: fixed origin lattice,
  per-origin truncation, outcome windows, and six metrics (expiry recall,
  expiry precision, at-risk overstatement, replenishment hit rate, over-order
  ratio, plan stability).
- Look-ahead is handled by contract: `truncateTo` filters (a full history is the
  normal input) and `assertNoLookAhead` throws when a caller needs the strict
  guarantee. The error names the origin and the offending date.
- Undefined metrics return `null`, never a flattering default. Zero expiries
  does **not** mean 100% recall.
- Exposed as the read-only tool `intelligence.backtest` so a user can ask
  "are these recommendations actually any good?" and get numbers, not opinion.

### Phase 2 delivered

- `intelligence.get_plan` / `get_action` / `list_data_gaps` / `simulate_scenario`
  — read-only (tier 0, all roles) tools served from `app_records`.
- `src/agent/gate/numericGuard.ts` — the "no ungrounded number" gate, wired into
  the run loop as step 8. Emits `answer.ungrounded_numbers`; sets
  `RunResult.numericGrounding`.
- `src/intelligence/service.ts` — one plan-building path shared by the REST
  handler and the agent tools, so the two cannot drift.
- System-prompt rules 13–15: deterministic decisions must come from the tools;
  no self-computed numbers; explain by citing the trace.
- 9 eval-corpus cases so the tool-selection gate covers the new tools.

Phase 0 items §4.2 (SHA-256 audit hash) and §4.3 (`decisionHash` / `artifactHash`
split) are both done — see that section above.

Tests: 322 across `tests/intelligence/*` and `tests/agent/*`; `tsc` clean;
`vite build` ≈1.5 s. Version stamps: `engine-1.4.0`, `math-1.4.0`,
`rules-2026-12-09.3`, `config-2026-12-09.3`.
One existing expectation changed by design — see §2.2's worked example.

---

## 0. The principle everything else follows from

The request is "let the AI make *deterministic* market decisions from real facts
and methods." Those two words pull in opposite directions unless you separate
them by **lifecycle stage**:

| Stage | Who/what runs it | Determinism requirement |
| --- | --- | --- |
| **Observe** — collect facts, build snapshot | code | must be a pure function of stored data |
| **Learn** — fit parameters (elasticity, σ, shelf-life) | offline job, versioned artifact | *not* required to be pure, but must be **frozen and hashed** |
| **Decide** — choose action, quantity, price | pure engine | **must be bit-reproducible** |
| **Explain** — turn the decision into language | LLM | allowed to be non-deterministic, must not add numbers |
| **Authorize** — approve/execute | human + policy gate | audited, idempotent |

The current engine only has *Decide* and a thin *Observe*. Almost every gap
below is a missing *Learn* stage plus a missing enforcement that *Explain*
cannot leak into *Decide*.

**Rule to adopt:** *learn offline → freeze the coefficients with a data hash →
decide as a pure function of (snapshot, frozen parameters, config).* That single
rule is what lets you use statistics and still claim determinism, because the
decision function never sees a random number, a clock, or a fitted value that
changed since the hash was recorded.

---

## 1. Honest audit against OR theory

| Component | Current implementation | Textbook OR | Gap |
| --- | --- | --- | --- |
| Demand rate | `D = Σ units / N` (single mean), optional fixed weekly weights | point estimate **and** its distribution (mean + variance), seasonality | **severe** |
| Safety stock | `D × safetyDays`, `safetyDays = 7` constant | `SS = z_α · σ_d · √L` (or Hadley–Whitin when lead time itself varies) | **severe** |
| Reorder point | `max(reorderLevel, D·L + D·safetyDays)` | `ROP = μ_d·L + SS`, with a stated service level α | **severe** |
| Order quantity | `target = max(ROP, D·coverDays)`, round up to carton | EOQ / `(s,Q)` / `(s,S)` from ordering + holding cost | **high** |
| Markdown / pricing | largest discount that respects the margin floor | newsvendor critical ratio / markdown optimization under a demand distribution | **severe** |
| Expiring stock | exposure-based "conditional recovery", demand impact `unknown` | per-batch perishable model: each batch is a newsvendor with a deadline and falling salvage | **high** |
| Priority | weighted sum `0.4·expiry + 0.3·exposure + 0.2·shortage + 0.1·ops`, weights hand-picked; class set separately by rules | lexicographic / dominance, or a properly elicited MAUT/AHP | **medium** (cosmetic today, see §2.6) |
| Scenario analysis | ±price%, +units treated as on-hand | robust optimization over a quantile lattice, minimax regret | **high** |
| Optimization | per-pool lexicographic selection after a canonical allocation ledger | LP/MILP **only when coupling exists** | **correct as-is** (see §3) |
| Validation | 20 unit tests on formulas and determinism | walk-forward backtest vs realized outcomes | **severe** — no evidence the decisions are *good*, only that they are *consistent* |
| AI integration | none — the planner is REST-only, the agent has no intelligence tools | LLM proposes, engine decides, gate authorizes | **severe** |

The engine is genuinely well built for what it claims: integer money, explicit
versioned config, a stage log, `planHash`, a canonical allocation ledger that
prevents two rules claiming the same units, and honest labelling of missing
data. The weakness is not engineering discipline — it is that **the stochastic
half of inventory theory is absent**, so several numbers are policy constants
wearing a formula's clothes.

---

## 2. The five upgrades that actually change decisions

Ordered by (decision impact ÷ effort). Each is stated as problem → method →
formula → data → determinism impact.

### 2.1 Demand as a distribution, not a scalar  ★ highest value

**Problem.** `rateFromQuantity(netUnits, windowDays)` collapses 30 days of
sales into one number. Everything downstream inherits that point estimate, so
safety stock, reorder points and "is this overstock?" are all computed against
a mean with no notion of how noisy the demand is. Two products with identical
means but wildly different variance get identical treatment — which is exactly
what a buyer would call wrong.

**Method.** The movement/sales ledger is already replayed in
`snapshot.ts::reconstructLedger`. Aggregate the same window into fixed buckets
(daily or weekly, bucket rule must be explicit and documented) and store the
series on `SnapshotProduct.demand`. Then:

```
mean  μ_d = (1/n) Σ q_t
var   σ_d² = (1/(n−1)) Σ (q_t − μ_d)²          unbiased sample variance
cv        = σ_d / μ_d                          coefficient of variation
```

Use **CV-driven segmentation** on top of ABC: `X` (cv < 0.5), `Y` (0.5–1.0),
`Z` (≥ 1.0). This is the standard XYZ classification and it immediately gives
the UI something honest to say: "this product's demand is erratic — the plan
is less reliable here."

**Determinism.** Bessel-corrected variance over an integer series, computed in
fixed point, is a pure function of the series. Store `μ`, `σ` as integers
(rate-micro and rate-micro² respectively) so the plan hash covers them.

**Data needed.** None new. This is the single cheapest large win.

---

### 2.2 Statistical safety stock and reorder point  ★ highest value

**Problem.** `replenishment.safetyDays: 7` is a magic number applied to every
SKU. It implies a wildly different service level for a fast mover than for a
slow one, and no service level at all is ever stated to the user.

**Method.** Standard `(ROP, Q)` policy with an explicit cycle service level α:

```
SS_cycle   = z_α · σ_d · √L
SS_fill    = alternative: solve fill rate β directly (better metric, one root-find)
ROP        = μ_d · L + SS
σ_LT       = √(L · σ_d² + μ_d² · σ_L²)        Hadley–Whitin, when L is uncertain
```

with `z_α` from a **stored, versioned quantile table** (not a library call), and
`L` per supplier once lead-time data exists (§6).

Two service-level definitions must be distinguished and named in the UI,
because they give different numbers:
- **cycle service level** — probability of no stockout per replenishment cycle;
- **fill rate** — fraction of demand satisfied. Buyers mean the second one.

**Determinism.** `z_α` comes from a frozen table keyed by the configured α;
`√` and integer squaring are stable. Same inputs → same integer milli-units.

**Effort.** ~1 day in `metrics.ts` + config + tests. Removes `safetyDays` from
the mental model without removing it from the config (keep it as a fallback
when σ is unavailable, and *say* that in the trace).

---

### 2.3 Pricing as a decision, not a floor  ★ highest value for "market"

**Problem.** `priceReductionCandidate` picks the largest discount that respects
`Pmin`, capped at `maxDiscountPct`. That is a **policy search, not an optimum**:
it assumes any discount sells the stock, then labels the money
`conditional_unknown_demand`. There is no model of *how much the discount
helps*, so the AI cannot reason about price at all — which is precisely the
"market decision" being asked for.

**Method — two stages, both deterministic.**

**(a) Freeze an elasticity per product (Learn stage).** If the `operations`
collection or the price-change history contains price variation over time,
fit a log-log model on weekly aggregates:

```
ln Q_t = a + b · ln P_t + ε_t          b = own-price elasticity
```

Deterministic OLS: sort buckets by `(weekKey, productId)` before summing, run in
double precision, round the coefficient to 6 dp, store
`{ productId, b, r², n, dataHash }` as a versioned artifact. Reject the fit when
`n < minimumObservations` or `r²` is too low — and record the rejection, because
"no elasticity available" is itself a fact worth showing.

This is the architectural keystone: **the regression is not part of the plan**.
The plan consumes a frozen `b` and a `dataHash`; if the hash changes, the plan
hash changes, and the user can see why.

**(b) Newsvendor critical ratio for expiring stock (Decide stage).** For a batch
with `H` days left, price `p`, cost `c`, salvage `v`:

```
CR      = (p − c) / (p − v)                  critical ratio
Q*      = F⁻¹(CR)                             using the empirical CDF of demand over H days
E[over] = Σ max(0, S − d)·P(d)                expected leftover at sell-through S
discount chosen to maximise  E[revenue]  s.t.  proposedPrice ≥ Pmin
```

With an elasticity you can compute the sell-through probability induced by a
discount, `P(sell S units | discount d)`, from the empirical distribution
shifted by the elasticity instead of the current "assume everything sells"
fallback. The output stops being `conditional_unknown_demand` and becomes
`modeled` with a **named distribution, stated confidence and a break-even
quantity** — which the engine already computes
(`requiredUnitsToRecoverCost`) and can now attach a probability to.

**Determinism.** `F⁻¹` by nearest-rank on a sorted integer series is exact.
No random sampling anywhere in the decide path.

**Data needed.** A **price/promotion event log** (see §6.1). Without price
variation in history you cannot fit `b`; in that case the engine must keep
saying "unknown" — the upgrade is to make that boundary explicit and let a
user-supplied, approved uplift scenario fill it (labelled as an assumption, not
a fact).

---

### 2.4 Economic order quantity and joint replenishment  ★ medium value

**Problem.** `targetCoverDays: 30` and per-product carton rounding ignore that
ordering costs money (freight, admin, receiving) and that stock costs money
(capital, storage, obsolescence). Two products rounded to their own cartons are
not jointly optimal when a supplier ships them together.

**Method.**

```
EOQ  Q* = √(2·K·D / h)              K = fixed cost per order, h = holding cost/unit/year
TC(Q)   = (K·D)/Q + (h·Q)/2
```

Then `(s,S)`: reorder at `s = ROP`, order up to `S = max(ROP, Q*)`. When several
products share a supplier, the joint problem becomes a **mixed-integer lot-sizing
model with freight tiers** — that is the first case where an MILP is genuinely
justified (see §3).

**Data needed.** `fixedOrderCostCents` and `holdingCostPctPerYear` in config;
per-supplier freight tiers later.

---

### 2.5 Robust scenarios instead of point scenarios  ★ medium value

**Problem.** `scenario.ts` treats a price change as having no demand effect and
extra units as on-hand with no lead time. It answers "what if I type a different
number" rather than "what if the future is different."

**Method.** Enumerate a **fixed quantile lattice** from the empirical demand
distribution — `{p10, p50, p90}` per product, nearest-rank, no sampling. Run the
existing `generatePlan` under each lattice point (it already supports cloned
data). Report, per plan:

```
EV(plan)      = Σ π_s · value(plan, s)          π from the lattice, documented
regret(plan,s)= best_value(s) − value(plan, s)
maxRegret     = max_s regret(plan, s)           → minimax-regret choice
```

This turns the scenario tab into a **decision-theoretic** tool and gives the
user a defensible sentence: *"this plan loses at most X if demand is low; the
alternative loses 3X."* It is fully deterministic: fixed lattice, fixed dates,
no seeds.

---

### 2.6 Priority: stop showing a score that does not decide anything

The weighted score `0.4/0.3/0.2/0.1` is presented as a priority but the
selection is lexicographic on `class`, then condition, then evidence, then
action family — the score is a tie-break at best. That is a false signal in the
UI and an unjustifiable parameter in an audit.

Two honest options:
1. **Keep lexicographic, demote the score to "display only"** and label it as
   such. Cheapest, most defensible.
2. **Do MAUT properly** — elicited weights, documented scale endpoints,
   sensitivity analysis showing when the ranking flips. Expensive; only worth it
   if the score is meant to drive decisions.

Recommendation: option 1 now, and if you ever let the score drive selection,
do option 2 first.

---

## 3. When to introduce an LP/MILP solver (and when not to)

`OPERATIONS_RESEARCH_MODEL.md §4` argues no solver is needed because there is
one stock location, no shared budget and the problem is separable. **That
argument is correct for the current data.** Keep it.

Introduce a solver **only** when one of these couplings appears — each one
breaks separability, and each one is on your near-term roadmap:

| Coupling | Model | Notes |
| --- | --- | --- |
| Shared markdown budget / cash cap | fractional knapsack → LP | greedy is exact for the LP relaxation, integrality needs care |
| Supplier freight tiers, MOQ, joint cartons | mixed-integer lot sizing | first real MILP case |
| Multi-warehouse sourcing | min-cost flow / transportation | also unlocks transfers, currently the biggest data gap |
| Multi-period storage & shelf life | dynamic lot sizing (Wagner–Whitin) | NP-hard with capacity; heuristics otherwise |

**Determinism rules if a solver is added** — non-negotiable, because LP solvers
are the classic source of "same input, different answer":
- implement it in-repo (a transportation + bounded-knapsack solver is a few
  hundred lines) rather than pulling a native solver into a serverless bundle;
- use a **fixed pivot rule (Bland's rule)** and fixed tolerance ladder, never
  "first negative reduced cost" with floating comparisons;
- scale to integers before solving, or use exact rational arithmetic;
- assert optimality gap = 0 and record the dual/slack in the trace;
- add a determinism test that runs the solver 100× and compares the hash.

---

## 4. Determinism defects found in the current code

These are real and small. They matter because the whole value proposition is
"reproducible decisions."

### 4.1 `localeCompare` in sort comparators — locale-dependent ordering

Found in `actions.ts:99,193,625-627`, `plan.ts:333-335`, `scenario.ts:50-51`,
`snapshot.ts:212,292-293,465`.

```
Input           ['B','a','A','b','_x','Z']
localeCompare   _x,a,A,b,B,Z
codepoint       A,B,Z,_x,a,b
```

Locale collation depends on the ICU build. In this sandbox
`icu_small=false`; a runtime built with small-icu or `--with-intl=none`
collates differently, and **the sort order decides ties, which decides the
selected action, which changes `planHash`**. The determinism test passes only
because it runs in one runtime with ASCII ids.

**Fix.** One comparator in `decimal.ts`:

```ts
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;   // UTF-16 code unit order, locale-free
}
```

and replace all comparator call sites. Add a test that asserts the comparator
never calls `localeCompare` and that ordering matches code-point order for a
mixed-case fixture.

### 4.2 64-bit FNV-1a for an audit-grade hash

`stableHash` uses a 64-bit non-cryptographic hash over UTF-16 code units.
Collisions are unlikely but the hash is used to claim "this is exactly the plan
that was approved." For an audit claim, use SHA-256 via `crypto.subtle` (present
in Node 22 and edge runtimes), keep FNV only for internal bucket keys. Note
`canonicalJson` stringifies numbers through `JSON.stringify`, so `NaN`/`Infinity`
become `null` and `-0` collapses to `0` — assert finiteness over config too, not
just over computed values.

### 4.3 One hash conflates decision identity with presentation

`computePlanHash` includes `evidence`, `trace`, `assumptions` and `summary`.
Rewording an evidence label changes the "decision hash." Split it:

- `decisionHash` — ids, quantities, prices, priority class, config version.
  This is the thing approvals reference.
- `artifactHash` — the whole plan, for tamper evidence.

`planDigest` already does something close but is not the stored/comparable one.

### 4.4 `Math.ceil(cost / (1 − margin))` in `decimal.ts`

`minimumPriceCents` uses floating division then `Math.ceil`. For
`cost = 8_000_000_001` (an integer cent value) times non-representable margins
this can land one cent low, which would then be caught only by the invariant.
Convert to exact integer arithmetic: `ceil(cost · 100 / (100 − marginPct))` with
`BigInt` or scaled integers.

---

## 5. Making the AI genuinely decision-deterministic

Today there is a hard seam: `IntelligencePage` talks REST to
`/api/intelligence/*`; the agent's `TOOL_REGISTRY` (36 tools across 9 domains)
has **no intelligence tool at all** — `PRODUCTION_READINESS_REPORT.md` already
admits this ("Agent tool registration ❌ not wired").

The architecture that satisfies both "AI" and "deterministic" is the one the
`agent` package already implements for writes — *the LLM proposes, the engine
decides, the gate disposes*. Extend it to decisions:

**Add read-only intelligence tools (tier 0, all roles):**

| Tool | Returns | Why |
| --- | --- | --- |
| `intelligence.get_plan` | current plan summary + `planHash` + versions | the AI can only quote stored numbers |
| `intelligence.get_action` | one action with `evidence[]`, `calculationTrace`, `sourceState` | the explain path |
| `intelligence.simulate_scenario` | `ScenarioResult` deltas, `persisted: false` | what-if without side effects |
| `intelligence.list_data_gaps` | `DataQualityWarning[]` + capability warnings | the AI must be able to say "I can't know that" |

**Add one write-shaped tool that is actually a proposal:**

| Tool | Behaviour |
| --- | --- |
| `intelligence.propose_config_change` | returns a `ProposalEnvelope` containing a **new versioned config**, diffed against the active one, with the expected plan-hash change. Never mutates. Approval re-runs the engine and shows the diff. |

**Hard rule to enforce in code and in the prompt:** the assistant may not emit a
quantity, price, date or money amount that is not present in a tool result. The
existing `sanitizeResultDeep` and the `ProposalEnvelope` pattern are the places
to enforce it — add a guard that scans assistant text for numeric claims and
rejects/flags any that are not traceable to a read envelope. That single guard
is what makes the phrase "deterministic decisions from real facts" true rather
than a slogan.

Then the AI's legitimate jobs become: explain *why* an action was chosen, compare
scenarios, notice data gaps, and propose parameter changes for human approval —
never compute a price.

---

## 6. Data you must start capturing (ranked)

1. **Price/promotion event log** — `{productId, fromPrice, toPrice, effectiveFrom,
   effectiveTo, reason, source}`. Without variation you can never fit elasticity,
   and pricing stays a policy search. This is the #1 unlock for "market
   decisions."
2. **Supplier records** — lead-time mean *and* σ, return window, credit basis,
   MOQ, freight tiers. Enables §2.2's Hadley–Whitin term, re-enables
   `supplierReturns` (currently `enabled: false`), and enables joint lot sizing.
3. **Open purchase orders with expected receipt date** — currently absent, so
   replenishment is not netted against incoming stock and overstates need.
4. **Warehouse dimension** — `warehouse_id` on movements and batches. Unlocks
   transfers, which the docs correctly call the largest gap: transfer-before-
   markdown is usually the best action and it cannot be computed today.
5. **Ordering cost and holding cost** — two config numbers; unlocks EOQ.

---

## 7. Validation: the thing that makes the claims credible

There is currently no evidence the decisions are *good*, only that they are
*consistent*. A hackathon judge or a buyer will ask the second question.

**Walk-forward backtest harness** (offline, deterministic):

```
for each rolling origin T in the historical window (fixed step, fixed list):
    snapshot  = data truncated at T
    plan      = generatePlan(snapshot)            # no look-ahead
    outcome   = data in (T, T + horizon]          # what actually happened
    score     ↓
```

Metrics to publish per plan:

| Metric | Definition |
| --- | --- |
| At-risk precision / recall | did the units flagged at risk actually expire or go unsold? |
| Recovery error | predicted vs realized recovery on markdowns |
| Fill rate | did replenishment avoid stockouts? |
| Action hit rate | share of executed actions with the intended effect |
| Plan stability | Jaccard of action ids vs the previous plan — catches flip-flop churn |

Add a "frozen zone": actions accepted within the last `N` days are not silently
reversed by a new plan unless the expected value change exceeds a materiality
threshold. That is standard rolling-horizon practice and it stops the UI from
churning decisions every morning.

---

## 8. Suggested sequencing

| Phase | Content | Why first | Effort |
| --- | --- | --- | --- |
| **0** | §4 determinism fixes (`compareIds`, SHA-256, split hashes, integer price floor) | cheap, removes a real defect, makes every later phase verifiable | 0.5–1 d |
| **1** | §2.1 demand distribution + §2.2 statistical SS/ROP | biggest decision change, zero new data | 2–3 d |
| **2** | §5 agent tool wiring + the "no untraceable number" guard | makes "AI makes deterministic decisions" literally true | 2–3 d |
| **3** | §7 backtest harness + plan stability | turns claims into evidence; needed before any pricing change ships | 2–3 d |
| **4** | §2.5 robust quantile scenarios | natural extension of the existing `runScenario` | 1–2 d |
| **5** | §6.1 price log → §2.3 elasticity + newsvendor marking | highest value, but gated on data capture | 3–5 d + data |
| **6** | §2.4 EOQ / `(s,S)`, then MILP only if freight tiers arrive | depends on config data | 2 d |

Phases 0–4 need **no new data capture** and no solver dependency. That is the
honest "you can start today" answer.

---

## 9. Acceptance criteria for the upgrade

- Same snapshot + same frozen parameters + same config ⇒ identical
  `decisionHash`, **across runtimes and ICU builds** (not just twice in one
  process).
- Every monetary or quantity figure in a plan traces to an integer input; every
  probability or coefficient traces to a hashed, versioned artifact.
- The assistant cannot state a number that is not in a tool result (enforced by
  a test, not a prompt instruction alone).
- Every "unknown" in the UI maps to a named missing field in
  `DATA_REQUIREMENTS_AND_GAPS.md`; when that field is added, the unknown becomes
  `modeled` with no change to the decision code path.
- A backtest report exists that states hit rate, recovery error and plan
  stability for the last `k` rolling origins.
