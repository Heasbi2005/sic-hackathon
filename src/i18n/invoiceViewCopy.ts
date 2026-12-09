import type { Locale } from './dictionary';
import type { PrintableInvoice } from '../utils/pdfExport';

export function invoiceViewCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultStoreName: en ? 'Hesabi warehouses' : 'مخازن Hesabi',
    printExportTitle: en ? 'Invoice print & PDF export' : 'منظومة طباعة وتصدير الفواتير PDF',
    profileWide: en ? 'Wide official layout' : 'مستند عريض رسمي',
    profileThermal: en ? 'Thermal (80mm)' : 'حراري (80mm)',
    exportPdfTitle: en ? 'Export invoice as PDF' : 'تصدير وحفظ الفاتورة كملف PDF',
    exporting: en ? 'Exporting…' : 'جاري التصدير...',
    exportPdf: en ? 'Export PDF' : 'تصدير PDF',
    printTitle: en ? 'Print to printer' : 'طباعة فورية على الطابعة',
    print: en ? 'Print' : 'طباعة',
    deleteTitle: en ? 'Cancel and delete this document permanently' : 'إلغاء وحذف هذا المستند نهائياً',
    deleteCancel: en ? 'Delete & void' : 'حذف وإلغاء',
    closeTitle: en ? 'Close' : 'إغلاق',
    exportSuccess: en ? 'Invoice exported as PDF successfully' : 'تم تصدير الفاتورة كملف PDF بنجاح',
    exportFailed:
      en
        ? 'Could not create PDF. Try again or use Print.'
        : 'تعذر إنشاء ملف PDF. أعد المحاولة أو استخدم زر الطباعة.',
    docFilePrefix: en ? 'invoice' : 'فاتورة',
    docFallback: en ? 'document' : 'مستند',

    returnedQty: en ? 'Returned qty' : 'الكمية المسترجعة',
    pieceShort: en ? 'pc' : 'ق',
    piece: en ? 'pcs' : 'قطعة',
    carton: en ? 'carton' : 'كرتونة',
    currencyShort: en ? 'EGP' : 'ج',
    currencyFull: en ? 'EGP' : 'ج.م',

    thermalThanks:
      en
        ? 'Thank you for your business · Returns per store policy'
        : 'شكراً لتعاملكم معنا · البضاعة المباعة ترد وتستبدل طبقاً للشروط',

    orgSubtitle: en ? 'Goods receipt & supply invoice' : 'فاتورة استلام وتوريد',
    paymentStatusLabel: en ? 'Payment & approval status' : 'حالة السداد والاعتماد',

    colSeq: en ? '#' : 'م',
    colItem: en ? 'Item' : 'الصنف',
    colQty: en ? 'Quantity' : 'الكمية',
    colUnitPrice: en ? 'Unit price' : 'سعر الوحدة',
    colDiscount: en ? 'Discount' : 'الخصم',
    colLineTotal: en ? 'Total' : 'الإجمالي',
    codeLabel: en ? 'Code' : 'كود',
    batchLabel: en ? 'Batch' : 'تشغيلة',
    cartonPrice: en ? 'Carton' : 'الكرتونة',

    stockOutColItem: en ? 'Item & code' : 'الصنف والكود',
    stockOutColBatch: en ? 'Batch' : 'التشغيلة',
    stockOutColQty: en ? 'Qty issued' : 'الكمية المصروفة',
    stockOutColSellPrice: en ? 'Unit sell price' : 'سعر البيع للوحدة',
    stockOutColDiscount: en ? 'Discount given' : 'الخصم الممنوح',
    stockOutColNetSell: en ? 'Net sell' : 'صافي البيع',
    stockOutColNetTotal: en ? 'Net total' : 'إجمالي الصافي',
    barcodeLabel: en ? 'Barcode' : 'باركود',

    financialSection: en ? 'Payment position & linked vouchers' : 'الموقف المالي وسجل فواتير السداد المرتبطة',
    originalNet: en ? 'Original net' : 'الصافي الأصلي',
    returns: en ? 'Returns' : 'المرتجعات',
    netAfterReturn: en ? 'Net after returns' : 'الصافي بعد المرتجع',
    paidUpdated: en ? 'Paid (updated)' : 'المدفوع المحدث',
    remaining: en ? 'Remaining' : 'المتبقي',
    unavailable: en ? 'Unavailable' : 'غير متاح',
    voucherColNumber: en ? 'Payment voucher' : 'فاتورة السداد',
    voucherColDate: en ? 'Date & time' : 'التاريخ والوقت',
    voucherColDirection: en ? 'Direction' : 'الاتجاه',
    voucherColAllocated: en ? 'Allocated' : 'المبلغ المخصص',
    voucherColBalance: en ? 'Balance after' : 'الرصيد بعد الدفعة',
    voucherVoided: en ? ' — voided' : ' — ملغي',
    noLinkedVouchers:
      en
        ? 'No linked payment vouchers for this invoice.'
        : 'لا توجد فواتير سداد لاحقة مرتبطة بهذه الفاتورة.',

    returnedItem: en ? 'Returned item:' : 'الصنف المسترجع:',
    returnReason: en ? 'Return reason:' : 'سبب الإرجاع:',

    legacyPayNotice:
      en
        ? 'Historical payment amount is not recorded. Enter the actual amount from the original document.'
        : 'مبلغ الدفعة التاريخية غير مسجل. أدخل المبلغ الفعلي من المستند الأصلي.',
    legacyPaidLabel: en ? 'Confirmed historical paid' : 'المدفوع التاريخي المؤكد',
    legacyPaidAria: en ? 'Confirmed historical paid' : 'المدفوع التاريخي المؤكد',
    saveLegacyPaid: en ? 'Save actual amount' : 'حفظ المبلغ الفعلي',
    legacySavedToast:
      en
        ? 'Historical amount saved; reopen the invoice to see the balance'
        : 'تم تسجيل المبلغ التاريخي؛ أعد فتح الفاتورة لعرض الرصيد',
    notesSaved: en ? 'Notes saved' : 'تم حفظ الملاحظات',
    notesSaveFailed: en ? 'Could not save notes' : 'تعذر حفظ الملاحظات',
    savingNotes: en ? 'Saving…' : 'جارٍ الحفظ…',
    saveNotes: en ? 'Save notes' : 'حفظ الملاحظات',

    sigWarehouse: en ? 'Warehouse keeper' : 'أمين المستودع',
    sigReceiver: en ? 'Authorized receiver' : 'المستلم المعتمد',

    purchaseGross: en ? 'Total before discounts:' : 'الإجمالي قبل الخصومات:',
    purchaseDiscounts: en ? 'Total discounts:' : 'إجمالي الخصومات المحفوظة:',
    purchaseNet: en ? 'Final net to supplier:' : 'الصافي النهائي للمورد:',
    thermalGrossBefore: en ? 'Total before discount:' : 'الإجمالي قبل الخصم:',
    thermalTotalDiscount: en ? 'Total discount:' : 'إجمالي الخصم:',
    thermalFinalNet: en ? 'Final net:' : 'الصافي النهائي:',
    stockSubtotal: en ? 'Subtotal:' : 'الإجمالي:',
    stockDiscounts: en ? 'Total discounts:' : 'إجمالي الخصومات:',
    stockDue: en ? 'Net due:' : 'الصافي المطلوب:',
    thermalStockTotal: en ? 'Total:' : 'الإجمالي:',
    returnValue: en ? 'Return value:' : 'قيمة المرتجع:',
    additionalCharges: en ? 'Extra charges (freight/etc.):' : 'مصاريف إضافية (نقل/تعتيق):',
    invoiceTotalDue: en ? 'Invoice total due:' : 'إجمالي الفاتورة المطلوب:',
    voucherTotal: en ? 'Approved voucher total:' : 'إجمالي قيمة السند المعتمد:',
    footerGenerated:
      en
        ? 'This document was generated automatically by Hesabi warehouse & distribution • © 2026'
        : 'تم استخراج هذا المستند آلياً عبر نظام Hesabi لإدارة المخازن والتوزيع • جميع الحقوق محفوظة 2026',
  };
}

