import type { Locale } from './dictionary';

export function stockInCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    title: en ? 'Receive stock' : 'استلام بضاعة',
    purchaseInvoices: en ? 'Purchase invoices' : 'فواتير المشتريات',
    supplierPlaceholder: en ? 'Supplier company...' : 'الشركة الموردة...',
    invoiceNumberAria: en ? 'Invoice number' : 'رقم الفاتورة',
    invoiceNumberPlaceholder: en ? 'Invoice number...' : 'رقم الفاتورة...',
    receiptDateAria: en ? 'Receipt date' : 'تاريخ الاستلام',
    noteLabel: en ? 'Note' : 'ملاحظة',
    addNoteLabel: en ? '+ Note' : '+ ملاحظة',
    invoiceNotesPlaceholder: en ? 'Goods receipt notes...' : 'ملاحظات فاتورة الاستلام...',
    toolbarLabel: en ? 'Receipt invoice lines' : 'بنود فاتورة الاستلام',
    cartonsHelp: en
      ? 'Receive by cartons: enter cartons count and pieces per carton.'
      : 'استلام بالكراتين: اكتب عدد الكراتين وسعة الكرتونة',
    piecesHelp: en
      ? 'Receive by pieces: enter piece count directly without cartons.'
      : 'استلام بالقطع: أدخل عدد القطع مباشرة بدون كراتين',
    helpLine: en
      ? 'Receive by cartons: cartons × pieces per carton. Receive by pieces: switch the Receipt column to «By pieces» and enter quantity directly.'
      : 'استلام بالكراتين: عدد الكراتين × العبوة في الكرتونة. استلام بالقطع: بدّل عمود الاستلام إلى «بالقطع» ثم أدخل الكمية مباشرة.',
    beforeDiscount: en ? 'Before discount:' : 'قبل الخصم: ',
    discount: en ? 'Discount:' : 'خصم:',
    netToSupplier: en ? 'Net to supplier:' : 'الصافي للمورد: ',
    currencyShort: en ? 'EGP' : 'ج.م',
    paidPlaceholder: en ? 'Paid...' : 'المدفوع...',
    paidAria: en ? 'Amount paid' : 'المبلغ المدفوع',
    paymentPaid: en ? 'Cash' : 'نقدي',
    paymentCredit: en ? 'Credit' : 'آجل',
    paymentPartial: en ? 'Partial' : 'جزئي',
    colItem: en ? 'Item' : 'الصنف',
    colReceipt: en ? 'Receipt' : 'استلام',
    colCartons: en ? 'Cartons' : 'كراتين',
    colPackPerCarton: en ? 'Pk/carton' : 'عبوات/ك',
    colPieces: en ? 'Pieces' : 'القطع',
    colBuyPrice: en ? 'Purchase price · EGP' : 'سعر الشراء · ج.م',
    colUnitCost: en ? 'Unit cost · EGP' : 'تكلفة القطعة · ج.م',
    colSalePrice: en ? 'Sale price · EGP' : 'سعر البيع · ج.م',
    colExpiry: en ? 'Expiry' : 'الصلاحية',
    colDiscount: en ? 'Discount · EGP' : 'خصم · ج.م',
    colLineTotal: en ? 'Total · EGP' : 'الإجمالي · ج.م',
    itemPlaceholder: en ? 'Item name / barcode...' : 'اسم الصنف / باركود...',
    lineNotePlaceholder: en ? 'Line note...' : 'ملاحظة السطر...',
    lineNoteTitle: en ? 'Line note' : 'ملاحظة السطر',
    optionalPlaceholder: en ? 'Optional' : 'اختياري',
    saleBelowCostTitle: en ? 'Sale price is below cost' : 'سعر البيع أقل من التكلفة',
    modeCartons: en ? 'By cartons' : 'بالكراتين',
    modePieces: en ? 'By pieces' : 'بالقطع',
    errEnterItemName: en ? 'Enter the item name' : 'أدخل اسم الصنف',
    errEnterCartons: en ? 'Enter cartons and pack size' : 'أدخل عدد الكراتين وسعة الكرتونة',
    errEnterPurchasePrice: en ? 'Enter purchase price' : 'أدخل سعر الشراء',
    searchFailed: en ? 'Search failed' : 'تعذر البحث',
    addAtLeastOneItem: en ? 'Add at least one item to receive' : 'أضف صنفاً واحداً على الأقل لاستلامه',
    lineQtyError: (line: number) =>
      en ? `Line (${line}): enter a valid quantity greater than zero` : `السطر (${line}): أدخل كمية صحيحة أكبر من صفر`,
    linePriceError: (line: number) =>
      en ? `Line (${line}): enter purchase price` : `السطر (${line}): أدخل سعر الشراء`,
    partialPaymentError: en
      ? 'Enter a valid partial payment greater than zero and less than the net total'
      : 'أدخل مبلغ سداد جزئي صحيح أكبر من صفر وأقل من الصافي',
    saveInvoiceFailed: en ? 'Could not save the invoice' : 'تعذر حفظ الفاتورة',
    receiveSuccess: (invoiceNumber: string) =>
      en
        ? `Goods received and invoice «${invoiceNumber}» recorded successfully`
        : `تم استلام البضاعة وتوثيق الفاتورة «${invoiceNumber}» بنجاح`,
  };
}

