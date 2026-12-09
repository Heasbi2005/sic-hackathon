import type { Locale } from './dictionary';

export function cameraLabel(locale: Locale, label: string, index: number): string {
  const en = locale === 'en';
  if (/\b(back|rear|environment)\b|خلفية/i.test(label)) {
    return en ? `Rear camera — ${label}` : `كاميرا خلفية — ${label}`;
  }
  if (/\b(front|user|selfie)\b|أمامية/i.test(label)) {
    return en ? `Front camera — ${label}` : `كاميرا أمامية — ${label}`;
  }
  if (/\b(external|usb)\b|خارجية/i.test(label)) {
    return en ? `External camera — ${label}` : `كاميرا خارجية — ${label}`;
  }
  if (/\b(integrated|built[ -]?in|internal)\b|مدمجة/i.test(label)) {
    return en ? `Built-in camera — ${label}` : `كاميرا مدمجة — ${label}`;
  }
  return label || (en ? `Camera ${index + 1}` : `كاميرا ${index + 1}`);
}

export function barcodeScannerCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultTitle: en ? 'Smart barcode & QR reader' : 'قارئ الباركود والـ QR الذكي',
    defaultSubtitle: en
      ? 'Supports Egyptian EAN-13, GS1 QR, expiry dates, and batches'
      : 'يدعم كود المنتجات المصرية EAN-13، والـ GS1 QR، وتواريخ الصلاحية والتشغيلات',
    gs1Badge: en ? 'GS1 smart' : 'الجيل الذكي GS1',
    muteOn: en ? 'Unmute' : 'تفعيل الصوت',
    muteOff: en ? 'Mute' : 'كتم الصوت',
    soundAria: en ? 'Sound control' : 'التحكم بالصوت',
    closeScanAria: en ? 'Close scanner' : 'إغلاق المسح',
    chooseCameraAria: en ? 'Choose camera' : 'اختيار الكاميرا',
    defaultCamera: en ? 'Browser default camera' : 'الكاميرا الافتراضية للمتصفح',
    pickCamera: en ? 'Choose a camera' : 'اختر كاميرا',
    continuous: en ? 'Fast continuous scan' : 'مسح متتابع سريع',
    aimHint: en ? 'Place the barcode or QR inside the green frame' : 'ضع الباركود أو الـ QR داخل الإطار الأخضر',
    restartCamera: en ? 'Restart camera' : 'إعادة تشغيل الكاميرا',
    errLookup: en ? 'Could not look up the barcode' : 'تعذر البحث عن الباركود',
    errPermission: en
      ? 'Camera permission was denied. Enable it in browser settings or enter the code manually.'
      : 'لم يتم السماح باستخدام الكاميرا. يرجى تفعيل إذن الكاميرا من إعدادات المتصفح أو إدخال كود الصنف يدوياً.',
    errHttps: en
      ? 'Camera requires a secure connection (HTTPS). Use manual entry below.'
      : 'تشغيل الكاميرا يتطلب اتصالاً آمناً (HTTPS) في المتصفحات الحديثة. يمكنك استخدام لوحة الإدخال اليدوي للباركود أدناه.',
    errNoCamera: en ? 'No camera found. Enter the barcode manually.' : 'تعذر العثور على كاميرا متصلة بالجهاز. يرجى كتابة الباركود يدوياً.',
    errStart: en ? 'Could not start the camera. Use manual entry below.' : 'تعذر بدء تشغيل الكاميرا حالياً. يرجى استخدام الإدخال اليدوي بالأسفل.',
    unknownProduct: en ? 'Product not in inventory' : 'صنف غير مسجل في المخزن حالياً',
    brandCategory: en ? 'Brand / category' : 'الماركة / الفئة',
    availableStock: en ? 'Available stock' : 'الرصيد المتاح',
    salePrice: en ? 'Sale price' : 'سعر البيع',
    currency: en ? 'EGP' : 'ج.م',
    batchLabel: en ? 'Batch' : 'رقم التشغيلة',
    expiryLabel: en ? 'Expiry' : 'تاريخ الصلاحية',
    productionLabel: en ? 'Production' : 'تاريخ الإنتاج',
    confirmUse: en ? 'Confirm and use product' : 'تأكيد واستخدام الصنف',
    addNewWithData: en ? 'Add as new product with data' : 'إضافة كصنف جديد بالبيانات',
    useCodeOnly: en ? 'Use code only' : 'استخدام الكود فقط',
    manualLabel: en ? 'Manual entry or USB laser scanner' : 'إدخال الباركود يدوياً أو بقارئ ليزر خارجي (USB)',
    pressEnter: en ? 'Press Enter after input' : 'اضغط Enter بعد الإدخال',
    manualPlaceholder: en ? 'e.g. 6221001010111 or paste GS1' : 'مثال: 6221001010111 أو الصق رمز GS1',
    search: en ? 'Look up' : 'بحث',
    footerHint: en ? 'Supports wireless and USB barcode readers' : 'يدعم قارئ الباركود اللاسلكي والـ USB المباشر',
    close: en ? 'Close' : 'إغلاق',
  };
}