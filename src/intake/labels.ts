/**
 * src/intake/labels.ts — how an Egyptian invoice labels each concept.
 *
 * Kept as data so it can grow from real documents without touching logic, and so
 * a test can assert the dictionary contains no ambiguous single-letter keys.
 * Matching is done on `normalizeWords`/`nameKey` output, never on raw text, so
 * Arabic spelling variants (أ/ا, ة/ه, tatweel, diacritics) are already handled.
 */

export type LabelField =
  | 'supplier'
  | 'invoiceNumber'
  | 'date'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'netTotal'
  | 'paid'
  | 'remaining'
  | 'phone'
  | 'taxId'
  | 'lineHeader';

/**
 * Each entry: the Arabic/English spellings as they appear, matched after
 * normalization. Ordered longest-first at match time so «الإجمالي قبل الضريبة»
 * cannot be matched as «الإجمالي».
 */
export const FIELD_LABELS: Record<LabelField, string[]> = {
  supplier: ['المورد', 'اسم المورد', 'الشركة', 'اسم الشركة', 'supplier', 'vendor', 'seller'],
  invoiceNumber: [
    'رقم الفاتورة', 'رقم الإيصال', 'رقم الفاتوره', 'فاتورة رقم', 'إيصال رقم', 'رقم المستند',
    'invoice no', 'invoice number', 'invoice #', 'receipt no', 'receipt number', 'bill no', 'no',
  ],
  date: ['التاريخ', 'تاريخ الفاتورة', 'تاريخ الإيصال', 'تاريخ', 'date', 'invoice date', 'issued'],
  subtotal: ['الإجمالي قبل الضريبة', 'الاجمالي قبل الضريبه', 'المجموع', 'الإجمالي الفرعي', 'subtotal', 'sub total', 'net'],
  discount: ['الخصم', 'خصم', 'تخفيض', 'discount', 'disc'],
  tax: ['ضريبة القيمة المضافة', 'الضريبة', 'ضريبة', 'vat', 'tax'],
  netTotal: [
    'الإجمالي المستحق',
    'الاجمالي المستحق',
    'الإجمالي',
    'الاجمالي',
    /**
     * «المجموع الكلى» is what Egyptian receipts actually print — spelled with alef
     * maqsura (ى) rather than the expected يa (ي). Arabic normalisation unifies those,
     * but the label still has to be listed for the substring search to find it, and
     * this receipt labels its net total exactly that way.
     */
    'المجموع الكلى',
    'المجموع الكلي',
    'إجمالي الفاتورة',
    'grand total',
    'total',
    'amount due',
    'total due',
  ],
  paid: ['المدفوع', 'مدفوع', 'الدفعة', 'paid', 'cash', 'amount paid'],
  remaining: ['المتبقي', 'الباقي', 'المتبقى', 'remaining', 'balance', 'balance due', 'change'],
  phone: ['تليفون', 'هاتف', 'موبايل', 'جوال', 'tel', 'telephone', 'phone', 'mobile'],
  taxId: ['الرقم الضريبي', 'رقم التسجيل الضريبي', 'البطاقة الضريبية', 'tax id', 'tax registration', 'trn', 'vat no'],
  lineHeader: ['الصنف', 'البيان', 'الوصف', 'اسم الصنف', 'الأصناف', 'item', 'description', 'product', 'qty', 'quantity', 'سعر', 'الكمية'],
};

/** Concept order used when several labels appear on the same row. */
export const LABEL_PRECEDENCE: LabelField[] = [
  'tax',
  'discount',
  'subtotal',
  'netTotal',
  'paid',
  'remaining',
  'invoiceNumber',
  'date',
  'supplier',
  'taxId',
  'phone',
];

/**
 * Words that are NEVER a product on a receipt: totals block, payment words,
 * thank-you lines, and the column header itself. A line made only of these is
 * skipped instead of becoming a phantom item with a guessed quantity.
 */
export const NON_ITEM_WORDS = [
  'الاجمالي', 'الإجمالي', 'المجموع', 'الخصم', 'الضريبة', 'المدفوع', 'المتبقي', 'الباقي',
  'شكرا', 'شكراً', 'لزيارتكم', 'مرحبا', 'أهلا', 'الكاشير', 'كاشير', 'الفاتورة', 'فاتورة',
  'تاريخ', 'التاريخ', 'الوقت', 'رقم', 'تليفون', 'هاتف', 'ضريبة', 'قيمة مضافة',
  'total', 'subtotal', 'tax', 'vat', 'discount', 'paid', 'change', 'balance', 'cash',
  'thank', 'thanks', 'welcome', 'cashier', 'invoice', 'date', 'time', 'receipt', 'amount',
  'qty', 'quantity', 'price', 'item', 'description',
  /**
   * Payment-block words printed on Egyptian supermarket receipts.
   *
   * «نقدى مدفوع» (cash paid) and «نقدى مستحق» (change due) are not products, and a row
   * with only those words and one number was becoming a line item — «نقدى مستحق 6.80»
   * appeared as an item with a total and no price.
   *
   * Only the WORDS are listed; the row still has to be almost entirely made of them for
   * `readLine` to reject it, so a product that merely mentions cash is unaffected.
   */
  'نقدى', 'نقدي', 'مستحق', 'مدفوع', 'توفير', 'كسر', 'المبلغ', 'كسر المبلغ',
  'الأصناف', 'الاصناف', 'عدد', 'كلى', 'الكلى', 'الكلي',
];