export function inventoryPageCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    colItem: en ? 'Item' : 'الصنف',
    colCategory: en ? 'Category' : 'التصنيف',
    colStock: en ? 'Stock (pieces)' : 'المخزون (قطعة)',
    colCost: en ? 'Cost · EGP' : 'التكلفة · ج.م',
    colSale: en ? 'Sale price · EGP' : 'سعر البيع · ج.م',
    colMargin: en ? 'Margin %' : 'الهامش %',
    colStatus: en ? 'Status' : 'الحالة',
    colBarcode: en ? 'Barcode' : 'الباركود',
    statusOut: en ? 'Out' : 'نفد',
    statusLow: en ? 'Low' : 'منخفض',
    statusAvailable: en ? 'Available' : 'متوفر',
    statusArchived: en ? 'Suspended' : 'موقوف',
    statusExpired: en ? 'Expired' : 'منتهي',
    statusExpiringSoon: en ? 'Expiring soon' : 'قريب الصلاحية',
    tabAll: en ? 'All' : 'الكل',
    tabAvailable: en ? 'Available' : 'متوفر',
    tabLow: en ? 'Low' : 'منخفض',
    tabOut: en ? 'Out' : 'نفد',
    tabExpiring: en ? 'Expiring soon' : 'قريب الصلاحية',
    tabDamaged: en ? 'Damaged' : 'تالف',
    tabArchived: en ? 'Suspended' : 'موقوف',
    newItem: en ? 'New item' : 'صنف جديد',
    stocktake: en ? 'Stocktake & adjustments' : 'الجرد والتسويات',
    movements: en ? 'Stock movements' : 'حركة المخزون',
    searchPlaceholder: en ? 'Search by name, barcode, SKU, or brand...' : 'ابحث بالاسم، الباركود، SKU، أو الماركة...',
    summary: (count: string, value: string) =>
      en ? `${count} items · cost value ${value} EGP` : `${count} صنف · قيمة التكلفة ${value} ج.م`,
    categoryAria: en ? 'Category' : 'التصنيف',
    allCategories: en ? 'All categories' : 'كل التصنيفات',
    viewItem: en ? 'View item' : 'عرض الصنف',
    editItem: en ? 'Edit details' : 'تعديل البيانات',
    editPriceInline: en ? 'Edit price in grid' : 'تعديل السعر بالجدول',
    receiveStock: en ? 'Receive stock' : 'استلام بضاعة',
    newSale: en ? 'New sale' : 'بيع جديد',
    reactivate: en ? 'Reactivate' : 'إعادة تفعيل',
    suspendItem: en ? 'Suspend item' : 'إيقاف الصنف',
    addNewItem: en ? 'Add new item' : 'إضافة صنف جديد',
    reactivateTitle: en ? 'Reactivate item' : 'إعادة تفعيل الصنف',
    suspendTitle: en ? 'Confirm suspending item' : 'تأكيد إيقاف الصنف',
    itemTypeLabel: en ? 'Item' : 'الصنف',
    reactivateDescription: (name: string) =>
      en ? `Reactivate «${name}» so it appears in operations?` : `هل تريد إعادة تفعيل الصنف «${name}» ليظهر في العمليات؟`,
    suspendDescription: (name: string) =>
      en
        ? `«${name}» will be suspended while keeping its history. Stock must be zero.`
        : `سيتم إيقاف الصنف «${name}» مع الاحتفاظ بسجلاته. يجب أن يكون رصيده صفراً.`,
    confirmReactivate: en ? 'Reactivate' : 'إعادة التفعيل',
    confirmSuspend: en ? 'Suspend item' : 'إيقاف الصنف',
    priceUpdated: (name: string, price: string) =>
      en ? `Updated «${name}» price to ${price} EGP` : `تم تحديث سعر «${name}» إلى ${price} ج.م`,
    priceUpdateFailed: en ? 'Could not update price' : 'تعذر تحديث السعر',
    csvExported: en ? 'Excel file exported successfully' : 'تم تصدير ملف Excel بنجاح',
    pdfExported: en ? 'PDF exported successfully' : 'تم تصدير PDF بنجاح',
    csvHeaders: en
      ? ['Item name', 'SKU code', 'Barcode', 'Brand', 'Category', 'Balance (pieces)', 'Breakdown', 'Cost price', 'Sale price', 'Margin %']
      : ['اسم الصنف', 'كود SKU', 'الباركود', 'الماركة', 'التصنيف', 'الرصيد (قطعة)', 'التفصيل', 'سعر التكلفة', 'سعر البيع', 'الهامش %'],
    csvFilename: (date: string) => (en ? `inventory_count_${date}.csv` : `جرد_المخزون_${date}.csv`),
    pdfTitle: en ? 'Items and inventory count' : 'جرد الأصناف والمخزون',
    pdfItemCount: (n: number) => (en ? `${n} items` : `${n} صنف`),
    pdfStatItems: en ? 'Item count' : 'عدد الأصناف',
    pdfStatLow: en ? 'Low' : 'منخفض',
    pdfStatOut: en ? 'Out of stock' : 'نفاد تام',
    pdfColSku: en ? 'Code' : 'كود',
    pdfColName: en ? 'Item' : 'الصنف',
    pdfColCat: en ? 'Category' : 'التصنيف',
    pdfColStock: en ? 'Balance' : 'الرصيد',
    pdfColCost: en ? 'Cost' : 'التكلفة',
    pdfColSale: en ? 'Sale' : 'البيع',
    pdfColValue: en ? 'Value' : 'القيمة',
    pdfGeneralBrand: en ? 'General' : 'عام',
    pdfCartonSuffix: en ? 'c' : 'ك',
    pdfPieceSuffix: en ? 'p' : 'ق',
    pdfFilename: (date: string) => (en ? `inventory_report_${date}.pdf` : `تقرير_المخزون_${date}.pdf`),
  };
}

