import type { Locale } from './dictionary';
import type { ReportId } from '../utils/reports';
import type { TreasuryLedgerType } from '../utils/accounting';
import type { PaymentStatus } from '../types/inventory';

export function defaultExpenseCategories(locale: Locale): string[] {
  if (locale === 'en') {
    return ['Rent', 'Payroll', 'Utilities', 'Transport & shipping', 'Maintenance', 'General expenses'];
  }
  return ['إيجار', 'رواتب', 'كهرباء ومياه', 'نقل وشحن', 'صيانة', 'مصروفات عامة'];
}

export function financePagesCopy(locale: Locale) {
  const en = locale === 'en';
  return {
    customers: {
      colParty: en ? 'Customer / rep' : 'العميل / المندوب',
      colType: en ? 'Type' : 'النوع',
      typeDelegate: en ? 'Rep' : 'مندوب',
      typeCustomer: en ? 'Customer' : 'عميل',
      colOpenInvoices: en ? 'Open invoices' : 'الفواتير المفتوحة',
      colNetBalance: (currency: string) =>
        en ? `Net balance · ${currency}` : `صافي الرصيد · ${currency === 'EGP' ? 'ج.م' : currency}`,
      notAvailable: en ? 'Not available' : 'غير متاح',
      colStatus: en ? 'Status' : 'الحالة',
      debtorUs: en ? 'Debtor (owes us)' : 'مدين (لنا)',
      creditorThem: en ? 'Creditor (we owe)' : 'دائن (له)',
      settled: en ? 'Settled' : 'خالص',
      tabAll: en ? 'All' : 'الكل',
      tabOwedToUs: en ? 'Owes us' : 'لنا عنده',
      tabOwedByUs: en ? 'We owe' : 'له عندنا',
      searchPlaceholder: en ? 'Search customer or rep name…' : 'ابحث باسم العميل أو المندوب...',
      summary: (count: string, receivables: string, currency: string) =>
        en
          ? `${count} accounts · receivables ${receivables} ${currency}`
          : `${count} حساب · مستحقات ${receivables} ${currency === 'EGP' ? 'ج.م' : currency}`,
    },
    suppliers: {
      title: en ? 'Suppliers & reps' : 'الموردين والمناديب',
      tabReps: en ? 'Sales reps' : 'المناديب',
      tabCompanies: en ? 'Companies & factories' : 'الشركات والمصانع',
      newDelegate: en ? 'New rep' : 'مندوب جديد',
      newCompany: en ? 'New company / supplier' : 'شركة / مورد جديد',
      addCompanyTitle: en ? 'Add supplier or factory' : 'إضافة شركة توريد أو مصنع جديد',
      searchDelegates: en ? 'Search rep, company, or phone…' : 'ابحث باسم المندوب، الشركة، الهاتف...',
      delegateCount: (n: string) => (en ? `${n} reps` : `${n} مندوب`),
      searchCompanies: en ? 'Search company or city…' : 'ابحث باسم الشركة أو المدينة...',
      companyCount: (n: string) => (en ? `${n} companies / suppliers` : `${n} شركة / مورد`),
      actionCall: en ? 'Call' : 'اتصال',
      actionWhatsApp: en ? 'WhatsApp' : 'واتساب',
      actionReceiveGoods: en ? 'Receive goods' : 'استلام بضاعة',
      actionEdit: en ? 'Edit details' : 'تعديل البيانات',
      actionDeleteDelegate: en ? 'Delete rep' : 'حذف المندوب',
      actionStatement: en ? 'Statement' : 'كشف حساب',
      actionDelete: en ? 'Delete' : 'حذف',
      colDelegate: en ? 'Rep' : 'المندوب',
      colCompany: en ? 'Company' : 'الشركة',
      colPhone: en ? 'Phone' : 'الهاتف',
      colRoute: en ? 'Route' : 'خط السير',
      colVehicle: en ? 'Vehicle' : 'السيارة',
      colNotes: en ? 'Notes' : 'ملاحظات',
      colCompanySupplier: en ? 'Company / supplier' : 'الشركة / المورد',
      colType: en ? 'Type' : 'النوع',
      colCity: en ? 'City' : 'المدينة',
      editDelegate: en ? 'Edit rep' : 'تعديل بيانات المندوب',
      registerDelegate: en ? 'Register new rep' : 'تسجيل مندوب جديد',
      labelDelegateName: en ? 'Rep name' : 'اسم المندوب',
      labelPhone: en ? 'Phone number' : 'رقم الهاتف',
      labelCompany: en ? 'Company' : 'الشركة التابع لها',
      labelRoute: en ? 'Route' : 'خط السير',
      labelVehicle: en ? 'Vehicle plate' : 'رقم السيارة',
      saving: en ? 'Saving…' : 'جارٍ الحفظ...',
      errNameRequired: en ? 'Rep name is required.' : 'اسم المندوب مطلوب',
      errPhoneRequired: en ? 'Phone number is required.' : 'رقم هاتف المندوب مطلوب للتواصل',
      errUpdateFailed: en ? 'Could not update rep.' : 'فشل تحديث بيانات المندوب',
      errRegisterFailed: en ? 'Could not register rep.' : 'فشل تسجيل المندوب',
      confirmDeleteDelegate: en ? 'Confirm delete rep' : 'تأكيد حذف المندوب',
      delegateTypeLabel: en ? 'Rep' : 'المندوب',
      deleteDelegateDesc: (name: string, company: string) =>
        en
          ? `Permanently delete rep «${name}» from «${company}»?`
          : `هل أنت متأكد من حذف المندوب «${name}» التابع لـ «${company}» نهائياً من سجلات الموزعين؟`,
      confirmDeleteCompany: en ? 'Confirm delete company / supplier' : 'تأكيد حذف الشركة / المورد',
      companyTypeLabel: en ? 'Company' : 'الشركة',
      deleteCompanyDesc: (name: string) =>
        en
          ? `Permanently delete «${name}» from companies and suppliers?`
          : `هل أنت متأكد من حذف «${name}» نهائياً من قائمة الشركات والموردين؟`,
      csvHeaders: en
        ? ['Rep ID', 'Rep name', 'Phone', 'Company', 'Route / area', 'Vehicle plate', 'Notes']
        : ['معرف المندوب', 'اسم المندوب', 'رقم الهاتف', 'الشركة التابع لها', 'خط السير / المنطقة', 'رقم السيارة', 'ملاحظات'],
      csvFilename: (date: string) => (en ? `sales_reps_${date}.csv` : `دليل_المناديب_${date}.csv`),
      exportDelegatesOk: en ? 'Rep directory exported successfully.' : 'تم تصدير دليل المناديب بنجاح',
      fallbackRegisteredBrand: en ? 'Registered brand' : 'ماركة مسجلة',
      fallbackHeadOffice: en ? 'Head office' : 'المركز الرئيسي',
      fallbackCountry: en ? 'Egypt' : 'مصر',
      fallbackApprovedSupplier: en ? 'Approved supplier' : 'مورد معتمد',
      defaultCompanyType: en ? 'Manufacturer & main distributor' : 'مصنع وموزع رئيسي',
      defaultCompanyCity: en ? 'Cairo (industrial zone)' : 'القاهرة (المنطقة الصناعية)',
      defaultCompanyCategory: en ? 'Consumer goods & snacks' : 'سلع استهلاكية ومقرمشات',
      defaultCompanyNotes: en ? 'Approved food products supplier' : 'شركة معتمدة لتوريد المنتجات الغذائية',
      defaultDelegateCompany: en ? 'Edita Food Industries' : 'شركة إيديتا للصناعات الغذائية',
      defaultDelegateRoute: en ? 'Retail & wholesale warehouse route' : 'خط توزيع مخازن التجزئة والجملة',
    },
    treasury: {
      ledgerType: (type: TreasuryLedgerType): string => {
        const ar: Record<TreasuryLedgerType, string> = {
          opening_balance: 'رصيد افتتاحي',
          sale_cash: 'تحصيل بيع',
          purchase_cash: 'سداد شراء',
          voucher_in: 'سند قبض',
          voucher_out: 'سند صرف',
          return_refund: 'تسوية مرتجع',
          expense: 'مصروف',
          manual_entry: 'قيد نقدي',
        };
        const labels: Record<TreasuryLedgerType, string> = en
          ? {
              opening_balance: 'Opening balance',
              sale_cash: 'Sale collection',
              purchase_cash: 'Purchase payment',
              voucher_in: 'Receipt voucher',
              voucher_out: 'Payment voucher',
              return_refund: 'Return settlement',
              expense: 'Expense',
              manual_entry: 'Cash entry',
            }
          : ar;
        return labels[type];
      },
      voidReason: en ? 'Voided from treasury screen' : 'إلغاء من شاشة الخزينة',
      colDate: en ? 'Date' : 'التاريخ',
      colDocNumber: en ? 'Document no.' : 'رقم المستند',
      colParty: en ? 'Party / item' : 'الطرف / البند',
      colType: en ? 'Type' : 'النوع',
      colIn: (currency: string) => (en ? `IN · ${currency}` : `وارد · ${currency}`),
      colOut: (currency: string) => (en ? `OUT · ${currency}` : `صادر · ${currency}`),
      colBalance: (currency: string) => (en ? `Balance · ${currency}` : `الرصيد · ${currency}`),
      colCustomer: en ? 'Customer' : 'العميل',
      colSupplier: en ? 'Supplier' : 'المورد',
      colTotal: (currency: string) => (en ? `Total · ${currency}` : `الإجمالي · ${currency}`),
      colPaid: (currency: string) => (en ? `Paid · ${currency}` : `المدفوع · ${currency}`),
      colRemaining: (currency: string) => (en ? `Remaining · ${currency}` : `المتبقي · ${currency}`),
      bucket0to30: en ? '0–30 days' : '0–30 يوم',
      bucket31to60: en ? '31–60 days' : '31–60 يوم',
      bucket61Plus: en ? '61+ days' : '61+ يوم',
      oldestInvoice: en ? 'Oldest invoice' : 'أقدم فاتورة',
      days: (n: number) => (en ? `${n} days` : `${n} يوم`),
      searchLedger: en ? 'Search document or party…' : 'ابحث برقم المستند أو الطرف...',
      movementTypeAria: en ? 'Movement type' : 'نوع الحركة',
      allMovements: en ? 'All movements' : 'كل الحركات',
      emptyLedger: en ? 'No treasury movements recorded yet.' : 'لا توجد حركات مسجلة في الخزينة بعد.',
      printVoucher: en ? 'Print voucher' : 'طباعة السند',
      exportPdf: en ? 'Export PDF' : 'تصدير PDF',
      voidVoucher: en ? 'Void voucher' : 'إلغاء السند',
      searchCustomer: en ? 'Search customer…' : 'ابحث عن عميل...',
      emptyReceivables: en ? 'No open customer balances.' : 'لا توجد أرصدة عملاء مفتوحة.',
      searchSupplier: en ? 'Search supplier…' : 'ابحث عن مورد...',
      emptyPayables: en ? 'No open supplier payables.' : 'لا توجد التزامات موردين مفتوحة.',
      voidTitle: en ? 'Void payment voucher' : 'إلغاء سند السداد',
      voidDesc: (voucherNumber: string) =>
        en
          ? `Voucher ${voucherNumber} will be voided and its effect on treasury and linked invoices reversed.`
          : `سيتم إلغاء السند ${voucherNumber} وعكس أثره على الخزينة والفواتير المرتبطة.`,
      voidConfirm: en ? 'Confirm void' : 'تأكيد الإلغاء',
    },
    expenses: {
      generalCategory: en ? 'General expenses' : 'مصروفات عامة',
      errAmount: en ? 'Enter an amount greater than zero.' : 'أدخل مبلغاً أكبر من الصفر',
      noExportData: en ? 'No data to export.' : 'لا توجد بيانات للتصدير',
      exportFilename: (date: string) => (en ? `expenses_${date}` : `المصروفات_${date}`),
      exportColDate: en ? 'Date' : 'التاريخ',
      exportColCategory: en ? 'Category' : 'التصنيف',
      exportColAmount: en ? 'Amount' : 'المبلغ',
      exportColSource: en ? 'Source' : 'المصدر',
      exportColNote: en ? 'Note' : 'ملاحظة',
      exportColBy: en ? 'Created by' : 'بواسطة',
      notePlaceholder: en ? 'Expense description…' : 'بيان المصروف...',
      searchPlaceholder: en ? 'Search expenses…' : 'ابحث في المصروفات...',
      allCategories: en ? 'All categories' : 'كل التصنيفات',
      fromDateAria: en ? 'From date' : 'من تاريخ',
      toDateAria: en ? 'To date' : 'إلى تاريخ',
      deleteExpense: en ? 'Delete expense' : 'حذف المصروف',
      newCategory: en ? 'New category' : 'تصنيف جديد',
      categoryPlaceholder: en ? 'e.g. packaging, marketing…' : 'مثال: تغليف، تسويق...',
      add: en ? 'Add' : 'إضافة',
      defaultCategoriesHint: en
        ? 'Default categories are in use; add a custom category to edit or disable it.'
        : 'تُستخدم التصنيفات الافتراضية حالياً؛ أضف تصنيفاً مخصصاً لتعديله أو تعطيله.',
      edit: en ? 'Edit' : 'تعديل',
      disable: en ? 'Disable' : 'تعطيل',
      enable: en ? 'Enable' : 'تفعيل',
      deleteTitle: en ? 'Delete expense' : 'حذف المصروف',
      deleteDesc: (category: string, amount: string, currency: string) =>
        en
          ? `Delete expense «${category}» for ${amount} ${currency} and restore the amount to treasury?`
          : `سيتم حذف مصروف «${category}» بقيمة ${amount} ${currency} وإعادة المبلغ لرصيد الخزينة.`,
      deleteConfirm: en ? 'Delete' : 'حذف',
    },
    profitLoss: {
      incomeStatementBadge: en ? 'Income statement' : 'قائمة الدخل',
      colItem: en ? 'Line item' : 'البند',
      colItemCurrency: (currency: string) => (en ? `Line item · ${currency}` : `البند · ${currency}`),
      exportExcelName: (from: string, to: string) =>
        en ? `profit_loss_${from}_${to}` : `قائمة_الأرباح_والخسائر_${from}_${to}`,
      exportPdfName: (to: string) => (en ? `profit_loss_${to}.pdf` : `الأرباح_والخسائر_${to}.pdf`),
      exportOk: en ? 'Profit & loss statement exported successfully.' : 'تم تصدير قائمة الأرباح والخسائر بنجاح',
      exportColItem: en ? 'Line item' : 'البند',
    },
    reports: {
      catalog: (): Array<{ id: ReportId; title: string; purpose: string }> =>
        en
          ? [
              { id: 'sales-by-item', title: 'Sales by item', purpose: 'Quantities and net sales per item' },
              { id: 'sales-by-customer', title: 'Sales by customer', purpose: 'Invoice totals, paid, and remaining per customer' },
              { id: 'purchases-by-supplier', title: 'Purchases by supplier', purpose: 'Supply totals and payments per supplier' },
              { id: 'profit-by-item', title: 'Profit by item', purpose: 'Net sales, cost, gross profit, and margin' },
              { id: 'sales-by-payment-status', title: 'Sales by payment status', purpose: 'Invoices by paid, partial, and credit' },
              { id: 'inventory-valuation', title: 'Inventory valuation', purpose: 'Stock value at cost and retail price' },
              { id: 'low-stock-reorder', title: 'Below reorder level', purpose: 'Out-of-stock or low items and suggested orders' },
              { id: 'expiry-report', title: 'Expiry report', purpose: 'Expired and near-expiry batches' },
              { id: 'item-card', title: 'Item card', purpose: 'Single-item movements with running balance' },
              { id: 'daily-summary', title: 'Daily summary', purpose: "Today's sales, receipts, payments, and expenses" },
            ]
          : [
              { id: 'sales-by-item', title: 'المبيعات حسب الصنف', purpose: 'إجمالي الكميات وصافي المبيعات لكل صنف' },
              { id: 'sales-by-customer', title: 'المبيعات حسب العميل', purpose: 'قيمة الفواتير والمدفوع والمتبقي لكل عميل' },
              { id: 'purchases-by-supplier', title: 'المشتريات حسب المورد', purpose: 'إجمالي التوريدات والمدفوعات لكل مورد' },
              { id: 'profit-by-item', title: 'الربح حسب الصنف', purpose: 'صافي المبيعات والتكلفة ومجمل الربح والهامش' },
              { id: 'sales-by-payment-status', title: 'المبيعات حسب حالة السداد', purpose: 'توزيع الفواتير بين مسدد وجزئي وآجل' },
              { id: 'inventory-valuation', title: 'تقييم المخزون', purpose: 'قيمة البضاعة المتاحة بالتكلفة وسعر البيع' },
              { id: 'low-stock-reorder', title: 'أصناف تحت حد الطلب', purpose: 'الأصناف النافدة أو القريبة من النفاد واقتراح الشراء' },
              { id: 'expiry-report', title: 'تقرير الصلاحية', purpose: 'التشغيلات المنتهية وقريبة الانتهاء' },
              { id: 'item-card', title: 'كارت الصنف', purpose: 'حركة صنف واحد بالتفصيل مع الرصيد التراكمي' },
              { id: 'daily-summary', title: 'ملخص اليوم', purpose: 'مبيعات ومقبوضات ومدفوعات ومصروفات اليوم' },
            ],
      open: en ? 'Open' : 'فتح',
      filterResults: en ? 'Filter results…' : 'تصفية النتائج...',
      productAria: en ? 'Item' : 'الصنف',
      dayAria: en ? 'Day' : 'اليوم',
      fromDateAria: en ? 'From date' : 'من تاريخ',
      toDateAria: en ? 'To date' : 'إلى تاريخ',
      noExportData: en ? 'No data to export.' : 'لا توجد بيانات للتصدير',
      badge: en ? 'Report' : 'تقرير',
      exportOk: en ? 'Report exported successfully.' : 'تم تصدير التقرير بنجاح',
      colCode: en ? 'Code' : 'الكود',
      colItem: en ? 'Item' : 'الصنف',
      colSold: en ? 'Sold' : 'المباع',
      colReturned: en ? 'Returned' : 'المرتجع',
      colNet: en ? 'Net' : 'الصافي',
      colNetSales: (currency: string) => (en ? `Net sales · ${currency}` : `صافي المبيعات · ${currency}`),
      colPieces: en ? 'Pieces' : 'القطع',
      colCost: (currency: string) => (en ? `Cost · ${currency}` : `التكلفة · ${currency}`),
      colGrossProfit: (currency: string) => (en ? `Gross profit · ${currency}` : `مجمل الربح · ${currency}`),
      colMarginPct: en ? 'Margin %' : 'الهامش %',
      colCustomer: en ? 'Customer' : 'العميل',
      colInvoices: en ? 'Invoices' : 'الفواتير',
      colPaid: (currency: string) => (en ? `Paid · ${currency}` : `المدفوع · ${currency}`),
      colRemaining: (currency: string) => (en ? `Remaining · ${currency}` : `المتبقي · ${currency}`),
      colSupplier: en ? 'Supplier' : 'المورد',
      colNetPurchases: (currency: string) => (en ? `Net purchases · ${currency}` : `صافي المشتريات · ${currency}`),
      colPaymentStatus: en ? 'Payment status' : 'حالة السداد',
      colInvoiceCount: en ? 'Invoice count' : 'عدد الفواتير',
      colNetValue: (currency: string) => (en ? `Net · ${currency}` : `الصافي · ${currency}`),
      colCollected: (currency: string) => (en ? `Collected · ${currency}` : `المحصّل · ${currency}`),
      colOutstanding: (currency: string) => (en ? `Outstanding · ${currency}` : `المتبقي · ${currency}`),
      colCategory: en ? 'Category' : 'التصنيف',
      colStock: en ? 'Stock' : 'الرصيد',
      colCostValue: (currency: string) => (en ? `Cost value · ${currency}` : `قيمة التكلفة · ${currency}`),
      colRetailValue: (currency: string) => (en ? `Retail value · ${currency}` : `قيمة البيع · ${currency}`),
      colPotentialProfit: (currency: string) => (en ? `Potential profit · ${currency}` : `ربح متوقع · ${currency}`),
      colAvailable: en ? 'Available' : 'المتاح',
      colReorderLevel: en ? 'Reorder level' : 'حد الطلب',
      colDeficit: en ? 'Shortfall' : 'العجز',
      colSuggestedOrder: en ? 'Suggested order' : 'مقترح الشراء',
      colEstimatedCost: (currency: string) => (en ? `Est. cost · ${currency}` : `تكلفة متوقعة · ${currency}`),
      colBatch: en ? 'Batch' : 'التشغيلة',
      colExpiryDate: en ? 'Expiry date' : 'تاريخ الصلاحية',
      colDaysRemaining: en ? 'Days left' : 'المتبقي (يوم)',
      colQuantity: en ? 'Quantity' : 'الكمية',
      colStatus: en ? 'Status' : 'الحالة',
      expiryExpired: en ? 'Expired' : 'منتهي',
      expirySoon: en ? 'Expiring soon' : 'قريب الانتهاء',
      colDate: en ? 'Date' : 'التاريخ',
      colMovement: en ? 'Movement' : 'الحركة',
      colReference: en ? 'Reference' : 'المرجع',
      colParty: en ? 'Party' : 'الطرف',
      colQtyIn: en ? 'In' : 'وارد',
      colQtyOut: en ? 'Out' : 'منصرف',
      colBalanceAfter: en ? 'Balance after' : 'الرصيد بعد',
      colSection: en ? 'Section' : 'القسم',
      colDocument: en ? 'Document' : 'المستند',
      colPartyItem: en ? 'Party / item' : 'الطرف / البند',
      colReceived: (currency: string) => (en ? `Received · ${currency}` : `مقبوض · ${currency}`),
      colPaidExpense: (currency: string) => (en ? `Paid / expense · ${currency}` : `مدفوع / مصروف · ${currency}`),
      colNotes: en ? 'Notes' : 'ملاحظات',
      paymentStatus: (id: PaymentStatus): string => {
        if (!en) {
          const ar: Record<PaymentStatus, string> = {
            paid: 'مسددة بالكامل',
            partial: 'سداد جزئي',
            credit: 'آجل',
            overpaid: 'دفعة زائدة',
          };
          return ar[id];
        }
        const labels: Record<PaymentStatus, string> = {
          paid: 'Paid in full',
          partial: 'Partially paid',
          credit: 'On credit',
          overpaid: 'Overpaid',
        };
        return labels[id];
      },
      dailySection: (section: string): string => {
        if (!en) return section;
        const map: Record<string, string> = {
          مبيعات: 'Sales',
          مشتريات: 'Purchases',
          'مقبوضات (سند قبض)': 'Receipts (IN)',
          'مدفوعات (سند صرف)': 'Payments (OUT)',
          مصروفات: 'Expenses',
        };
        return map[section] || section;
      },
    },
  };
}