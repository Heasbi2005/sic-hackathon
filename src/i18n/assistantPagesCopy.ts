import type { Locale } from './dictionary';

/** Server requires this exact confirmation phrase regardless of UI locale. */
export const MAINTENANCE_CONFIRM_PHRASE = 'تصفير النظام';

export function maintenanceCopy(locale: Locale) {
  const en = locale === 'en';
  const countLabelsEn: Record<string, string> = {
    products: 'Items',
    companies: 'Companies',
    suppliers: 'Suppliers',
    delegates: 'Delegates',
    purchaseInvoices: 'Receiving invoices',
    stockOutInvoices: 'Sales invoices',
    returns: 'Returns',
    movements: 'Stock movements',
    paymentVouchers: 'Payment vouchers',
    inventoryAudits: 'Stock counts',
    financialEntries: 'Financial entries',
  };
  const countLabelsAr: Record<string, string> = {
    products: 'الأصناف',
    companies: 'الشركات',
    suppliers: 'الموردون',
    delegates: 'المندوبون',
    purchaseInvoices: 'فواتير الاستلام',
    stockOutInvoices: 'فواتير البيع',
    returns: 'المرتجعات',
    movements: 'حركات المخزون',
    paymentVouchers: 'سندات الدفع',
    inventoryAudits: 'الجرد المخزني',
    financialEntries: 'القيود المالية',
  };
  return {
    countLabel: (key: string) => (en ? countLabelsEn[key] : countLabelsAr[key]) || key,
    loadSummaryFailed: en
      ? 'Could not load the system data summary.'
      : 'تعذر تحميل ملخص بيانات النظام.',
    resetFailed: en ? 'Could not complete the reset.' : 'تعذر تنفيذ التصفير.',
    title: en ? 'Production instance maintenance' : 'صيانة نسخة الإنتاج',
    subtitleUsers: (store: string, count: number | string) =>
      en ? `${store} · Users: ${count}` : `${store} · المستخدمون: ${count}`,
    cleanSlateHeading: en ? 'Prepare a clean handover instance' : 'تجهيز نسخة نظيفة للتسليم',
    cleanSlateBody: en
      ? 'A full backup will be saved to Google Drive, then operational data will be cleared while keeping the owner account and settings.'
      : 'سيتم حفظ نسخة احتياطية كاملة على Google Drive ثم مسح بيانات التشغيل مع الإبقاء على حساب المالك والإعدادات.',
    confirmLabel: en
      ? `To confirm, type: ${MAINTENANCE_CONFIRM_PHRASE}`
      : 'للتأكيد اكتب: تصفير النظام',
    resetBusy: en ? 'Creating backup and resetting…' : 'جارٍ إنشاء النسخة الاحتياطية والتصفير…',
    resetButton: en ? 'Back up then reset' : 'إنشاء نسخة احتياطية ثم التصفير',
    successHeading: en ? 'Reset completed' : 'تم التصفير بنجاح',
    successBody: (users: number, backupName: string) =>
      en
        ? `Kept ${users} user(s) and created backup: ${backupName}`
        : `تم الحفاظ على ${users} مستخدم وإنشاء النسخة: ${backupName}`,
    openBackup: en ? 'Open backup' : 'فتح النسخة الاحتياطية',
  };
}

