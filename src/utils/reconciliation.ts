import type {
  InventoryAuditRecord,
  InventoryReturn,
  PaymentVoucher,
  Product,
  PurchaseInvoice,
  StockMovement,
  StockOutInvoice,
} from '../types/inventory';
import { decimalToCents } from './financialEngine';
import { isPostedDocumentStatus } from '../domain/documentRegistry';

export type ReconciliationCategory = 'stock' | 'stock_ledger' | 'invoice_posting' | 'return_posting' | 'payment_allocation' | 'stock_count';
export type ReconciliationSeverity = 'error' | 'warning';

export interface ReconciliationIssue {
  id: string;
  category: ReconciliationCategory;
  severity: ReconciliationSeverity;
  entityType: string;
  entityId: string;
  message: string;
  expected?: number | string;
  actual?: number | string;
  safeAction: string;
}

export interface ReconciliationReport {
  generatedAt: string;
  healthy: boolean;
  summary: {
    productsChecked: number;
    movementsChecked: number;
    documentsChecked: number;
    errors: number;
    warnings: number;
  };
  issues: ReconciliationIssue[];
}

export interface ReconciliationInput {
  products: Product[];
  movements: StockMovement[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  paymentVouchers: PaymentVoucher[];
  inventoryAudits?: InventoryAuditRecord[];
}

const issueId = (category: ReconciliationCategory, entityType: string, entityId: string, suffix: string) =>
  `${category}:${entityType}:${entityId}:${suffix}`;

const movementDelta = (movement: StockMovement) => Number(movement.newStock || 0) - Number(movement.previousStock || 0);

export function reconcileInventorySystem(input: ReconciliationInput): ReconciliationReport {
  const issues: ReconciliationIssue[] = [];
  const movementsByProduct = new Map<string, StockMovement[]>();
  for (const movement of input.movements || []) {
    const list = movementsByProduct.get(movement.productId) || [];
    list.push(movement);
    movementsByProduct.set(movement.productId, list);
  }

  for (const product of input.products || []) {
    const newestFirst = movementsByProduct.get(product.id) || [];
    const chronological = [...newestFirst].reverse();
    if (product.quantity > 0 && chronological.length === 0) {
      issues.push({
        id: issueId('stock_ledger', 'product', product.id, 'missing-ledger'),
        category: 'stock_ledger',
        severity: 'error',
        entityType: 'Product',
        entityId: product.id,
        message: `Product ${product.code} has stock but no Stock Ledger movement.`,
        expected: product.quantity,
        actual: 0,
        safeAction: 'Create a reviewed Opening Stock or Stock Adjustment document; do not edit historical balances directly.',
      });
    }

    for (let index = 1; index < chronological.length; index++) {
      const previous = chronological[index - 1];
      const current = chronological[index];
      if (Number(previous.newStock) !== Number(current.previousStock)) {
        issues.push({
          id: issueId('stock_ledger', 'product', product.id, `chain-${current.id}`),
          category: 'stock_ledger',
          severity: 'error',
          entityType: 'StockMovement',
          entityId: current.id,
          message: `Stock Ledger continuity is broken for ${product.code}.`,
          expected: previous.newStock,
          actual: current.previousStock,
          safeAction: 'Inspect the referenced source documents and post a controlled Stock Adjustment if the current physical balance is confirmed.',
        });
      }
    }

    const latest = newestFirst[0];
    if (latest && Number(latest.newStock) !== Number(product.quantity)) {
      issues.push({
        id: issueId('stock', 'product', product.id, 'balance'),
        category: 'stock',
        severity: 'error',
        entityType: 'Product',
        entityId: product.id,
        message: `Product balance does not match its latest Stock Ledger balance for ${product.code}.`,
        expected: latest.newStock,
        actual: product.quantity,
        safeAction: 'Verify the physical count and source document, then use Stock Adjustment; never rewrite ledger history.',
      });
    }

    if (product.batches?.length) {
      const tracked = product.batches.reduce((sum, batch) => sum + Math.max(0, Number(batch.remainingQuantity) || 0), 0);
      if (tracked !== Number(product.quantity)) {
        issues.push({
          id: issueId('stock', 'product', product.id, 'batch-balance'),
          category: 'stock',
          severity: 'error',
          entityType: 'ProductBatch',
          entityId: product.id,
          message: `Batch balances do not equal the product balance for ${product.code}.`,
          expected: product.quantity,
          actual: tracked,
          safeAction: 'Review batch receipts/issues and reconcile with a controlled batch-aware Stock Adjustment.',
        });
      }
    }
  }

  const movementEffect = (reference: string, productId: string) => (input.movements || [])
    .filter(movement => movement.reference === reference && movement.productId === productId)
    .reduce((sum, movement) => sum + movementDelta(movement), 0);

  for (const invoice of input.purchaseInvoices || []) {
    if (!isPostedDocumentStatus(invoice.status)) continue;
    const expectedByProduct = new Map<string, number>();
    for (const item of invoice.items || []) expectedByProduct.set(item.productId, (expectedByProduct.get(item.productId) || 0) + Number(item.quantity || item.pieces || 0));
    for (const [productId, expected] of expectedByProduct) {
      const actual = movementEffect(invoice.invoiceNumber, productId);
      if (actual !== expected) {
        issues.push({
          id: issueId('invoice_posting', 'purchase_invoice', invoice.id, productId),
          category: 'invoice_posting',
          severity: 'error',
          entityType: 'PurchaseInvoice',
          entityId: invoice.id,
          message: `Purchase Invoice ${invoice.invoiceNumber} does not reconcile to its net stock movement.`,
          expected,
          actual,
          safeAction: 'Inspect invoice edits and Stock Ledger entries; correct only through a Purchase Return or Stock Adjustment.',
        });
      }
    }
  }

  for (const invoice of input.stockOutInvoices || []) {
    if (!isPostedDocumentStatus(invoice.status)) continue;
    const expectedByProduct = new Map<string, number>();
    for (const item of invoice.items || []) expectedByProduct.set(item.productId, (expectedByProduct.get(item.productId) || 0) - Number(item.quantity || item.pieces || 0));
    for (const [productId, expected] of expectedByProduct) {
      const actual = movementEffect(invoice.invoiceNumber, productId);
      if (actual !== expected) {
        issues.push({
          id: issueId('invoice_posting', 'sales_invoice', invoice.id, productId),
          category: 'invoice_posting',
          severity: 'error',
          entityType: 'SalesInvoice',
          entityId: invoice.id,
          message: `Sales Invoice ${invoice.invoiceNumber} does not reconcile to its stock issue.`,
          expected,
          actual,
          safeAction: 'Inspect the invoice and Stock Ledger; use a Sales Return or controlled reversal instead of editing stock.',
        });
      }
    }
  }

  for (const record of input.returns || []) {
    if (record.status !== 'confirmed') continue;
    const expected = record.direction === 'customer'
      ? record.disposition === 'resaleable' ? record.quantity : 0
      : record.disposition === 'damaged' ? 0 : -record.quantity;
    const actual = movementEffect(record.id, record.productId);
    if (actual !== expected) {
      issues.push({
        id: issueId('return_posting', `${record.direction}_return`, record.id, 'movement'),
        category: 'return_posting',
        severity: 'error',
        entityType: record.direction === 'customer' ? 'SalesReturn' : 'PurchaseReturn',
        entityId: record.id,
        message: `Return ${record.id} does not reconcile to its expected sellable-stock movement.`,
        expected,
        actual,
        safeAction: 'Review the return disposition and source invoice, then post a controlled reversal/adjustment if required.',
      });
    }
  }

  const invoicesById = new Map<string, PurchaseInvoice | StockOutInvoice>();
  for (const invoice of [...(input.purchaseInvoices || []), ...(input.stockOutInvoices || [])]) invoicesById.set(invoice.id, invoice);
  for (const voucher of input.paymentVouchers || []) {
    const allocated = (voucher.allocations || []).reduce((sum, allocation) => sum + decimalToCents(allocation.amount), 0);
    if (allocated !== decimalToCents(voucher.allocatedAmount) || allocated + decimalToCents(voucher.unallocatedAmount) !== decimalToCents(voucher.amount)) {
      issues.push({
        id: issueId('payment_allocation', 'payment', voucher.id, 'totals'),
        category: 'payment_allocation',
        severity: 'error',
        entityType: 'PaymentVoucher',
        entityId: voucher.id,
        message: `Payment allocations do not equal the voucher amount for ${voucher.voucherNumber}.`,
        expected: voucher.amount,
        actual: (voucher.allocations || []).reduce((sum, allocation) => sum + allocation.amount, 0) + voucher.unallocatedAmount,
        safeAction: 'Review allocations and post a correcting payment/reversal; do not edit settled invoices manually.',
      });
    }
    for (const allocation of voucher.allocations || []) {
      const invoice = invoicesById.get(allocation.invoiceId);
      if (!invoice) {
        issues.push({
          id: issueId('payment_allocation', 'payment', voucher.id, allocation.invoiceId),
          category: 'payment_allocation',
          severity: 'error',
          entityType: 'PaymentAllocation',
          entityId: voucher.id,
          message: `Payment ${voucher.voucherNumber} references a missing invoice.`,
          expected: allocation.invoiceId,
          actual: 'missing',
          safeAction: 'Restore the referenced document from backup or create a reviewed correcting entry; preserve the payment history.',
        });
      } else if (!(invoice.linkedPaymentVoucherIds || []).includes(voucher.id)) {
        issues.push({
          id: issueId('payment_allocation', 'payment', voucher.id, `backlink-${allocation.invoiceId}`),
          category: 'payment_allocation',
          severity: 'warning',
          entityType: 'PaymentAllocation',
          entityId: voucher.id,
          message: `Payment ${voucher.voucherNumber} is not linked back from invoice ${allocation.invoiceNumber}.`,
          expected: voucher.id,
          actual: 'missing backlink',
          safeAction: 'Run a reviewed data repair that restores only the missing linkage without changing payment amounts.',
        });
      }
    }
  }

  for (const audit of input.inventoryAudits || []) {
    if (audit.status !== 'confirmed') continue;
    for (const item of audit.items || []) {
      if (item.difference === 0) continue;
      const actual = movementEffect(audit.auditNumber, item.productId);
      if (actual !== item.difference) {
        issues.push({
          id: issueId('stock_count', 'stock_count', audit.id, item.productId),
          category: 'stock_count',
          severity: 'error',
          entityType: 'StockCount',
          entityId: audit.id,
          message: `Confirmed Stock Count ${audit.auditNumber} does not reconcile to its adjustment movement.`,
          expected: item.difference,
          actual,
          safeAction: 'Inspect the confirmed count and ledger entries; post a new Stock Adjustment rather than editing the count.',
        });
      }
    }
  }

  const errors = issues.filter(issue => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  return {
    generatedAt: new Date().toISOString(),
    healthy: errors === 0,
    summary: {
      productsChecked: (input.products || []).length,
      movementsChecked: (input.movements || []).length,
      documentsChecked:
        (input.purchaseInvoices || []).length +
        (input.stockOutInvoices || []).length +
        (input.returns || []).length +
        (input.paymentVouchers || []).length +
        (input.inventoryAudits || []).length,
      errors,
      warnings,
    },
    issues,
  };
}
