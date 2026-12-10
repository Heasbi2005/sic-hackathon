# Owner Dashboard Refactoring — Financial BI & Inventory Control Center

> **Repository:** \`Heasbi2005/sic-hackathon\`  
> **Target branch:** \`operation-research\` (unless the user explicitly selects another branch)  
> **Primary objective:** Refactor the owner dashboard into a trustworthy, decision-oriented financial and operational control center for an FMCG inventory-management business.  
> **Execution mode:** Audit first, implement incrementally, preserve existing accounting semantics, validate with tests and production build.

---

## 0. Role and mission

Act as a principal product engineer, financial-systems architect, data analyst, and senior UI/UX designer. You are responsible for delivering a production-grade dashboard refactor in the existing application—not a mockup, static prototype, isolated demo, or disconnected chart gallery.

The dashboard must let a business owner understand, at a glance:

1. How much the business sold.
2. How much revenue remains after returns and discounts.
3. What the business actually earned as gross profit and, where supported, net operating profit.
4. How much cash is available and how cash moved.
5. How much customers owe the business.
6. How much the business owes suppliers.
7. How much capital is tied up in inventory.
8. Which products, categories, warehouses (only if the data model truly supports them), sales representatives, and customers drive or damage performance.
9. Which risks need action now: overdue receivables, supplier obligations, negative cash, slow-moving stock, expiry, low stock, damaged stock, and margin deterioration.
10. Whether the displayed numbers are complete, estimated, unavailable, stale, or affected by missing data.

The output must be useful to an owner making real decisions. Every KPI must have a clear definition, a reliable source, a date basis, a drill-down destination, and a test.

**Do not fabricate business metrics. Do not invent warehouses, cash accounts, payment methods, sales representatives, margins, costs, or historical data that the current database cannot substantiate.** When a capability is absent, expose a clear data-coverage limitation and document the required schema/API work separately.

---

## 1. Mandatory repository reconnaissance (before editing)

Inspect the actual checkout and working tree first. Do not assume the branch, framework, file layout, or current implementation based on this prompt.

### 1.1 Branch and working-tree safety

- Confirm the current branch and HEAD commit.
- Inspect \`git status\`; preserve all user modifications and untracked files.
- Do not reset, clean, force-push, rebase destructively, or overwrite unrelated work.
- If the user is on \`operation-research\`, continue there. Do not silently switch to \`main\`.
- Read the current dashboard, analytics endpoint, analytics types, finance/accounting utilities, treasury, profit-and-loss, reports, navigation, permissions, locale dictionaries, UI primitives, styles/tokens, database schema, migrations, and tests.
- Search for duplicate or legacy dashboard implementations and identify which route is actually mounted.
- Inspect existing PRs/branch history only when useful to understand current work.
- Do not start the development server unless the user explicitly asks. The repository's own QA instructions may require the user to start it.

### 1.2 Known architectural starting points to verify

The repository has previously contained these paths; verify their current content on the active branch before relying on them:

- \`src/pages/DashboardPage.tsx\`
- \`server/analytics/dashboard.ts\`
- \`server/analytics/types.ts\`
- \`server/analytics/dateRange.ts\`
- \`src/utils/accounting.ts\`
- \`src/utils/financialSummary.ts\`
- \`src/pages/ProfitLossPage.tsx\`
- \`src/pages/TreasuryPage.tsx\`
- \`src/pages/ReportsPage.tsx\`
- \`src/i18n/financePagesCopy.ts\`
- \`src/utils/dashboardNumberFormat.ts\`
- \`docs/intelligence/INVENTORY_METRICS_REFERENCE.md\`
- \`docs/design/dashboard-visual-qa.md\`
- \`prisma/schema.prisma\`, \`prisma/models/*\`, and/or \`supabase/schema.sql\`
- Existing dashboard and accounting tests.

The project has used React, TypeScript, Vite, Node/Express, Supabase/PostgreSQL, and Prisma. Confirm actual dependencies and scripts. Do not add Recharts, Chart.js, ECharts, or another large chart package without first checking what is already installed and explaining why the existing chart approach is insufficient.

### 1.3 Produce an implementation audit

Before coding, write down:

- Current dashboard sections and which API fields feed them.
- Existing financial formulas and their authoritative utility functions.
- Existing report and finance routes that can be used for drill-down.
- Available dimensions: tenant, company, branch, warehouse, product, category, customer, supplier, sales representative, payment method, currency, invoice status, and timestamps.
- Which dimensions are genuinely persisted versus inferred or absent.
- Existing RBAC and viewer restrictions.
- Existing charting and design-system capabilities.
- Data-quality gaps and duplicate sources of truth.
- Test commands and current failures, if any.

Do not duplicate the accounting engine inside React. The server analytics layer should orchestrate existing domain functions and return a typed dashboard DTO.

---

## 2. Product vision and information architecture

Create an **Owner / Executive Dashboard** with a clear hierarchy. The user should see the most decision-critical financial state first, then trends, then operational explanations and action lists.

### 2.1 Main dashboard sections

1. Executive header and global filters.
2. Financial health KPI strip.
3. Profitability and income statement overview.
4. Revenue, sales, and margin performance.
5. Cash flow and liquidity.
6. Receivables and payables.
7. Inventory valuation and working capital.
8. Product/category performance.
9. Sales channel / representative / location performance (only where supported).
10. Expenses and cost structure.
11. Business risks and actionable alerts.
12. Recent financial and stock activity.
13. Data quality, reconciliation, and last-updated status.

Use progressive disclosure: the overview is concise; detailed tables, aging schedules, and secondary charts can expand or navigate to dedicated reports. Do not make the owner scroll through dozens of equally weighted cards.

### 2.2 Global controls

Provide a persistent, responsive filter toolbar:

- Date presets: Today, Yesterday, Last 7 days, Last 30 days, Last 90 days, This month, Previous month, Quarter to date, Year to date, and Custom range.
- Comparison: previous equivalent period, previous month, previous year (only when historical coverage supports it), or no comparison.
- Company / legal entity filter if the app supports multiple companies.
- Warehouse / branch filter only if actual transactions and stock balances carry that dimension.
- Sales representative filter only if sales documents carry a reliable representative ID.
- Currency filter only if multi-currency transactions and conversion rules exist. Never aggregate different currencies as if they were one.
- Reset filters and a clear active-filter summary.
- Display the effective from/to dates and tenant timezone.
- Refresh control, last successful update timestamp, and loading state.

Filters must apply consistently to every period-based KPI, chart, and table. Snapshot metrics must be labeled as “as of” the selected end date or current time, as appropriate. Do not apply a date filter to current balances and accidentally imply they are historical balances.

### 2.3 Header and quick actions

Include a concise page title, optional contextual subtitle, and role-appropriate actions such as:

- New sale / quick sale.
- Receive stock / stock-in.
- Add expense.
- Receive customer payment.
- Pay supplier.
- View all reports.

Only show actions the current role is allowed to perform. Dashboard navigation must not bypass route-level authorization.

---

## 3. Financial KPI system

Create a deliberate KPI hierarchy. At minimum, the executive view should include:

### 3.1 Primary KPI cards

- **Net Revenue** — recognized confirmed sales after discounts and customer returns.
- **Gross Profit** — net revenue minus cost of goods sold (COGS), only when historical cost coverage is sufficient.
- **Gross Margin %** — gross profit divided by net revenue; show unavailable when denominator or cost coverage is invalid.
- **Net Operating Profit** — gross profit less operating expenses and other correctly classified operating costs, only if the data supports a complete period-based calculation.
- **Cash Position** — reconciled cash/bank balance or clearly labeled combined treasury balance, based on actual ledger semantics.
- **Accounts Receivable** — outstanding customer balances as of the snapshot date.
- **Accounts Payable** — outstanding supplier balances as of the snapshot date.
- **Inventory Value at Cost** — book value of stock at the selected snapshot date, not cash and not sales revenue.

A compact secondary strip may include:

- Gross sales before returns.
- Customer returns / refunds.
- Confirmed sales invoice count.
- Average order value (AOV), with exact definition.
- Purchases / goods received.
- Operating expenses.
- Cash collected during the period.
- Cash paid during the period.
- Net cash movement.
- Inventory units on hand.
- Low-stock and out-of-stock SKU counts.
- Expired and near-expiry stock value, when cost data exists.

### 3.2 KPI card behavior

Each card must include:

- Clear label and formatted value.
- Currency unit where applicable.
- Comparison delta with explicit comparison label.
- Accessible trend indicator; do not communicate positive/negative state by color alone.
- Tooltip or “How calculated” disclosure.
- Data coverage indicator if incomplete.
- Click-through to the relevant filtered report.
- Skeleton, empty, unavailable, and error states.
- Tabular numerals and stable layout so values do not cause visual jumping.

A percentage delta must never divide by zero. If the previous value is zero or unavailable, show “New”, “—”, or a clear explanatory state instead of a misleading percentage.

### 3.3 Distinguish financial concepts

Never conflate:

- Gross sales vs net revenue.
- Revenue vs cash collected.
- Gross profit vs net profit.
- Profit vs cash balance.
- Accounts receivable vs cash.
- Accounts payable vs expenses already paid.
- Purchase value vs COGS.
- Inventory book value vs retail potential value.
- Stock loss vs customer refund.
- Invoice issue date vs payment date vs stock movement date.

The dashboard must label each amount according to its actual accounting meaning.

---

## 4. Accounting definitions and correctness rules

Use the current authoritative accounting utilities and tests. Reconcile any discrepancy before changing formulas.

### 4.1 Sales and net revenue

Use confirmed/posted sales documents only, according to the domain's established status rules.

Conceptual formula:

\`\`\`text
Gross Sales = Sum of confirmed sales invoice totals before customer returns
Net Revenue = Gross Sales - Confirmed Customer Returns
\`\`\`

- Respect invoice-level and line-level discounts exactly once.
- Use the canonical final invoice total rather than recomputing it inconsistently in the UI.
- Exclude draft, cancelled, voided, and reversed documents according to existing lifecycle rules.
- Handle linked and unlinked returns according to existing accounting rules; avoid subtracting the same return twice.
- Keep invoice count, units sold, returns count, and net units separate.
- Make the revenue date basis explicit (invoice/document date unless the existing accounting policy specifies otherwise).

### 4.2 COGS and gross profit

\`\`\`text
COGS = Historical cost of units sold
Gross Profit = Net Revenue - COGS
Gross Margin % = Gross Profit / Net Revenue * 100
\`\`\`

- Prefer immutable historical \`unitCostAtSale\` / cost snapshots on invoice lines.
- Do not silently substitute today's product cost for a missing historical cost.
- Apply returned-item cost reversals according to the return disposition and existing accounting policy.
- If any required historical cost is missing, return a coverage warning and mark the affected profit metric unavailable or explicitly partial. Do not show a falsely precise profit.
- Keep damaged, expired, and inventory-audit shortage losses distinct from sales COGS unless the accounting policy explicitly classifies them in COGS.

### 4.3 Operating expenses and net operating profit

\`\`\`text
Operating Profit = Gross Profit - Operating Expenses
\`\`\`

- Include only confirmed/posted expenses within the selected period.
- Avoid double-counting expenses already represented by supplier invoices, payment vouchers, or legacy financial entries.
- Distinguish expense recognition date from payment date.
- Support expense category breakdowns.
- If the system cannot reliably separate expense records from cash payments, show the limitation instead of calculating a misleading net profit.
- Taxes, interest, depreciation, payroll, and other accounting adjustments must only be included when they exist as explicit supported records.
- Do not call a metric “Net Profit” if it is only gross profit less a subset of recorded expenses. Use “Operating Profit (recorded expenses)” or a similarly precise label until coverage is complete.

### 4.4 Cash position and cash flow

Cash position is a balance-sheet snapshot; cash flow is movement during a selected period.

\`\`\`text
Closing Cash = Opening Cash + Cash In - Cash Out
Net Cash Movement = Period Cash In - Period Cash Out
\`\`\`

Cash-in may include actual receipts, customer payments, cash sales, supplier refunds, and other legitimate cash receipts. Cash-out may include supplier payments, expense payments, customer cash refunds, and other legitimate disbursements.

- Derive movements from the authoritative treasury/financial ledger.
- Do not use invoice totals as cash receipts when invoices are partially paid or credit sales.
- Do not count both the initial paid amount on an invoice and a linked voucher for the same payment.
- Exclude voided payments and cancelled documents.
- Preserve opening-balance configuration and incomplete-opening-balance warnings.
- If cash and bank accounts are not separately modeled, call the metric “Treasury Balance” or “Cash Position”, not “Cash in Box and Bank”.
- If payment method data exists, split cash, bank transfer, card, wallet, and other supported methods without inventing missing classifications.

### 4.5 Receivables and payables

- Receivables = positive customer/market party balances due to the business.
- Payables = positive supplier balances owed by the business.
- Use the canonical party-accounting logic.
- Show total outstanding, overdue portion, number of open invoices, and oldest outstanding age.
- Provide aging buckets: not due/current, 1–30, 31–60, 61–90, and 90+ days (align with existing app conventions where needed).
- Apply credit notes, returns, payment allocations, opening balances, and reversals once.
- Separate customer credit balance/overpayment from receivable debt.
- Separate supplier advance/prepayment from accounts payable.

### 4.6 Inventory valuation

Show at least:

- On-hand quantity.
- Inventory value at cost.
- Potential retail value only when selling prices are valid and clearly labeled as potential.
- Potential gross margin / unrealized profit only as an estimate, never as earned profit.
- Damaged and quarantined quantities and value, if unit costs are available.
- Expired and near-expiry stock value.
- Slow-moving / non-moving stock value.
- Stock below reorder point and stockout count.

Use the current cost valuation rules and reconcile archived products, negative quantities, batches, and returns. Explicitly define whether damaged/quarantined inventory is included in gross book value and also provide a usable-stock view where the source supports it.

Do not claim historical inventory value for a prior date unless the system can reconstruct it from a movement ledger or stored snapshots. If it only knows today's quantity, label it “Current inventory value” and do not backdate it using the selected sales period.

### 4.7 Multi-currency

- Aggregate each currency independently.
- Use an explicit exchange-rate source and conversion timestamp if consolidated reporting is required.
- Never add EGP, USD, or other currencies without conversion.
- Display currency coverage and rate provenance.

---

## 5. Charts and analytical views

The user explicitly wants multiple bar charts. Deliver a curated chart system with enough depth to answer real business questions, not decorative repetition.

### 5.1 Required core charts

1. **Revenue vs COGS vs Gross Profit** — grouped bars by day/week/month depending on selected range.
2. **Revenue vs Operating Expenses vs Operating Profit** — grouped bars; only show profit series when complete.
3. **Cash In vs Cash Out** — grouped bars by day/week/month.
4. **Net Cash Movement** — positive/negative diverging bar chart around zero.
5. **Sales vs Purchases** — grouped bars by period, with clear distinction between sales and procurement.
6. **Receivables vs Payables** — comparison chart as of snapshot date; never present balances as period flows.
7. **Sales by Payment Status** — stacked or grouped bars for paid, partial, credit, and overpaid invoices; show both count and amount where useful.
8. **Sales by Category** — horizontal bar chart sorted by net revenue.
9. **Gross Profit by Category** — horizontal bars; hide or mark categories with incomplete costs.
10. **Top Products by Revenue** — horizontal bar chart.
11. **Top Products by Gross Profit** — horizontal bar chart with data coverage.
12. **Top Products by Units Sold** — horizontal bar chart.
13. **Expenses by Category** — horizontal bars sorted descending.
14. **Inventory Value by Category** — horizontal bars.
15. **Inventory Health** — stacked bars for healthy, low, out-of-stock, damaged/quarantined, expired/near expiry where quantities are reliably classified.
16. **Receivables Aging** — stacked/grouped bars by aging bucket.
17. **Payables Aging** — stacked/grouped bars by aging bucket.
18. **Sales Representative Performance** — only if rep assignment exists on sales documents; compare net sales, gross profit, collections, and target attainment only where targets are configured.
19. **Warehouse / Branch Performance** — only if sales, inventory, and costs are actually attributable to that warehouse/branch.
20. **Monthly Business Overview** — grouped monthly bars for net revenue, expenses, gross profit, and cash movement, with independent axes/units if necessary.

### 5.2 Chart interaction requirements

Every chart should support:

- Clear title and one-sentence interpretation.
- Date grouping appropriate to selected range.
- Tooltip with exact date/category, value, unit, and series.
- Legend toggling only when it does not make comparisons misleading.
- Empty state with explanation.
- Loading skeleton.
- Responsive sizing.
- Keyboard accessibility and meaningful accessible description.
- Click-through to a filtered report or entity list.
- Export where supported by existing report/export infrastructure.
- Correct Arabic RTL labels while keeping numeric axes and chart geometry readable.

Prefer horizontal bars for long product/customer/category labels. Use grouped bars for direct comparisons and stacked bars only when components genuinely compose a total. Avoid pie/donut charts for high-cardinality data. Avoid dual axes unless the relationship is essential and clearly labeled. Do not use truncated axes that exaggerate differences.

### 5.3 Chart density and page composition

- Put 2 charts per row on desktop where each remains readable.
- Use 1 chart per row on mobile.
- Avoid rendering every possible chart at once. Group secondary analytics into collapsible sections or tabs.
- Prioritize financial charts above inventory detail.
- Keep chart heights consistent within a row.
- Do not show charts with fake sample values in production.
- Use actual aggregation results from the API, not hard-coded arrays.
- Reuse one consistent chart theme, tooltip, axis formatter, and empty-state component.

### 5.4 Charting implementation

- Audit installed chart dependencies first.
- If a chart library already exists, use it consistently.
- If none exists, prefer a small accessible SVG-based chart layer or an already-approved lightweight option; avoid unnecessary bundle growth.
- Keep data aggregation and business calculations on the server/domain layer.
- Keep chart components presentational and strongly typed.
- Use stable keys, memoized transformations, and sensible point limits.
- Avoid custom chart code with inaccessible hover-only information.

---

## 6. Inventory and working-capital analytics

Inventory is capital. The owner must understand how much cash is tied up and whether the stock can realistically convert into sales.

### 6.1 Inventory valuation panel

Show:

- Total SKU count.
- Total on-hand units.
- Inventory value at cost.
- Potential retail value.
- Potential gross profit (clearly marked as unrealized).
- Damaged/quarantined value.
- Expired value.
- Near-expiry value.
- Low-stock SKU count.
- Out-of-stock SKU count.
- Slow-moving SKU count.
- Non-moving SKU count.
- Stock turnover, only with a valid average inventory value and COGS.
- Days of inventory on hand / days of cover, only with valid demand history.

### 6.2 Stock efficiency

Where the current movement and sales data allow, calculate:

- Units sold net of returns.
- Daily/weekly demand rate.
- Days of cover.
- Last sale date.
- Last stock-in date.
- Days since last movement.
- Stock turnover.
- Slow-moving stock value.
- Excess stock value.
- Expiry exposure.
- Inventory value at risk.

Use the established inventory intelligence metrics and their data-quality labels. Never manufacture warehouse-level or batch-level precision if source data does not support it.

### 6.3 Actionable inventory tables

Add compact tables for:

- Highest inventory value products.
- Highest stock value at risk.
- Slow-moving / non-moving products.
- Near-expiry products.
- Reorder recommendations.
- Products with negative stock or invalid cost/price.
- Products with high sales but low margin.

Each row should link to the product detail, stock movement, purchase, or intelligence recommendation.

---

## 7. Sales and commercial performance

Show:

- Gross and net sales.
- Invoice count.
- Units sold net of returns.
- Average order value.
- Sales trend.
- Sales by product/category.
- Top and bottom products by gross profit (only with cost coverage).
- Customer concentration: top customers by net sales and contribution percentage.
- New vs repeat customers if customer identity and history support it.
- Sales by representative/route/channel only when persisted.
- Sales return rate by count and value.
- Discount amount and discount rate when source records expose them.
- Payment status and collection ratio.
- Sales target vs actual only if targets are configured and time-aligned.

Do not rank products by revenue as if that were profit. Show both metrics where possible.

---

## 8. Cash, collections, and debt management

### 8.1 Cash flow panel

Show:

- Opening balance.
- Total cash received.
- Total cash paid.
- Net cash movement.
- Closing treasury balance.
- Cash receipts by source.
- Cash disbursements by source.
- Cash flow trend.
- Unreconciled or incomplete balance warning.
- Recent receipts and payment vouchers.

### 8.2 Receivables panel

Show:

- Total customer receivables.
- Overdue receivables.
- Not-yet-due receivables.
- Aging buckets.
- Top debtors.
- Oldest overdue invoices.
- Customer credit-limit utilization if credit limits exist.
- Collection rate for the selected period, with a documented denominator.
- Customers with repeated late payment only if historical data supports the claim.

### 8.3 Payables panel

Show:

- Total supplier payables.
- Overdue supplier obligations.
- Upcoming due obligations if due dates exist.
- Aging buckets.
- Top suppliers by outstanding balance.
- Supplier advances/prepayments.
- Recent supplier payments.
- Cash required for near-term obligations only if due dates are available.

### 8.4 Drill-downs

Every amount must navigate to the correct filtered destination:

- Receivable total → customer statements / outstanding sales invoices.
- Payable total → supplier statements / outstanding purchase invoices.
- Cash balance → treasury ledger.
- Cash in/out chart → treasury ledger with date/type filters.
- Expense chart → expenses page with category/date filters.
- Sales chart → sales invoices filtered by period.
- Purchase chart → purchase invoices filtered by period.

Do not create links to routes that do not exist. Verify route patterns first.

---

## 9. Expense and profitability analysis

Provide:

- Total recorded expenses.
- Expense trend.
- Expense category breakdown.
- Expense payment method if supported.
- Expense vs revenue ratio.
- Gross profit less recorded operating expenses.
- Expense anomalies or unusually high categories only when a meaningful baseline exists.
- Top expense categories and recent expense entries.

Separate operating costs, inventory purchase payments, COGS, returns, stock losses, and cash disbursements. Do not subtract supplier purchase payments from gross profit as if purchases equal COGS.

If expense categorization is incomplete, expose “Uncategorized” and a data-quality warning rather than silently omitting records.

---

## 10. Business alerts and owner actions

Create a prioritized “Needs attention” section with actionable alerts:

### Financial alerts
- Negative or unexpectedly low treasury balance.
- Missing or unconfigured opening balance.
- High overdue receivables.
- Receivables concentration in one customer.
- Overdue supplier payables.
- Cash outflow greater than inflow.
- Declining gross margin.
- Expenses rising faster than revenue.
- Missing historical product costs.
- Unreconciled financial ledger totals.

### Inventory alerts
- Out-of-stock items.
- Below-reorder items.
- Expired batches.
- Near-expiry batches.
- Slow-moving/high-value inventory.
- Damaged or quarantined stock.
- Negative stock.
- Missing purchase cost or selling price.
- Batch quantity inconsistent with available quantity.

Each alert must include severity, amount/quantity at risk, concise reason, source record, and a direct action. Sort by business impact and urgency, not arbitrary insertion order.

Do not make unsupported AI predictions. If an alert is deterministic, state its deterministic reason. If it is an estimate, label it and show assumptions.

---

## 11. Data model and API design

### 11.1 API contract

Audit the existing endpoint (for example, \`GET /api/analytics/dashboard\`) and evolve it in a backward-compatible way where possible.

Prefer a typed response grouped by domains:

\`\`\`ts
interface OwnerDashboardResponse {
  meta: {
    generatedAt: string;
    from: string;
    to: string;
    timezone: string;
    currency: string;
    comparison: string;
    dataVersion: number;
    coverage: DataCoverage[];
  };
  financial: {
    grossSales: Metric;
    customerReturns: Metric;
    netRevenue: Metric;
    cogs: MetricAvailability;
    grossProfit: MetricAvailability;
    grossMargin: MetricAvailability;
    operatingExpenses: Metric;
    operatingProfit: MetricAvailability;
    cashOpening: MetricAvailability;
    cashIn: Metric;
    cashOut: Metric;
    netCashMovement: Metric;
    closingCash: MetricAvailability;
    receivables: BalanceMetric;
    payables: BalanceMetric;
  };
  inventory: {
    skuCount: number;
    unitsOnHand: number;
    valueAtCost: MetricAvailability;
    potentialRetailValue: MetricAvailability;
    damagedValue: MetricAvailability;
    expiredValue: MetricAvailability;
    nearExpiryValue: MetricAvailability;
    slowMovingValue: MetricAvailability;
    lowStockCount: number;
    outOfStockCount: number;
  };
  sales: {
    invoiceCount: number;
    unitsSold: number;
    averageOrderValue: MetricAvailability;
    returnRate: MetricAvailability;
    byPeriod: PeriodSeries[];
    byCategory: DimensionSeries[];
    topProducts: ProductPerformance[];
  };
  cashFlow: {
    byPeriod: PeriodSeries[];
    receiptsBySource: DimensionSeries[];
    paymentsBySource: DimensionSeries[];
  };
  receivables: {
    total: number;
    overdue: number;
    aging: AgingBucket[];
    topDebtors: PartyBalance[];
  };
  payables: {
    total: number;
    overdue: number;
    aging: AgingBucket[];
    topSuppliers: PartyBalance[];
  };
  expenses: {
    total: number;
    byPeriod: PeriodSeries[];
    byCategory: DimensionSeries[];
  };
  alerts: DashboardAlert[];
}
\`\`\`

This is a conceptual contract, not an instruction to blindly replace the existing DTO. Adapt it to the repository's established type names and compatibility requirements.

Define explicit reusable types for:

- \`Metric\`: value, currency/unit, previous value, absolute delta, percentage delta, comparison label.
- \`MetricAvailability\`: value or null, availability status, reason, coverage percentage if calculable.
- \`BalanceMetric\`: amount, as-of timestamp, count, overdue amount, aging coverage.
- \`DataCoverage\`: metric/domain, status, missing fields, affected records, explanation.
- \`PeriodSeries\`: period key/label, revenue, COGS, gross profit, expenses, cash in/out as separate optional series.
- \`DimensionSeries\`: dimension ID/name, value, currency, count, optional margin.
- \`DashboardAlert\`: stable ID, severity, domain, title, explanation, amount/quantity, href, action label.

Use null for unknown/unavailable values; do not use zero to mean missing data.

### 11.2 Server-side aggregation

- Aggregate on the server or database layer, not in large React loops.
- Reuse domain/accounting functions rather than cloning formulas.
- Avoid N+1 database queries.
- Use tenant-scoped queries and enforce RLS / authorization.
- Validate date range, timezone, currency, and filter inputs.
- Apply consistent confirmed/posted/voided lifecycle rules.
- Use integer minor units (piastres/cents) for money calculations wherever the existing engine does so.
- Round only at the API/display boundary.
- Ensure all chart totals reconcile to their corresponding KPI totals.
- Return stable empty arrays and explicit null availability.
- Include \`generatedAt\`, timezone, range, data version, and data coverage.
- Avoid exposing cost/profit data to viewer roles if current authorization policy restricts it.
- Never trust client-supplied tenant IDs or role claims.
- Add caching only after measuring; cache keys must include tenant, role, date range, timezone, and filters. Invalidate after relevant mutations.

### 11.3 Warehouse / branch caveat

The existing inventory metrics documentation has previously stated that per-warehouse availability/demand is not stored. Verify this on the active branch.

If warehouse-level stock is absent:
- Do not show warehouse charts populated with product-level totals.
- Do not split a global stock value across imaginary warehouses.
- Document the exact schema and transaction changes needed for true multi-warehouse support.
- Treat warehouse analytics as a separate prerequisite, not a UI-only task.

Apply the same rule to sales reps, branches, targets, cash accounts, and payment methods.

---

## 12. UI/UX design direction

The dashboard should feel like a polished, calm, modern business-finance application—not a generic admin template and not a flashy trading terminal.

### 12.1 Visual principles

- Professional, quiet, confident visual hierarchy.
- Light neutral/off-white canvas with clean white surfaces.
- Existing brand tokens are the source of truth; inspect them before introducing colors.
- Use restrained navy/blue as the primary data color.
- Use green for positive financial movement, red for negative/risk, amber for caution, and neutral gray for secondary information.
- Avoid neon, gradients used as decoration, glassmorphism, excessive shadows, noisy borders, and oversized illustrations.
- Use consistent spacing, radius, typography, icon sizing, and card density.
- Prefer thin borders and subtle surface contrast over heavy shadows.
- Do not encode meaning using color alone; pair with text/icon/labels.
- Use consistent currency formatting, date formatting, and tabular numerals.
- Avoid giant KPI numbers that crowd the page.

### 12.2 Layout

Desktop:
- Stable left navigation consistent with the existing application.
- Header with title, period controls, and concise actions.
- Financial KPI grid with 4 cards per row where width allows.
- Two-column analytical sections with consistent chart heights.
- Full-width tables for aging and detailed rankings.
- A right/side alert rail only if the current layout system supports it without squeezing charts.

Tablet:
- 2-column KPI grid.
- Charts stack or use 2 columns only when readable.
- Filters wrap cleanly.

Mobile:
- Single-column KPI cards or a compact 2-column grid only when values remain readable.
- One chart per row.
- Horizontal scrolling is allowed only inside data tables, never across the whole page.
- Filter controls must wrap or collapse into a filter drawer.
- Avoid tiny chart labels and clipped Arabic text.
- Primary actions remain reachable.
- No fixed-width desktop layouts.

### 12.3 Arabic and English localization

The app supports Arabic and English. Maintain both fully.

- Arabic must use correct RTL layout and natural business terminology.
- English must remain LTR.
- Isolate currency, percentages, dates, and numeric IDs from RTL text.
- Do not hard-code visible copy in components.
- Add translations to the correct dictionaries.
- Avoid machine-like literal translations.
- Do not use uppercase/letter spacing in Arabic.
- Check long Arabic labels, negative values, and mixed Arabic/Latin product names.
- Ensure chart axis labels and tooltips are readable in both locales.

Suggested Arabic terminology:
- Net Revenue: صافي الإيرادات / صافي المبيعات (choose consistently with accounting policy).
- Gross Profit: مجمل الربح.
- Gross Margin: هامش مجمل الربح.
- Operating Expenses: المصروفات التشغيلية.
- Operating Profit: الربح التشغيلي.
- Cash In: المقبوضات.
- Cash Out: المدفوعات.
- Net Cash Movement: صافي حركة النقدية.
- Receivables: مستحقات لدى العملاء.
- Payables: التزامات للموردين.
- Inventory at Cost: قيمة المخزون بالتكلفة.
- Working Capital: رأس المال العامل (only if calculated from a defensible formula).

### 12.4 Interaction quality

- Every KPI card is keyboard-accessible if clickable.
- Use semantic buttons and links.
- Provide hover, focus-visible, active, and disabled states.
- Avoid nested interactive elements.
- Tooltips must also be accessible on keyboard/focus.
- Keep filter selections when navigating back where reasonable.
- Provide clear “View details” actions.
- Preserve the user's current page and filters during refresh.
- Do not trigger multiple duplicate API requests due to unstable effects.
- Prevent stale requests from overwriting newer filter results.
- Show a non-blocking refresh state when previous data is still available.

---

## 13. Component architecture and refactoring boundaries

Do not leave the entire dashboard as one oversized page component.

Suggested organization (adapt to the repository's conventions):

\`\`\`text
src/
  pages/
    DashboardPage.tsx
  components/
    dashboard/
      DashboardHeader.tsx
      DashboardFilters.tsx
      FinancialKpiGrid.tsx
      KpiCard.tsx
      ProfitabilitySection.tsx
      RevenuePerformanceSection.tsx
      CashFlowSection.tsx
      ReceivablesPayablesSection.tsx
      InventoryValuationSection.tsx
      ProductPerformanceSection.tsx
      ExpenseAnalysisSection.tsx
      DashboardAlerts.tsx
      RecentActivitySection.tsx
      DataCoverageNotice.tsx
      charts/
        DashboardBarChart.tsx
        DashboardStackedBarChart.tsx
        DashboardHorizontalBarChart.tsx
        DashboardChartTooltip.tsx
      tables/
        TopProductsTable.tsx
        PartyAgingTable.tsx
        RecentTransactionsTable.tsx
  hooks/
    useOwnerDashboard.ts
  types/
    dashboard.ts
\`\`\`

Server-side suggested boundaries:

\`\`\`text
server/
  analytics/
    dashboard.ts
    dashboard/
      financialMetrics.ts
      salesMetrics.ts
      cashFlowMetrics.ts
      receivablesMetrics.ts
      payablesMetrics.ts
      inventoryMetrics.ts
      productPerformance.ts
      expenseMetrics.ts
      dashboardValidation.ts
\`\`\`

These are proposals, not mandatory paths. Reuse the project's established patterns if they are better.

Refactoring rules:
- Keep page components focused on composition and routing.
- Keep business calculations out of JSX.
- Keep chart components presentation-only.
- Use typed selectors/mappers rather than repeated inline transformations.
- Avoid one component per trivial div.
- Avoid a giant generic abstraction that makes domain logic hard to follow.
- Keep dependencies flowing in one direction.
- Avoid circular imports.
- Preserve existing route IDs and navigation contracts.
- Keep the dashboard endpoint stable or version it deliberately.

---

## 14. Performance and resilience

- Minimize initial payload size; do not send every invoice and product record to the browser just to draw charts.
- Return pre-aggregated series and limited top-N records.
- Use server pagination for detailed tables.
- Avoid rendering hundreds of SVG bars/DOM nodes unnecessarily.
- Lazy-load secondary sections if useful.
- Use memoization only for expensive stable computations.
- Debounce user-entered search filters.
- Cancel or ignore stale fetches.
- Handle partial API failures without blanking the entire dashboard.
- Preserve last good data on refresh failure and show a clear warning.
- Use skeletons that match final geometry.
- Add error boundaries where appropriate.
- Ensure charts work with zero values, negative cash movement, very large values, missing periods, and sparse data.
- Avoid date-range loops beyond a safe validated maximum.
- Do not introduce polling or realtime subscriptions without a defined need and cleanup.

---

## 15. Security, privacy, and authorization

- Respect tenant isolation at every API/database query.
- Respect role-based access for financial cost, profit, and sensitive data.
- Viewer roles must not receive hidden financial fields in the network response if policy says they cannot access them.
- UI hiding is not authorization.
- Validate all query filters server-side.
- Do not expose secrets, internal IDs unnecessarily, or other tenant data.
- Use safe links and encode query parameters.
- Log failures without leaking customer financial details.
- Ensure export endpoints enforce the same authorization as the page.

---

## 16. Testing and financial reconciliation

Add or update tests before considering the refactor complete.

### 16.1 Unit tests

Cover:

- Confirmed vs draft/cancelled/voided sales.
- Discounts applied exactly once.
- Linked and unlinked customer returns.
- Return disposition and COGS reversal.
- Missing historical cost.
- Zero revenue / zero previous period.
- Negative and zero gross profit.
- Partial payment and credit invoices.
- Opening balance configured / missing.
- Duplicate initial payment and voucher prevention.
- Supplier refunds and customer refunds.
- Expense date vs payment date.
- Receivable and payable aging boundaries.
- Customer overpayment and supplier advance.
- Damaged/quarantined/expired stock.
- Negative inventory.
- Missing product cost or selling price.
- Multi-currency isolation.
- Timezone boundaries and daylight/time changes.
- Custom date range validation.
- Empty tenant and partial-data tenant.
- Viewer role financial-field omission.

### 16.2 Integration tests

Verify that:

- The dashboard API returns the expected typed response.
- Tenant A cannot read tenant B's metrics.
- Role restrictions are enforced server-side.
- Every chart series reconciles to KPI totals.
- Cash opening + in - out equals closing balance.
- Receivable/payable totals reconcile to party ledgers.
- Inventory value reconciles to product quantities and costs.
- Sales category totals reconcile to net revenue, accounting for uncategorized products.
- Period comparisons use equal-length comparable windows.
- Every drill-down URL resolves and applies expected filters.

### 16.3 UI / E2E tests

Test:

- Dashboard loads with realistic seeded data.
- Period and custom date filters.
- Filter changes do not show stale charts.
- Arabic RTL and English LTR.
- 1440px, 1024px, 768px, 390px, and 360px viewports.
- No page-level horizontal overflow.
- Charts have readable tooltips and empty states.
- KPI cards navigate correctly.
- Viewer role cannot see restricted data.
- Loading, error, partial data, and empty states.
- Refresh behavior.
- Keyboard navigation and focus visibility.

### 16.4 Visual QA

Use the repository's existing dashboard visual QA process. Capture before/after screenshots only when the user starts the local server or provides screenshots. Do not claim visual verification without actual screenshots.

### 16.5 Required project checks

Inspect available scripts and run the appropriate checks, such as:

\`\`\`bash
npm run lint
npm run test:unit
npm run test:supabase
npm run test:intelligence
npm run build
npm run check:tokens
npm run check:bundle
\`\`\`

Run the repository's actual relevant test suite. Do not claim a command passed if it was not run. Report environmental blockers separately from code failures.

---

## 17. Migration and compatibility strategy

- Prefer additive API changes.
- Preserve current dashboard route and navigation.
- Preserve existing finance page behavior.
- Do not silently change accounting policy as part of a UI refactor.
- If a new database field is truly required, write a migration with safe defaults, indexes, RLS policies, and rollback guidance.
- Do not apply production migrations automatically.
- Do not seed fabricated financial transactions into real tenants.
- Do not break historical records lacking cost snapshots; show data coverage instead.
- If the old dashboard DTO is consumed elsewhere, maintain compatibility or update all consumers and tests in the same change.
- Avoid destructive schema changes and irreversible data transformations.

---

## 18. Delivery plan

Work in small, verifiable phases. Do not stop after producing a plan unless a real blocker requires user input.

### Phase 0 — Audit
- Confirm branch, status, route, data model, analytics, accounting rules, UI conventions, and test coverage.
- Record risks and missing data dimensions.

### Phase 1 — Financial truth layer
- Define metric semantics.
- Reuse/refactor authoritative server calculations.
- Add data coverage and reconciliation checks.
- Extend typed DTO and tests.

### Phase 2 — Executive dashboard shell
- Refactor page composition.
- Add global filters and stable data fetching.
- Implement financial KPI hierarchy and drill-downs.
- Preserve current navigation and RBAC.

### Phase 3 — Charts
- Implement revenue/profit, cash flow, receivables/payables, expenses, sales/category, and inventory charts.
- Add responsive, accessible, localized chart components.
- Reconcile chart totals against KPIs.

### Phase 4 — Operational intelligence
- Add inventory valuation, slow-moving/expiry risk, product performance, party aging, and prioritized alerts.
- Only show warehouse/branch/rep analytics when data supports them.

### Phase 5 — Polish and resilience
- Improve mobile/tablet layout, RTL/LTR, loading/empty/error states, export, and performance.
- Validate keyboard accessibility and contrast.

### Phase 6 — Verification
- Run tests, type checks, token checks, and build.
- Review changed files and diffs.
- Verify no unrelated changes.
- Summarize known limitations and any follow-up schema requirements.

---

## 19. Acceptance criteria

The task is complete only when all applicable criteria are met:

### Financial correctness
- [ ] Revenue, returns, COGS, gross profit, expenses, and operating profit have documented definitions.
- [ ] Cash flow is based on real cash movements, not invoice totals.
- [ ] Receivables and payables reconcile with the accounting engine.
- [ ] Inventory value is clearly identified as cost/book value or potential retail value.
- [ ] Missing costs and incomplete opening balances are visible.
- [ ] No unsupported metric is represented as a factual number.
- [ ] Period metrics and snapshot metrics are not mixed.

### Dashboard functionality
- [ ] Global date filters apply consistently.
- [ ] KPI cards include comparisons and drill-downs.
- [ ] Multiple useful bar charts are implemented using real API data.
- [ ] Receivables/payables aging and cash flow are visible.
- [ ] Inventory value and stock-risk analytics are visible.
- [ ] Alerts are prioritized and actionable.
- [ ] Arabic and English both work correctly.

### Engineering quality
- [ ] Page is decomposed into maintainable components.
- [ ] Business logic remains outside React presentation components.
- [ ] API types are explicit and validated.
- [ ] Tenant isolation and RBAC are preserved.
- [ ] No unnecessary heavyweight dependency was introduced.
- [ ] Loading/error/empty/partial states are handled.
- [ ] Relevant tests pass.
- [ ] Production build passes.
- [ ] No unrelated files or user changes were overwritten.

### Visual quality
- [ ] Calm, consistent, professional visual hierarchy.
- [ ] No cluttered wall of cards or chart overload.
- [ ] Responsive at mobile, tablet, and desktop.
- [ ] No page-level horizontal overflow.
- [ ] RTL/LTR layouts are readable.
- [ ] Colors are semantic and accessible.

---

## 20. Final response required from the coding agent

At completion, provide:

1. A concise summary of what changed.
2. The exact branch and commit(s) modified.
3. The dashboard sections and charts implemented.
4. The financial definitions and authoritative sources used.
5. Files added, changed, or removed.
6. Tests and commands actually executed, with pass/fail results.
7. Known data limitations (for example, absent warehouse-level stock, historical cost gaps, missing due dates, or unavailable cash-account separation).
8. Any schema migration required but not applied.
9. Performance or security considerations.
10. A short list of recommended next steps, ordered by business impact.

Do not claim that all requested metrics are available if the underlying records do not support them. Do not report success based solely on visual appearance. The final result must be a working, tested, financially trustworthy owner dashboard.