export function sharedComponentsCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    statusPill: {
      confirmed: en ? 'Confirmed' : 'مؤكد',
      closed: en ? 'Closed' : 'مغلق',
      pending: en ? 'Under review' : 'قيد المراجعة',
      cancelled: en ? 'Cancelled' : 'ملغي',
      draft: en ? 'Draft' : 'مسودة',
    },
    confirmDelete: {
      itemTypeDefault: en ? 'this item' : 'العنصر',
      titleDefault: en ? 'Confirm permanent deletion' : 'تأكيد الحذف النهائي',
      confirmDefault: en ? 'Delete permanently' : 'حذف نهائي',
      loadingDefault: en ? 'Deleting…' : 'جارٍ الحذف...',
      fallbackDescription: (itemType: string, name?: string) => {
        const quoted = name ? ` «${name}»` : '';
        return en
          ? `Delete ${itemType}${quoted}? This cannot be undone.`
          : `هل تريد حذف ${itemType}${quoted}؟ لا يمكن التراجع عن هذا الإجراء.`;
      },
    },
    driveAttachments: {
      loadFailed: en ? 'Could not load attachments.' : 'تعذر تحميل المرفقات.',
      fileTooLarge: en ? 'Maximum file size is 5 MB.' : 'الحد الأقصى للملف ٥ ميجابايت.',
      uploadFailed: en ? 'Could not upload the file.' : 'تعذر رفع الملف.',
      uploadSuccess: en
        ? 'File saved to cloud storage and linked to the record.'
        : 'تم حفظ الملف في التخزين السحابي وربطه بالسجل.',
      deleteSuccess: en ? 'File removed from storage.' : 'تم حذف الملف من التخزين.',
      deleteFailed: en ? 'Could not delete the file.' : 'تعذر حذف الملف.',
      heading: en ? 'Cloud storage attachments' : 'مرفقات التخزين السحابي',
      fileLabel: en
        ? 'File (PDF, image, CSV or Excel — up to 5 MB)'
        : 'الملف (PDF، صورة، CSV أو Excel — حتى ٥ ميجابايت)',
      linkProductLabel: en ? 'Link to item (optional)' : 'ربط بصنف (اختياري)',
      generalAttachment: en ? 'General attachment' : 'مرفق عام',
      uploading: en ? 'Uploading…' : 'جارٍ الرفع...',
      uploadButton: en ? 'Upload file' : 'رفع الملف',
      empty: en ? 'No saved attachments yet.' : 'لا توجد مرفقات محفوظة بعد.',
      deleteFile: en ? 'Delete file' : 'حذف الملف',
      deleteAria: (name: string) => (en ? `Delete ${name}` : `حذف ${name}`),
      deleteTitle: en ? 'Delete file' : 'حذف الملف',
      deleteDescription: (name: string) =>
        en
          ? `«${name}» will be removed from cloud storage.`
          : `سيتم حذف «${name}» من التخزين السحابي.`,
      confirmDelete: en ? 'Delete' : 'حذف',
    },
    entryGrid: {
      qtyAbbr: en ? 'qty' : 'ق',
      pasteInserted: (matched: number, unmatched: number, sampleList: string[]) => {
        if (unmatched <= 0) {
          return en ? `Inserted ${matched} row(s)` : `تم إدراج ${matched} سطر`;
        }
        const sep = en ? ', ' : '، ';
        const samples = sampleList.slice(0, 3).join(sep);
        return en
          ? `Inserted ${matched} row(s) · ${unmatched} not matched: ${samples}`
          : `تم إدراج ${matched} سطر · لم يتم مطابقة ${unmatched}: ${samples}`;
      },
      deleteRowAria: en ? 'Delete row' : 'حذف السطر',
    },
    dataFixDialog: {
      saveFailed: en ? 'Could not save the data.' : 'تعذر حفظ البيانات.',
      connectionFailed: en
        ? 'Could not reach the server — changes were not saved. Try again.'
        : 'تعذر الاتصال بالخادم — لم يتم الحفظ. حاول مرة أخرى.',
      title: en ? 'Complete item data' : 'استكمال بيانات الصنف',
      saving: en ? 'Saving…' : 'جارٍ الحفظ…',
      save: en ? 'Save' : 'حفظ',
      cancel: en ? 'Cancel' : 'إلغاء',
      currencySuffix: en ? 'EGP' : 'ج.م',
      footnote: en
        ? 'Saving updates only the item card. Then tap Recalculate so previously blocked recommendations can appear.'
        : 'الحفظ يحدّث بطاقة الصنف فقط. بعدها اضغط «إعادة حساب» لتظهر التوصيات التي كانت محجوبة.',
    },
    bulkFixDialog: {
      saveFailed: en ? 'Could not save.' : 'تعذر الحفظ.',
      connectionFailed: en ? 'Could not reach the server.' : 'تعذر الاتصال بالخادم.',
      title: en ? 'Complete item data' : 'استكمال بيانات الأصناف',
      descriptionOne: en ? 'One item needs data' : 'صنف واحد يحتاج بيانات',
      descriptionMany: (n: number) =>
        en ? `${n} items need data — fill only what you need` : `${n} أصناف تحتاج بيانات — املأ ما تحتاجه فقط`,
      progress: (done: number, total: number, invalid: number) => {
        const base = en ? `${done} of ${total} ready` : `${done} من ${total} جاهز`;
        return invalid > 0
          ? `${base}${en ? ` · ${invalid} with errors` : ` · ${invalid} به خطأ`}`
          : base;
      },
      cancel: en ? 'Cancel' : 'إلغاء',
      saving: en ? 'Saving…' : 'جارٍ الحفظ…',
      save: en ? 'Save' : 'حفظ',
      saveN: (n: number) => (en ? `Save ${n} item(s)` : `حفظ ${n} صنف`),
      hint: en
        ? 'Each item has its own price and cost. Values are not copied between items automatically — use Copy if you want that yourself.'
        : 'كل صنف له سعره وتكلفته. لن ننسخ قيمة صنف إلى آخر تلقائياً — استخدم «نسخ» إن أردت ذلك بنفسك.',
      colProduct: en ? 'Item' : 'الصنف',
      colMissing: en ? 'Missing' : 'الناقص',
      colValue: en ? 'Value' : 'القيمة',
      salePrice: en ? 'Sale price' : 'سعر بيع',
      cost: en ? 'Cost' : 'تكلفة',
      salePlaceholder: en ? 'Sale price' : 'سعر البيع',
      costPlaceholder: en ? 'Purchase cost' : 'تكلفة الشراء',
      fieldAria: (product: string, fieldLabel: string) =>
        en ? `${product} — ${fieldLabel}` : `${product} — ${fieldLabel}`,
      copyTitle: en
        ? 'Copy this value to empty rows that need the same field'
        : 'نسخ هذه القيمة إلى الأصناف الفارغة التي تحتاج نفس الحقل',
      footnote: en
        ? 'Blank rows are not saved — only what you filled in is saved. After saving, the plan is refreshed to show what was blocked.'
        : 'الصفوف الفارغة لن تُحفظ — يُحفظ ما ملأته فقط. بعد الحفظ تُعاد الخطة ليعرض ما كان محجوباً.',
    },
    invoiceUploadCard: {
      fileTooLarge: en
        ? 'The file is larger than 5 MB. Compress it or upload a simpler copy.'
        : 'الملف أكبر من ٥ ميجابايت. صغّر الملف أو ارفع نسخة أبسط.',
      uploadFailed: en ? 'Could not upload the file.' : 'تعذر رفع الملف.',
      missingDocId: en
        ? 'Upload succeeded but no document ID was returned. Try again.'
        : 'تم الرفع لكن لم يصل رقم المستند. حاول مرة أخرى.',
      savedNotRead: en
        ? 'The file was saved but could not be read. Open review for the reason, or upload Excel and paste the text.'
        : 'تم حفظ الملف لكن لم تتم قراءته. افتح المراجعة لترى السبب، أو ارفع نسخة Excel وألصق النص.',
      readSuccess: en
        ? 'Invoice read. Review lines before receiving — nothing is posted to stock until you confirm.'
        : 'تمت قراءة الفاتورة. راجع البنود قبل الاستلام — لن يُضاف أي مخزون قبل تأكيدك.',
      connectionFailed: en
        ? 'Could not reach the server — the file was not uploaded. Try again.'
        : 'تعذر الاتصال بالخادم — لم يُرفع الملف. حاول مرة أخرى.',
      visionUnavailable: en
        ? 'Reading photos and PDFs needs a document-reading service that is not connected in this environment. Upload Excel or CSV, or paste the invoice text below.'
        : 'قراءة الصور وملفات PDF تحتاج خدمة قراءة مستندات غير مربّطة بهذا التشغيل. ارفع ملف Excel أو CSV، أو ألصق نص الفاتورة بالأسفل.',
      typeUnsupported: en
        ? 'File type not supported. Allowed now: Excel, CSV, or TXT — or paste text.'
        : 'نوع الملف غير مدعوم. المسموح الآن: Excel أو CSV أو TXT — أو لصق النص.',
      heading: en ? 'Upload an invoice to read and add' : 'رفع فاتورة لقراءتها وإضافتها',
      subheading: en
        ? 'Upload a purchase invoice — the system reads the lines, and you review them before stock is updated.'
        : 'ارفع فاتورة شراء — يقرأ النظام البنود، وأنت تراجعها قبل أن تدخل المخزون.',
      busyTitle: en ? 'Uploading and reading the invoice…' : 'جارٍ رفع الفاتورة وقراءتها…',
      busyHint: en ? 'Do not close this page.' : 'لا تغلق الصفحة.',
      dropTitle: en ? 'Drop the invoice here' : 'اسحب الفاتورة هنا',
      dropHint: en ? 'Excel, CSV or TXT — up to 5 MB' : 'Excel أو CSV أو TXT — حتى ٥ ميجابايت',
      chooseFile: en ? 'Choose file' : 'اختيار ملف',
      pasteText: en ? 'Paste invoice text' : 'لصق نص الفاتورة',
      visionReadyHint: en
        ? 'Photo or PDF upload is available — the image is enhanced before reading, and uncertain lines are flagged for review.'
        : 'تصوير الفاتورة أو رفع PDF متاح — تُحسَّن الصورة تلقائياً قبل القراءة، وتُعلَّم السطور غير المؤكدة للمراجعة.',
      visionOffHint: en
        ? 'Photo or PDF: not available in this environment (document reading service not connected).'
        : 'تصوير الفاتورة أو رفع PDF: غير متاح في هذا التشغيل (خدمة قراءة المستندات غير مربّطة).',
      cameraTitleReady: en ? 'Photograph the invoice with the camera' : 'صوّر الفاتورة بالكاميرا',
      cameraTitleOff: en ? 'No reading engine is configured' : 'مفيش محرك قراءة مُعدّ',
      /**
       * A photo is readable when EITHER a server-side OCR engine or the vision
       * provider exists, so the "unavailable" message names both pieces instead of
       * calling only vision "not connected" — which became false and misleading once
       * a local engine could also read a photo.
       */
      visionUnavailableBoth: en
        ? 'Reading photos and PDFs needs an OCR engine on the server OR a document-reading service key, and neither is configured here. You can still upload Excel or CSV, or paste the invoice text below.'
        : 'قراءة الصور وملفات PDF محتاجة محرك قراءة على الخادم أو مفتاح خدمة قراءة مستندات، ومفيش أي منهم مُعدّ في هذا التشغيل. تقدر تكمّل الشغل برفع ملف Excel أو CSV، أو لصق نص الفاتورة بالأسفل.',
      visionReadyBoth: en
        ? 'Photo or PDF upload is available two ways — a local OCR read first, then the model if that is not enough. The image is straightened and evenly lit before reading.'
        : 'تصوير الفاتورة أو رفع PDF متاح بطريقتين — قراءة محلية بالقراءة الآلية، وقراءة بالنموذج لو الأولى ما كفتش. الصورة تُعدّل تلقائياً قبل القراءة.',
      visionReadyOcrOnly: en
        ? 'Photo or PDF upload is available through a local OCR engine — the image is straightened and evenly lit before reading.'
        : 'تصوير الفاتورة أو رفع PDF متاح عبر محرك قراءة محلي — الصورة تُعدّل تلقائياً (استقامة الميل وتسوية الإضاءة) قبل القراءة.',
      visionReadyVisionOnly: en
        ? 'Photo or PDF upload is available through the document-reading service — the image is enhanced before reading, and uncertain lines are flagged for review.'
        : 'تصوير الفاتورة أو رفع PDF متاح عبر خدمة قراءة المستندات — تُحسَّن الصورة تلقائياً قبل القراءة، وتُعلَّم السطور غير المؤكدة للمراجعة.',
      visionOffNoEngine: en
        ? 'Photo or PDF: not available in this environment (no OCR engine and no document-reading service configured).'
        : 'تصوير الفاتورة أو رفع PDF: غير متاح في هذا التشغيل (مفيش محرك قراءة ولا خدمة قراءة مستندات مربّطة).',
      imagePdf: en ? 'Image / PDF' : 'صورة / PDF',
      pasteHelp: en
        ? 'Paste the invoice text as-is. Works with text copied from a PDF reader or from a chat message.'
        : 'الصق نص الفاتورة كما هو. يعمل مع نص منسوخ من قارئ PDF أو من رسالة واتساب.',
      pastePlaceholder: en
        ? 'Supplier: Al Noor Co\nInvoice number: INV-7781\nItem  Qty  Price  Total\n...'
        : 'المورد: شركة النور\nرقم الفاتورة: INV-7781\nالصنف  الكمية  السعر  الإجمالي\n...',
      cancel: en ? 'Cancel' : 'إلغاء',
      analyzeText: en ? 'Read text' : 'تحليل النص',
      retry: en ? 'Retry' : 'إعادة المحاولة',
      openReview: en ? 'Open review' : 'افتح المراجعة',
    },
  };
}