export function movementsPageCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    addMovement: en ? 'Add movement' : 'إضافة حركة',
    menuReceive: en ? 'Receive stock (inbound)' : 'استلام بضاعة (وارد)',
    menuSale: en ? 'New sale (outbound)' : 'بيع جديد (صادر)',
    menuSalesReturns: en ? 'Sales returns' : 'مرتجعات المبيعات',
    menuStocktake: en ? 'Stocktake & adjustments' : 'الجرد والتسويات',
    searchPlaceholder: en ? 'Search by movement number, item, or supplier...' : 'ابحث برقم الحركة، الصنف، أو المورد...',
    summary: (movements: string, pieces: string, amount: string) =>
      en
        ? `${movements} movements · ${pieces} pieces · ${amount} EGP`
        : `${movements} حركة · ${pieces} قطعة · ${amount} ج.م`,
    tabAll: en ? 'All' : 'الكل',
    tabIn: en ? 'Inbound' : 'استلام',
    tabOut: en ? 'Outbound' : 'صرف',
    tabReturn: en ? 'Return' : 'مرتجع',
    companyAria: en ? 'Company / supplier' : 'الشركة / المورد',
    allCompanies: en ? 'All companies' : 'جميع الشركات',
    dateFromAria: en ? 'From date' : 'من تاريخ',
    dateToAria: en ? 'To date' : 'إلى تاريخ',
    viewDocument: en ? 'Preview document' : 'معاينة المستند',
    colNumber: en ? 'Movement #' : 'رقم الحركة',
    colType: en ? 'Type' : 'النوع',
    colCompany: en ? 'Company / party' : 'الشركة / الطرف',
    colItems: en ? 'Items' : 'الأصناف',
    colQuantity: en ? 'Quantity' : 'الكمية',
    colValue: en ? 'Value · EGP' : 'القيمة · ج.م',
    colDate: en ? 'Date' : 'التاريخ',
    colStatus: en ? 'Status' : 'الحالة',
    typeIn: en ? 'Inbound' : 'استلام',
    typeOut: en ? 'Outbound' : 'صرف',
    typeCustReturn: en ? 'Customer return' : 'مرتجع عميل',
    typeSupReturn: en ? 'Supplier return' : 'مرتجع مورد',
    typeAdjustment: en ? 'Adjustment' : 'تسوية',
    mixedItems: en ? 'Mixed items' : 'أصناف متنوعة',
    dispensedItems: en ? 'Dispensed items' : 'أصناف منصرفة',
    defaultSupplier: en ? 'Supply company' : 'شركة توريد',
    defaultSupplierParty: en ? 'Supplier' : 'المورد',
    generalBrand: en ? 'General' : 'عام',
    generalCompany: en ? 'General company' : 'الشركة العامة',
    multiCompany: (n: number) => (en ? `Multiple (${n})` : `متعدد (${n})`),
    customerParty: en ? 'Customer / supermarket' : 'عميل / سوبرماركت',
    customerShort: en ? 'Customer' : 'عميل',
    supplierShort: en ? 'Supplier' : 'مورد',
    warehouseAdjustment: en ? 'Main warehouse (adjustment)' : 'المخزن الرئيسي (تسوية)',
    paymentCredit: en ? 'Credit' : 'آجل',
    paymentPartial: en ? 'Partial payment' : 'سداد جزئي',
    paymentPaid: en ? 'Paid' : 'مسدد',
    dispositionDamaged: en ? 'Damaged' : 'تالف',
    dispositionQuarantine: en ? 'Under inspection' : 'تحت الفحص',
    dispositionSellable: en ? 'Sellable' : 'صالح للبيع',
    adjustmentDone: en ? 'Adjusted' : 'تمت التسوية',
    excelExported: en ? 'Excel file exported successfully' : 'تم تصدير ملف Excel بنجاح',
    pdfNoRows: en ? 'No movements match the export filter' : 'لا توجد حركات مطابقة للتصدير',
    pdfExported: en ? 'PDF exported successfully' : 'تم تصدير ملف PDF بنجاح',
    excelHeaders: en
      ? ['Movement #', 'Type', 'Company / supplier', 'Party', 'Items', 'Quantity', 'Value (EGP)', 'Date', 'Status']
      : ['رقم الحركة', 'النوع', 'الشركة / المورد', 'الجهة', 'الأصناف', 'الكمية', 'القيمة (ج.م)', 'التاريخ', 'الحالة'],
    excelFilename: (date: string) => (en ? `stock_movement_log_${date}.csv` : `سجل_حركة_المخزون_${date}.csv`),
    pdfTitle: en ? 'Stock movement log' : 'سجل حركة المخزون',
    pdfSubtitle: en
      ? 'Track all stock movements: inbound, outbound, returns, and more'
      : 'متابعة جميع حركات المخزون من استلام وصرف ومرتجعات وغيرها',
    pdfBadge: en ? 'Official certified log' : 'سجل رسمي معتمد',
    pdfMetaReportDate: en ? 'Report date' : 'تاريخ التقرير',
    pdfMetaManager: en ? 'Responsible manager' : 'المدير المسؤول',
    pdfMetaManagerValue: en ? 'General manager' : 'المدير العام',
    pdfMetaCompany: en ? 'Selected company' : 'الشركة المحددة',
    pdfMetaType: en ? 'Movement type' : 'نوع الحركة',
    pdfMetaInvoiceCount: en ? 'Invoice count' : 'عدد الفواتير',
    pdfTypeAll: en ? 'All' : 'الكل',
    pdfTypeIn: en ? 'Inbound' : 'استلام',
    pdfTypeOut: en ? 'Outbound' : 'صرف',
    pdfTypeReturn: en ? 'Return' : 'مرتجع',
    pdfCardShown: en ? 'Shown invoices' : 'الفواتير المعروضة',
    pdfCardShownHint: en ? 'Total operations' : 'إجمالي العمليات',
    pdfCardPieces: en ? 'Total pieces' : 'إجمالي قيمة القطع',
    pdfCardPiecesHint: en ? 'Quantity' : 'الكمية',
    pdfCardAmount: en ? 'Total value' : 'إجمالي القيمة المالية',
    pdfCardAmountHint: en ? 'Grand total' : 'القيمة الإجمالية',
    pdfColInv: en ? 'Movement #' : 'رقم الحركة',
    pdfColType: en ? 'Type' : 'النوع',
    pdfColComp: en ? 'Company / supplier' : 'الشركة / المورد',
    pdfColItems: en ? 'Items' : 'الأصناف',
    pdfColPieces: en ? 'Quantity' : 'الكمية',
    pdfColTotal: en ? 'Value' : 'القيمة',
    pdfColDate: en ? 'Date' : 'التاريخ',
    pdfPiecesUnit: en ? 'pieces' : 'قطعة',
    pdfSigWarehouse: en ? 'Movement & receipt officer' : 'مسؤول الحركة والاستلام',
    pdfSigWarehouseName: en ? 'Warehouse keeper' : 'أمين المستودع',
    pdfSigFinance: en ? 'Financial reviewer' : 'المراجع المالي',
    pdfSigFinanceName: en ? 'Financial reviewer' : 'المراجع المالي',
    pdfSigSupervisor: en ? 'General supervisor' : 'المشرف العام',
    pdfSigSupervisorName: en ? 'General manager' : 'المدير العام',
    pdfFooter: en ? 'Report issued from Hesabi warehouse management · 2026' : 'تم إصدار التقرير من نظام Hesabi لإدارة المخازن · 2026',
    pdfFilename: (date: string) => (en ? `stock_movement_log_${date}.pdf` : `سجل_حركة_المخزون_${date}.pdf`),
    formatReportDate: (d: Date) =>
      en
        ? d.toLocaleDateString('en-US', { dateStyle: 'full' })
        : d.toLocaleDateString('ar-EG-u-nu-latn', { dateStyle: 'full' }),
  };
}

