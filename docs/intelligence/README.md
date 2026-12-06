# Inventory Intelligence — Smart Action Planner

Deterministic inventory decision support inside the existing Hesabi inventory
system. The engine reads the real store data, applies explicit mathematical
rules, compares feasible actions and produces an explainable, reproducible plan.
No language model decides quantities, prices, priorities or financial figures.

## Documents

1. [INVENTORY_INTELLIGENCE_ARCHITECTURE.md](./INVENTORY_INTELLIGENCE_ARCHITECTURE.md)
2. [DETERMINISTIC_RULE_SPECIFICATION.md](./DETERMINISTIC_RULE_SPECIFICATION.md)
3. [MATHEMATICAL_MODEL.md](./MATHEMATICAL_MODEL.md)
4. [OPERATIONS_RESEARCH_MODEL.md](./OPERATIONS_RESEARCH_MODEL.md)
5. [INVENTORY_METRICS_REFERENCE.md](./INVENTORY_METRICS_REFERENCE.md)
6. [ACTION_GENERATION_SPECIFICATION.md](./ACTION_GENERATION_SPECIFICATION.md)
7. [FINANCIAL_IMPACT_MODEL.md](./FINANCIAL_IMPACT_MODEL.md)
8. [DATA_REQUIREMENTS_AND_GAPS.md](./DATA_REQUIREMENTS_AND_GAPS.md)
9. [DATABASE_DESIGN.md](./DATABASE_DESIGN.md)
10. [API_AND_TOOL_CONTRACTS.md](./API_AND_TOOL_CONTRACTS.md)
11. [TESTING_AND_VALIDATION_REPORT.md](./TESTING_AND_VALIDATION_REPORT.md)
12. [PRODUCTION_READINESS_REPORT.md](./PRODUCTION_READINESS_REPORT.md)

## Implementation map

| Concern | Location |
| --- | --- |
| Fixed-point math, canonical hashing | `src/intelligence/decimal.ts` |
| Rule configuration + versions | `src/intelligence/config.ts` |
| Snapshot builder and data validation | `src/intelligence/snapshot.ts` |
| Metrics (demand, cover, FEFO, reorder) | `src/intelligence/metrics.ts` |
| Rule engine, evidence and traces | `src/intelligence/rules.ts` |
| Candidate actions + optimizer | `src/intelligence/actions.ts` |
| Priority scoring | `src/intelligence/priority.ts` |
| Orchestrator, stage log, invariants | `src/intelligence/plan.ts` |
| Stale detection and review lifecycle | `src/intelligence/lifecycle.ts` |
| Scenario analysis | `src/intelligence/scenario.ts` |
| HTTP API (tenant-scoped) | `server/supabase/intelligence.ts` |
| Workspace UI | `src/pages/IntelligencePage.tsx` |
| Tests | `tests/intelligence/engine.test.ts` |

## Commands

```bash
npm run test:intelligence   # deterministic engine tests
npm run lint                # tsc --noEmit
npm run build               # production bundle
```

## Non-negotiable behaviour

- Same snapshot + same configuration ⇒ same plan content and hash.
- Expired batches never receive a sell action.
- Proposed prices never fall below `cost / (1 − minimumMargin)`.
- Missing demand, cost, expiry or warehouse data becomes a warning, never an
  invented value.
- Actions are computed against a stored snapshot. Execution revalidates the
  affected product/batch and refuses stale plans.
- Any action that cannot be executed through an existing authorized workflow is
  marked `executionSupported: false` rather than faked.
