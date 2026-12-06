# Data Requirements and Gaps

This is the Phase-1 system audit. The feature was built against the data that
actually exists, not against an idealized model.

## Availability matrix

| Requirement | Available? | Source | Reliability / notes |
| --- | --- | --- | --- |
| Product identity (name, SKU, barcode, category, unit) | Yes | `products` | reliable |
| Purchase cost | Yes (may be 0) | `products.cost_price`, batch `unit_cost` | 0 ⇒ financial optimization unavailable |
| Selling price | Yes (may be 0) | `products.sale_price` | 0 ⇒ price actions blocked |
| Available stock | Yes | `products.quantity` | aggregate only; no reserved/blocked split |
| Damaged stock | Yes | `products.damaged_quantity` | excluded from sellable analysis |
| Reorder level / minimum stock | Yes | `products.reorder_level` (`minStockLimit`) | used as a floor for the computed reorder point |
| Batch tracking | Yes | `products.batches` (`id`, `batchNumber`, `remainingQuantity`, `expiryDate`, `unitCost`, `status`) | primary expiry source |
| Expiration dates | Partially | batch `expiryDate`; product-level fallback only when no batches | missing dates are warned, never invented |
| Stock movements | Yes | `movements` (`previousStock`, `newStock`, `timestamp`, `type`) | used for stockout days, average stock, age |
| Sales history | Yes | `stockOutInvoices` confirmed + line `returnedQuantity` | net of returns; cancelled/reversed excluded |
| COGS at sale | Partial | line `unitCostAtSale` | fallback to current cost inside snapshot |
| Customer returns | Yes | invoice line `returnedQuantity`, `returns` | already reflected in net sales |
| Purchase invoices / costs | Yes | `purchaseInvoices` confirmed | used for supplier-return eligibility |
| Supplier return eligibility | Partial | purchase line `remainingPieces` / `returnedQuantity` | no return window/policy stored |
| Supplier return cost | No | — | configuration only, default 0 |
| Supplier lead time | No | — | configuration only (default 7 days) |
| Outstanding purchase orders | No | purchases are posted as received inventory | replenishment not netted against incoming |
| Incoming quantities | No | — | same gap |
| Reserved / blocked stock | No | — | available = recorded quantity |
| Multi-warehouse stock | No | product has a `location` text only | no transfers; warning emitted |
| Warehouse capacity | No | — | no constraint applied |
| Transfer cost | No | — | configuration only |
| Price elasticity / uplift | No | — | demand impact labeled unknown |
| Promotions/bundles | No promotion engine | — | promotion review only, no automatic bundle |
| Approval workflow for inventory | Partial | role checks (`viewer`/`staff`/`admin`/`owner`) | no multi-step approval chain for plans |
| Idempotency | Yes | `operations` collection + `Idempotency-Key` | used for execution |
| Audit log | Yes | `audit_logs` collection through repository | execution writes an audit entry |
| Tenant isolation | Yes | RLS on `app_records` + tenant-scoped JWT | plans stored in tenant partition |

## Missing-data behaviour

| Missing data | Behaviour | User-visible result |
| --- | --- | --- |
| Expiry date | batch excluded from expiry analysis | `missing_expiry` warning |
| Purchase cost = 0 | no margin/floor/discount; replenish cost unknown | `missing_cost`, action blocked |
| Selling price = 0 | no price action | `missing_price` |
| Zero recorded sales | demand 0, no markdown, hold/review | `insufficient_data` |
| Negative stock | product `blocked`; no economically significant action | `negative_stock` (blocking) |
| Batch sum > available | effective quantity capped by availability | `batch_over_available` warning |
| No warehouse data | no transfer candidates | `no_warehouse_dimension` |
| No open POs | replenishment not netted | `no_open_purchase_orders` |
| No return policy | supplier return disabled by default | `no_supplier_return_policy` |

## Data quality statuses

- `validated` — sales, cost and stock consistent.
- `partially_validated` — stockout-suppressed demand or missing cost/price.
- `insufficient_data` — no observed sales.
- `blocked` — negative stock or another blocking inconsistency.

## Gaps that limit decision quality

1. **No per-warehouse ledger** ⇒ the most valuable intervention (transfer before
   markdown) cannot be calculated. This is the largest gap.
2. **No open purchase orders** ⇒ replenishment may overstate need.
3. **No supplier return windows** ⇒ returns are disabled by default rather than
   predicted.
4. **No elasticity** ⇒ markdown quantities are exposure-based, not
   revenue-optimized; the UI says so.
5. **Aggregate-only availability** ⇒ reservations/backorders cannot be separated.

## Recommended next data work (in order)

1. Add `warehouse_id` to stock/batch movements and a per-warehouse balance view.
2. Add open purchase orders with expected receipt date and supplier lead time.
3. Add supplier return policy fields (window, cost, credit basis).
4. Add a price-elasticity dataset or an explicit, user-approved uplift scenario.
5. Add reserved/blocked stock fields.
