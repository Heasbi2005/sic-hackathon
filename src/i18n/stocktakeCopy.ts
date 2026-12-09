import type { Locale } from './dictionary';
import type { AuditPeriodType } from '../types/inventory';

export function stocktakeCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    unitPiece: en ? 'Piece' : 'قطعة',
    pieceAbbr: en ? 'pc' : 'ق',
    cartonAbbr: en ? 'ctn' : 'ك',
    periodDaily: en ? 'Daily' : 'يومي',
    periodWeekly: en ? 'Weekly' : 'أسبوعي',
    periodMonthly: en ? 'Monthly' : 'شهري',
    periodCustom: en ? 'Custom' : 'مخصص',
    periodLabel: (type: AuditPeriodType) => {
      if (type === 'daily') return en ? 'Daily count' : 'جرد يومي';
      if (type === 'weekly') return en ? 'Weekly count' : 'جرد أسبوعي';
      if (type === 'monthly') return en ? 'Monthly count' : 'جرد شهري';
      return en ? 'Custom period' : 'فترة مخصصة';
    },
    draftTitle: (type: AuditPeriodType, date: string) => {
      const suffix = en ? ` — ${date}` : ` — ${date}`;
      if (type === 'daily') return (en ? 'Daily count' : 'محضر جرد يومي') + suffix;
      if (type === 'weekly') return (en ? 'Weekly count' : 'محضر جرد أسبوعي') + suffix;
      if (type === 'monthly') return (en ? 'Monthly count' : 'محضر جرد شهري') + suffix;
      return (en ? 'Custom count' : 'محضر جرد فترة مخصصة') + suffix;
    },
    dailyTitlePreset: (date: string) => (en ? `Daily count — ${date}` : `جرد يومي — ${date}`),
    scanMatched: (name: string, count: number) =>
      en
        ? `Matched «${name}»; count is now ${count}`
        : `تم مطابقة «${name}» وزيادة العد الفعلي إلى ${count}`,
    scanUnknown: (code: string) =>
      en
        ? `Code «${code}» does not match any line in this count sheet`
        : `الرمز «${code}» غير مطابق لأي صنف في المحضر الحالي`,

    pageTitle: en ? 'Physical count & balance match' : 'الجرد الفعلي ومطابقة الأرصدة',
    tabNew: en ? 'Start new count' : 'بدء جرد جديد',
    tabHistory: en ? 'Count records' : 'سجل المحاضر',
    saveDraft: en ? 'Save count sheet' : 'حفظ محضر الجرد',
    scanBarcode: en ? 'Scan barcode' : 'مسح باركود',
    printSheet: en ? 'Field count PDF' : 'كشف الحصر PDF',
    resetBalances: en ? 'Reset balances' : 'إعادة تعيين الأرصدة',
    refresh: en ? 'Refresh' : 'تحديث',

    kpiProducts: en ? 'Products counted' : 'الأصناف المجرودة',
    kpiCountedPieces: (n: number) => (en ? `${n} pieces counted` : `${n} قطعة معدودة`),
    kpiMatched: en ? 'Matched' : 'مطابق',
    kpiShortage: en ? 'Shortage' : 'عجز',
    kpiPieces: (n: number) => (en ? `${n} pieces` : `${n} قطعة`),
    kpiNetValue: en ? 'Net value variance' : 'صافي الفارق المالي',
    kpiSurplusItems: (n: number) => (en ? `${n} surplus SKU${n === 1 ? '' : 's'}` : `فائض ${n} صنف`),

    labelPeriod: en ? 'Count cycle' : 'نوع دورة الجرد',
    labelAuditDate: en ? 'Count date' : 'تاريخ الجرد',
    labelFrom: en ? 'From date' : 'من تاريخ',
    labelTo: en ? 'To date' : 'إلى تاريخ',
    labelTitle: en ? 'Sheet title' : 'عنوان المحضر',
    titlePlaceholder: (date: string) => (en ? `Count — ${date}` : `جرد — ${date}`),
    labelNotes: en ? 'Count notes' : 'ملاحظات الجرد',
    notesPlaceholder: en ? 'Optional notes...' : 'ملاحظات اختيارية...',
    searchPlaceholder: en ? 'Search name, SKU, or barcode...' : 'ابحث باسم الصنف، الكود، أو الباركود...',
    filterAll: (n: number) => (en ? `All (${n})` : `الكل (${n})`),
    filterDiscrepancies: (n: number) => (en ? `Variances (${n})` : `الفروقات (${n})`),
    filterShortage: (n: number) => (en ? `Shortage (${n})` : `عجز (${n})`),
    filterSurplus: (n: number) => (en ? `Surplus (${n})` : `فائض (${n})`),

    thProduct: en ? 'Product' : 'الصنف',
    thBook: en ? 'Book balance' : 'الرصيد الدفتري',
    thCount: en ? 'Actual count (ctn / pc)' : 'العد الفعلي (ك / ق)',
    thVariance: en ? 'Variance' : 'الفارق',
    thStatus: en ? 'Status' : 'الحالة',
    ariaCartons: en ? 'Cartons' : 'كراتين',
    ariaPieces: en ? 'Pieces' : 'قطع',
    phCarton: en ? 'c' : 'ك',
    phPiece: en ? 'p' : 'ق',
    notCounted: en ? 'Not counted' : 'لم يُعدّ',
    statusMatched: en ? 'Matched' : 'مطابق',
    statusSurplus: (n: number) => (en ? `Surplus (+${n})` : `فائض (+${n})`),
    statusShortage: (n: number) => (en ? `Shortage (${n})` : `عجز (${n})`),
    mobileBook: en ? 'Book' : 'الدفتري',
    mobileCartons: en ? 'Cartons' : 'كراتين',
    mobilePieces: en ? 'Pieces' : 'قطع',

    historyAll: en ? 'All' : 'الكل',
    colNumber: en ? 'Sheet no.' : 'رقم المحضر',
    colTitle: en ? 'Title' : 'العنوان',
    colDate: en ? 'Date' : 'التاريخ',
    colItems: en ? 'Items' : 'الأصناف',
    colShortage: en ? 'Shortage (pc)' : 'العجز (قطعة)',
    colSurplus: en ? 'Surplus (pc)' : 'الفائض (قطعة)',
    colNet: en ? 'Net variance · EGP' : 'صافي الفارق · ج.م',
    colStatus: en ? 'Status' : 'الحالة',
    statusConfirmed: en ? 'Confirmed' : 'معتمد',
    statusDraft: en ? 'Draft' : 'مسودة',
    summaryRecords: (n: number) => (en ? `${n} count sheet${n === 1 ? '' : 's'}` : `${n} محضر جرد`),
    actionView: en ? 'View details' : 'عرض التفاصيل',
    actionPdf: en ? 'Export PDF' : 'تصدير PDF',
    actionExcel: en ? 'Export Excel' : 'تصدير Excel',
    actionConfirm: en ? 'Confirm & apply' : 'اعتماد وتطبيق',
    actionDelete: en ? 'Delete draft' : 'حذف المسودة',
    emptyCreate: en ? 'Create first count sheet' : 'إنشاء أول محضر جرد',

    modalClose: en ? 'Close' : 'إغلاق',
    modalConfirmApply: en ? 'Confirm and apply results' : 'اعتماد وتطبيق النتائج',
    modalThProduct: en ? 'Product' : 'الصنف',
    modalThBook: en ? 'Book' : 'الدفتري',
    modalThActual: en ? 'Actual' : 'الفعلي',
    modalThVariance: en ? 'Variance' : 'الفارق',
    modalSurplus: en ? 'Surplus' : 'فائض',
    modalShortage: en ? 'Shortage' : 'عجز',

    confirmApplyTitle: en ? 'Confirm count sheet' : 'تأكيد اعتماد محضر الجرد',
    confirmApplyDesc: (num: string) =>
      en
        ? `Sheet ${num} will be confirmed and stock balances updated.`
        : `سيتم اعتماد المحضر ${num} وتحديث أرصدة المخزون الفعلية.`,
    confirmApplyBtn: en ? 'Confirm now' : 'اعتماد الآن',
    deleteTitle: en ? 'Delete count draft' : 'حذف مسودة الجرد',
    deleteDesc: en
      ? 'The count draft will be deleted. This cannot be undone.'
      : 'سيتم حذف مسودة محضر الجرد. لا يمكن التراجع عن هذا الإجراء.',
    deleteBtn: en ? 'Delete draft' : 'حذف المسودة',

    toastPdfOk: en ? 'Count sheet exported as PDF' : 'تم تصدير محضر الجرد كملف PDF بنجاح',
    toastPdfFail: en ? 'PDF export failed; opening print view' : 'تعذر تصدير ملف PDF، جاري فتح الطباعة',

    pdf: {
      auditTitleDaily: en ? 'Daily count & reconciliation report' : 'تقرير الجرد والمطابقة اليومي',
      auditTitleOther: en ? 'Warehouse count & balance sheet' : 'محضر جرد ومطابقة أرصدة المستودع',
      subtitle: (num: string, title: string) =>
        en
          ? `Official sheet no. ${num} — ${title || 'Periodic reconciliation'}`
          : `محضر رسمي برقم: ${num} — ${title || 'دورة المطابقة الدورية'}`,
      badgeConfirmed: en ? 'Confirmed & posted' : 'محضر معتمد ومطبق دفترياً',
      badgeDraft: en ? 'Draft under review' : 'مسودة جرد قيد المراجعة',
      metaNumber: en ? 'Sheet number' : 'رقم المحضر',
      metaDate: en ? 'Count date & time' : 'تاريخ وساعة الجرد',
      metaCycle: en ? 'Count cycle' : 'دورة الجرد',
      metaConducted: en ? 'Counted by' : 'القائم بالجرد الفعلي',
      defaultConducted: en ? 'Field audit team' : 'فريق التدقيق الميداني',
      metaApproval: en ? 'Approval status' : 'حالة الاعتماد',
      approved: en ? 'Confirmed & recorded' : 'معتمد رسمياً ومسجل',
      draftReview: en ? 'Draft under review' : 'مسودة قيد التدقيق',
      metaApprover: en ? 'Approved by' : 'معتمد المحضر',
      defaultApprover: en ? 'General manager' : 'المدير العام',
      cardItems: en ? 'Items counted' : 'الأصناف المجرودة',
      cardItemsHint: en ? 'Total count lines' : 'إجمالي بنود الجرد',
      itemUnit: en ? 'SKU' : 'صنف',
      cardShortage: en ? 'Stock shortage (-)' : 'عجز المخزون (-)',
      cardSurplus: en ? 'Stock surplus (+)' : 'فائض المخزون (+)',
      cardNet: en ? 'Net value variance' : 'صافي الفارق المالي',
      netPiecesHint: (n: number) => (en ? `Net pieces: ${n}` : `صافي القطع: ${n}`),
      cardSales: en ? 'Sales on count day' : 'مبيعات يوم الجرد',
      cardSalesHint: en ? "Today's movements" : 'حركات اليوم المرفقة',
      cardPurchases: en ? 'Receipts on count day' : 'استلام يوم الجرد',
      cardPurchasesHint: en ? 'Total inbound invoices' : 'إجمالي فواتير الوارد',
      cardPayments: en ? 'IN/OUT payments today' : 'سداد IN / OUT اليوم',
      movementsHint: (n: number) => (en ? `${n} movement${n === 1 ? '' : 's'}` : `${n} حركة`),
      cardReturns: en ? 'Returns on count day' : 'مرتجعات يوم الجرد',
      cardReturnsHint: en ? 'Good & damaged' : 'سليمة وتالفة',
      colIdx: en ? '#' : 'م',
      colItem: en ? 'SKU & product' : 'كود SKU والصنف',
      colBarcode: en ? 'Barcode' : 'الباركود',
      colPack: en ? 'Carton pack' : 'عبوة الكرتونة',
      colExpected: en ? 'Book balance' : 'الرصيد الدفتري',
      colCounted: en ? 'Actual balance' : 'الرصيد الفعلي',
      colDiff: en ? 'Variance' : 'الفارق',
      colValue: en ? 'Value' : 'قيمة الفرق',
      colStatus: en ? 'Status' : 'الحالة',
      packPieces: (n: number) => (en ? `${n} pieces` : `${n} قطعة`),
      balanceFmt: (cartons: number, loose: number, total: number) =>
        en
          ? `${cartons} ctn + ${loose} pc (${total} pieces)`
          : `${cartons} ك + ${loose} ق (${total} قطعة)`,
      rowMatched: en ? 'Matched' : 'متطابق',
      rowSurplus: (v: string) => (en ? `Surplus (+${v})` : `فائض (+${v})`),
      rowShortage: (v: string) => (en ? `Shortage (${v})` : `عجز (${v})`),
      signStorekeeper: en ? 'Storekeeper' : 'أمين المخزن الفعلي',
      signStorekeeperName: en ? 'Warehouse keeper' : 'أمين المستودع',
      signAuditor: en ? 'Count committee member' : 'عضو لجنة التدقيق والجرد',
      signAuditorName: en ? 'Internal auditor' : 'المراجع الداخلي',
      signExec: en ? 'General supervisor & CEO' : 'المشرف العام والمدير التنفيذي',
      signExecName: en ? 'General manager' : 'المدير العام',
      footer: en
        ? 'Count sheet issued automatically by Hesabi · 2026'
        : 'تم إصدار محضر الجرد آلياً عبر نظام Hesabi لإدارة المخازن والمبيعات · 2026',
      filePrefix: en ? 'Count_sheet' : 'محضر_جرد',

      fieldTitle: en ? 'Warehouse field count form' : 'استمارة جرد مستودع ميداني (نموذج العد والحصر)',
      fieldSubtitle: (title: string, dateLabel: string) =>
        en
          ? `Field stock list — ${title || 'Periodic count'} (${dateLabel})`
          : `كشف حصر أصناف المخزن الميداني — ${title || 'دورة جرد دورية'} (${dateLabel})`,
      fieldBadge: en ? 'Field count form' : 'استمارة عد وتدقيق ميداني',
      fieldDate: en ? 'Field count date' : 'تاريخ الجرد الميداني',
      fieldCycle: en ? 'Count cycle' : 'دورة الجرد',
      fieldWarehouse: en ? 'Warehouse' : 'المستودع',
      defaultWarehouse: en
        ? 'Main branch — FMCG'
        : 'فرع الهرم الرئيسي — سلع استهلاكية وغذائية',
      fieldKeeper: en ? 'Storekeeper' : 'أمين المخزن',
      defaultKeeper: en ? 'Warehouse keeper' : 'أمين المستودع',
      fieldTotalItems: en ? 'Items to count' : 'إجمالي الأصناف للحصر',
      fieldTotalHint: en ? 'Registered SKUs' : 'أصناف مسجلة بالدليل',
      fieldBookTotal: en ? 'Book balance total' : 'الرصيد الدفتري المسجل',
      fieldBookHint: en ? 'Balance in database' : 'الرصيد في قاعدة البيانات',
      fieldColName: en ? 'SKU & name' : 'كود SKU واسم الصنف',
      fieldColBarcode: en ? 'Barcode' : 'الباركود الدولي',
      fieldColBook: en ? 'Book balance' : 'الرصيد الدفتري',
      fieldColActual: en ? 'Actual (ctn/pc)' : 'العد الفعلي (ك/ق)',
      fieldColNotes: en ? 'Notes & damage' : 'ملاحظات وتالف',
      fieldBlank: en ? 'c: ____ / p: ____' : 'ك: ____ / ق: ____',
      fieldSignCount: en ? 'Physical counter' : 'مسؤول الحصر والعد الفعلي',
      fieldSignObserver: en ? 'Count observer' : 'مراقب الجرد',
      fieldSignMgmt: en ? 'Management approval' : 'اعتماد الإدارة',
      fieldFooter: en ? 'Official Hesabi count form · 2026' : 'استمارة جرد رسمي معتمدة عبر نظام Hesabi · 2026',
    },
  };
}

export function stocktakePeriodTypeLabel(type: AuditPeriodType, locale: Locale): string {
  return stocktakeCopy(locale).periodLabel(type);
}