export function searchableProductSelectCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultPlaceholder: en
      ? 'Search by name, barcode, code, or company...'
      : 'ابحث بالاسم، الباركود، الكود، أو الشركة...',
    available: (qty: number) => (en ? `Available: ${qty} p` : `المتاح: ${qty} ق`),
    purchasePrice: (price: string) => (en ? `Buy: ${price} EGP` : `شراء: ${price} ج`),
    salePrice: (price: string) => (en ? `Sell: ${price} EGP` : `بيع: ${price} ج`),
    customItem: en ? 'Custom item' : 'صنف مخصص',
    clearItemTitle: en ? 'Change / clear item' : 'تغيير / مسح الصنف',
    clearItemAria: en ? 'Clear item' : 'مسح الصنف',
    clearSearchAria: en ? 'Clear search text' : 'مسح نص البحث',
    searching: en ? 'Searching...' : 'جاري البحث...',
    resultsCount: (n: number) => (en ? `Search results (${n})` : `نتائج البحث (${n})`),
    codeLabel: en ? 'Code:' : 'كود:',
    barcodeLabel: en ? 'Bar:' : 'بار:',
    piecesPerCarton: (n: number) => (en ? `${n} p/carton` : `${n} ق/كرتونة`),
    inStock: (qty: number) => (en ? `Available: ${qty} p` : `متاح: ${qty} ق`),
    outOfStock: en ? 'Out of stock (0)' : 'نفد من المخزن (0)',
    cartonAbbrev: (price: string) => (en ? `(c: ${price})` : `(ك: ${price})`),
    addNewItem: (name: string) =>
      en ? `+ Add «${name}» as a new item and insert now` : `+ إضافة «${name}» كصنف جديد وإدراجه فوراً`,
    savingItem: en ? 'Saving and inserting item...' : 'جاري حفظ وإدراج الصنف...',
    noMatches: en ? 'No matching items' : 'لا توجد أصناف مطابقة',
    saveItemFailed: en ? 'Could not save the item. Try again.' : 'تعذر حفظ الصنف. حاول مرة أخرى.',
    saveItemError: en ? 'An error occurred while saving the item.' : 'حدث خطأ أثناء حفظ الصنف.',
    categoryOther: en ? 'Other' : 'أخرى',
    unitPiece: en ? 'piece' : 'قطعة',
    brandGeneral: en ? 'General' : 'عام',
  };
}

