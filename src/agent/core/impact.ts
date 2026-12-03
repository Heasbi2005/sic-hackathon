/**
 * src/agent/core/impact.ts — fork preview_snapshot → origin UI impact shape.
 *
 * The fork's `agent_preview` builds a richer snapshot than the origin's
 * ({captured_at, actor_role, period_open, kill_switch_mode, lines[],
 * total_qty, total_value, payment?}); the ported ApprovalCard renders the
 * ORIGIN impact vocabulary ({kind:'stock'|'payment'|'prices', ...}). This pure
 * mapper bridges the two — it never computes anything (every value is copied
 * from the server snapshot), so the "server-computed, never recomputed in the
 * UI" rule (blueprint §5) holds.
 *
 * Stock semantics note: the fork has ONE stock source (ERP quantity_on_hand
 * anchored), so `expected_balance` and `erp_quantity` both map to the
 * preview-time live balance (`stock_before`); the projected balance travels
 * as `stock_after` alongside `delta`.
 */

/** One fork snapshot line (agent_preview lines_out element). */
export interface ForkSnapshotLine {
  readonly warehouse_id?: string;
  readonly item_id?: string;
  readonly item_name?: string;
  readonly uom?: string;
  readonly delta?: string;
  readonly stock_before?: string;
  readonly stock_after?: string;
  readonly unit_cost?: string;
  readonly sale_price?: string;
  readonly quoted_price?: string;
  readonly new_sale_price?: string | null;
  readonly new_cost_price?: string | null;
  readonly line_total?: string;
}

/** Maps a fork preview_snapshot (+ the request params) onto the origin impact shape. */
export function mapForkImpact(
  snapshot: unknown,
  params: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!snapshot || typeof snapshot !== 'object') return {};
  const snap = snapshot as Record<string, unknown>;
  const lines: ForkSnapshotLine[] = Array.isArray(snap.lines)
    ? (snap.lines as ForkSnapshotLine[])
    : [];
  const payment =
    snap.payment && typeof snap.payment === 'object'
      ? (snap.payment as Record<string, unknown>)
      : null;

  if (payment) {
    return {
      kind: 'payment',
      party_record_id: payment.party_id ?? null,
      party_name: payment.party_name ?? null,
      party_type: payment.party_type ?? null,
      direction: payment.direction ?? null,
      amount: payment.amount ?? null,
      notes: payment.notes ?? null,
    };
  }

  const isPriceChange =
    (params && Array.isArray(params.updates)) ||
    lines.some((l) => l.new_sale_price != null || l.new_cost_price != null);

  if (isPriceChange) {
    return {
      kind: 'prices',
      items: lines.map((l) => ({
        item_record_id: l.item_id ?? null,
        item_name: l.item_name ?? null,
        current_sale_price: l.sale_price ?? null,
        current_cost_price: l.unit_cost ?? null,
        new_sale_price: l.new_sale_price ?? null,
        new_cost_price: l.new_cost_price ?? null,
      })),
      total_value: snap.total_value ?? null,
    };
  }

  const first = lines[0] ?? {};
  return {
    kind: lines.length > 0 ? 'stock' : '',
    item_record_id: first.item_id ?? null,
    item_name: first.item_name ?? null,
    warehouse_id: first.warehouse_id ?? null,
    expected_balance: first.stock_before ?? null,
    erp_quantity: first.stock_before ?? null,
    stock_after: first.stock_after ?? null,
    delta: first.delta ?? null,
    cost_price: first.unit_cost ?? null,
    sale_price: first.sale_price ?? null,
    unit: first.uom ?? null,
    total_qty: snap.total_qty ?? null,
    total_value: snap.total_value ?? null,
    lines,
  };
}
