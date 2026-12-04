# Component Inventory (Phase 4)

AI surfaces (`src/components/agent/**`, `AgentPage`) are listed as **AI-owned — do not restyle** and excluded from conformance scoring.

## `src/components/ui`

| Component | Usages | Conformance | Notes |
|---|---|---|---|
| Avatar | Header | Conformant | |
| Badge | Settings, website | Conformant | |
| Button | Global | Conformant | |
| Card / Header / Title / Content | Pages | Conformant | |
| Checkbox | Auth/forms | Conformant | |
| ConfirmDialog | Settings | Conformant | |
| Dialog | Modals | Conformant | |
| EmptyState | Dashboard, invite | Conformant | |
| FilterBar | Lists | Conformant | |
| Input / PasswordInput / Textarea | Forms | Conformant | |
| PageHeader / PageContainer | Pages | Conformant | |
| Pagination | Tables | Conformant | |
| SegmentedControl | Date range | Conformant | |
| Select | Team, forms | Conformant | |
| Spinner | App load | Conformant | |
| StatCard | Dashboard | Conformant | Added `align="center"` |
| StatusPill | Dashboard | Conformant | |
| Switch | Pricing | Conformant | |
| Table* | Dashboard/lists | Conformant | |
| Tabs | — | Conformant | |
| Toast | Toasts | Conformant | |
| Tooltip | Sparse | Conformant | |

## `src/components/patterns`

| Component | Usages | Conformance |
|---|---|---|
| DataTable | Feature pages | Conformant |
| DateRangePicker | Dashboard | Exception: raw `input type=date` until DatePicker primitive |
| DateText / MoneyText / QuantityText | Dashboard/finance | Conformant |
| EntityDrawer / FormActions / FormSection | Forms | Conformant |
| PermissionGate | Dashboard actions | Conformant |

## Layout

| Component | Conformance | Notes |
|---|---|---|
| AuthenticatedShell | Conformant | |
| Sidebar | Conformant | Active red block |
| Header | Partial | Workspace switcher added; still has raw icon buttons |
| BottomNavigation | Conformant | |

## Feature / website (non-AI)

| Area | Conformance | Exception |
|---|---|---|
| Team / Plan panels | Conformant | New |
| Invite page | Conformant | New |
| PricingSection | Conformant | Locations row removed |
| Auth pages | Conformant | Invite signup path |
| Scanner / invoices / payments | Partial | Many raw controls — tracked by `check:tokens` warnings |
| VisualReportModal / pdfExport | Exception | Hex allowlist print templates |

## Dev gallery

`/dev/ui` — development only (`import.meta.env.DEV`), excluded from production bundle.
