import type { Locale } from './dictionary';

export function productCategoryOptions(locale: Locale): { value: string; label: string }[] {
  const pairs: [string, string][] =
    locale === 'en'
      ? [
          ['بسكويت وكيك', 'Biscuits & cakes'],
          ['مقرمشات وشيبسي', 'Snacks & chips'],
          ['شوكولاتة وحلويات', 'Chocolate & sweets'],
          ['مشروبات وغازيات', 'Soft drinks'],
          ['قهوة ومشروبات ساخنة', 'Coffee & hot drinks'],
          ['مياه وعصائر', 'Water & juices'],
          ['معلبات ومواد غذائية', 'Canned & pantry'],
          ['سناكس وشيبسي', 'Snacks & chips'],
          ['مشروبات غازية', 'Soft drinks'],
          ['مشروبات ساخنة وقهوة', 'Hot drinks & coffee'],
          ['عصائر ومياه', 'Juices & water'],
          ['معلبات وبقوليات', 'Canned & legumes'],
          ['صلصات وزيوت', 'Sauces & oils'],
          ['ألبان وأجبان', 'Dairy & cheese'],
        ]
      : [
          ['بسكويت وكيك', 'بسكويت وكيك'],
          ['مقرمشات وشيبسي', 'مقرمشات وشيبسي'],
          ['شوكولاتة وحلويات', 'شوكولاتة وحلويات'],
          ['مشروبات وغازيات', 'مشروبات وغازيات'],
          ['قهوة ومشروبات ساخنة', 'قهوة ومشروبات ساخنة'],
          ['مياه وعصائر', 'مياه وعصائر'],
          ['معلبات ومواد غذائية', 'معلبات ومواد غذائية'],
          ['سناكس وشيبسي', 'سناكس وشيبسي'],
          ['مشروبات غازية', 'مشروبات غازية'],
          ['مشروبات ساخنة وقهوة', 'مشروبات ساخنة وقهوة'],
          ['عصائر ومياه', 'عصائر ومياه'],
          ['معلبات وبقوليات', 'معلبات وبقوليات'],
          ['صلصات وزيوت', 'صلصات وزيوت'],
          ['ألبان وأجبان', 'ألبان وأجبان'],
        ];
  const seen = new Set<string>();
  return pairs.filter(([value]) => {
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  }).map(([value, label]) => ({ value, label }));
}

export function productNewCategoryOptions(locale: Locale) {
  return productCategoryOptions(locale).filter(o =>
    [
      'بسكويت وكيك',
      'مقرمشات وشيبسي',
      'شوكولاتة وحلويات',
      'مشروبات وغازيات',
      'قهوة ومشروبات ساخنة',
      'مياه وعصائر',
      'معلبات ومواد غذائية',
    ].includes(o.value)
  );
}

export function productEditCategoryOptions(locale: Locale) {
  return productCategoryOptions(locale).filter(o =>
    [
      'بسكويت وكيك',
      'شوكولاتة وحلويات',
      'سناكس وشيبسي',
      'مشروبات غازية',
      'مشروبات ساخنة وقهوة',
      'عصائر ومياه',
      'معلبات وبقوليات',
      'صلصات وزيوت',
      'ألبان وأجبان',
    ].includes(o.value)
  );
}

function unitOptions(locale: Locale, values: string[]): { value: string; label: string }[] {
  const en: Record<string, string> = {
    قطعة: 'Piece',
    باكت: 'Pack',
    باكو: 'Pack',
    كيس: 'Bag',
    علبة: 'Box',
    كانز: 'Can',
    زجاجة: 'Bottle',
    برطمان: 'Jar',
  };
  return values.map(value => ({
    value,
    label: locale === 'en' ? en[value] ?? value : value,
  }));
}