export function searchableInvoiceSelectCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultPlaceholder: en
      ? 'Search by invoice #, customer/supplier name, or item barcode...'
      : 'ابحث برقم الفاتورة، اسم العميل / المورد، أو باركود الصنف...',
    defaultEmptyLabel: en
      ? '— Free return without linking an invoice (apply last historical discount) —'
      : '— إرجاع حر بدون تحديد فاتورة (تطبيق الخصم التاريخي الأخير) —',
    invoiceNumber: (num: string) => (en ? `Invoice #${num}` : `فاتورة رقم #${num}`),
    unlinkTitle: en ? 'Unlink invoice' : 'إلغاء ربط الفاتورة',
    unlinkAria: en ? 'Unlink invoice' : 'إلغاء ربط الفاتورة',
    clearSearchAria: en ? 'Clear search text' : 'مسح نص البحث',
    fullyReturnedBadge: en ? 'Fully returned' : 'تم الإرجاع بالكامل',
    fullyReturnedBody: en
      ? 'All items on this invoice were already fully returned (not eligible again).'
      : 'هذه الفاتورة تم إرجاع جميع أصنافها بالكامل مسبقاً (غير قابلة للإرجاع مجدداً).',
    noEligibleSearch: en ? 'No return-eligible invoices match your search' : 'لا توجد فواتير مؤهلة للإرجاع مطابقة لبحثك',
    noEligible: en ? 'No return-eligible invoices right now' : 'لا توجد فواتير مؤهلة للإرجاع حالياً',
    partialReturn: en ? 'Partially returned' : 'مرتجع جزئياً',
    notReturned: en ? 'Not returned' : 'غير مرتجعة',
    cashCustomer: en ? 'Walk-in customer' : 'عميل نقدي',
    mainSupplier: en ? 'Main supplier' : 'المورد الرئيسي',
    remainingReturnable: (n: number) =>
      en ? `Remaining returnable: ${n} pieces` : `المتبقي للإرجاع: ${n} قطعة`,
    netLabel: en ? 'Net:' : 'صافي:',
  };
}