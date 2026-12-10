/**
 * src/components/agent/approvalLabels.ts — how an approval request is described
 * to a human.
 *
 * Why this is its own module: every label here is a promise about what a real
 * person will read before they approve money or stock. It used to live inline in
 * `ApprovalCard.tsx` and was incomplete in two ways that mattered:
 *
 *  1. 13 of the 16 tools that actually need an approval had no label at all, so
 *     the inbox showed raw ids like `purchase_invoices.create`;
 *  2. the parameter table greeted an approver with `invoice_record_id`,
 *     `unit_cost`, `linked_invoice_id`… — the database's vocabulary, not theirs.
 *
 * Keeping the tables (and `hasToolLabel`) here means a test can assert that
 * every tier ≥ 2 tool in the registry is human-readable, which is what stops
 * this regressing the next time a tool is added.
 */

import { TOOL_REGISTRY } from '../../agent/tools/registry';
import { recordRouteForTool } from '../../config/routes';

type Labels = Record<string, Record<string, string>>;

/**
 * Tool names → what the action IS.
 *
 * `ar` is the source of truth for wording; `en` mirrors it. Tests require an
 * entry in **both** for every write/tier≥2 tool.
 */
export const TOOL_LABELS: Labels = {
  ar: {
    'inventory.stock_adjustment': 'تسوية مخزون',
    'inventory.stock_write_off': 'إعدام مخزون (هالك)',
    'inventory.bulk_price_change': 'تغيير أسعار جماعي',
    'sales.record_payment': 'تسجيل سداد',
    'companies.create': 'إنشاء شركة',
    'companies.update': 'تعديل شركة',
    'companies.archive': 'أرشفة شركة',
    'customers.create': 'إضافة عميل',
    'customers.update': 'تعديل عميل',
    'customers.archive': 'أرشفة عميل',
    'suppliers.create': 'إضافة مورد',
    'suppliers.update': 'تعديل مورد',
    'suppliers.archive': 'أرشفة مورد',
    'products.create': 'إضافة صنف',
    'inventory.create_product': 'إضافة صنف جديد',
    'inventory.update_product': 'تعديل بيانات صنف',
    'inventory.delete_product': 'حذف صنف من المخزن',
    'expenses.create_category': 'إضافة تصنيف مصروفات',
    'expenses.create': 'تسجيل مصروف',
    'expenses.delete': 'حذف مصروف',
    'settings.update': 'تعديل إعدادات المتجر',
    'purchase_invoices.create': 'فاتورة مشتريات جديدة (استلام بضاعة)',
    'sales_invoices.create': 'فاتورة بيع جديدة (صرف بضاعة)',
    'payment_vouchers.create': 'سند دفع / قبض',
    'payment_vouchers.void': 'إلغاء سند دفع',
    'customer_returns.create': 'مرتجع عميل',
    'supplier_returns.create': 'مرتجع لمورد',
    'inventory_audits.create': 'جرد جديد',
    'inventory_audits.confirm': 'اعتماد جرد وتسوية الفروق',
    'stock_in.create': 'استلام بضاعة',
    'stock_out.create': 'صرف بضاعة',
    'intake.prepare_draft': 'تجهيز مسودة فاتورة مورد',
  },
  en: {
    'inventory.stock_adjustment': 'Stock adjustment',
    'inventory.stock_write_off': 'Stock write-off',
    'inventory.bulk_price_change': 'Bulk price change',
    'sales.record_payment': 'Record payment',
    'companies.create': 'Create company',
    'companies.update': 'Update company',
    'companies.archive': 'Archive company',
    'customers.create': 'Add customer',
    'customers.update': 'Update customer',
    'customers.archive': 'Archive customer',
    'suppliers.create': 'Add supplier',
    'suppliers.update': 'Update supplier',
    'suppliers.archive': 'Archive supplier',
    'products.create': 'Add product',
    'inventory.create_product': 'Add new product',
    'inventory.update_product': 'Update product details',
    'inventory.delete_product': 'Delete product',
    'expenses.create_category': 'Add expense category',
    'expenses.create': 'Record expense',
    'expenses.delete': 'Delete expense',
    'settings.update': 'Update store settings',
    'purchase_invoices.create': 'New purchase invoice (goods receipt)',
    'sales_invoices.create': 'New sales invoice (goods issue)',
    'payment_vouchers.create': 'Payment / receipt voucher',
    'payment_vouchers.void': 'Void payment voucher',
    'customer_returns.create': 'Customer return',
    'supplier_returns.create': 'Supplier return',
    'inventory_audits.create': 'New stock count',
    'inventory_audits.confirm': 'Confirm stock count and post differences',
    'stock_in.create': 'Receive goods',
    'stock_out.create': 'Issue goods',
    'intake.prepare_draft': 'Prepare supplier invoice draft',
  },
};