export function productPagesCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    unitPiece: en ? 'Piece' : 'قطعة',
    unitOptionsNew: unitOptions(locale, ['قطعة', 'باكت', 'كيس', 'علبة', 'كانز', 'زجاجة']),
    unitOptionsEdit: unitOptions(locale, ['قطعة', 'باكو', 'كيس', 'علبة', 'زجاجة', 'كانز', 'برطمان']),
    brandOther: en ? 'Other' : 'أخرى',
    defaultLocation: en ? 'Main wholesale warehouse' : 'مخزن الجملة الرئيسي',
    currency: en ? 'EGP' : 'ج.م',
    pieceAbbr: en ? 'pc' : 'ق',
    cartonAbbr: en ? 'ctn' : 'ك',
    generalBrand: en ? 'General' : 'عام',
    defaultAdjustReason: en ? 'Cycle count and physical verification' : 'جرد دوري ومطابقة فعلية',
    fallbackBatch: en ? 'Opening batch' : 'دفعة أول المدة',
    defaultSupplier: en ? 'General supply company' : 'شركة توريد عامة',
    mainWarehouse: en ? 'Main warehouse' : 'المستودع الرئيسي',
    unspecified: en ? 'Not set' : 'غير محدد',

    new: {
      toastBarcodeExists: (name: string) =>
        en
          ? `Note: this barcode is already assigned to «${name}»`
          : `تنبيه: هذا الباركود مسجل مسبقاً للصنف «${name}»`,
      toastBarcodeParsed: (code: string) =>
        en ? `Barcode data extracted: ${code}` : `تم استخراج بيانات الباركود بنجاح: ${code}`,
      errName: en ? 'Please enter the product name first' : 'من فضلك اكتب اسم الصنف أولاً',
      errSku: en ? 'Please enter the internal SKU code' : 'من فضلك حدد كود الصنف الداخلي SKU',
      errDuplicateBarcode: en ? 'Barcode already registered; pick the existing product' : 'الباركود مسجل مسبقاً؛ اختر الصنف الموجود',
      errPackForCartons: en ? 'Enter the actual pieces per carton' : 'أدخل عدد القطع الفعلي بالكرتونة',
      errPackSize: en ? 'Pieces per carton must be a whole number of at least 1' : 'عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1',
      errSave: en ? 'Could not save the product' : 'حصل خطأ في حفظ بيانات الصنف',
      title: en ? 'Add new product' : 'إضافة صنف جديد',
      scanBarcode: en ? 'Scan barcode' : 'مسح باركود',
      barcodeExists: (name: string, code: string) =>
        en
          ? `Barcode is already assigned to «${name}» (${code})`
          : `الباركود مسجل بالفعل للصنف «${name}» (${code})`,
      viewProduct: en ? 'View product' : 'عرض الصنف',
      receiveShipment: en ? 'Receive stock' : 'استلام شحنة',
      labelName: en ? 'Product name' : 'اسم الصنف',
      labelSku: en ? 'SKU code' : 'كود الصنف (SKU)',
      labelBarcode: en ? 'Barcode (EAN / UPC)' : 'الباركود (EAN / UPC)',
      ariaBarcode: en ? 'International barcode' : 'الباركود الدولي',
      labelCategory: en ? 'Category' : 'التصنيف',
      ariaCategory: en ? 'Department' : 'القسم',
      chooseCategory: en ? 'Choose category' : 'اختر التصنيف',
      labelCost: en ? 'Purchase price (cost)' : 'سعر الشراء (التكلفة)',
      ariaCost: en ? 'Purchase price' : 'سعر الشراء',
      labelWholesale: en ? 'Wholesale price' : 'سعر الجملة',
      labelSale: en ? 'Retail price' : 'سعر البيع',
      labelPiecesPerCarton: en ? 'Pieces per carton' : 'عدد القطع بالكرتونة',
      labelOpeningCartons: en ? 'Opening quantity (cartons)' : 'الكمية الافتتاحية (كراتين)',
      balancePieces: (unit: string) => (en ? `Balance in pieces (${unit})` : `الرصيد بالقطع (${unit})`),
      hideMore: en ? 'Hide additional fields' : 'إخفاء الحقول الإضافية',
      showMore: en ? 'More details' : 'المزيد من التفاصيل',
      labelBrand: en ? 'Brand / company' : 'الماركة / الشركة',
      newCompany: en ? '+ New company' : '+ شركة جديدة',
      addCompanyTitle: en ? 'Add new company' : 'إضافة شركة جديدة',
      ariaBrand: en ? 'Company / brand' : 'الشركة / الماركة',
      noBrand: en ? 'No brand' : 'بدون ماركة',
      labelUnit: en ? 'Unit' : 'الوحدة',
      labelReorder: en ? 'Reorder threshold' : 'حد إعادة الطلب',
      labelSupplierDiscount: en ? 'Supplier discount (%)' : 'نسبة خصم المورد (%)',
      labelCartonSale: en ? 'Carton sale price' : 'سعر بيع الكرتونة',
      labelSupplier: en ? 'Primary supplier' : 'المورد الأساسي',
      noSupplier: en ? 'No supplier' : 'بدون مورد',
      labelExpiry: en ? 'Expiry date' : 'تاريخ الصلاحية',
      labelBatch: en ? 'Batch number' : 'رقم التشغيلة',
      labelLocation: en ? 'Storage location' : 'مكان التخزين',
      additionalBarcodes: en ? 'Additional barcodes' : 'باركودات إضافية',
      additionalPlaceholder: en ? 'Extra code...' : 'كود إضافي...',
      add: en ? 'Add' : 'إضافة',
      labelNotes: en ? 'Description and notes' : 'وصف وملاحظات',
      saving: en ? 'Saving...' : 'جاري الحفظ...',
      saveProduct: en ? 'Save product' : 'حفظ الصنف',
      scannerTitle: en ? 'Scan barcode for new product' : 'مسح باركود الصنف الجديد',
      scannerSubtitle: en ? 'Scan the EAN-13 or UPC on the package' : 'امسح الباركود المطبوع على المنتج (EAN-13 أو UPC)',
    },

    edit: {
      notFound: en ? 'Product not found' : 'الصنف غير موجود',
      backToInventory: en ? 'Back to inventory' : 'الرجوع للمخزون',
      toastScanned: (code: string) =>
        en ? `Barcode scanned: ${code}` : `تم مسح الباركود بنجاح: ${code}`,
      errName: en ? 'Please enter the product name' : 'من فضلك اكتب اسم الصنف',
      errSku: en ? 'Please enter the SKU code' : 'من فضلك اكتب كود الصنف SKU',
      errNegativePrices: en ? 'Prices cannot be negative' : 'الأسعار لا يمكن أن تكون بالسالب',
      errPackSize: en ? 'Pieces per carton must be a whole number of at least 1' : 'عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1',
      toastUpdated: (name: string) =>
        en ? `«${name}» was updated successfully` : `تم تحديث بيانات الصنف «${name}» بنجاح`,
      errSave: en ? 'Could not save your changes' : 'حصل خطأ أثناء حفظ التعديلات',
      backToDetail: en ? 'Back to product details' : 'الرجوع لتفاصيل الصنف',
      title: (name: string) => (en ? `Edit «${name}»` : `تعديل «${name}»`),
      scanBarcode: en ? 'Scan barcode' : 'مسح باركود',
      archive: en ? 'Deactivate product' : 'إيقاف الصنف',
      restore: en ? 'Reactivate product' : 'إعادة تفعيل الصنف',
      labelCost: en ? 'Cost price (EGP)' : 'سعر التكلفة (ج.م)',
      labelWholesale: en ? 'Wholesale price (EGP)' : 'سعر الجملة (ج.م)',
      labelBarcode: en ? 'Barcode (EAN/UPC)' : 'الباركود (EAN/UPC)',
      labelConsumer: en ? 'Consumer price (EGP)' : 'سعر المستهلك (ج.م)',
      labelPiecesPerCarton: en ? 'Pieces per carton' : 'القطع في الكرتونة',
      labelSupplier: en ? 'Assigned supplier' : 'المورد المعتمد',
      hideMore: en ? 'Hide additional fields' : 'إخفاء الحقول الإضافية',
      showMore: en ? 'More details' : 'المزيد من التفاصيل',
      saving: en ? 'Saving...' : 'جاري الحفظ...',
      save: en ? 'Save changes' : 'حفظ التعديلات',
      scannerTitle: en ? 'Scan product barcode' : 'مسح باركود الصنف',
      scannerSubtitle: en ? 'Point the camera at the product barcode to update it' : 'وجّه الكاميرا نحو باركود الصنف لتحديثه',
      confirmArchiveTitle: en ? 'Confirm deactivation' : 'تأكيد إيقاف الصنف',
      confirmRestoreTitle: en ? 'Reactivate product' : 'إعادة تفعيل الصنف',
      itemType: en ? 'Product' : 'الصنف',
      confirmRestoreDesc: (name: string) =>
        en
          ? `Reactivate «${name}» so it appears in new transactions?`
          : `هل تريد إعادة تفعيل الصنف «${name}» ليظهر في العمليات الجديدة؟`,
      confirmArchiveDesc: (name: string) =>
        en
          ? `«${name}» will be deactivated. History is kept. Stock must be zero.`
          : `سيتم إيقاف الصنف «${name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`,
      archiveWarning: en
        ? 'Deactivation does not delete history or change cash balance.'
        : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.',
      confirmRestore: en ? 'Reactivate' : 'إعادة التفعيل',
      confirmArchive: en ? 'Deactivate product' : 'إيقاف الصنف',
      loadingRestore: en ? 'Reactivating...' : 'جارٍ التفعيل...',
      loadingArchive: en ? 'Deactivating...' : 'جارٍ الإيقاف...',
    },

    detail: {
      notFound: en ? 'Product not found' : 'الصنف غير موجود',
      backToInventory: en ? 'Back to inventory' : 'الرجوع للمخزون',
      errQty: en ? 'Enter a valid balance greater than or equal to zero' : 'من فضلك اكتب رصيد صحيح أكبر من أو يساوي الصفر',
      toastAdjusted: (name: string, qty: number, unit: string) =>
        en ? `«${name}» balance set to ${qty} ${unit}` : `تم تعديل رصيد «${name}» إلى ${qty} ${unit}`,
      errAdjust: en ? 'Stock adjustment failed' : 'فشل تعديل الرصيد',
      inventoryList: en ? 'Inventory list' : 'قائمة المخزون',
      editProduct: en ? 'Edit product' : 'تعديل الصنف',
      receiveStock: en ? 'Receive stock' : 'استلام بضاعة',
      sellToMarket: en ? 'Sell to store' : 'صرف لماركت',
      adjustStock: en ? 'Stock adjustment' : 'تسوية جرد',
      exporting: en ? 'Exporting...' : 'جاري التصدير...',
      exportPdf: en ? 'Export PDF' : 'تصدير PDF',
      archive: en ? 'Deactivate product' : 'إيقاف الصنف',
      restore: en ? 'Reactivate product' : 'إعادة تفعيل الصنف',
      labelAvailable: en ? 'Available balance' : 'الرصيد المتاح',
      cartonsHint: (cartons: string, ppc: number) =>
        en ? `${cartons} cartons (${ppc} pc)` : `${cartons} كرتونة (${ppc} ق)`,
      labelDamaged: en ? 'Damaged stock' : 'المخزون التالف',
      labelWholesale: en ? 'Wholesale price' : 'سعر الجملة',
      costHint: (cost: string) => (en ? `Cost ${cost}` : `تكلفة ${cost}`),
      labelReorder: en ? 'Reorder threshold' : 'حد إعادة الطلب',
      expired: en ? 'Expired' : 'منتهي',
      daysLeft: (d: number) => (en ? `${d} days left` : `متبقي ${d} يوم`),
      safe: en ? 'OK' : 'صالح',
      adjustTitle: en ? 'Adjust product balance' : 'تسوية رصيد الصنف',
      newBalance: (unit: string) => (en ? `New actual balance (${unit})` : `الرصيد الفعلي الجديد (${unit})`),
      adjustReason: en ? 'Adjustment reason' : 'سبب التسوية',
      saveAdjust: en ? 'Save adjustment' : 'حفظ التسوية',
      specsTitle: en ? 'Core details' : 'البيانات الأساسية',
      less: en ? 'Less' : 'أقل',
      more: en ? 'More' : 'المزيد',
      mainBarcode: en ? 'Primary barcode' : 'الباركود الرئيسي',
      category: en ? 'Category' : 'التصنيف',
      supplier: en ? 'Supplier' : 'المورد',
      consumerPrice: en ? 'Consumer price' : 'سعر المستهلك',
      brand: en ? 'Brand' : 'الماركة',
      storage: en ? 'Storage location' : 'مكان التخزين',
      batch: en ? 'Batch number' : 'رقم التشغيلة',
      expiry: en ? 'Expiry date' : 'تاريخ الصلاحية',
      extraBarcodes: en ? 'Additional barcodes' : 'أكواد باركود إضافية',
      linkBarcode: en ? 'Link extra code' : 'ربط كود إضافي',
      barcodePlaceholder: en ? 'Carton or GTIN code...' : 'كود الكرتونة أو GTIN...',
      link: en ? 'Link' : 'ربط',
      notes: en ? 'Notes' : 'ملاحظات',
      batchesTitle: en ? 'Batches & expiry' : 'التشغيلات والصلاحية',
      batchCount: (n: number) => (en ? `${n} batch${n === 1 ? '' : 'es'}` : `${n} تشغيلة`),
      noBatches: en ? 'No batches on file' : 'لا توجد تشغيلات مسجلة',
      thBatch: en ? 'Batch' : 'رقم التشغيلة',
      thExpiry: en ? 'Expiry' : 'الصلاحية',
      thRemaining: en ? 'Remaining' : 'المتبقي',
      thCost: en ? 'Cost' : 'التكلفة',
      thStatus: en ? 'Status' : 'الحالة',
      batchActive: en ? 'Active' : 'نشطة',
      batchDepleted: en ? 'Depleted' : 'مستنفذة',
      movementsTitle: en ? 'Product movement log' : 'سجل حركات الصنف',
      movementCount: (n: number) => (en ? `${n} movement${n === 1 ? '' : 's'}` : `${n} حركة`),
      noMovements: en ? 'No movements recorded yet' : 'لا توجد حركات مسجلة بعد',
      thOperation: en ? 'Operation' : 'العملية',
      thQty: en ? 'Quantity' : 'الكمية',
      thAfter: en ? 'Balance after' : 'الرصيد بعد',
      thParty: en ? 'Party' : 'الجهة',
      thDate: en ? 'Date' : 'التاريخ',
      scannerTitle: (name: string) =>
        en ? `Scan extra barcode to link to «${name}»` : `مسح باركود إضافي لربطه بـ «${name}»`,
      scannerSubtitle: en
        ? 'Scan the carton or pack barcode to link it to this product'
        : 'امسح باركود الكرتونة أو الـ Pack لربطه فورياً بهذا الصنف',
      toastExported: en ? 'Product card exported as PDF' : 'تم تصدير بطاقة الصنف كملف PDF بنجاح',
      toastExportFallback: en ? 'PDF export failed; opening print view' : 'تعذر تصدير ملف PDF، جاري فتح الطباعة',
      pdf: {
        title: en ? 'Product card and warehouse movement' : 'بطاقة صنف وبيان حركة المستودع',
        subtitle: (name: string, code: string) =>
          en ? `${name} — SKU: ${code}` : `${name} — كود SKU: ${code}`,
        badge: en ? 'Official approved product card' : 'بطاقة صنف رسمية معتمدة',
        metaSku: en ? 'SKU' : 'كود SKU',
        metaBarcode: en ? 'Barcode' : 'الباركود الدولي',
        metaCategory: en ? 'Category & brand' : 'التصنيف والماركة',
        metaSupplier: en ? 'Supplier' : 'الشركة الموردة',
        metaExpiry: en ? 'Expiry date' : 'تاريخ الصلاحية',
        metaLocation: en ? 'Storage' : 'موقع التخزين',
        cardAvailable: en ? 'Sellable balance' : 'الرصيد المتاح للبيع',
        cardAvailableHint: (qty: number, cartons: string) =>
          en ? `${qty} pieces · ${cartons} cartons` : `${qty} قطعة · يعادل ${cartons} كرتونة`,
        cardDamaged: en ? 'Damaged stock' : 'المخزون التالف',
        cardDamagedHint: en ? 'Quarantined' : 'معزول ومستبعد',
        cardAvgCost: en ? 'Average cost' : 'متوسط التكلفة',
        cardStockValue: (v: string) => (en ? `Stock value: ${v}` : `قيمة المخزون: ${v}`),
        cardWholesale: en ? 'Expected wholesale' : 'سعر الجملة المتوقع',
        cardExpectedValue: (v: string) => (en ? `Expected value: ${v}` : `القيمة المتوقعة: ${v}`),
        colDate: en ? 'Date' : 'التاريخ',
        colType: en ? 'Operation' : 'العملية',
        colQty: en ? 'Qty' : 'الكمية',
        colStock: en ? 'After' : 'الرصيد بعدها',
        colParty: en ? 'Party' : 'الطرف / الجهة',
        colNotes: en ? 'Reference & notes' : 'المرجع والملاحظات',
        signStorekeeper: en ? 'Storekeeper' : 'أمين المخزن',
        signStorekeeperName: en ? 'Warehouse keeper' : 'أمين المستودع',
        signExec: en ? 'General supervisor & CEO' : 'المشرف العام والمدير التنفيذي',
        signExecName: en ? 'General manager' : 'المدير العام',
        footer: en
          ? 'Product card issued automatically by Hesabi · 2026'
          : 'تم إصدار بطاقة الصنف آلياً عبر نظام Hesabi لإدارة المخازن والمبيعات · 2026',
        filePrefix: en ? 'Product_card' : 'بطاقة_صنف',
      },
      confirmArchiveTitle: en ? 'Confirm deactivation' : 'تأكيد إيقاف الصنف',
      confirmRestoreTitle: en ? 'Reactivate product' : 'إعادة تفعيل الصنف',
      itemType: en ? 'Product' : 'الصنف',
      confirmRestoreDesc: (name: string) =>
        en
          ? `Reactivate «${name}» so it appears in new transactions?`
          : `هل تريد إعادة تفعيل الصنف «${name}» ليظهر في العمليات الجديدة؟`,
      confirmArchiveDesc: (name: string) =>
        en
          ? `«${name}» will be deactivated. History is kept. Stock must be zero.`
          : `سيتم إيقاف الصنف «${name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`,
      archiveWarning: en
        ? 'Deactivation does not delete history or change cash balance.'
        : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.',
      confirmRestore: en ? 'Reactivate' : 'إعادة التفعيل',
      confirmArchive: en ? 'Deactivate product' : 'إيقاف الصنف',
      loadingRestore: en ? 'Reactivating...' : 'جارٍ التفعيل...',
      loadingArchive: en ? 'Deactivating...' : 'جارٍ الإيقاف...',
    },
  };
}