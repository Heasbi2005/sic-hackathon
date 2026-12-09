import type { Locale } from './dictionary';

const STATUS_AR: Record<string, string> = {
  uploaded: 'تم الرفع',
  queued: 'في الانتظار',
  processing: 'جارٍ التحليل',
  needs_review: 'تحتاج مراجعة',
  reviewed: 'تمت المراجعة',
  drafted: 'مسودة جاهزة',
  posted: 'تم الاستلام',
  rejected: 'ملغاة',
  failed: 'تعذر القراءة',
};

const STATUS_EN: Record<string, string> = {
  uploaded: 'Uploaded',
  queued: 'Queued',
  processing: 'Reading',
  needs_review: 'Needs review',
  reviewed: 'Reviewed',
  drafted: 'Draft ready',
  posted: 'Received',
  rejected: 'Cancelled',
  failed: 'Could not read',
};

/** English text for deterministic issue codes. Stored messages stay Arabic. */
const ISSUE_EN: Record<string, string> = {
  SOURCE_UNREADABLE: 'No data was extracted from the file. Photograph the invoice in better light, or enter the data manually.',
  PAGE_UNREADABLE: 'The page was added, but nothing was read from it. Document items and totals are unchanged.',
  NO_LINES: 'No invoice lines were found. Make sure the item table is fully visible in the image.',
  MISSING_SUPPLIER: 'The supplier name is missing. Enter the supplier before saving a draft.',
  SUPPLIER_AMBIGUOUS: 'More than one supplier matches equally. Choose the correct supplier yourself.',
  SUPPLIER_UNKNOWN: 'This supplier is not in the system. Add the supplier first, or choose an existing one.',
  MISSING_INVOICE_NUMBER: 'The supplier invoice number could not be read. An internal number will be generated, which makes it harder to match the paper invoice.',
  MISSING_DATE: 'The invoice date could not be read. Today’s date will be used. Check it before posting.',
  DUPLICATE_DOCUMENT: 'This same file was already uploaded for this store. A second draft cannot be created from it.',
  DUPLICATE_INVOICE_NUMBER: 'This purchase invoice number is already recorded for the same supplier. Continuing would duplicate stock and the account.',
  MISSING_LINE_DESCRIPTION: 'The line has no item description. Enter the item name or barcode.',
  MISSING_LINE_QUANTITY: 'The line quantity is missing. Enter the quantity as printed on the invoice.',
  MISSING_LINE_PRICE: 'The line price is missing. Enter the piece or carton price.',
  LINE_PRODUCT_UNMATCHED: 'The item was not found in stock. Link the line to an existing item, or create a new one.',
  LINE_PRODUCT_AMBIGUOUS: 'More than one item matches this line. Choose the correct item from the list.',
  QUANTITY_NOT_INTEGRAL: 'The resulting quantity is not a whole number of pieces. Check the pieces per carton.',
  LINE_TOTAL_MISMATCH: 'The printed line total does not equal quantity × price. Check one of the numbers; the internal calculation will be used.',
  SUBTOTAL_MISMATCH: 'The line sum does not equal the printed total before discount. Check for missing or hidden lines.',
  TOTAL_MISMATCH: 'The printed net total does not equal the internal calculation. The internal calculation will be used, and the difference should be reviewed.',
  EXPIRY_BEFORE_INVOICE: 'A line expiry date is before the invoice date. Check the date before receiving.',
  NEGATIVE_AMOUNT: 'The document has a negative amount or quantity. Credit notes belong on the returns path, not a purchase invoice.',
  NOT_CONFIGURED: 'Document reading is not connected in this environment. Enter the data manually, or upload an Excel file.',
  STATUS_TRANSITION_INVALID: 'This step is not available for the document’s current state. Reload the document.',
  DRAFT_INCOMPLETE: 'The draft is incomplete. Review the marked lines before receiving.',
};

export function intakeIssueText(code: string, fallback: string, locale: Locale): string {
  if (locale === 'en' && ISSUE_EN[code]) return ISSUE_EN[code];
  return fallback;
}

