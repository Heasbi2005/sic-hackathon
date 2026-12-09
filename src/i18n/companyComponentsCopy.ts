import type { Locale } from './dictionary';

export function companyComponentsCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    quickAddDefaultTitle: en ? 'Add company / supplier' : 'إضافة شركة / مورد جديد',
    cancelCloseTitle: en ? 'Cancel and close' : 'إلغاء وإغلاق',
    cancelCloseAria: en ? 'Cancel and close' : 'إلغاء وإغلاق',
    labelName: en ? 'Company / supplier name' : 'اسم الشركة / المورد',
    namePlaceholder: en ? 'e.g. Abour Land or Edita' : 'مثال: شركة عبور لاند أو إيديتا',
    saving: en ? 'Saving...' : 'جاري الحفظ...',
    saveCompany: en ? 'Save company' : 'حفظ الشركة',
    errName: en ? 'Please enter the company / supplier name' : 'يرجى كتابة اسم الشركة / المورد',
    errSave: en ? 'An error occurred while saving the company' : 'حدث خطأ أثناء حفظ الشركة',
    hideOptional: en ? 'Hide rep & phone details' : 'إخفاء بيانات المندوب والهاتف',
    showOptional: en ? 'Add rep & phone (optional)' : 'إضافة بيانات المندوب والهاتف (اختياري)',
    labelContact: en ? 'Sales rep name' : 'اسم المندوب',
    contactPlaceholder: en ? 'Distribution contact' : 'اسم مسؤول التوزيع',
    labelPhone: en ? 'Phone' : 'رقم الهاتف',
    labelNotes: en ? 'Quick notes' : 'ملاحظات سريعة',
    notesPlaceholder: en ? 'Product lines, route, visit schedule...' : 'أصناف الشركة، خط السير، مواعيد الزيارة...',

    selectPlaceholder: en ? 'Search by company name or pick from the list...' : 'ابحث باسم الشركة أو اختر من القائمة...',
    clearSearchTitle: en ? 'Clear search' : 'مسح البحث',
    searchResults: (n: number) => (en ? `Search results (${n})` : `نتائج البحث (${n})`),
    allCompanies: (n: number) => (en ? `All companies (${n})` : `جميع الشركات المسجلة (${n})`),
    addNewCompany: en ? 'Add new company' : 'إضافة شركة جديدة',
    noMatch: (q: string) => (en ? `No company matches «${q}»` : `لا توجد شركة مطابقة لـ «${q}»`),
    addAsNew: (q: string) => (en ? `Add «${q}» as new company` : `إضافة «${q}» كشركة جديدة`),
  };
}