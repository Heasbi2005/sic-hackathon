import type { Locale } from './dictionary';
import type {
  AnalyticsRangePreset,
  ComparisonMode,
  DataCoverageItem,
  OwnerAlert,
} from '../../server/analytics/types';
import { formatDashboardInteger, formatDashboardNumber } from '../utils/dashboardNumberFormat';

export function dashboardCopy(locale: Locale) {
  const ar = locale === 'ar';

  const presetLabels: Record<AnalyticsRangePreset, string> = ar
    ? {
        today: 'اليوم',
        yesterday: 'أمس',
        '7d': 'آخر 7 أيام',
        '30d': 'آخر 30 يوماً',
        '90d': 'آخر 90 يوماً',
        this_month: 'هذا الشهر',
        prev_month: 'الشهر السابق',
        qtd: 'منذ بداية الربع',
        ytd: 'منذ بداية العام',
        custom: 'فترة مخصصة',
      }
    : {
        today: 'Today',
        yesterday: 'Yesterday',
        '7d': 'Last 7 days',
        '30d': 'Last 30 days',
        '90d': 'Last 90 days',
        this_month: 'This month',
        prev_month: 'Previous month',
        qtd: 'Quarter to date',
        ytd: 'Year to date',
        custom: 'Custom range',
      };

  const comparisonLabels: Record<ComparisonMode, string> = ar
    ? {
        previous_period: 'مقارنة بالفترة السابقة',
        previous_month: 'مقارنة بالشهر السابق',
        previous_year: 'مقارنة بالعام السابق',
        none: 'بدون مقارنة',
      }
    : {
        previous_period: 'vs previous period',
        previous_month: 'vs previous month',
        previous_year: 'vs previous year',
        none: 'No comparison',
      };

  const cashSourceLabel = (key: string): string => {
    const mapAr: Record<string, string> = {
      sale_cash: 'مبيعات نقدية (دفعة فورية)',
      voucher_in: 'سندات قبض وتحصيلات',
      purchase_cash: 'مشتريات نقدية (دفعة فورية)',
      voucher_out: 'سندات صرف للموردين',
      return_refund: 'تسويات مرتجعات نقدية',
      expense: 'مصروفات تشغيلية',
      manual_entry: 'قيود يدوية',
    };
    const mapEn: Record<string, string> = {
      sale_cash: 'Cash sales (upfront)',
      voucher_in: 'Customer receipt vouchers',
      purchase_cash: 'Cash purchases (upfront)',
      voucher_out: 'Supplier payment vouchers',
      return_refund: 'Return cash settlements',
      expense: 'Operating expenses',
      manual_entry: 'Manual ledger entries',
    };
    return (ar ? mapAr[key] : mapEn[key]) || key;
  };

  const paymentMethodLabel = (key: string): string => {
    const mapAr: Record<string, string> = {
      cash: 'نقدي',
      bank_transfer: 'تحويل بنكي',
      wallet: 'محفظة إلكترونية',
      cheque: 'شيك',
      credit: 'آجل',
      unassigned: 'غير محدد',
    };
    const mapEn: Record<string, string> = {
      cash: 'Cash',
      bank_transfer: 'Bank Transfer',
      wallet: 'Wallet',
      cheque: 'Cheque',
      credit: 'Credit',
      unassigned: 'Unassigned',
    };
    return (ar ? mapAr[key] : mapEn[key]) || key;
  };

  const categoryLabel = (raw: string): string => {
    if (!raw || raw === '__uncategorized__' || raw === '__legacy_operating__') {
      return ar ? 'غير مصنف' : 'Uncategorized';
    }
    return raw;
  };

  const partyLabel = (raw: string): string => {
    if (!raw || raw === '__walkin__') return ar ? 'عميل نقدي / غير مسمى' : 'Walk-in / Unnamed';
    return categoryLabel(raw);
  };

  const agingBucketLabel = (key: '0_30' | '31_60' | '61_90' | '90_plus'): string => {
    const mapAr = {
      '0_30': '0–30 يوماً (حالي)',
      '31_60': '31–60 يوماً',
      '61_90': '61–90 يوماً',
      '90_plus': '+90 يوماً',
    };
    const mapEn = {
      '0_30': '0–30d (Current)',
      '31_60': '31–60d',
      '61_90': '61–90d',
      '90_plus': '90+ days',
    };
    return ar ? mapAr[key] : mapEn[key];
  };

  const healthBucketLabel = (
    key: 'healthy' | 'low_stock' | 'out_of_stock' | 'damaged_quarantine' | 'expired_near_expiry'
  ): string => {
    const mapAr = {
      healthy: 'متوفر وصحي',
      low_stock: 'منخفض المخزون',
      out_of_stock: 'نافد المخزون',
      damaged_quarantine: 'تالف / محجوز',
      expired_near_expiry: 'منتهي / قريب الانتهاء',
    };
    const mapEn = {
      healthy: 'Healthy',
      low_stock: 'Low Stock',
      out_of_stock: 'Out of Stock',
      damaged_quarantine: 'Damaged / Quarantine',
      expired_near_expiry: 'Expired / Near Expiry',
    };
    return ar ? mapAr[key] : mapEn[key];
  };

  const coverageCopy = (item: DataCoverageItem): { title: string; detail: string } => {
    const n = item.affectedCount !== undefined ? formatDashboardInteger(item.affectedCount, locale) : '';
    if (ar) {
      switch (item.code) {
        case 'missing_historical_costs':
          return {
            title: 'تكلفة تاريخية ناقصة في بعض الفواتير',
            detail: `توجد ${n} فاتورة أو مرتجع بدون تكلفة شراء مسجلة لحظة البيع؛ تم إيقاف حساب مجمل الربح والربح التشغيلي بدلاً من التخمين.`,
          };
        case 'unconfigured_opening_balance':
          return {
            title: 'الرصيد الافتتاحي للخزينة غير مُعدّ',
            detail: 'رصيد الخزينة محسوب من الحركات المسجلة فقط بدون رصيد افتتاحي. يمكنك ضبطه من الإعدادات.',
          };
        case 'incomplete_payment_data':
          return {
            title: 'بيانات سداد جزئية غير مكتملة',
            detail: 'توجد فواتير قديمة بحالة «جزئي» بدون مبلغ مدفوع محدد، ما قد يؤثر على دقة الذمم.',
          };
        case 'uncategorized_expenses':
          return {
            title: 'مصروفات غير مصنفة',
            detail: `يوجد ${n} مصروف بدون تصنيف محدد؛ تظهر مجمعة تحت «غير مصنف».`,
          };
        case 'negative_stock_items':
          return {
            title: 'أصناف برصيد مخزني سالب',
            detail: `يوجد ${n} صنف برصيد سالب يتطلب جرداً وتصحيحاً فورياً.`,
          };
        case 'missing_product_prices_or_costs':
          return {
            title: 'أصناف بدون سعر تكلفة أو سعر بيع',
            detail: `يوجد ${n} صنف ينقصه سعر التكلفة أو البيع، ما يؤثر على دقة تقييم المخزون.`,
          };
        case 'recorded_expenses_only':
          return {
            title: 'الربح التشغيلي يعكس المصروفات المسجلة فقط',
            detail: 'لا يشمل النظام قيود الضرائب أو الإهلاك أو الرواتب ما لم تُسجّل كمصروفات.',
          };
        case 'single_treasury_account':
          return {
            title: 'حساب خزينة موحّد',
            detail: 'النظام يتابع رصيداً موحداً للخزينة؛ لا يوجد فصل محاسبي مستقل بين الصندوق النقدي وحسابات البنوك.',
          };
        case 'no_invoice_due_dates':
          return {
            title: 'أعمار الديون محسوبة من تاريخ الفاتورة',
            detail: 'لا تحتوي الفواتير على حقل «تاريخ استحقاق» منفصل، لذا تُصنّف الفواتير التي تتجاوز 30 يوماً كمتأخرة.',
          };
        case 'inventory_snapshot_current_only':
          return {
            title: 'قيمة المخزون لقطة حالية وليست تاريخية',
            detail: 'يعرض المخزون الرصيد والتكلفة الحاليين الآن، ولا يتأثر بفلتر الفترة الزمنية للمبيعات.',
          };
        case 'no_warehouse_dimension':
          return {
            title: 'التحليل حسب المخزن غير مدعوم حالياً',
            detail: 'أرصدة الأصناف والفواتير تُخزّن على مستوى المتجر بالكامل بدون توزيع متعدد المخازن.',
          };
        case 'no_sales_rep_dimension':
          return {
            title: 'أداء مندوبي المبيعات غير مرتبط بفواتير البيع',
            detail: 'فواتير البيع لا تسجّل معرّف مندوب مبيعات أو أهداف مبيعات، لذا لا تُعرض لوحة أداء للمندوبين.',
          };
      }
    } else {
      switch (item.code) {
        case 'missing_historical_costs':
          return {
            title: 'Missing historical unit costs',
            detail: `${n} sales invoice(s) or return(s) lack recorded unit cost at sale; gross & operating profit are marked unavailable rather than guessed.`,
          };
        case 'unconfigured_opening_balance':
          return {
            title: 'Opening treasury balance not configured',
            detail: 'Treasury balance reflects recorded movements only. Configure an opening balance in Settings for reconciled closing cash.',
          };
        case 'incomplete_payment_data':
          return {
            title: 'Incomplete legacy payment records',
            detail: 'Some legacy partial invoices lack explicit paid amounts, which may affect receivable/payable totals.',
          };
        case 'uncategorized_expenses':
          return {
            title: 'Uncategorized expenses present',
            detail: `${n} expense record(s) have no category assigned and are grouped under "Uncategorized".`,
          };
        case 'negative_stock_items':
          return {
            title: 'Items with negative stock',
            detail: `${n} SKU(s) currently show negative on-hand stock and require a stocktake adjustment.`,
          };
        case 'missing_product_prices_or_costs':
          return {
            title: 'Products missing cost or sale price',
            detail: `${n} product(s) have zero cost or selling price, affecting inventory book & retail valuation.`,
          };
        case 'recorded_expenses_only':
          return {
            title: 'Operating profit uses recorded expenses only',
            detail: 'Taxes, payroll, interest, and depreciation are not modeled separately unless entered as expenses.',
          };
        case 'single_treasury_account':
          return {
            title: 'Unified treasury account',
            detail: 'Cash box and bank accounts are tracked as one combined Treasury Balance rather than separate bank ledgers.',
          };
        case 'no_invoice_due_dates':
          return {
            title: 'Aging based on invoice issue date',
            detail: 'Invoices do not persist a separate due date; balances older than 30 days are flagged as overdue.',
          };
        case 'inventory_snapshot_current_only':
          return {
            title: 'Inventory valuation is current snapshot only',
            detail: 'Stock value reflects today’s on-hand balances (as of now) and is not backdated to the selected sales period.',
          };
        case 'no_warehouse_dimension':
          return {
            title: 'Per-warehouse breakdown unavailable',
            detail: 'Stock quantities and sales invoices are stored globally at store level without warehouse attribution.',
          };
        case 'no_sales_rep_dimension':
          return {
            title: 'Sales representative performance unavailable',
            detail: 'Sales invoices do not store a sales-rep ID or target quota, so rep rankings are not fabricated.',
          };
      }
    }
  };

  const alertCopy = (
    alert: OwnerAlert,
    currency: string
  ): { title: string; reason: string; actionLabel: string } => {
    const amt = alert.amount !== undefined ? `${formatDashboardNumber(alert.amount, locale, 0)} ${currency}` : '';
    const cnt = alert.count !== undefined ? formatDashboardInteger(alert.count, locale) : '';
    const qty = alert.quantity !== undefined ? formatDashboardInteger(alert.quantity, locale) : '';
    const days = alert.days !== undefined ? formatDashboardInteger(alert.days, locale) : '';

    if (ar) {
      switch (alert.code) {
        case 'negative_cash':
          return {
            title: 'رصيد الخزينة سالب',
            reason: `الرصيد الحالي ${amt}. راجع الرصيد الافتتاحي وسندات الصرف فوراً.`,
            actionLabel: 'فتح الخزينة',
          };
        case 'missing_opening_balance':
          return {
            title: 'الرصيد الافتتاحي للخزينة غير مضبوط',
            reason: 'لم يتم إدخال رصيد افتتاحي، مما يجعل رصيد الخزينة غير مكتمل المرجعية.',
            actionLabel: 'ضبط الإعدادات',
          };
        case 'cash_outflow_exceeds_inflow':
          return {
            title: 'المدفوعات تجاوزت المقبوضات خلال الفترة',
            reason: `صافي تدفق نقدي سالب بقيمة ${amt} خلال الفترة المحددة.`,
            actionLabel: 'مراجعة التدفقات',
          };
        case 'overdue_receivables':
          return {
            title: 'مستحقات عملاء متأخرة (+30 يوماً)',
            reason: `${amt} عبر ${cnt} فاتورة مفتوحة (أقدم فاتورة منذ ${days} يوماً).`,
            actionLabel: 'تحصيل المستحقات',
          };
        case 'receivables_concentration':
          return {
            title: `تَركّز مديونية لدى ${alert.title}`,
            reason: `يمثل ${alert.pct}% من إجمالي مستحقات العملاء (${amt}).`,
            actionLabel: 'عرض حساب العميل',
          };
        case 'overdue_payables':
          return {
            title: 'التزامات موردين متأخرة (+30 يوماً)',
            reason: `${amt} عبر ${cnt} فاتورة شراء مفتوحة (أقدمها منذ ${days} يوماً).`,
            actionLabel: 'مراجعة الموردين',
          };
        case 'missing_historical_costs':
          return {
            title: 'فواتير بيع بدون تكلفة تاريخية مسجلة',
            reason: `${cnt} مستند بدون تكلفة شراء وقت البيع؛ تعذّر حساب الربح بدقة.`,
            actionLabel: 'فحص الفواتير',
          };
        case 'margin_deterioration':
          return {
            title: 'انخفاض ملحوظ في هامش مجمل الربح',
            reason: `تراجع الهامش بمقدار ${alert.pct} نقطة مئوية مقارنة بفترة المقارنة.`,
            actionLabel: 'تحليل الأرباح',
          };
        case 'expenses_rising_faster':
          return {
            title: 'نمو المصروفات أسرع من نمو الإيرادات',
            reason: `ارتفعت المصروفات بنسبة +${alert.pct}% لتصل إلى ${amt}.`,
            actionLabel: 'مراجعة المصروفات',
          };
        case 'negative_stock':
          return {
            title: 'أصناف برصيد مخزني سالب',
            reason: `${cnt} صنف يظهر برصيد سالب ويحتاج جرداً وتصحيحاً فورياً.`,
            actionLabel: 'بدء الجرد',
          };
        case 'expired_batches':
          return {
            title: 'تشغيلات منتهية الصلاحية بالمخزن',
            reason: amt ? `${cnt} تشغيلة منتهية بتكلفة دفتيرية ${amt}.` : `${cnt} تشغيلة منتهية الصلاحية.`,
            actionLabel: 'فحص الصلاحيات',
          };
        case 'near_expiry_batches':
          return {
            title: 'تشغيلات قريبة الانتهاء',
            reason: amt ? `${cnt} تشغيلة معرضة للانتهاء بقيمة تكلفة ${amt}.` : `${cnt} تشغيلة قريبة الانتهاء.`,
            actionLabel: 'عرض القريب انتهاؤه',
          };
        case 'out_of_stock':
          return {
            title: 'أصناف نافدة من المخزون',
            reason: `${cnt} صنف رصيده صفر حالياً وقد يتسبب في فقدان مبيعات.`,
            actionLabel: 'عرض النافد',
          };
        case 'low_stock':
          return {
            title: 'أصناف وصلت لحد إعادة الطلب',
            reason: `${cnt} صنف أقل من أو يساوي الحد الأدنى للمخزون.`,
            actionLabel: 'عرض المنخفض',
          };
        case 'damaged_quarantined':
          return {
            title: 'مخزون تالف أو محجوز للفحص',
            reason: amt ? `${qty} قطعة بقيمة تكلفة ${amt} خارج الرصيد القابل للبيع.` : `${qty} قطعة تالفة أو محجوزة.`,
            actionLabel: 'مراجعة التوالف',
          };
        case 'slow_moving_stock':
          return {
            title: 'مخزون بطيء أو راكد (آخر 90 يوماً)',
            reason: amt ? `${cnt} صنف يربط رأس مال بقيمة ${amt}.` : `${cnt} صنف بطيء أو راكد الحركة.`,
            actionLabel: 'خطة التصريف',
          };
        default:
          return {
            title: 'أصناف تنقصها بيانات التكلفة أو سعر البيع',
            reason: `${cnt} صنف بسعر تكلفة أو بيع غير مكتمل.`,
            actionLabel: 'مراجعة الأصناف',
          };
      }
    } else {
      switch (alert.code) {
        case 'negative_cash':
          return {
            title: 'Negative treasury balance',
            reason: `Current balance is ${amt}. Verify opening balance and disbursements immediately.`,
            actionLabel: 'Open Treasury',
          };
        case 'missing_opening_balance':
          return {
            title: 'Opening cash balance not configured',
            reason: 'Treasury balance excludes an opening figure until configured in Settings.',
            actionLabel: 'Configure',
          };
        case 'cash_outflow_exceeds_inflow':
          return {
            title: 'Cash outflow exceeded inflow in period',
            reason: `Net cash outflow of ${amt} during the selected window.`,
            actionLabel: 'Review Cash Flow',
          };
        case 'overdue_receivables':
          return {
            title: 'Overdue customer receivables (30+ days)',
            reason: `${amt} across ${cnt} open invoice(s) (oldest ${days}d).`,
            actionLabel: 'Collect Receivables',
          };
        case 'receivables_concentration':
          return {
            title: `Receivable concentration: ${alert.title}`,
            reason: `Accounts for ${alert.pct}% of total customer receivables (${amt}).`,
            actionLabel: 'View Receivables',
          };
        case 'overdue_payables':
          return {
            title: 'Overdue supplier payables (30+ days)',
            reason: `${amt} across ${cnt} open purchase invoice(s) (oldest ${days}d).`,
            actionLabel: 'Review Payables',
          };
        case 'missing_historical_costs':
          return {
            title: 'Sales invoices missing historical unit cost',
            reason: `${cnt} document(s) lack unitCostAtSale; profit metrics are withheld instead of guessed.`,
            actionLabel: 'Inspect Invoices',
          };
        case 'margin_deterioration':
          return {
            title: 'Gross margin declined',
            reason: `Gross margin changed by ${alert.pct} percentage points vs comparison window.`,
            actionLabel: 'Open P&L',
          };
        case 'expenses_rising_faster':
          return {
            title: 'Expenses growing faster than revenue',
            reason: `Recorded expenses rose +${alert.pct}% to ${amt}.`,
            actionLabel: 'Review Expenses',
          };
        case 'negative_stock':
          return {
            title: 'SKUs with negative stock balance',
            reason: `${cnt} product(s) have negative on-hand stock and need reconciliation.`,
            actionLabel: 'Open Stocktake',
          };
        case 'expired_batches':
          return {
            title: 'Expired batches in inventory',
            reason: amt ? `${cnt} expired batch(es) holding ${amt} at cost.` : `${cnt} expired batch(es) found.`,
            actionLabel: 'Inspect Expiry',
          };
        case 'near_expiry_batches':
          return {
            title: 'Near-expiry batches at risk',
            reason: amt ? `${cnt} batch(es) approaching expiry (${amt} at cost).` : `${cnt} batch(es) nearing expiry.`,
            actionLabel: 'View Expiring',
          };
        case 'out_of_stock':
          return {
            title: 'Out-of-stock SKUs',
            reason: `${cnt} active product(s) have zero available quantity.`,
            actionLabel: 'View Out of Stock',
          };
        case 'low_stock':
          return {
            title: 'Items at or below reorder point',
            reason: `${cnt} SKU(s) need replenishment soon.`,
            actionLabel: 'View Low Stock',
          };
        case 'damaged_quarantined':
          return {
            title: 'Damaged or quarantined inventory',
            reason: amt ? `${qty} units (${amt} at cost) outside sellable stock.` : `${qty} units damaged or quarantined.`,
            actionLabel: 'View Damaged',
          };
        case 'slow_moving_stock':
          return {
            title: 'Slow-moving / non-moving stock (90d)',
            reason: amt ? `${cnt} SKU(s) tying up ${amt} in working capital.` : `${cnt} slow or non-moving SKU(s).`,
            actionLabel: 'Action Plan',
          };
        default:
          return {
            title: 'Products missing cost or sale price',
            reason: `${cnt} item(s) lack a valid cost or selling price.`,
            actionLabel: 'Fix Items',
          };
      }
    }
  };

  const activityKindLabel = (kind: string): string => {
    const mapAr: Record<string, string> = {
      sale: 'فاتورة بيع',
      purchase: 'فاتورة شراء',
      voucher_in: 'سند قبض',
      voucher_out: 'سند صرف',
      expense: 'مصروف',
      customer_return: 'مرتجع عميل',
      supplier_return: 'مرتجع لمورد',
    };
    const mapEn: Record<string, string> = {
      sale: 'Sales Invoice',
      purchase: 'Purchase Invoice',
      voucher_in: 'Receipt Voucher',
      voucher_out: 'Payment Voucher',
      expense: 'Expense',
      customer_return: 'Customer Return',
      supplier_return: 'Supplier Return',
    };
    return (ar ? mapAr[kind] : mapEn[kind]) || kind;
  };

  return {
    ar,
    presetLabels,
    comparisonLabels,
    cashSourceLabel,
    paymentMethodLabel,
    categoryLabel,
    partyLabel,
    agingBucketLabel,
    healthBucketLabel,
    coverageCopy,
    alertCopy,
    activityKindLabel,
    header: {
      title: ar ? 'مركز التحكم المالي والمخزني' : 'Owner Financial & Inventory Control Center',
      subtitle: ar
        ? 'صورة تنفيذية موحّدة للإيرادات والربحية والسيولة ورأس المال العامل'
        : 'Decision-oriented view of revenue, profitability, liquidity, and working capital',
      newSale: ar ? 'بيع جديد' : 'New Sale',
      receiveStock: ar ? 'استلام بضاعة' : 'Receive Stock',
      addExpense: ar ? 'تسجيل مصروف' : 'Add Expense',
      receivePayment: ar ? 'تحصيل من عميل' : 'Customer Payment',
      paySupplier: ar ? 'سداد لمورد' : 'Pay Supplier',
      viewReports: ar ? 'كل التقارير' : 'All Reports',
      refresh: ar ? 'تحديث' : 'Refresh',
      resetFilters: ar ? 'إعادة ضبط' : 'Reset',
      periodLabel: ar ? 'الفترة الزمنية' : 'Date range',
      comparisonLabel: ar ? 'المقارنة' : 'Comparison',
      effectiveRange: ar ? 'النطاق الفعلي' : 'Effective range',
      timezone: ar ? 'المنطقة الزمنية' : 'Timezone',
      lastUpdated: ar ? 'آخر تحديث' : 'Updated',
      from: ar ? 'من' : 'From',
      to: ar ? 'إلى' : 'To',
      refreshing: ar ? 'جارٍ التحديث...' : 'Refreshing...',
      staleRefreshWarning: ar
        ? 'تعذّر تحديث البيانات الآن — يتم عرض آخر بيانات متاحة.'
        : 'Refresh failed — showing last successfully loaded snapshot.',
    },
    tabs: {
      executive: ar ? 'الملخص التنفيذي' : 'Executive Overview',
      cashDebt: ar ? 'السيولة والذمم' : 'Cash, AR & AP',
      commercial: ar ? 'المبيعات والأصناف' : 'Sales & Products',
      inventory: ar ? 'المخزون ورأس المال' : 'Inventory & Capital',
      operations: ar ? 'المصروفات والنشاط' : 'Expenses & Activity',
    },
    kpis: {
      sectionTitle: ar ? 'المؤشرات المالية الرئيسية' : 'Executive Financial Health',
      netRevenue: ar ? 'صافي الإيرادات' : 'Net Revenue',
      netRevenueFormula: ar
        ? 'إجمالي فواتير البيع المؤكدة مطروحاً منها مرتجعات العملاء المؤكدة في الفترة.'
        : 'Confirmed sales invoices minus confirmed customer returns in the selected period.',
      grossProfit: ar ? 'مجمل الربح' : 'Gross Profit',
      grossProfitFormula: ar
        ? 'صافي الإيرادات مطروحاً منه تكلفة البضاعة المباعة (COGS) بالتكلفة التاريخية وقت البيع.'
        : 'Net revenue minus historical cost of goods sold (unitCostAtSale).',
      grossMargin: ar ? 'هامش مجمل الربح' : 'Gross Margin %',
      grossMarginFormula: ar
        ? '(مجمل الربح ÷ صافي الإيرادات) × 100. يتوقف عند نقص التكاليف التاريخية.'
        : '(Gross Profit / Net Revenue) × 100. Unavailable when historical costs are missing.',
      operatingProfit: ar ? 'الربح التشغيلي (المسجل)' : 'Operating Profit (Recorded)',
      operatingProfitFormula: ar
        ? 'مجمل الربح مطروحاً منه المصروفات التشغيلية المسجلة في الفترة (لا يشمل الضرائب أو الإهلاك غير المسجل).'
        : 'Gross profit minus recorded operating expenses in period (excludes unmodeled taxes/depreciation).',
      treasuryBalance: ar ? 'رصيد الخزينة' : 'Treasury Balance',
      treasuryFormula: ar
        ? 'لقطة حالية: الرصيد الافتتاحي + كل المقبوضات النقدية − كل المدفوعات والمصروفات.'
        : 'Current snapshot: Opening balance + all cash receipts − all cash disbursements & expenses.',
      receivables: ar ? 'مستحقات لدى العملاء' : 'Accounts Receivable',
      receivablesFormula: ar
        ? 'لقطة حالية: إجمالي الأرصدة المدينة المفتوحة على العملاء (باستثناء الأرصدة الدائنة للعملاء).'
        : 'Current snapshot: Positive customer balances owed to the business (excludes customer credits).',
      payables: ar ? 'التزامات للموردين' : 'Accounts Payable',
      payablesFormula: ar
        ? 'لقطة حالية: إجمالي المستحقات المفتوحة للموردين (باستثناء الدفعات المقدمة للموردين).'
        : 'Current snapshot: Positive supplier balances owed by the business (excludes supplier advances).',
      inventoryAtCost: ar ? 'قيمة المخزون بالتكلفة' : 'Inventory Value at Cost',
      inventoryAtCostFormula: ar
        ? 'لقطة حالية الآن: القيمة الدفتيرية للمخزون المتاح بسعر التكلفة — ليست نقداً وليست مبيعات.'
        : 'Current snapshot as of now: Book value of on-hand stock at unit cost — neither cash nor revenue.',
      asOfNow: ar ? 'لقطة حالية' : 'As of now',
      periodBasis: ar ? 'خلال الفترة' : 'Period total',
      unavailable: ar ? 'غير متاح' : 'Unavailable',
      missingCostsTag: ar ? 'تكلفة تاريخية ناقصة' : 'Missing historical cost',
      noOpeningBalanceTag: ar ? 'بدون رصيد افتتاحي' : 'No opening balance',
      newMetric: ar ? 'جديد' : 'New',
      ptsUnit: ar ? 'نقطة' : 'pts',
      restrictedViewer: ar ? 'مخفي حسب الصلاحية' : 'Restricted by role',
    },
    secondary: {
      grossSales: ar ? 'إجمالي المبيعات (قبل المرتجع)' : 'Gross Sales (Pre-Return)',
      customerReturns: ar ? 'مرتجعات العملاء' : 'Customer Returns',
      invoicesCount: ar ? 'فواتير البيع المؤكدة' : 'Confirmed Sales Invoices',
      aov: ar ? 'متوسط قيمة الفاتورة (AOV)' : 'Average Order Value (AOV)',
      purchases: ar ? 'المشتريات المستلمة' : 'Purchases Received',
      operatingExpenses: ar ? 'المصروفات التشغيلية' : 'Operating Expenses',
      cashCollected: ar ? 'المقبوضات النقدية' : 'Cash Collected',
      cashPaid: ar ? 'المدفوعات النقدية' : 'Cash Paid',
      netCashMovement: ar ? 'صافي حركة النقدية' : 'Net Cash Movement',
      unitsOnHand: ar ? 'الكمية المتاحة الآن' : 'Units On Hand (Now)',
      lowOutSkus: ar ? 'منخفض / نافد' : 'Low / Out-of-Stock SKUs',
      expiryRiskVal: ar ? 'قيمة الصلاحيات المعرضة' : 'Expired & Near-Expiry Value',
      discounts: ar ? 'إجمالي الخصومات' : 'Total Discounts',
      collectionRate: ar ? 'نسبة تحصيل الفترة' : 'Period Collection Rate',
    },
    charts: {
      revCogsProfitTitle: ar ? 'الإيرادات مقابل التكلفة ومجمل الربح' : 'Revenue vs COGS vs Gross Profit',
      revCogsProfitSub: ar
        ? 'تطور صافي الإيرادات وتكلفة البضاعة ومجمل الربح عبر الفترة المحددة.'
        : 'Net revenue, historical COGS, and gross profit across period buckets.',
      revExpOpProfitTitle: ar ? 'الإيرادات مقابل المصروفات والربح التشغيلي' : 'Revenue vs Expenses vs Operating Profit',
      revExpOpProfitSub: ar
        ? 'يقارن صافي الإيرادات بالمصروفات التشغيلية المسجلة وصافي الربح التشغيلي.'
        : 'Compares net revenue against recorded operating expenses and operating profit.',
      cashInOutTitle: ar ? 'المقبوضات مقابل المدفوعات النقدية' : 'Cash In vs Cash Out',
      cashInOutSub: ar
        ? 'الحركة الفعلية للخزينة من السندات والدفعات النقدية والمصروفات (وليست إجماليات الفواتير).'
        : 'Actual treasury receipts vs disbursements (never credit invoice totals).',
      netCashTitle: ar ? 'صافي حركة النقدية (موجب / سالب)' : 'Net Cash Movement (Inflow / Outflow)',
      netCashSub: ar
        ? 'الفرق الصافي بين المقبوضات والمدفوعات في كل فترة زمنية حول خط الصفر.'
        : 'Diverging net cash movement around zero per time bucket.',
      salesVsPurchasesTitle: ar ? 'المبيعات مقابل المشتريات' : 'Sales vs Purchases',
      salesVsPurchasesSub: ar
        ? 'مقارنة حجم صافي المبيعات مقابل فواتير المشتريات المؤكدة (المشتريات ليست تكلفة مبيعات).'
        : 'Net sales vs confirmed purchase invoices (purchases are procurement, not COGS).',
      arVsApTitle: ar ? 'المستحقات لدى العملاء مقابل التزامات الموردين' : 'Receivables vs Payables (Snapshot)',
      arVsApSub: ar
        ? 'مقارنة رصيد الذمم الحالي الآن بين ما لنا لدى العملاء وما علينا للموردين.'
        : 'Current balance-sheet snapshot comparing open customer AR vs supplier AP.',
      paymentStatusTitle: ar ? 'المبيعات حسب حالة السداد' : 'Sales by Payment Status',
      paymentStatusSub: ar
        ? 'توزيع فواتير البيع في الفترة بين مسدد بالكامل وجزئي وآجل ومدفوع بالزيادة.'
        : 'Period sales split by paid, partial, credit, and overpaid invoices.',
      salesByCategoryTitle: ar ? 'صافي المبيعات حسب التصنيف' : 'Net Revenue by Category',
      salesByCategorySub: ar
        ? 'أكثر التصنيفات مساهمة في صافي الإيرادات (شاملة «غير مصنف»).'
        : 'Top product categories ranked by net revenue (including Uncategorized).',
      profitByCategoryTitle: ar ? 'مجمل الربح حسب التصنيف' : 'Gross Profit by Category',
      profitByCategorySub: ar
        ? 'التصنيفات الأكثر ربحية؛ التصنيفات ذات التكلفة الناقصة تُعرض كغير مكتملة.'
        : 'Categories ranked by gross profit; categories with missing costs are flagged.',
      topProductsRevTitle: ar ? 'أعلى الأصناف حسب الإيرادات' : 'Top Products by Net Revenue',
      topProductsRevSub: ar
        ? 'الأصناف الأعلى مبيعاً بالقيمة الصافية خلال الفترة.'
        : 'Highest net revenue products during the selected period.',
      topProductsProfitTitle: ar ? 'أعلى الأصناف حسب مجمل الربح' : 'Top Products by Gross Profit',
      topProductsProfitSub: ar
        ? 'الأصناف التي تحقق أعلى ربح فعلي (مبني على التكلفة التاريخية).'
        : 'Products driving the most gross profit based on historical cost.',
      topProductsUnitsTitle: ar ? 'أعلى الأصناف حسب الكمية المباعة' : 'Top Products by Units Sold',
      topProductsUnitsSub: ar
        ? 'الأصناف الأكثر دوراناً بعدد القطع الصافي بعد المرتجعات.'
        : 'Highest-volume SKUs by net units sold after returns.',
      expensesByCatTitle: ar ? 'المصروفات التشغيلية حسب البند' : 'Operating Expenses by Category',
      expensesByCatSub: ar
        ? 'توزيع المصروفات المسجلة خلال الفترة مرتبة من الأعلى للأقل.'
        : 'Recorded period expenses sorted descending by category.',
      inventoryByCatTitle: ar ? 'قيمة المخزون بالتكلفة حسب التصنيف' : 'Inventory Value at Cost by Category',
      inventoryByCatSub: ar
        ? 'رأس المال المربوط في المخزون حالياً لكل تصنيف (لقطة حالية).'
        : 'Current working capital tied up in stock by category (snapshot).',
      inventoryHealthTitle: ar ? 'صحة المخزون والمخاطر (لقطة حالية)' : 'Inventory Health Breakdown (Snapshot)',
      inventoryHealthSub: ar
        ? 'توزيع الأصناف والكميات بين صحي ومنخفض ونافد وتالف وقريب الانتهاء.'
        : 'SKU & unit breakdown across healthy, low, out-of-stock, damaged, and expiry risk.',
      receivablesAgingTitle: ar ? 'أعمار مستحقات العملاء' : 'Receivables Aging Schedule',
      receivablesAgingSub: ar
        ? 'توزيع الديون المفتوحة حسب عمر الفاتورة منذ تاريخ الإصدار.'
        : 'Open customer balances bucketed by invoice issue age.',
      payablesAgingTitle: ar ? 'أعمار التزامات الموردين' : 'Payables Aging Schedule',
      payablesAgingSub: ar
        ? 'توزيع المستحقات المفتوحة للموردين حسب عمر فاتورة الشراء.'
        : 'Open supplier balances bucketed by purchase invoice issue age.',
      monthlyOverviewTitle: ar ? 'نظرة شهرية شاملة (آخر 6 أشهر)' : 'Monthly Business Overview (Last 6 Months)',
      monthlyOverviewSub: ar
        ? 'صافي الإيرادات والمصروفات ومجمل الربح وصافي حركة النقدية شهرياً.'
        : 'Six-month view of net revenue, operating expenses, gross profit, and net cash flow.',
      emptyChart: ar ? 'لا توجد بيانات مسجلة لعرض هذا الرسم في الفترة المختارة.' : 'No recorded data available for this chart in the selected period.',
      series: {
        netRevenue: ar ? 'صافي الإيرادات' : 'Net Revenue',
        cogs: ar ? 'تكلفة المبيعات (COGS)' : 'COGS',
        grossProfit: ar ? 'مجمل الربح' : 'Gross Profit',
        expenses: ar ? 'المصروفات' : 'Expenses',
        operatingProfit: ar ? 'الربح التشغيلي' : 'Operating Profit',
        cashIn: ar ? 'المقبوضات' : 'Cash In',
        cashOut: ar ? 'المدفوعات' : 'Cash Out',
        netCash: ar ? 'صافي النقدية' : 'Net Cash',
        purchases: ar ? 'المشتريات' : 'Purchases',
        receivables: ar ? 'مستحقات العملاء' : 'Receivables (AR)',
        payables: ar ? 'التزامات الموردين' : 'Payables (AP)',
        collected: ar ? 'المحصّل' : 'Collected',
        outstanding: ar ? 'المتبقي' : 'Outstanding',
        units: ar ? 'القطع' : 'Units',
        skus: ar ? 'الأصناف' : 'SKUs',
      },
      viewReport: ar ? 'عرض التفاصيل' : 'View details',
    },
    sections: {
      alertsTitle: ar ? 'تحتاج انتباهاً فورياً' : 'Needs Attention — Prioritized Risks',
      alertsEmpty: ar ? 'لا توجد مخاطر مالية أو مخزنية عاجلة حالياً.' : 'No urgent financial or inventory risks detected right now.',
      alertDomainAll: ar ? 'الكل' : 'All',
      alertDomainFinancial: ar ? 'مالي' : 'Financial',
      alertDomainReceivables: ar ? 'الذمم' : 'AR / AP',
      alertDomainInventory: ar ? 'المخزون' : 'Inventory',
      cashBridgeTitle: ar ? 'ملخص تدفق الخزينة' : 'Treasury Cash Bridge',
      openingCash: ar ? 'رصيد أول الفترة' : 'Period Opening Cash',
      closingCashPeriod: ar ? 'رصيد آخر الفترة' : 'Period Closing Cash',
      currentCash: ar ? 'الرصيد الحالي الآن' : 'Current Treasury Balance',
      receiptsBySource: ar ? 'مصادر المقبوضات' : 'Receipts by Source',
      paymentsBySource: ar ? 'مصارف المدفوعات' : 'Disbursements by Source',
      byPaymentMethod: ar ? 'حسب وسيلة الدفع' : 'By Payment Method',
      receivablesPanel: ar ? 'مستحقات العملاء (الذمم المدينة)' : 'Customer Receivables (AR)',
      payablesPanel: ar ? 'التزامات الموردين (الذمم الدائنة)' : 'Supplier Payables (AP)',
      overdue30: ar ? 'متأخر (+30 يوماً)' : 'Overdue (30+ days)',
      current0_30: ar ? 'حالي (0–30 يوماً)' : 'Current (0–30 days)',
      customerCredits: ar ? 'أرصدة دائنة للعملاء (مفصولة)' : 'Customer Credits (Separate)',
      supplierAdvances: ar ? 'دفعات مقدمة للموردين (مفصولة)' : 'Supplier Advances (Separate)',
      openInvoices: ar ? 'فواتير مفتوحة' : 'Open invoices',
      oldestAge: ar ? 'أقدم فاتورة' : 'Oldest invoice',
      topDebtors: ar ? 'أكبر العملاء المدينين' : 'Top Customer Debtors',
      topSuppliers: ar ? 'أكبر الموردين المستحق لهم' : 'Top Supplier Balances',
      inventoryValTitle: ar ? 'تقييم المخزون ورأس المال العامل (لقطة حالية)' : 'Inventory Valuation & Working Capital (Current Snapshot)',
      potentialRetail: ar ? 'القيمة البيعية المحتملة (تقديرية)' : 'Potential Retail Value (Estimate)',
      unrealizedMargin: ar ? 'الربح المحتمل غير المحقق (تقديري)' : 'Potential Unrealized Margin (Estimate)',
      damagedValue: ar ? 'قيمة التالف والمحجوز بالتكلفة' : 'Damaged & Quarantined (Cost)',
      expiredValue: ar ? 'قيمة منتهي الصلاحية بالتكلفة' : 'Expired Stock (Cost)',
      nearExpiryValue: ar ? 'قيمة قريب الانتهاء بالتكلفة' : 'Near-Expiry Stock (Cost)',
      slowMovingValue: ar ? 'قيمة الراكد وبطيء الحركة' : 'Slow & Non-Moving Value',
      stockTurnover: ar ? 'معدل دوران المخزون (سنوي)' : 'Stock Turnover (Annualized)',
      daysOfInventory: ar ? 'أيام تغطية المخزون (DOI)' : 'Days of Inventory (DOI)',
      inventoryTables: {
        highestValue: ar ? 'أعلى أصناف بقيمة مخزنية' : 'Highest Value SKUs',
        slowMoving: ar ? 'أصناف راكدة / بطيئة الحركة' : 'Slow & Non-Moving Stock',
        nearExpiry: ar ? 'تشغيلات منتهية وقريبة الانتهاء' : 'Expired & Near-Expiry Batches',
        reorder: ar ? 'توصيات إعادة الطلب' : 'Reorder Recommendations',
        issues: ar ? 'مشكلات بيانات المخزون' : 'Stock & Pricing Data Issues',
        lowMargin: ar ? 'مبيعات مرتفعة بهامش منخفض (<12%)' : 'High Sales, Low Margin (<12%)',
      },
      customerMixTitle: ar ? 'تركّز العملاء والاحتفاظ' : 'Customer Concentration & Repeat Mix',
      activeCustomers: ar ? 'عملاء نشطون' : 'Active Customers',
      newCustomers: ar ? 'عملاء جدد' : 'New',
      repeatCustomers: ar ? 'عملاء متكررون' : 'Repeat',
      recentActivityTitle: ar ? 'أحدث الحركات المالية والمخزنية' : 'Recent Financial & Operational Activity',
      coverageTitle: ar ? 'شفافية البيانات وجودة التغطية المحاسبية' : 'Data Quality, Reconciliation & Coverage Disclosures',
      coverageSub: ar
        ? 'يوضح هذا القسم القيود الفعلية للبيانات المسجلة لضمان عدم عرض أي رقم مُخمن أو غير مدعوم.'
        : 'Transparent view of data completeness and schema boundaries so no unsupported metric is ever fabricated.',
      exportSummary: ar ? 'تصدير ملخص CSV' : 'Export Summary CSV',
    },
    cols: {
      item: ar ? 'الصنف' : 'Product',
      category: ar ? 'التصنيف' : 'Category',
      party: ar ? 'الطرف' : 'Party',
      amount: ar ? 'المبلغ' : 'Amount',
      revenue: ar ? 'صافي الإيراد' : 'Net Revenue',
      grossProfit: ar ? 'مجمل الربح' : 'Gross Profit',
      margin: ar ? 'الهامش %' : 'Margin %',
      units: ar ? 'الكمية' : 'Units',
      sold90d: ar ? 'مباع (90ي)' : 'Sold (90d)',
      stock: ar ? 'المتاح' : 'On Hand',
      costVal: ar ? 'القيمة بالتكلفة' : 'Cost Value',
      daysCover: ar ? 'أيام التغطية' : 'Days Cover',
      expiry: ar ? 'تاريخ الانتهاء' : 'Expiry Date',
      batch: ar ? 'التشغيلة' : 'Batch',
      remaining: ar ? 'المتبقي' : 'Remaining',
      overdue: ar ? 'متأخر +30ي' : '30+ Overdue',
      oldest: ar ? 'الأقدم' : 'Oldest',
      share: ar ? 'الحصة' : 'Share',
      invoices: ar ? 'الفواتير' : 'Invoices',
      date: ar ? 'التاريخ' : 'Date',
      doc: ar ? 'المستند' : 'Document',
      type: ar ? 'النوع' : 'Type',
      deficit: ar ? 'العجز' : 'Deficit',
      reorderAt: ar ? 'حد الطلب' : 'Reorder At',
      issue: ar ? 'المشكلة' : 'Issue',
      daysUnit: ar ? 'ي' : 'd',
      inAmount: ar ? 'وارد' : 'In',
      outAmount: ar ? 'صادر' : 'Out',
      balance: ar ? 'الرصيد' : 'Balance',
    },
    issueLabels: {
      negative_stock: ar ? 'رصيد سالب' : 'Negative stock',
      missing_cost: ar ? 'بدون تكلفة شراء' : 'Missing cost price',
      missing_price: ar ? 'بدون سعر بيع' : 'Missing sale price',
      batch_mismatch: ar ? 'تعارض تشغيلات مع الرصيد' : 'Batch/stock mismatch',
    } as Record<string, string>,
  };
}

export type DashboardCopy = ReturnType<typeof dashboardCopy>;