/** Requested parameters → the words on the paper the user holds. */
export const PARAM_LABELS: Labels = {
  ar: {
    item_record_id: 'الصنف',
    item_record_ids: 'الأصناف',
    record_id: 'الصنف',
    product_id: 'الصنف',
    product_record_id: 'الصنف',
    product_name: 'اسم الصنف',
    product_code: 'كود الصنف',
    items: 'الأصناف',
    quantity: 'الكمية',
    unit: 'الوحدة',
    unit_cost: 'سعر التكلفة',
    unit_price: 'سعر الوحدة',
    delta: 'الكمية المعدَّلة',
    reason: 'السبب',
    notes: 'ملاحظات',
    amount: 'المبلغ',
    paid_amount: 'المبلغ المدفوع',
    method: 'طريقة الدفع',
    payment_method: 'طريقة الدفع',
    direction: 'الاتجاه',
    party_record_id: 'كود الطرف',
    party_id: 'الطرف',
    party_name: 'اسم الطرف',
    party_type: 'نوع الطرف',
    customer_id: 'العميل',
    customer_name: 'اسم العميل',
    customer_phone: 'هاتف العميل',
    supplier_id: 'المورد',
    supplier_name: 'اسم المورد',
    invoice_record_id: 'الفاتورة',
    invoice_number: 'رقم الفاتورة',
    linked_invoice_id: 'الفاتورة المرتبطة',
    linked_invoice_type: 'نوع الفاتورة المرتبطة',
    original_invoice_id: 'الفاتورة الأصلية',
    document_id: 'المستند',
    updates: 'عدد التعديلات',
    warehouse_id: 'المستودع',
    period_key: 'الفترة المحاسبية',
    batch_number: 'رقم التشغيلة',
    expiry_date: 'تاريخ الانتهاء',
    date: 'التاريخ',
    price_change_pct: 'نسبة تغيير السعر',
    invoice_discount_type: 'نوع خصم الفاتورة',
    invoice_discount_value: 'قيمة خصم الفاتورة',
    additional_charges: 'مصاريف إضافية',
    name: 'الاسم',
    phone: 'الهاتف',
    city: 'المدينة',
    country: 'الدولة',
    type: 'النوع',
    title: 'العنوان',
    reference: 'المرجع',
    original_reference: 'المرجع الأصلي',
    start_date: 'من تاريخ',
    end_date: 'إلى تاريخ',
    category: 'التصنيف',
    categories: 'التصنيفات',
    contactPerson: 'مسؤول التواصل',
    disposition: 'التصرف',
    party: 'الطرف',
    payment_status: 'حالة السداد',
    overpayment_handling: 'معالجة الزيادة',
    period_type: 'نوع الفترة',
    line_product: 'صنف البند',
    code: 'كود الصنف (SKU)',
    barcode: 'الباركود',
    sale_price: 'سعر البيع',
    cost_price: 'سعر التكلفة',
    wholesale_price: 'سعر الجملة',
    pieces_per_carton: 'عدد القطع بالكرتونة',
    min_stock_limit: 'حد إعادة الطلب',
    location: 'الموقع / الرف',
    category_name: 'تصنيف المصروف',
    category_id: 'كود التصنيف',
    note: 'ملاحظة',
    store_name: 'اسم المتجر',
    currency: 'العملة',
    expiry_alert_days: 'أيام تنبيه الصلاحية',
    product_categories: 'تصنيفات الأصناف',
    product_units: 'وحدات القياس',
  },
  en: {
    item_record_id: 'Item',
    item_record_ids: 'Items',
    record_id: 'Item',
    product_id: 'Item',
    product_record_id: 'Item',
    product_name: 'Item name',
    product_code: 'Item code',
    items: 'Items',
    quantity: 'Quantity',
    unit: 'Unit',
    unit_cost: 'Cost price',
    unit_price: 'Unit price',
    delta: 'Adjusted quantity',
    reason: 'Reason',
    notes: 'Notes',
    amount: 'Amount',
    paid_amount: 'Amount paid',
    method: 'Payment method',
    payment_method: 'Payment method',
    direction: 'Direction',
    party_record_id: 'Party code',
    party_id: 'Party',
    party_name: 'Party name',
    party_type: 'Party type',
    customer_id: 'Customer',
    customer_name: 'Customer name',
    customer_phone: 'Customer phone',
    supplier_id: 'Supplier',
    supplier_name: 'Supplier name',
    invoice_record_id: 'Invoice',
    invoice_number: 'Invoice number',
    linked_invoice_id: 'Linked invoice',
    linked_invoice_type: 'Linked invoice type',
    original_invoice_id: 'Original invoice',
    document_id: 'Document',
    updates: 'Number of changes',
    warehouse_id: 'Warehouse',
    period_key: 'Accounting period',
    batch_number: 'Batch number',
    expiry_date: 'Expiry date',
    date: 'Date',
    price_change_pct: 'Price change %',
    invoice_discount_type: 'Invoice discount type',
    invoice_discount_value: 'Invoice discount value',
    additional_charges: 'Additional charges',
    name: 'Name',
    phone: 'Phone',
    city: 'City',
    country: 'Country',
    type: 'Type',
    title: 'Title',
    reference: 'Reference',
    original_reference: 'Original reference',
    start_date: 'From date',
    end_date: 'To date',
    category: 'Category',
    categories: 'Categories',
    contactPerson: 'Contact person',
    disposition: 'Disposition',
    party: 'Party',
    payment_status: 'Payment status',
    overpayment_handling: 'Overpayment handling',
    period_type: 'Period type',
    line_product: 'Line item',
    code: 'Product code (SKU)',
    barcode: 'Barcode',
    sale_price: 'Sale price',
    cost_price: 'Cost price',
    wholesale_price: 'Wholesale price',
    pieces_per_carton: 'Pieces per carton',
    min_stock_limit: 'Min stock limit',
    location: 'Location / shelf',
    category_name: 'Expense category',
    category_id: 'Category ID',
    note: 'Note',
    store_name: 'Store name',
    currency: 'Currency',
    expiry_alert_days: 'Expiry alert days',
    product_categories: 'Product categories',
    product_units: 'Product units',
  },
};

