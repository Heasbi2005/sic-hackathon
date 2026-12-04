# Dashboard Visual QA

Reference: `docs/design-reference/06-dashboard.png` (also stored chat asset).  
Before screenshots present: `docs/design/screenshots/before-*.png`.

## Capture method

Agents must not start the local server. Capture after the user runs `npm run dev` with a dedicated test tenant that has realistic data.

Viewports: reference aspect, 1440, 992, 768, 390 — `en` (LTR) and `ar` (RTL). Save as `docs/design/screenshots/after-{viewport}-{lang}.png`.

## Checklist (open until screenshots prove closed)

| Area | Expected | Actual (code intent) | Fix | Status |
|---|---|---|---|---|
| Sidebar | Dark navy full height, red active pill | `bg-surface-sidebar`, active `bg-brand-600` rounded-lg | Done in code | Open — needs screenshot |
| Topbar | Light topbar, red +, history, pill search | `bg-surface-topbar` token added | Done in code | Open — needs screenshot |
| Top band | Shared blue tint + vertical divider | Single `bg-surface-band` with divide | Done in code | Open — needs screenshot |
| Stat cards | Centered number/unit/label+outline icon | `StatCard align="center"` | Done in code | Open — needs screenshot |
| Inventory summary | Stacked white rows in band | White bordered rows | Done in code | Open — needs screenshot |
| Product details | List + donut | Kept; alert rows red | Done in code | Open — needs screenshot |
| Top selling | Equal columns + dividers, truncate+tooltip | Column dividers + title attr | Done in code | Open — needs screenshot |
| Bottom row | Narrow purchases + wide sales table | 4 / 8 cols | Done in code | Open — needs screenshot |
| Arabic | No uppercase / letter-spacing | `labelCase` only when `en` | Done in code | Open — needs screenshot |
| No phone mock / video | Absent | Absent | — | Open — needs screenshot |
| Horizontal scroll | None at 1440/992/768/390 | Not verified live | Manual | Open |

## Manual steps for the user

1. Start the app locally with a seeded test tenant.
2. Open `/dashboard` in English, capture each viewport.
3. Switch to Arabic, repeat.
4. Drop files into `docs/design/screenshots/` and mark rows Closed.
