import type { PaymentDirection, UnifiedInvoiceType } from '../types/inventory';

export type CanonicalDocumentStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'posted'
  | 'partially_paid'
  | 'paid'
  | 'cancelled'
  | 'reversed';

export type CanonicalDocumentType =
  | 'sales_invoice'
  | 'purchase_invoice'
  | 'sales_return'
  | 'purchase_return'
  | 'payment_receipt'
  | 'payment_voucher'
  | 'stock_adjustment'
  | 'stock_count'
  | 'stock_ledger'
  | 'opening_stock';

export type StockImpact = 'increase' | 'decrease' | 'conditional' | 'none';
export type FinancialImpact = 'receivable' | 'payable' | 'cash_in' | 'cash_out' | 'valuation' | 'conditional' | 'none';
export type DocumentPermission = 'view' | 'create' | 'edit' | 'approve' | 'post' | 'cancel' | 'reverse' | 'delete_draft' | 'export';

export interface DocumentTypeDefinition {
  id: CanonicalDocumentType;
  canonicalName: string;
  arabicName: string;
  existingIdentifier: string;
  prefix: string;
  description: string;
  module: 'sales' | 'purchases' | 'inventory' | 'treasury';
  stockImpact: StockImpact;
  financialImpact: FinancialImpact;
  requiredPermissions: DocumentPermission[];
  supportedStatuses: CanonicalDocumentStatus[];
  numbering: {
    serverGenerated: boolean;
    field: string;
    notes: string;
  };
}

const POSTED_PAYMENT_STATUSES: CanonicalDocumentStatus[] = ['posted', 'partially_paid', 'paid', 'reversed'];

/**
 * Canonical business dictionary for document types that the current system
 * actually implements. Existing API/database identifiers stay unchanged.
 */
export const DOCUMENT_TYPES: Record<CanonicalDocumentType, DocumentTypeDefinition> = {
  sales_invoice: {
    id: 'sales_invoice',
    canonicalName: 'Sales Invoice',
    arabicName: 'فاتورة مبيعات',
    existingIdentifier: 'stock_out / StockOutInvoice',
    prefix: 'SI',
    description: 'Records a posted sale and issues inventory to a customer.',
    module: 'sales',
    stockImpact: 'decrease',
    financialImpact: 'receivable',
    requiredPermissions: ['view', 'create', 'post', 'reverse', 'export'],
    supportedStatuses: ['pending', ...POSTED_PAYMENT_STATUSES],
    numbering: {
      serverGenerated: true,
      field: 'invoiceNumber',
      notes: 'Legacy INV-OUT numbers remain valid; SI is the canonical display code for new numbering work.',
    },
  },
  purchase_invoice: {
    id: 'purchase_invoice',
    canonicalName: 'Purchase Invoice',
    arabicName: 'فاتورة مشتريات',
    existingIdentifier: 'purchase / PurchaseInvoice',
    prefix: 'PI',
    description: 'Records a supplier liability and, in the supported direct-receiving workflow, receives inventory once.',
    module: 'purchases',
    stockImpact: 'increase',
    financialImpact: 'payable',
    requiredPermissions: ['view', 'create', 'edit', 'post', 'reverse', 'export'],
    supportedStatuses: ['pending', ...POSTED_PAYMENT_STATUSES],
    numbering: {
      serverGenerated: true,
      field: 'invoiceNumber',
      notes: 'User-entered supplier references are preserved; legacy INV-REC numbers remain valid.',
    },
  },
  sales_return: {
    id: 'sales_return',
    canonicalName: 'Sales Return',
    arabicName: 'مرتجع مبيعات',
    existingIdentifier: 'returns/customer / InventoryReturn',
    prefix: 'SR',
    description: 'Records goods returned by a customer and the related receivable/revenue adjustment.',
    module: 'sales',
    stockImpact: 'conditional',
    financialImpact: 'conditional',
    requiredPermissions: ['view', 'create', 'post', 'reverse', 'export'],
    supportedStatuses: ['pending', 'posted', 'reversed'],
    numbering: { serverGenerated: true, field: 'id', notes: 'Current RET-C identifiers are preserved.' },
  },
  purchase_return: {
    id: 'purchase_return',
    canonicalName: 'Purchase Return',
    arabicName: 'مرتجع مشتريات',
    existingIdentifier: 'returns/supplier / InventoryReturn',
    prefix: 'PR',
    description: 'Records goods returned to a supplier and the related payable/credit adjustment.',
    module: 'purchases',
    stockImpact: 'decrease',
    financialImpact: 'conditional',
    requiredPermissions: ['view', 'create', 'post', 'reverse', 'export'],
    supportedStatuses: ['pending', 'posted', 'reversed'],
    numbering: { serverGenerated: true, field: 'id', notes: 'Current RET-S identifiers are preserved.' },
  },
  payment_receipt: {
    id: 'payment_receipt',
    canonicalName: 'Payment Receipt',
    arabicName: 'إيصال استلام',
    existingIdentifier: 'PaymentVoucher direction IN',
    prefix: 'PRC',
    description: 'Records money received and allocates it to customer receivables without creating revenue again.',
    module: 'treasury',
    stockImpact: 'none',
    financialImpact: 'cash_in',
    requiredPermissions: ['view', 'create', 'post', 'reverse', 'export'],
    supportedStatuses: ['posted', 'reversed'],
    numbering: { serverGenerated: true, field: 'voucherNumber', notes: 'Current PAY-IN numbers remain valid.' },
  },
  payment_voucher: {
    id: 'payment_voucher',
    canonicalName: 'Payment Voucher',
    arabicName: 'سند دفع',
    existingIdentifier: 'PaymentVoucher direction OUT',
    prefix: 'PV',
    description: 'Records money paid and allocates it to supplier payables without creating a second purchase.',
    module: 'treasury',
    stockImpact: 'none',
    financialImpact: 'cash_out',
    requiredPermissions: ['view', 'create', 'post', 'reverse', 'export'],
    supportedStatuses: ['posted', 'reversed'],
    numbering: { serverGenerated: true, field: 'voucherNumber', notes: 'Current PAY-OUT numbers remain valid.' },
  },
  stock_adjustment: {
    id: 'stock_adjustment',
    canonicalName: 'Stock Adjustment',
    arabicName: 'تسوية مخزون',
    existingIdentifier: 'movement adjustment / stockAdjustment',
    prefix: 'SA',
    description: 'Corrects a stock discrepancy through a traceable ledger movement.',
    module: 'inventory',
    stockImpact: 'conditional',
    financialImpact: 'valuation',
    requiredPermissions: ['view', 'create', 'post', 'reverse'],
    supportedStatuses: ['posted', 'reversed'],
    numbering: { serverGenerated: true, field: 'reference', notes: 'Adjustment movement IDs are authoritative.' },
  },
  stock_count: {
    id: 'stock_count',
    canonicalName: 'Stock Count',
    arabicName: 'جرد مخزني',
    existingIdentifier: 'InventoryAuditRecord',
    prefix: 'SC',
    description: 'Records physical quantities and posts approved differences as stock adjustments.',
    module: 'inventory',
    stockImpact: 'conditional',
    financialImpact: 'valuation',
    requiredPermissions: ['view', 'create', 'approve', 'post', 'delete_draft', 'export'],
    supportedStatuses: ['draft', 'posted', 'cancelled'],
    numbering: { serverGenerated: true, field: 'auditNumber', notes: 'Current AUD numbers remain valid.' },
  },
  stock_ledger: {
    id: 'stock_ledger',
    canonicalName: 'Stock Ledger',
    arabicName: 'سجل حركة المخزون',
    existingIdentifier: 'movements / StockMovement',
    prefix: 'MOV',
    description: 'Authoritative history of every inventory quantity movement.',
    module: 'inventory',
    stockImpact: 'conditional',
    financialImpact: 'valuation',
    requiredPermissions: ['view', 'export'],
    supportedStatuses: ['posted'],
    numbering: { serverGenerated: true, field: 'id', notes: 'MOV identifiers are authoritative.' },
  },
  opening_stock: {
    id: 'opening_stock',
    canonicalName: 'Opening Stock',
    arabicName: 'رصيد افتتاحي',
    existingIdentifier: 'movement initial',
    prefix: 'OS',
    description: 'Records the initial stock balance for a product.',
    module: 'inventory',
    stockImpact: 'increase',
    financialImpact: 'valuation',
    requiredPermissions: ['view', 'create', 'post'],
    supportedStatuses: ['posted'],
    numbering: { serverGenerated: true, field: 'id', notes: 'Stored as an initial StockMovement.' },
  },
};