export const METHOD_LABELS: Labels = {
  ar: {
    cash: 'نقدي',
    wallet: 'محفظة إلكترونية',
    bank_transfer: 'تحويل بنكي',
    cheque: 'شيك',
    credit: 'آجل',
  },
  en: {
    cash: 'Cash',
    wallet: 'E-wallet',
    bank_transfer: 'Bank transfer',
    cheque: 'Cheque',
    credit: 'Credit',
  },
};

/** Tools that can ever need a human decision. */
export function approvalTools(): string[] {
  return TOOL_REGISTRY.filter(tool => tool.mode === 'write' || tool.baseTier >= 2).map(tool => tool.name);
}

/** Whether a tool has a human-readable name in both locales. */
export function hasToolLabel(tool: string): boolean {
  return Boolean(TOOL_LABELS.ar[tool] && TOOL_LABELS.en[tool]);
}

/** Display name for a tool, falling back to the raw id only if it is unknown. */
export function toolLabel(tool: string, locale: 'ar' | 'en'): string {
  return (TOOL_LABELS[locale] ?? TOOL_LABELS.ar)[tool] ?? tool;
}

/** Label for a requested parameter, falling back to the raw key. */
export function paramLabel(key: string, locale: 'ar' | 'en'): string {
  return (PARAM_LABELS[locale] ?? PARAM_LABELS.ar)[key] ?? key;
}

/**
 * The id of the record an executed proposal created, if the server returned one.
 *
 * The write tools answer with their own envelope (`invoice_id`, `voucher_id`,
 * `product_id`, …), so this looks for the first identifier the result carries —
 * display only, never a recomputation.
 */
export function executedRecordId(proposal: { result?: Record<string, unknown> | null }): string | null {
  const result = proposal.result;
  if (!result || typeof result !== 'object') return null;
  for (const key of [
    'invoice_id',
    'record_id',
    'voucher_id',
    'product_id',
    'customer_id',
    'supplier_id',
    'company_id',
    'id',
    'audit_id',
  ]) {
    const value = result[key];
    if (typeof value === 'string' && value) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

/** Where to open the record an executed proposal created (null when unknown). */
export function executedPath(proposal: {
  tool: string;
  result?: Record<string, unknown> | null;
}): string | null {
  return recordRouteForTool(proposal.tool, executedRecordId(proposal), 'admin');
}
