import type { Locale } from './dictionary';

const DEFAULT_FOOTER_AR = 'البضاعة المباعة ترد وتستبدل طبقاً للشروط';
const DEFAULT_FOOTER_EN =
  'Sold goods may be returned and exchanged subject to the stated terms.';

export const DEFAULT_CATEGORIES_AR = ['مقرمشات', 'مشروبات', 'ألبان', 'شوكولاتة وبسكويت', 'سلع غذائية'];
export const DEFAULT_CATEGORIES_EN = ['Snacks', 'Beverages', 'Dairy', 'Chocolate & biscuits', 'Grocery'];

export const DEFAULT_UNITS_AR = ['قطعة', 'باكت', 'كرتونة', 'عبوة', 'كيلو'];
export const DEFAULT_UNITS_EN = ['Piece', 'Pack', 'Carton', 'Unit', 'Kilo'];

export function settingsCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    defaultFooterNote: en ? DEFAULT_FOOTER_EN : DEFAULT_FOOTER_AR,
    defaultCategories: en ? DEFAULT_CATEGORIES_EN : DEFAULT_CATEGORIES_AR,
    defaultUnits: en ? DEFAULT_UNITS_EN : DEFAULT_UNITS_AR,
    defaultCurrencySymbol: en ? 'EGP' : 'ج.م',
    toastBusinessSaved: en ? 'Business details saved.' : 'تم حفظ بيانات المنشأة',
    toastCatalogSaved: en ? 'Categories and units saved.' : 'تم حفظ التصنيفات والوحدات',
    toastOpeningInvalid: en
      ? 'Enter a non-negative amount and a valid date.'
      : 'أدخل مبلغاً غير سالب وتاريخاً صحيحاً',
    toastOpeningSaved: en ? 'Treasury opening balance updated.' : 'تم تحديث الرصيد الافتتاحي للخزينة',
    toastPrintingSaved: en ? 'Printing and invoice settings saved.' : 'تم حفظ إعدادات الطباعة والفواتير',
    toastPreferencesSaved: en ? 'Preferences saved.' : 'تم حفظ التفضيلات',
    toastBackupDownloaded: en ? 'Backup downloaded.' : 'تم تنزيل النسخة الاحتياطية',
    fieldStoreName: en ? 'Business name' : 'اسم المنشأة',
    fieldCurrency: en ? 'Currency symbol' : 'رمز العملة',
    fieldPhone: en ? 'Phone' : 'رقم الهاتف',
    fieldAddress: en ? 'Address' : 'العنوان',
    fieldCommercialReg: en ? 'Commercial registration' : 'السجل التجاري',
    fieldTaxId: en ? 'Tax ID' : 'البطاقة الضريبية',
    usersAdminOnly: en
      ? 'User management is available to the system administrator only.'
      : 'إدارة المستخدمين متاحة لمدير النظام فقط.',
    categoriesHeading: en ? 'Item categories' : 'تصنيفات الأصناف',
    deleteCategoryAria: (name: string) => (en ? `Remove ${name}` : `حذف ${name}`),
    newCategoryPlaceholder: en ? 'New category…' : 'تصنيف جديد...',
    unitsHeading: en ? 'Units of measure' : 'وحدات القياس',
    deleteUnitAria: (name: string) => (en ? `Remove ${name}` : `حذف ${name}`),
    newUnitPlaceholder: en ? 'New unit…' : 'وحدة جديدة...',
    add: en ? 'Add' : 'إضافة',
    openingAmountLabel: (currency: string) =>
      en ? `Opening balance amount (${currency})` : `قيمة الرصيد الافتتاحي (${currency})`,
    openingDateLabel: en ? 'As of date' : 'بتاريخ',
    printProfileLabel: en ? 'Default print size' : 'مقاس الطباعة الافتراضي',
    printA4: en ? 'A4 (standard document)' : 'A4 (مستند قياسي)',
    printThermal80: en ? 'Thermal 80mm (receipt)' : 'حراري 80mm (إيصال)',
    printThermal58: en ? 'Thermal 58mm (receipt)' : 'حراري 58mm (إيصال)',
    printWide: en ? 'Wide landscape' : 'عريض أفقي',
    footerNoteLabel: en ? 'Invoice footer text' : 'نص تذييل الفاتورة',
    showTaxRegLabel: en
      ? 'Show commercial registration and tax ID on invoices'
      : 'إظهار السجل التجاري والبطاقة الضريبية على الفاتورة',
    soundAlertsHeading: en ? 'Sound alerts for stock shortages' : 'التنبيهات الصوتية للنواقص',
    soundOn: en ? 'On' : 'مفعّل',
    soundOff: en ? 'Muted' : 'صامت',
    expiryAlertDaysLabel: en ? 'Start expiry alert before (days)' : 'بدء تنبيه الصلاحية قبل (يوم)',
    backupHeading: en ? 'Backup' : 'النسخ الاحتياطي',
    downloadJson: en ? 'Download JSON' : 'تنزيل JSON',
  };
}