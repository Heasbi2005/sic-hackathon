import type { StockOutInvoice, InventoryReturn } from '../types/inventory';
import { round2 } from './invoice';

/** Historical costs are mandatory: legacy invoices never acquire guessed costs. */
export function financialSummary(invoices: StockOutInvoice[], returns: InventoryReturn[]) {
  const confirmed = invoices.filter(inv => inv.status === 'confirmed');
  const customerReturns = returns.filter(ret => ret.direction === 'customer' && ret.status === 'confirmed');
  const revenue = round2(confirmed.reduce((sum, inv) => sum + inv.finalTotal, 0) - customerReturns.reduce((sum, ret) => sum + (ret.totalRefundAmount ?? 0), 0));
  const missingCosts = confirmed.some(inv => inv.items.some(item => item.unitCostAtSale === undefined)) || customerReturns.some(ret => ret.unitCostAtSale === undefined || ret.totalRefundAmount === undefined);
  const soldCost = confirmed.reduce((sum, inv) => sum + inv.items.reduce((cost, item) => cost + item.pieces * (item.unitCostAtSale ?? 0), 0), 0);
  // Reverse the original COGS for all returns. Damage is a separate recorded loss.
  const restoredCost = customerReturns.reduce((sum, ret) => sum + ret.quantity * (ret.unitCostAtSale ?? 0), 0);
  const cogs = missingCosts ? null : round2(soldCost - restoredCost);
  const grossProfit = cogs === null ? null : round2(revenue - cogs);
  return { revenue, cogs, grossProfit, margin: grossProfit === null ? null : revenue > 0 ? round2(grossProfit / revenue * 100) : 0, missingCosts };
}
