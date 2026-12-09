import type { Locale } from './dictionary';

const FMCG_AR = [
  'بسكويت وكيك',
  'مقرمشات وشيبسي',
  'شوكولاتة وحلويات',
  'مشروبات وعصائر',
  'ألبان وجبن',
  'زيوت وسمن',
  'شاي وبن ومشروبات ساخنة',
  'بقوليات ومعلبات',
  'منظفات وعناية منزلية',
  'أخرى',
];

const FMCG_EN: Record<string, string> = {
  'بسكويت وكيك': 'Biscuits & cakes',
  'مقرمشات وشيبسي': 'Snacks & chips',
  'شوكولاتة وحلويات': 'Chocolate & sweets',
  'مشروبات وعصائر': 'Drinks & juices',
  'ألبان وجبن': 'Dairy & cheese',
  'زيوت وسمن': 'Oils & ghee',
  'شاي وبن ومشروبات ساخنة': 'Tea, coffee & hot drinks',
  'بقوليات ومعلبات': 'Legumes & canned',
  'منظفات وعناية منزلية': 'Cleaning & home care',
  'أخرى': 'Other',
};

export function quickProductCategories(locale: Locale): { value: string; label: string }[] {
  return FMCG_AR.map(value => ({
    value,
    label: locale === 'en' ? FMCG_EN[value] : value,
  }));
}

export function quickProductModalCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    unitPiece: en ? 'Piece' : 'قطعة',
    carton: en ? 'Carton' : 'كرتونة',
    generalBrand: en ? 'General' : 'عام',
    mainWarehouse: en ? 'Main warehouse' : 'المخزن الرئيسي',
    errName: en ? 'Product name is required' : 'اسم الصنف مطلوب',
    errSku: en ? 'SKU code is required' : 'كود الصنف (SKU) مطلوب',
    errNegative: en ? 'Prices cannot be negative' : 'الأسعار لا يمكن أن تكون سالبة',
    errPack: en ? 'Pieces per carton must be a whole number of at least 1' : 'عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1',
    errSalePrice: en ? 'Enter a consumer sale price before selling this product' : 'أدخل سعر بيع المستهلك قبل إنشاء الصنف وبيعه',
    errSave: en ? 'Could not save the product to the database' : 'فشل تسجيل الصنف في قاعدة البيانات',
    errGeneric: en ? 'An error occurred while saving the product' : 'حدث خطأ أثناء حفظ الصنف',
    toastCreated: (name: string) =>
      en ? `«${name}» was created and selected` : `تم إنشاء الصنف «${name}» واختياره بنجاح!`,
    title: en ? 'Create new product in the database' : 'إنشاء بطاقة صنف جديد في قاعدة البيانات',
    subtitle: en
      ? 'The product is saved permanently and added to the active invoice line'
      : 'سيتم حفظ الصنف بشكل دائم وإدراجه فوراً في سطر الفاتورة النشط',
    closeAria: en ? 'Close dialog' : 'إغلاق النافذة',
    labelName: en ? 'Trade name' : 'اسم الصنف التجاري',
    namePlaceholder: en ? 'e.g. Crunchy cheese chips 75 g' : 'مثال: شيبسي كرانشي جبنة متبلة 75 جم',
    labelSku: en ? 'SKU code' : 'كود الصنف (SKU)',
    genSku: en ? 'Generate code' : 'توليد كود تلقائي',
    labelBarcode: en ? 'International barcode (optional)' : 'الباركود الدولي (اختياري)',
    barcodePlaceholder: en ? 'e.g. 6223001234567' : 'مثال: 6223001234567',
    labelBrand: en ? 'Company / brand' : 'الشركة / العلامة التجارية',
    brandPlaceholder: en ? 'Pick or type company name' : 'اختر أو اكتب اسم الشركة',
    labelCategory: en ? 'Category' : 'التصنيف',
    packSection: en ? 'Pack conversion (carton & piece)' : 'معامل التحويل ووحدات التعبئة (الكرتونة والقطعة)',
    labelBaseUnit: en ? 'Base inventory unit' : 'الوحدة الأساسية في المخزن',
    labelPackSize: en ? 'Pieces per carton (U_pack)' : 'عدد القطع بالكرتونة (U_pack)',
    labelReorder: en ? 'Reorder threshold (pieces)' : 'حد إعادة الطلب (قطعة)',
    purchaseSection: en ? 'Purchase prices (cost)' : 'أسعار الشراء (التكلفة)',
    piecePurchase: en ? 'Piece purchase price (EGP)' : 'سعر شراء القطعة (ج.م)',
    cartonPurchase: (n: number) =>
      en ? `Carton purchase (${n} pieces)` : `سعر شراء الكرتونة (${n} قطعة)`,
    saleSection: en ? 'Target sale prices' : 'أسعار البيع المستهدفة',
    pieceSale: en ? 'Piece sale price (EGP)' : 'سعر بيع القطعة (ج.م)',
    cartonSale: (n: number) => (en ? `Carton sale (${n} pieces)` : `سعر بيع الكرتونة (${n} قطعة)`),
    saving: en ? 'Saving to database...' : 'جاري الحفظ في قاعدة البيانات...',
    submit: en ? 'Save product and add to invoice' : 'حفظ الصنف وإدراجه في الفاتورة',
  };
}