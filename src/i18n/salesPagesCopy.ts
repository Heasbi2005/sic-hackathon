import type { Locale } from './dictionary';

export function salesCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultCashCustomer: en ? 'Walk-in cash customer' : 'عميل نقدي عام',
    defaultCashCustomerShort: en ? 'Walk-in customer' : 'عميل نقدي',
    defaultSupplier: en ? 'Primary supplier' : 'المورد الرئيسي',

    chooseProductPlaceholder: en ? 'Choose an item…' : 'اختر صنفاً...',
    availableCount: (n: string) => (en ? `Avail. ${n}` : `متاح ${n}`),
    addNewProduct: en ? 'Add new item' : 'إضافة صنف جديد',

    searchFailed: en ? 'Lookup failed' : 'تعذر البحث',
    zeroStock: (name: string) =>
      en ? `«${name}» is out of stock!` : `الصنف «${name}» رصيده صفر!`,
    qtyIncreased: (name: string) =>
      en ? `Increased quantity for «${name}»` : `تمت زيادة كمية «${name}»`,
    enterQtyBeforeSave: (name: string) =>
      en
        ? `Enter a quantity for «${name}» before saving`
        : `أدخل كمية للصنف «${name}» قبل الحفظ`,
    addOneLineMin: en ? 'Add at least one item with a quantity' : 'أضف صنفاً واحداً على الأقل محدد الكمية',
    qtyExceedsStock: (name: string, total: number, avail: number) =>
      en
        ? `Quantity for «${name}» (${total}) exceeds available stock (${avail})`
        : `الكمية المطلوبة لـ «${name}» (${total}) تتجاوز الرصيد المتاح (${avail})`,
    partialPayInvalid:
      en
        ? 'Enter a valid partial payment greater than zero and less than the net total'
        : 'أدخل مبلغ سداد جزئي صحيح أكبر من صفر وأقل من الصافي',
    batchNote: (batch: string) => (en ? `Batch: ${batch}` : `تشغيلة: ${batch}`),
    saleSaved: (num: string) =>
      en ? `Sales invoice «${num}» saved successfully` : `تم حفظ فاتورة البيع «${num}» بنجاح`,
    saveFailed: en ? 'Could not save the invoice' : 'تعذر حفظ الفاتورة',

    pageTitle: en ? 'New sales invoice' : 'فاتورة بيع جديدة',
    draftBadge: en ? 'Draft' : 'مسودة',
    customerNameAria: en ? 'Customer name' : 'اسم العميل',
    customerNamePlaceholder: en
      ? 'Customer name (walk-in cash customer)…'
      : 'اسم العميل (عميل نقدي عام)...',
    invoiceDateAria: en ? 'Invoice date' : 'تاريخ الفاتورة',
    hidePhoneNote: en ? 'Hide phone and note' : 'إخفاء رقم الهاتف والملاحظة',
    addPhoneNote: en ? 'Add phone or note' : 'إضافة رقم هاتف أو ملاحظة',
    phoneAria: en ? 'Phone number' : 'رقم الهاتف',
    phonePlaceholder: en ? 'Phone number' : 'رقم الهاتف',
    invoiceNotesAria: en ? 'Invoice notes' : 'ملاحظات الفاتورة',
    invoiceNotePlaceholder: en ? 'Note on the invoice' : 'ملاحظة على الفاتورة',

    lineItems: en ? 'Line items' : 'الأصناف',
    searchPlaceholder: en ? 'Search by name or scan barcode' : 'ابحث بالاسم أو امسح الباركود',
    scanCameraAria: en ? 'Scan with camera' : 'مسح بالكاميرا',
    availablePieces: (n: string) => (en ? `Available: ${n} pcs` : `المتاح: ${n} قطعة`),
    pasteInserted: (matched: number, unmatchedPart: string) =>
      en
        ? `Inserted ${matched} row${matched === 1 ? '' : 's'}${unmatchedPart}`
        : `تم إدراج ${matched} سطر${unmatchedPart}`,
    pasteUnmatched: (n: number, samples: string) =>
      en ? ` · ${n} not matched: ${samples}` : ` · لم يتم مطابقة ${n}: ${samples}`,

    colItem: en ? 'Item' : 'الصنف',
    colCarton: en ? 'Cartons' : 'كرتونة',
    colPiece: en ? 'Pieces' : 'قطعة',
    colUnitPrice: en ? 'Unit price' : 'سعر القطعة',
    colTotal: en ? 'Total' : 'الإجمالي',
    availableStockLine: (stock: string, totalPart: string) =>
      en ? `Available: ${stock} pcs${totalPart}` : `المتاح: ${stock} قطعة${totalPart}`,
    totalPiecesEq: (n: string) => (en ? ` = ${n} pcs` : ` = ${n} قطعة`),
    expiredDaysAgo: (days: string) =>
      en ? `Expired ${days} day${days === '1' ? '' : 's'} ago` : `منتهية الصلاحية منذ ${days} يوم`,
    expired: en ? 'Expired' : 'منتهية الصلاحية',
    expiresToday: en ? 'Expires today' : 'تنتهي اليوم',
    expiresInDays: (days: string) =>
      en ? `Expires in ${days} day${days === '1' ? '' : 's'}` : `تنتهي خلال ${days} يوم`,
    sellBelowCost: en ? 'Sell price is below cost' : 'سعر البيع أقل من التكلفة',
    cartonAria: en ? 'Cartons' : 'كرتونة',
    pieceAria: en ? 'Pieces' : 'قطعة',
    unitPriceAria: en ? 'Unit price' : 'سعر القطعة',
    lineDiscount: (amt: string) => (en ? `Disc. ${amt}` : `خصم ${amt}`),
    margin: (pct: string) => (en ? `Margin ${pct}%` : `الهامش ${pct}%`),
    rowActionsAria: en ? 'Row actions' : 'إجراءات السطر',
    discountOnLine: en ? 'Discount on line' : 'خصم على السطر',
    deleteRow: en ? 'Delete' : 'حذف',

    paymentMethodAria: en ? 'Payment method' : 'طريقة الدفع',
    payCash: en ? 'Cash' : 'نقدي',
    payCredit: en ? 'Credit' : 'آجل',
    payPartial: en ? 'Partial' : 'جزئي',
    paidLabel: en ? 'Paid' : 'المدفوع',
    remaining: en ? 'Remaining' : 'متبقي',
    discountLabel: en ? 'Discount' : 'خصم',
    currencyShort: en ? 'EGP' : 'ج.م',
    dueLabel: en ? 'Due' : 'المطلوب',
    beforeDiscount: (amt: string) => (en ? `Before discount ${amt}` : `قبل الخصم ${amt}`),
    overallMargin: (pct: string) => (en ? ` · margin ${pct}%` : ` · هامش ${pct}%`),
    saveAndNew: en ? 'Save & new invoice' : 'حفظ وفاتورة جديدة',

    lineDiscountTitle: (product: string) =>
      en ? `Line discount — ${product}` : `خصم على السطر — ${product}`,
    lineDiscountTitleGeneric: en ? 'Line discount' : 'خصم على السطر',
    discountValueLabel: en ? 'Discount amount (EGP)' : 'قيمة الخصم (ج.م)',
    apply: en ? 'Apply' : 'تطبيق',

    lossConfirmTitle: en ? 'Confirm sale below cost' : 'تأكيد البيع بأقل من التكلفة',
    lossConfirmDesc:
      en
        ? 'At least one line sells below actual cost. Do you want to continue?'
        : 'تحتوي الفاتورة على صنف واحد على الأقل بسعر بيع أقل من التكلفة الفعلية. هل تريد الاستمرار؟',
    continueSave: en ? 'Continue saving' : 'متابعة الحفظ',

    // InvoicesPage
    salesInvoicesTitle: en ? 'Sales invoices' : 'فواتير المبيعات',
    purchaseInvoicesTitle: en ? 'Purchase invoices' : 'فواتير المشتريات',
    allInvoicesTitle: en ? 'Invoices' : 'الفواتير',
    receiveGoods: en ? 'Receive goods' : 'استلام بضاعة',
    newSale: en ? 'New sale' : 'بيع جديد',
    returnsNav: en ? 'Returns' : 'المرتجعات',
    refresh: en ? 'Refresh' : 'تحديث',
    noInvoicesExport: en ? 'No matching invoices to export' : 'لا توجد فواتير مطابقة للتصدير',
    ledgerPurchase: en ? 'Purchase invoice ledger' : 'سجل فواتير المشتريات',
    ledgerSales: en ? 'Sales invoice ledger' : 'سجل فواتير المبيعات',
    statCount: en ? 'Invoice count' : 'عدد الفواتير',
    statNet: en ? 'Net total' : 'الصافي',
    colInvoiceNumber: en ? 'Invoice #' : 'رقم الفاتورة',
    colDate: en ? 'Date' : 'التاريخ',
    colSupplier: en ? 'Supplier' : 'المورد',
    colCustomer: en ? 'Customer' : 'العميل',
    colItems: en ? 'Items' : 'الأصناف',
    colPieces: en ? 'Pieces' : 'القطع',
    colBeforeDiscount: en ? 'Before disc. · EGP' : 'قبل الخصم · ج.م',
    colDiscount: en ? 'Discount · EGP' : 'الخصم · ج.م',
    colNet: en ? 'Net · EGP' : 'الصافي · ج.م',
    colPaid: en ? 'Paid · EGP' : 'المدفوع · ج.م',
    colRemaining: en ? 'Remaining · EGP' : 'المتبقي · ج.م',
    colStatus: en ? 'Status' : 'الحالة',
    voided: en ? 'Reversed' : 'معكوس',
    statusPaid: en ? 'Paid' : 'مسدد',
    statusCredit: en ? 'Credit' : 'آجل',
    statusPartial: en ? 'Partial' : 'جزئي',
    statusVoid: en ? 'Voided' : 'ملغي',
    tabAll: en ? 'All' : 'الكل',
    tabOutstanding: en ? 'Outstanding' : 'غير مسدد',
    searchInvoicesPlaceholder:
      en
        ? 'Search by invoice #, customer/supplier, phone…'
        : 'ابحث برقم الفاتورة، العميل/المورد، الهاتف...',
    summaryInvoices: (count: string, net: string) =>
      en ? `${count} invoice${count === '1' ? '' : 's'} · Net ${net} EGP` : `${count} فاتورة · الصافي ${net} ج.م`,
    periodAria: en ? 'Period' : 'الفترة',
    periodAll: en ? 'All periods' : 'كل الفترات',
    periodToday: en ? 'Today' : 'اليوم',
    periodWeek: en ? 'Last 7 days' : 'آخر 7 أيام',
    periodMonth: en ? 'Last 30 days' : 'آخر 30 يوم',
    viewDetails: en ? 'View details' : 'عرض التفاصيل',
    printPreview: en ? 'Print / preview' : 'طباعة / معاينة',
    exportPdf: en ? 'Export PDF' : 'تصدير PDF',
    reverseInvoice: en ? 'Reverse invoice' : 'عكس الفاتورة',
    pdfExportSuccess: en ? 'PDF exported successfully' : 'تم تصدير PDF بنجاح',
    pdfFilePrefix: en ? 'invoices' : 'فواتير',
    invoicePdfPrefix: en ? 'invoice' : 'فاتورة',
    drawerSubtitle: (date: string, items: number, pieces: number) =>
      en
        ? `${date} · ${items} item${items === 1 ? '' : 's'} · ${pieces} pcs`
        : `${date} · ${items} أصناف · ${pieces} قطعة`,
    recordPayment: en ? 'Record payment' : 'تسجيل سداد',
    recordReturn: en ? 'Record return' : 'تسجيل مرتجع',
    print: en ? 'Print' : 'طباعة',
    viewDocument: en ? 'View document' : 'عرض المستند',
    colQty: en ? 'Qty' : 'الكمية',
    drawerBeforeDiscount: en ? 'Before discount' : 'قبل الخصم',
    drawerNet: en ? 'Net' : 'الصافي',
    drawerPaid: en ? 'Paid' : 'المدفوع',
    drawerRemaining: en ? 'Remaining' : 'المتبقي',
    colUnitPriceEgp: en ? 'Unit price · EGP' : 'سعر الوحدة · ج.م',
    confirmReverse: en ? 'Confirm reversal' : 'تأكيد العكس',
    reversing: en ? 'Recording reversal…' : 'جارٍ تسجيل العكس...',
    reverseDescription:
      en
        ? 'This does not erase history; it creates an auditable reversing entry and marks the document as reversed.'
        : 'هذا الإجراء لا يحذف التاريخ؛ ينشئ أثراً عكسياً قابلاً للتدقيق ويغيّر حالة المستند إلى معكوس.',
    confirmReverseTitle: (label: string) => (en ? `Confirm reversal — ${label}` : `تأكيد عكس ${label}`),
    entityInvoice: (num: string, party: string) =>
      en ? `Invoice ${num} (${party})` : `الفاتورة رقم ${num} (${party})`,

    // SmartReturnsPage
    returnsTitle: en ? 'Returns' : 'المرتجعات',
    returnTypeAria: en ? 'Return type' : 'نوع المرتجع',
    modeSales: en ? 'Sales' : 'مبيعات',
    modePurchases: en ? 'Purchases' : 'مشتريات',
    originalInvoice: en ? 'Original invoice' : 'الفاتورة الأصلية',
    optional: en ? 'optional' : 'اختياري',
    searchCustomerInvoice: en ? 'Search by invoice # or customer…' : 'ابحث برقم الفاتورة أو اسم العميل...',
    returnWithoutInvoice: en ? '— Return without invoice —' : '— إرجاع بدون تحديد فاتورة —',
    searchSupplierInvoice: en ? 'Search by invoice # or supplier…' : 'ابحث برقم الفاتورة أو اسم المورد...',
    freeItemPick: en ? '— Pick item freely —' : '— اختيار حر للصنف —',
    itemRequired: en ? 'Item *' : 'الصنف *',
    searchProduct: en ? 'Search by name or barcode…' : 'ابحث بالاسم أو الباركود...',
    quantity: en ? 'Quantity' : 'الكمية',
    cartons: en ? 'Cartons' : 'كراتين',
    pieces: en ? 'Pieces' : 'قطع',
    totalPieces: (n: number) => (en ? `Total: ${n} pcs` : `الإجمالي: ${n} قطعة`),
    cartonEquals: (n: number) => (en ? `Carton = ${n} pcs` : `الكرتونة = ${n} قطعة`),
    customerLabel: en ? 'Customer:' : 'العميل:',
    supplierLabel: en ? 'Supplier:' : 'المورد:',
    done: en ? 'Done' : 'تم',
    change: en ? 'Change' : 'تغيير',
    customerNameLabel: en ? 'Customer name' : 'اسم العميل',
    supplierNameLabel: en ? 'Supplier name' : 'اسم المورد',
    goodsCondition: en ? 'Goods condition' : 'حالة البضاعة',
    goodsConditionAria: en ? 'Goods condition' : 'حالة البضاعة',
    good: en ? 'Good' : 'سليمة',
    damaged: en ? 'Damaged' : 'تالفة',
    customerGoodHint: en ? 'Returns to stock' : 'ترجع للمخزون',
    customerDamagedHint: en ? 'Moved to spoilage' : 'تتحول لتوالف',
    supplierDamagedHint: en ? 'Drawn from spoilage balance' : 'تُسحب من رصيد التوالف',
    supplierGoodHint: en ? 'Drawn from good stock' : 'تُسحب من المخزون السليم',
    settlement: en ? 'Settlement' : 'تسوية الرصيد',
    settlementAria: en ? 'Balance settlement' : 'تسوية الرصيد',
    customerCredit: en ? 'Customer credit' : 'رصيد للعميل',
    customerCash: en ? 'Pay excess cash' : 'صرف الفائض نقداً',
    supplierCredit: en ? 'Deduct supplier balance' : 'خصم من رصيد المورد',
    supplierCash: en ? 'Cash refund' : 'استرداد نقدي',
    customerCreditHint:
      en
        ? 'Reduces what the customer owes or adds store credit'
        : 'يُخصم من مديونية العميل أو يُضاف كرصيد له',
    customerCashHint: en ? 'Pay the customer excess cash from treasury' : 'يُصرف الفائض للعميل نقداً من الخزينة',
    supplierCreditHint: en ? 'Deduct value from supplier payables' : 'تُخصم القيمة من مستحقات المورد',
    supplierCashHint: en ? 'Cash refunded from supplier into treasury' : 'يُسترد المبلغ نقداً من المورد إلى الخزينة',
    hideReasonNotes: en ? 'Hide reason and notes' : 'إخفاء السبب والملاحظات',
    addReasonNote: en ? 'Add reason or note' : 'إضافة سبب أو ملاحظة',
    returnReason: en ? 'Return reason' : 'سبب الإرجاع',
    returnReasonPlaceholder: en ? 'Return reason…' : 'سبب الإرجاع...',
    defaultCustomerReason: en ? 'Customer-initiated return' : 'إرجاع بمعرفة العميل',
    defaultSupplierReason: en ? 'Return to supplier' : 'إرجاع للشركة الموردة',
    fullyReturnedWarning:
      en
        ? 'This item was already fully returned on this invoice'
        : 'تم إرجاع كامل كمية هذا الصنف من هذه الفاتورة مسبقاً',
    priceSummary: en ? 'Locked price summary' : 'ملخص السعر المعتمد',
    costSummary: en ? 'Locked cost summary' : 'ملخص التكلفة المعتمدة',
    baseSellPrice: en ? 'Base price' : 'السعر الأساسي',
    baseBuyPrice: en ? 'Base purchase price' : 'سعر الشراء الأساسي',
    historicalDiscount: en ? 'Historical discount' : 'الخصم التاريخي',
    supplierDiscountExcluded: en ? 'Excluded supplier discount' : 'خصم المورد المستبعد',
    netSellUnit: en ? 'Net unit price' : 'صافي سعر القطعة',
    netCostUnit: en ? 'Net unit cost' : 'صافي تكلفة القطعة',
    maxReturn: en ? 'Max returnable' : 'الحد الأقصى للإرجاع',
    pieceUnit: en ? 'pcs' : 'قطعة',
    customerRefund: en ? 'Refund to customer' : 'المبلغ المسترد للعميل',
    supplierCreditAmount: en ? 'Deducted from supplier' : 'المبلغ المخصوم من حساب المورد',
    returnsHistory: en ? 'Returns history' : 'سجل المرتجعات',
    returnId: en ? 'Return #' : 'رقم المرتجع',
    returnType: en ? 'Type' : 'النوع',
    party: en ? 'Party' : 'الجهة',
    unitPriceCol: en ? 'Unit price · EGP' : 'سعر الوحدة · ج.م',
    totalCol: en ? 'Total · EGP' : 'الإجمالي · ج.م',
    customerReturn: en ? 'Customer return' : 'مرتجع عميل',
    supplierReturn: en ? 'Supplier return' : 'مرتجع لمورد',
    conditionOk: en ? 'Good' : 'سليم',
    conditionBad: en ? 'Damaged' : 'تالف',
    returnsSummary: (n: string) => (en ? `${n} return${n === '1' ? '' : 's'}` : `${n} مرتجع`),
    confirmCustomerReturn: en ? 'Confirm & save return' : 'تأكيد وحفظ المرتجع',
    confirmSupplierReturn: en ? 'Confirm & save supplier return' : 'تأكيد وحفظ مرتجع المورد',

    pickProductError: en ? 'Choose an item and quantity greater than zero' : 'يرجى اختيار الصنف وتحديد كمية أكبر من الصفر',
    returnQtyExceeds: (qty: number, max: number) =>
      en
        ? `Return qty (${qty}) exceeds remaining on invoice (${max})`
        : `الكمية المرتجعة (${qty}) تتجاوز المتبقي في الفاتورة (${max})`,
    customerReturnSuccess:
      en
        ? 'Customer return recorded with historical discount locked'
        : 'تم تسجيل مرتجع العميل وتثبيت الخصم التاريخي بنجاح لمنع أي خسارة!',
    returnFailed: en ? 'Could not record return' : 'فشل تسجيل المرتجع',
    supplierQtyError: en ? 'Choose an item and quantity' : 'يرجى اختيار الصنف وتحديد الكمية',
    supplierReturnQtyExceeds: (qty: number, max: number) =>
      en
        ? `Return qty (${qty}) exceeds returnable (${max})`
        : `الكمية المرتجعة (${qty}) تتجاوز المتاح للإرجاع (${max})`,
    supplierReturnSuccess:
      en ? 'Supplier return recorded with discount applied correctly' : 'تم تسجيل مرتجع الشركة وإعادة خصم المورد بدقة تامة!',
    supplierReturnFailed: en ? 'Could not record supplier return' : 'فشل تسجيل المرتجع للشركة',
    genericError: en ? 'Something went wrong' : 'حدث خطأ',

    // InvoiceNotes + DiscountInput
    notesLabel: en ? 'Notes' : 'ملاحظات',
    notesOptional: en ? '(optional)' : '(اختياري)',
    notesAria: en ? 'Notes' : 'ملاحظات',
    discountValueAria: en ? 'Discount value' : 'قيمة الخصم',
    discountToggleTitle:
      en
        ? 'Toggle discount between percentage and fixed amount'
        : 'تبديل نوع الخصم بين نسبة مئوية ومبلغ ثابت',
  };
}