export function invoiceHeaderCopy(
  locale: Locale,
  type: PrintableInvoice['type'],
  data: PrintableInvoice['data']
): {
  badge: string;
  partyLabel: string;
  partyName: string;
  number: string;
  date: string;
  secondaryLabel?: string;
  secondaryValue?: string;
  status: string;
} {
  const en = locale === 'en';
  if (type === 'purchase') {
    const d = data as import('../types/inventory').PurchaseInvoice;
    return {
      badge: en ? 'Goods receipt invoice' : 'فاتورة استلام بضاعة',
      partyLabel: en ? 'Supplier' : 'شركة التوريد / المورد',
      partyName: d.supplierName,
      number: d.invoiceNumber,
      date: d.date,
      secondaryLabel: d.delegateName ? (en ? 'Delivering delegate' : 'المندوب المسلّم') : undefined,
      secondaryValue: d.delegateName
        ? `${d.delegateName}${d.delegatePhone ? ` (${d.delegatePhone})` : ''}`
        : undefined,
      status:
        d.paymentStatus === 'paid'
          ? en
            ? 'Fully paid'
            : 'مدفوعة بالكامل'
          : d.paymentStatus === 'credit'
            ? en
              ? 'Credit — payable to supplier'
              : 'آجل - فلوس علينا للمورد'
            : d.paymentStatus === 'overpaid'
              ? en
                ? 'Overpaid — in our favor'
                : 'دفعة زيادة - فلوس لينا'
              : en
                ? 'Partial payment'
                : 'سداد جزئي',
    };
  }
  if (type === 'stock_out') {
    const d = data as import('../types/inventory').StockOutInvoice;
    return {
      badge: en ? 'Stock issue & sales invoice' : 'إذن صرف وفاتورة توزيع',
      partyLabel: en ? 'Customer / receiver' : 'العميل / السوبرماركت المستلم',
      partyName: d.customerName,
      number: d.invoiceNumber,
      date: d.date,
      secondaryLabel: d.customerPhone ? (en ? 'Phone' : 'رقم الهاتف') : undefined,
      secondaryValue: d.customerPhone,
      status:
        d.paymentStatus === 'paid'
          ? en
            ? 'Fully paid'
            : 'مسددة بالكامل'
          : d.paymentStatus === 'credit'
            ? en
              ? 'Credit — receivable from customer'
              : 'آجل - فلوس لينا عند العميل'
            : d.paymentStatus === 'overpaid'
              ? en
                ? 'Overpaid — payable to customer'
                : 'دفعة زيادة - فلوس علينا للعميل'
              : en
                ? 'Partial payment'
                : 'سداد جزئي',
    };
  }
  if (type === 'supplier_return') {
    const d = data as import('../types/inventory').InventoryReturn;
    return {
      badge: en ? 'Supplier return credit note' : 'سند إشعار خصم مرتجع لمورد',
      partyLabel: en ? 'Supplier returned to' : 'المورد المسترجع إليه',
      partyName: d.party,
      number: d.id,
      date: d.timestamp,
      secondaryLabel: d.originalReference
        ? en
          ? 'Purchase invoice reference'
          : 'مرجع فاتورة التوريد'
        : undefined,
      secondaryValue: d.originalReference,
      status: en ? 'Approved & deducted from stock' : 'معتمد ومخصوم من المخزون',
    };
  }
  const d = data as import('../types/inventory').InventoryReturn;
  return {
    badge: en ? 'Customer return receipt' : 'سند استلام مرتجع عميل',
    partyLabel: en ? 'Customer returning goods' : 'العميل المرتجع منه',
    partyName: d.party,
    number: d.id,
    date: d.timestamp,
    secondaryLabel: d.originalReference
      ? en
        ? 'Original sales/issue reference'
        : 'مرجع فاتورة الصرف/البيع'
      : undefined,
    secondaryValue: d.originalReference,
    status:
      d.disposition === 'resaleable'
        ? en
          ? 'Good — restocked for resale'
          : 'صالح - أُعيد للبيع'
        : d.disposition === 'damaged'
          ? en
            ? 'Damaged — quarantined'
            : 'تالف - حُجز في مخزن التوالف'
          : en
            ? 'Under inspection'
            : 'تحت الفحص',
  };
}