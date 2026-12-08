# Where the assistant lives, and where its links go

This is a short, factual note about the AI surfaces: their place in navigation,
the routes they hand out, and what a result panel is allowed to show.

## 1. Placement

The assistant is **not** a floating button with no address. It has one canonical
home, `/intelligence`, with two destinations exposed in the sidebar under a
dedicated group (`المساعد والتخطيط` / `Assistant & planning`):

| Nav entry | URL | What it is |
| --- | --- | --- |
| `تخطيط المخزون` / Inventory Planning | `/intelligence` | the deterministic plan: reorder / discount / write-off actions with their evidence |
| `الموافقات المعلّقة` / Pending approvals | `/intelligence/approvals` → `?tab=approvals` | the Four-Eyes inbox; tier ≥ 2 writes wait here |

The conversational assistant is the third tab of the same page
(`/intelligence?tab=assistant`) and is also opened as a drawer from the sidebar
footer button and from in-page "ask about this" affordances. The drawer and the
page render the *same* `<AgentChat>`; there is no second, divergent
implementation.

Rules enforced by `tests/unit/routes_and_results.test.ts`:

* every nav item has an Arabic **and** English label (`nav.groupIntelligence`,
  `nav.approvals`), so the sidebar can never render a raw key;
* `/intelligence/approvals` gets a real breadcrumb instead of silently falling
  back to "Dashboard";
* the approvals entry is highlighted only while the approvals tab is on screen —
  two entries must never look selected at once.

## 2. Links out of an answer

Every link is built in `src/config/routes.ts`. This is deliberate: the assistant,
the result table and several pages used to build URLs by hand, and several of
them used **retired** paths (`/products/:id`, `/accounts`, `/invoices`,
`/companies/:id`, `/inventory-audit`).

That was not cosmetic. Retired paths are rewritten by an effect inside
`AuthenticatedShell`, which unmounts the page that is still rendering. So
"open record" on an agent answer, or the edit button on a product, did not open
the record — it dropped the user somewhere else entirely.

`recordRouteForTool(tool, id, role)` maps a registry tool name to a destination:

| Tool namespace | Destination |
| --- | --- |
| `inventory.*` (product tools) | `/inventory/items/:id` |
| `inventory.*` (adjustment / write-off) | `/inventory/movements` |
| `customers.*` | `/customers?customerId=:id` |
| `suppliers.*`, `companies.*` | `/suppliers?tab=companies[&companyId=:id]` |
| `purchase_invoices.*`, `supplier_returns.*` | `/purchases/invoices` |
| `sales_invoices.*`, `customer_returns.*` | `/sales/invoices` |
| `payment_vouchers.*` | `/finance/treasury` |
| `inventory_audits.*` | `/inventory/stocktake` |
| `stock_in.create` / `stock_out.create` | the write screen, or the invoice list for a **viewer** |
| `intake.*` | `/purchases/intake` |
| `intelligence.*` | `/intelligence[?action=:id]` |
| anything else | `null` — no link instead of a wrong one |

The role is part of the signature because a viewer must not be handed a link to
a write-only screen (`/purchases/new`, `/sales/new`): the route guard would
bounce them to the dashboard. The test asserts, for every registry namespace,
that the link a viewer receives is a page a viewer may open.

## 3. What a result panel shows

`ResultTable` renders the structured half of an answer. It used to recognise
only five array keys (`rows`, `items`, `products`, `batches`, `data`), so whole
answers were silently dropped: `intake.list_documents` returns `documents`,
`intelligence.get_plan` returns `actions`, `intake.list_blockers` returns
`blockers`. The user saw prose and no evidence.

Now:

* row lists are recognised under `documents`, `actions`, `gaps`, `blockers`,
  `records`, `results`, `invoices`, `lines`, `runs`, …;
* an object answer with **scalar facts** (`intake.get_document`'s header,
  `intelligence.get_plan`'s hash and counts) renders as a labelled fact panel
  instead of vanishing;
* an answer with neither stays empty — the panel never invents content;
* the "open record" link follows the row's own identity. Previously every row
  was treated as a product, so a customer row linked to
  `/products/<customer id>`; the router fell back to the dashboard.

Numbers remain display-only: they come from the server as canonical strings and
are formatted lexically, never recomputed in the browser.

## 4. What the assistant may never do

Stated in the UI where the conversation starts: the assistant reads data and
prepares **drafts**. No tool posts an invoice, moves stock or touches a supplier
balance — enforced by absence from the registry (`src/agent/tools/registry.ts`),
and by the `intake.prepare_draft` tier-2 approval. Receiving and approvals are
explicit human actions on their own screens.