export const DOCUMENT_STATUS_LABELS: Record<CanonicalDocumentStatus, { english: string; arabic: string }> = {
  draft: { english: 'Draft', arabic: 'مسودة' },
  pending: { english: 'Pending', arabic: 'قيد المراجعة' },
  approved: { english: 'Approved', arabic: 'معتمد' },
  posted: { english: 'Posted', arabic: 'مرحّل' },
  partially_paid: { english: 'Partially Paid', arabic: 'مسدد جزئياً' },
  paid: { english: 'Paid', arabic: 'مسدد' },
  cancelled: { english: 'Cancelled', arabic: 'ملغي' },
  reversed: { english: 'Reversed', arabic: 'معكوس' },
};

export function getDocumentDefinition(type: CanonicalDocumentType): DocumentTypeDefinition {
  return DOCUMENT_TYPES[type];
}

export function getDocumentLabel(type: CanonicalDocumentType, locale: 'en' | 'ar' = 'ar'): string {
  const definition = getDocumentDefinition(type);
  return locale === 'ar' ? definition.arabicName : definition.canonicalName;
}

export function getPaymentDocumentType(direction: PaymentDirection): CanonicalDocumentType {
  return direction === 'IN' ? 'payment_receipt' : 'payment_voucher';
}

export function getUnifiedInvoiceDocumentType(type: UnifiedInvoiceType, direction?: PaymentDirection): CanonicalDocumentType {
  if (type === 'purchase') return 'purchase_invoice';
  if (type === 'stock_out') return 'sales_invoice';
  return getPaymentDocumentType(direction || 'IN');
}

/** Existing `confirmed` records are the implementation's posted documents. */
export function isPostedDocumentStatus(status: string | undefined): boolean {
  if (status === undefined) return true;
  return status === 'confirmed' || status === 'posted' || status === 'paid' || status === 'partial' || status === 'overpaid';
}