export function intakeCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    status: (status: string) => (en ? STATUS_EN[status] : STATUS_AR[status]) || status,
    photograph: en ? 'Photograph invoice' : 'تصوير فاتورة',
    uploadFile: en ? 'Upload file (Excel / image / PDF)' : 'رفع ملف (Excel / صورة / PDF)',
    pasteText: en ? 'Paste invoice text' : 'لصق نص الفاتورة',
    pasteHelp: en
      ? 'Paste the invoice text as it is (from a PDF reader or a message). This path works without an image-reading service.'
      : 'الصق نص الفاتورة كما هو (من قارئ PDF أو من رسالة). هذا هو المسار الذي يعمل فعلياً بدون خدمة قراءة صور.',
    pastePlaceholder: en
      ? 'Supplier: Al Noor Co\nInvoice number: INV-7781\nItem  Qty  Price  Total\n...'
      : 'المورد: شركة النور\nرقم الفاتورة: INV-7781\nالصنف  الكمية  السعر  الإجمالي\n...',
    cancel: en ? 'Cancel' : 'إلغاء',
    analyzeText: en ? 'Read text' : 'تحليل النص',
    blockersLabel: en ? 'Blockers' : 'الموانع',
    warningsLabel: en ? 'Warnings' : 'التحذيرات',
    lineRef: (index: number) => (en ? `line ${index}` : `بند ${index}`),
    loadListFailed: en ? 'Could not load the document list.' : 'تعذر تحميل قائمة المستندات.',
    loadDocFailed: en ? 'Could not load the document.' : 'تعذر تحميل المستند.',
    fileTooLarge: en ? 'The maximum file size is 5 MB.' : 'الحد الأقصى للملف ٥ ميجابايت.',
    addPageFailed: en ? 'Could not add the page.' : 'تعذر إضافة الصفحة.',
    pageAdded: (page: number, lines: number) =>
      en
        ? `Page ${page} was added and ${lines} items were read. Any previous draft was discarded — review the blockers, then save a new draft.`
        : `أُضيفت الصفحة ${page} وقرأت ${lines} صنفاً. أُلغيت أي مسودة سابقة — راجع الموانع ثم احفظ مسودة جديدة.`,
    pageArchived: (page: number) =>
      en
        ? `Page ${page} was saved for the archive, but no items or data were read. The data and the draft are unchanged.`
        : `حُفظت الصفحة ${page} للأرشيف، لكن لم يُقرأ منها أي صنف أو بيانات. لم تتغير البيانات ولا المسودة.`,
    addPageNetwork: en ? 'Connection error while adding the page.' : 'خطأ في الاتصال أثناء إضافة الصفحة.',
    uploadFailed: en ? 'Could not upload the file.' : 'تعذر رفع الملف.',
    savedUnread: en
      ? 'The file was saved but not read. Check the blockers below — image reading is not connected in this environment.'
      : 'تم حفظ الملف لكن لم يتم قراءته. راجع الموانع بالأسفل — قراءة الصور غير مربوطة في هذا التشغيل.',
    analyzed: en ? 'The file was read. Review the data and blockers before saving a draft.' : 'تم تحليل الملف. راجع البيانات والموانع قبل حفظ المسودة.',
    uploadNetwork: en ? 'Connection error while uploading the file.' : 'خطأ في الاتصال أثناء رفع الملف.',
    noCorrections: en ? 'There are no corrections to save.' : 'لا توجد تصحيحات لحفظها.',
    saveCorrectionsFailed: en ? 'Could not save the corrections.' : 'تعذر حفظ التصحيحات.',
    correctionsSavedInvalidated: (applied: number) =>
      en
        ? `Saved ${applied} corrections. The previous draft was discarded because the numbers changed — save a new draft before receiving.`
        : `تم حفظ ${applied} تصحيح. أُبطلت المسودة السابقة لأن الأرقام تغيّرت — احفظ مسودة جديدة قبل الاستلام.`,
    correctionsSaved: (applied: number, blockers: number) =>
      en
        ? `Saved ${applied} corrections. Remaining blockers: ${blockers}.`
        : `تم حفظ ${applied} تصحيح. الموانع المتبقية: ${blockers}.`,
    draftFailed: en ? 'The draft was not created.' : 'لم يتم إنشاء المسودة.',
    draftSaved: en ? 'Draft saved. Stock quantities did not change.' : 'تم حفظ المسودة. لم تتغير الكميات في المخزن.',
    receiveFailed: en ? 'The invoice was not received.' : 'لم يتم استلام الفاتورة.',
    received: (invoiceNumber: string) =>
      en
        ? `Invoice ${invoiceNumber} was posted and stock was updated once.`
        : `تم ترحيل الفاتورة ${invoiceNumber} وتحديث المخزون مرة واحدة.`,
    title: en ? 'Import invoices and documents' : 'استيراد الفواتير والمستندات',
    subtitle: en
      ? 'Upload an image or an Excel file, compare what the system read with the original, then save a draft. Stock does not change until you receive the invoice.'
      : 'ارفع صورة أو ملف Excel، راجع ما قرأه النظام مقابل الأصل، ثم احفظ مسودة. لا يتغير المخزون إلا بعد الاستلام.',
    refresh: en ? 'Refresh' : 'تحديث',
    close: en ? 'Close' : 'إغلاق',
    addDocument: en ? 'Add a document' : 'إضافة مستند',
    capability: en
      ? 'Working now: Excel/CSV files and pasted invoice text. Image and PDF reading need a document-reading service that is not connected in this environment — the file will be saved and that will be shown plainly.'
      : 'يعمل الآن: ملفات Excel/CSV ونص الفاتورة. قراءة الصور و PDF تحتاج خدمة قراءة مستندات غير مربوطة في هذا التشغيل — سيتم حفظ الملف وإظهار ذلك بصراحة.',
    documents: en ? 'Documents' : 'المستندات',
    emptyTitle: en ? 'No documents' : 'لا توجد مستندات',
    emptyDescription: en ? 'Upload the first invoice above.' : 'ارفع أول فاتورة من الأعلى.',
    noNumber: en ? 'No number' : 'بدون رقم',
    blockerCount: (count: number) => (en ? `${count} blocker${count === 1 ? '' : 's'}` : `${count} مانع`),
    pickTitle: en ? 'Choose a document to review' : 'اختر مستنداً للمراجعة',
    pickDescription: en
      ? 'Choose a document from the list, or upload a new invoice. The original will appear here next to what the system read.'
      : 'اختر مستنداً من القائمة، أو ارفع فاتورة جديدة، وستظهر هنا صورة الأصل بجانب البيانات التي قرأها النظام.',
    pickHint: en ? 'Uploaded documents appear in the list.' : 'المستندات المرفوعة تظهر في القائمة على اليمين.',
    original: en ? 'Original' : 'الأصل',
    openNew: en ? 'Open in a new window' : 'فتح في نافذة جديدة',
    imageAlt: en ? 'Original invoice image' : 'صورة الفاتورة الأصلية',
    fileTitle: en ? 'Original invoice file' : 'ملف الفاتورة الأصلي',
    noPreview: en ? 'No preview is available for this file.' : 'لا تتوفر معاينة لهذا الملف.',
    kilobytes: en ? 'KB' : 'كيلوبايت',
    extraPages: (count: number) => (en ? `+${count} page${count === 1 ? '' : 's'}` : `+${count} صفحة`),
    addPage: en ? 'Add a page to the same invoice' : 'إضافة صفحة لنفس الفاتورة',
    pageLabel: (page: number, fileName: string) => (en ? `Page ${page} · ${fileName}` : `صفحة ${page} · ${fileName}`),
    open: en ? 'Open' : 'فتح',
    extracted: en ? 'What the system read' : 'ما قرأه النظام',
    supplier: en ? 'Supplier' : 'المورد',
    invoiceNumber: en ? 'Invoice number' : 'رقم الفاتورة',
    date: en ? 'Date' : 'التاريخ',
    provider: en ? 'Read from' : 'مصدر القراءة',
    unread: en ? 'Not read' : 'غير مقروء',
    nothingExtracted: en
      ? 'No data was extracted from this file. Upload an Excel file or paste the invoice text.'
      : 'لم يتم استخراج بيانات من هذا الملف. ارفع ملف Excel أو الصق نص الفاتورة.',
    lines: (count: number) => (en ? `Lines (${count})` : `البنود (${count})`),
    piecesPosted: en ? 'The final quantity in pieces is what will be posted' : 'الكمية النهائية بالقطع هي ما سيُرحَّل',
    asPrinted: en ? 'As printed' : 'كما في الأصل',
    item: en ? 'Item' : 'الصنف',
    quantityPieces: en ? 'Quantity (pieces)' : 'الكمية (قطع)',
    unitPrice: en ? 'Unit price' : 'سعر القطعة',
    printedTotal: en ? 'Printed total' : 'إجمالي مطبوع',
    correction: en ? 'Correction' : 'تصحيح',
    noDescription: en ? 'No description' : 'بلا وصف',
    chooseItemAria: (index: number) => (en ? `Choose the item for line ${index}` : `اختيار الصنف للبند ${index}`),
    chooseItem: en ? '— Choose item —' : '— اختر الصنف —',
    quantityUnread: en ? 'Not read' : 'غير مقروءة',
    quantityAria: (index: number) => (en ? `Correct the quantity for line ${index}` : `تصحيح كمية البند ${index}`),
    piece: en ? 'pieces' : 'قطعة',
    saveCorrections: en ? 'Save corrections' : 'حفظ التصحيحات',
    blockersTitle: (count: number) => (en ? `Blockers (${count})` : `الموانع (${count})`),
    noBlockers: en ? 'No blockers.' : 'لا توجد موانع.',
    warningsTitle: (count: number) => (en ? `Warnings (${count})` : `التحذيرات (${count})`),
    arithmeticOk: en ? 'Invoice arithmetic is consistent' : 'حساب الفاتورة متسق',
    arithmeticBad: en ? 'Invoice arithmetic is inconsistent — check the numbers' : 'حساب الفاتورة غير متسق — راجع الأرقام',
    arithmeticLines: (lines: string) =>
      en
        ? `Lines ${lines} do not satisfy quantity × price = total.`
        : `السطور ${lines} لا يتحقق فيها الكمية × السعر = الإجمالي.`,
    arithmeticSum: en ? 'The line sum does not equal the printed total.' : 'مجموع السطور لا يساوي الإجمالي المطبوع.',
    arithmeticNoAuto: en
      ? 'No number was changed automatically — correct what you read from the image.'
      : 'لم يُعدَّل أي رقم تلقائياً — صحّح ما قرأته أنت من الصورة.',
    totalsAria: en ? 'Total comparison' : 'مقارنة الإجماليات',
    printedOnPaper: en ? 'Total printed on the paper' : 'إجمالي مطبوع على الورق',
    computed: en ? 'Computed internally (this is what will be posted)' : 'المحسوب داخلياً (هو ما سيُرحَّل)',
    difference: en ? 'Difference' : 'الفرق',
    noCurrentDraft: en
      ? 'There is no current draft. Saving a draft does not change stock.'
      : 'لا توجد مسودة حالية. حفظ المسودة لا يغيّر المخزون.',
    noDraftYet: en ? 'There is no draft yet. Saving a draft does not change stock.' : 'لا توجد مسودة بعد. حفظ المسودة لا يغيّر المخزون.',
    saveDraft: en ? 'Save draft (stock unchanged)' : 'حفظ مسودة (بدون تغيير المخزون)',
    posted: en ? 'Received' : 'تم الاستلام',
    receive: en ? 'Receive and post invoice' : 'استلام وترحيل الفاتورة',
    adminOnly: en
      ? 'Receiving is available to the owner and admin only. You can still review and save a draft.'
      : 'الاستلام متاح للمالك والمدير فقط. يمكنك المراجعة وحفظ المسودة.',
    working: en ? 'Working…' : 'جارٍ التنفيذ…',

    // ---- header corrections (Phase 6) -------------------------------------
    editHeader: {
      supplier: en ? 'Supplier name' : 'اسم المورد',
      invoiceNumber: en ? 'Invoice number' : 'رقم الفاتورة',
      date: en ? 'Date (yyyy-mm-dd)' : 'التاريخ (سنة-شهر-يوم)',
    },
    saveHeader: en ? 'Save header corrections' : 'حفظ تصحيحات البيانات',
    headerSaved: en ? 'Header corrections saved.' : 'تم حفظ تصحيحات البيانات.',
    headerInvalidDate: en
      ? 'That date is not valid. Use yyyy-mm-dd, for example 2026-12-01.'
      : 'التاريخ غير صالح. استخدم صيغة سنة-شهر-يوم مثل 2026-12-01.',

    // ---- how the page was read (Phase 6) ----------------------------------
    readMethod: en ? 'How this page was read' : 'طريقة قراءة الصفحة',
    readAsTable: en ? 'As a column table' : 'كجدول أعمدة',
    readAsReceipt: en ? 'As a single-column receipt' : 'كإيصال بعمود واحد',
    readColumns: (roles: string) => (en ? `Columns recognised: ${roles}` : `الأعمدة التي تم التعرف عليها: ${roles}`),
    readUnknownColumns: (names: string) =>
      en ? `Columns not recognised: ${names}` : `أعمدة لم يتم التعرف عليها: ${names}`,
    readWrapped: (count: number) =>
      en
        ? `${count} wrapped line${count === 1 ? '' : 's'} attached to the item above`
        : `${count} سطر ملتف تم ضمه للصنف الذي فوقه`,
    readUnplaced: (rows: string) =>
      en
        ? `Values that fitted no column and were NOT used: ${rows}`
        : `قيم لم تناسب أي عمود ولم تُستخدم: ${rows}`,
    readSkipped: (rows: string) => (en ? `Rows read but not used as items: ${rows}` : `سطور تمت قراءتها ولم تُستخدم كبنود: ${rows}`),
    readNothingSkipped: en ? 'Every row produced an item.' : 'كل سطر أنتج بنداً.',
    readLabelsWithoutValue: (names: string) =>
      en ? `Fields printed with no readable value: ${names}` : `حقول مطبوعة بدون قيمة مقروءة: ${names}`,
    readMethodUnknown: en
      ? 'This document was read before read reports were recorded, so the method is not known.'
      : 'هذا المستند قُرئ قبل تسجيل طريقة القراءة، لذا الطريقة غير معروفة.',

    // ---- what the document printed, next to what will be posted (Phase 6) --
    printedTax: en ? 'VAT printed on the paper' : 'الضريبة المطبوعة على الورق',
    lineBasis: en ? 'Total basis' : 'أساس الإجمالي',
    basisNet: en ? 'as printed, no VAT' : 'كما هو، بدون ضريبة',
    basisPlusTax: en ? 'plus VAT' : 'زائد الضريبة',
    basisLessDiscount: en ? 'after discount' : 'بعد الخصم',
    basisLessDiscountPlusTax: en ? 'after discount, plus VAT' : 'بعد الخصم، زائد الضريبة',
    basisUnresolved: en ? 'not determined' : 'غير محدد',
    discountRate: en ? 'Discount %' : 'نسبة الخصم',
    taxRate: en ? 'VAT %' : 'نسبة الضريبة',
    viewOriginal: en ? 'View original' : 'عرض الأصل',
    viewOriginalHint: en
      ? 'Compare the image with the numbers before approving.'
      : 'قارن الصورة بالأرقام قبل الموافقة.',
  };
}
