# V-Inventory Metrics Dictionary

> **Endpoint:** `GET /api/analytics/dashboard?range=7d|30d|90d|ytd|custom&from=&to=`  
> **Implementation:** `server/analytics/dashboard.ts`, `server/analytics/dateRange.ts`  
> **Timezone:** Tenant `timezone` if set, otherwise `Africa/Cairo`.  
> **Money Precision:** All monetary summations are performed in integer piastres (`decimalToCents`) and converted to decimal currency (`centsToMoney`) only at output.

---

## Cancelled & Voided Document Detection

A document (`stockOutInvoices`, `purchaseInvoices`, `returns`) is included **only** when `doc.status === 'confirmed'`.  
Any document with `status` equal to `'cancelled'`, `'void'`, `'draft'`, `'pending'`, `'reversed'`, or missing/other status is excluded.

---

## 1. Metadata

| Field | Definition | Source |
|---|---|---|
| `range` | Active date window `{ preset, from, to, days }` in tenant timezone | Query params `range`, `from`, `to` |
| `previousRange` | Immediately preceding window of equal `days` length | Computed from `range` |
| `generatedAt` | ISO-8601 UTC timestamp when computed | Server clock |
| `dataVersion` | Optimistic concurrency version | `public.app_state.version` |
| `currency` | Tenant display currency | `public.tenants.currency` |
| `timeZone` | IANA timezone used for day boundaries | `public.tenants.timezone` or `Africa/Cairo` |

---

## 2. Sales Activity (`salesActivity`)

| Metric | Definition | Source Collection & Fields | Filters | Formula & Edge Cases |
|---|---|---|---|---|
| `invoicesCount` | Confirmed sales invoices in `range` | `stockOutInvoices` (`status`, `date`, `createdAt`) | `status === 'confirmed'`, day in `range` | Count of matching invoices; `deltaPct = null` when `previous === 0` |
| `netSales` | Net sales revenue after customer refunds | `stockOutInvoices` (`finalTotal ?? netTotal`), `returns` (`direction`, `totalRefundAmount`) | `status === 'confirmed'`, day in `range`, `direction === 'customer'` | `sumCents(finalTotal) - sumCents(totalRefundAmount)`. Can be negative if returns exceed sales in range |
| `outstandingInvoices` | Sales invoices in `range` with unpaid balance | `stockOutInvoices` via `getInvoicePaymentSnapshot()` | `status === 'confirmed'`, day in `range`, `remainingAmount > 0` | `count` and `amount` (sum of `remainingAmount` in piastres) |
| `customerReturns` | Confirmed customer returns in `range` | `returns` (`direction`, `status`, `timestamp`, `totalRefundAmount`) | `status === 'confirmed'`, `direction === 'customer'`, day in `range` | `count` and `amount` (sum of `totalRefundAmount` in piastres) |

---

## 3. Inventory Summary (`inventorySummary`)

| Metric | Definition | Source Collection & Fields | Filters | Formula & Edge Cases |
|---|---|---|---|---|
| `quantityInHand` | Total saleable units currently in stock | `products` (`quantity`, `isArchived`) | `!isArchived` | `sum(max(0, product.quantity))` |
| `damagedAndQuarantinedQuantity` | Total damaged + quarantined units | `products` (`damagedQuantity`, `batches[].status`, `batches[].remainingQuantity`) | `!isArchived` | `sum(max(0, damagedQuantity)) + sum(batch.remainingQuantity where batch.status === 'quarantine' && remainingQuantity > 0)` |

---

## 4. Product Details (`productDetails`)

| Metric | Definition | Source Collection & Fields | Filters | Formula & Edge Cases |
|---|---|---|---|---|
| `allItems` | Active SKU count | `products` (`isArchived`) | `!isArchived` | Count of active products |
| `lowStockItems` | Items at or below reorder point but > 0 | `products` (`quantity`, `minStockLimit`, `reorderPoint`) | `!isArchived`, `0 < quantity <= minStockLimit` | Count |
| `outOfStockItems` | Items with zero or negative stock | `products` (`quantity`) | `!isArchived`, `quantity <= 0` | Count |
| `expiringBatches` | Batches/items expiring within `expiryAlertDays` | `expiryAlerts(products, expiryAlertDays, today)` | `status === 'expiring_soon'` | Count of alerts |
| `expiredBatches` | Batches/items already expired | `expiryAlerts(products, expiryAlertDays, today)` | `status === 'expired'` | Count of alerts |
| `aboveThresholdPct` | Share of active items strictly above `minStockLimit` | `products` | `!isArchived`, `quantity > minStockLimit` | `allItems === 0 ? 0 : round2((aboveCount / allItems) * 100)` |

---

## 5. Top Selling Items (`topSellingItems`)

- **Source:** `stockOutInvoices` (`items[].productId`, `items[].pieces`, `items[].netTotal`, `invoiceDiscountValue`) minus `returns` (`direction === 'customer'`, `productId`, `quantity`, `totalRefundAmount`).
- **Formula:** Pro-rata invoice discount is subtracted using `allocateDiscountProRata()`. Customer returns in range reduce `netQuantitySold` and `netRevenue` (clamped at 0). Sorted by `netQuantitySold` descending.
- **Note on `imageUrl`:** `Product` has no image URL field in `app_records`; `imageUrl` is `null` (never fabricated) and the UI renders `AssetSlot` / product icon fallback.

---

## 6. Purchases Summary (`purchasesSummary`)

- **Source:** `purchaseInvoices` (`status`, `date`, `createdAt`, `finalTotal ?? netTotal`).
- **Filters:** `status === 'confirmed'`, day in `range` (and `previousRange` for comparison).
- **Formula:** `invoicesCount` (count) and `totalValue` (sum in integer piastres).

---

## 7. Sales by Payment Status (`salesByPaymentStatus`)

- **Source:** `stockOutInvoices` in `range`, evaluated via `getInvoicePaymentSnapshot(inv)`.
- **Buckets:** `paid`, `partial`, `credit`, `overpaid`.
- **Fields per row:** `count`, `netValue` (`adjustedNetTotal`), `collected` (`amountPaid`), `outstanding` (`max(0, remainingAmount)`).

---

## 8. Profitability (`profitability`) — Role-Gated

- **Visibility:** **Omitted server-side** when `role === 'viewer'`. Returned for `staff`, `admin`, and `owner`.
- **Source & Formula:** Reuses `financialSummary(curSales, curReturns)` from `src/utils/financialSummary.ts`.
  - If any confirmed sale or return lacks `unitCostAtSale`, `cogs`, `grossProfit`, and `margin` are `null` with `missingCosts: true` (never approximated).

---

## 9. Metrics Dropped (No Data / Not Applicable)

- **Packing / Shipping / Delivery statuses** (from reference `06-dashboard.png`): Dropped because V-Inventory has no packing or shipping workflow.
- **Product `imageUrl`:** Not present on `Product` schema; `null` returned.
