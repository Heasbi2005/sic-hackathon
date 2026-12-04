import React, { useMemo, useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { dashboardAnalytics, type DashboardPeriod } from '../utils/dashboard';
import { formatEGP, formatDateArabic, getMovementLabel } from '../utils/inventory';
import { Plus, ShoppingCart, ArrowLeft, AlertTriangle, TrendingUp, ArrowDownUp, PieChart } from 'lucide-react';
import { calculateFinancialSummary } from '../utils/accounting';

const periods: Array<[DashboardPeriod, string]> = [
  ['today', 'اليوم'],
  ['7days', '7 أيام'],
  ['30days', '30 يوم'],
  ['month', 'هذا الشهر'],
];

const colors = ['#5148D8', '#159B62', '#B97F22', '#C94242', '#69738D', '#247D96'];

export const DashboardPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    stockOutInvoices,
    purchaseInvoices,
    paymentVouchers,
    returns,
    expiryAlertDays,
    inventoryAudits,
    companies,
    suppliers,
    delegates,
    financialEntries,
    movements,
  } = useInventory();
  const { navigate } = useRouter();
  const [period, setPeriod] = useState<DashboardPeriod>('7days');
  const [chartTab, setChartTab] = useState<'sales' | 'flow' | 'distribution'>('sales');
  const [selected, setSelected] = useState<number | null>(null);
  const [group, setGroup] = useState<number | null>(null);

  const analytics = useMemo(
    () => dashboardAnalytics(products, stockOutInvoices, movements, period, new Date(), returns, expiryAlertDays),
    [products, stockOutInvoices, movements, period, returns, expiryAlertDays]
  );
  const todayInvoicesCount = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return stockOutInvoices.filter(inv => (inv.date || '').slice(0, 10) === todayStr).length;
  }, [stockOutInvoices]);
  const recent = useMemo(() => [...movements].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 5), [movements]);

  const maxSales = Math.max(1, ...analytics.days.map(d => d.sales));
  const maxFlow = Math.max(1, ...analytics.days.flatMap(d => [d.inbound, d.outbound]));

  const financial = useMemo(() => calculateFinancialSummary({
    products,
    stockOutInvoices,
    purchaseInvoices,
    paymentVouchers,
    returns,
    inventoryAudits,
    companies,
    suppliers,
    delegates,
    openingCash: financialEntries.filter(entry => entry.kind === 'opening_balance').reduce((total, entry) => total + entry.amount, 0),
    expenses: financialEntries.filter(entry => entry.kind === 'expense').reduce((total, entry) => total + entry.amount, 0),
  }), [products, stockOutInvoices, purchaseInvoices, paymentVouchers, returns, inventoryAudits, companies, suppliers, delegates, financialEntries]);

  const groups = analytics.groups.slice(0, 5);
  if (analytics.groups.length > 5) {
    groups.push({
      label: 'تصنيفات أخرى',
      value: analytics.groups.slice(5).reduce((sum, g) => sum + g.value, 0),
    });
  }

  let offset = 0;
  const slices = groups.map((entry, i) => {
    const fraction = analytics.value ? entry.value / analytics.value : 0;
    const slice = { ...entry, color: colors[i], start: offset, fraction };
    offset += fraction;
    return slice;
  });

  const alertItems = [
    { label: 'نفاد المخزون', count: analytics.out, filter: 'out' },
    { label: 'مخزون منخفض', count: analytics.low, filter: 'low' },
    { label: 'قريب الانتهاء', count: analytics.expiring, filter: 'expiring' },
    { label: 'منتهي الصلاحية', count: analytics.expired, filter: 'expired' },
  ];

  const hasAlerts = alertItems.some(a => a.count > 0);

  return (
    <PageContainer>
      <PageHeader
        title="لوحة التحكم"
        actions={
          currentUser?.role === 'admin' ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                className="flex-1 sm:flex-none"
                variant="primary"
                icon={<ShoppingCart className="size-4" />}
                onClick={() => navigate('/quick-sell')}
              >
                + بيع جديد
              </Button>
              <Button
                className="flex-1 sm:flex-none"
                variant="secondary"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/stock-in')}
              >
                + استلام بضاعة
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* 1. 4-Card Compact Stat Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Card 1: مبيعات اليوم */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-2xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-slate-500">مبيعات اليوم</span>
            <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-mono text-[10px] font-bold">
              {todayInvoicesCount} فواتير
            </span>
          </div>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-black tabular-nums text-slate-900">
            {formatEGP(analytics.todaySales)}
          </span>
        </div>

        {/* Card 2: السيولة الفعلية بالخزينة */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 block">السيولة الفعلية بالخزينة</span>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-black tabular-nums text-indigo-700">
            {financial.paymentDataIncomplete ? 'غير متاح' : formatEGP(financial.cashInBox)}
          </span>
        </div>

        {/* Card 3: قيمة المخزون بالتكلفة (وبداخله عدد الأصناف كـ Badge فرعي) */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-2xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-slate-500">قيمة المخزون بالتكلفة</span>
            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
              {products.length} صنف
            </span>
          </div>
          <span className="mt-1 block font-mono text-lg sm:text-xl font-black tabular-nums text-slate-900">
            {formatEGP(analytics.value)}
          </span>
        </div>

        {/* Card 4: صافي المديونيات (سطران مدمجان: لينا / علينا) */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-2xs flex flex-col justify-between">
          <span className="text-[11px] font-bold text-slate-500 block">صافي المديونيات</span>
          <div className="mt-1 space-y-0.5 font-mono text-[11px] font-bold tabular-nums">
            <div className="flex items-center justify-between text-emerald-700">
              <span className="font-sans font-medium text-[10px] text-slate-500">مستحقات العملاء:</span>
              <span>{formatEGP(financial.customersOwedToUs)}</span>
            </div>
            <div className="flex items-center justify-between text-rose-700">
              <span className="font-sans font-medium text-[10px] text-slate-500">التزامات الموردين:</span>
              <span>{formatEGP(financial.suppliersOwedByUs)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Smart Alert Strip */}
      {hasAlerts ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900 shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-2 flex-wrap">
            <AlertTriangle className="size-4 shrink-0 text-amber-600" />
            <span className="font-bold text-[11px]">تنبيهات المخزون:</span>
            {alertItems.filter(a => a.count > 0).map(alert => (
              <button
                key={alert.filter}
                onClick={() => navigate(`/inventory?status=${alert.filter}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-300/60 px-2 py-0.5 text-[11px] font-bold text-amber-950 hover:bg-amber-100/50 transition-colors cursor-pointer"
              >
                <span>{alert.label}</span>
                <span className="font-mono tabular-nums text-rose-700 font-black">{alert.count}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => navigate('/inventory')}
            className="text-[11px] font-bold text-amber-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>معاينة المخزون</span>
            <ArrowLeft className="size-3" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2 text-xs text-emerald-800 shadow-2xs">
          <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
          <span className="text-[11px] font-bold">الحالة المخزنية ممتازة (لا توجد نواقص أو تواريخ قريبة الانتهاء)</span>
        </div>
      )}

      {/* 3. Unified Tabbed Analytics Card */}
      <div className="bg-white border border-slate-200/60 rounded-xl shadow-xs overflow-hidden">
        {/* Header with Navigation Tabs and Period Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between border-b border-slate-200/80 px-4 py-2.5 gap-2.5 bg-slate-50/50">
          <div className="flex items-center gap-1 bg-slate-200/60 p-1 rounded-xl self-start">
            <button
              onClick={() => { setChartTab('sales'); setSelected(null); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                chartTab === 'sales' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp className="size-3.5" />
              <span>المبيعات</span>
            </button>
            <button
              onClick={() => { setChartTab('flow'); setSelected(null); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                chartTab === 'flow' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownUp className="size-3.5" />
              <span>حركة المخزون</span>
            </button>
            <button
              onClick={() => { setChartTab('distribution'); setSelected(null); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                chartTab === 'distribution' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PieChart className="size-3.5" />
              <span>التوزيع</span>
            </button>
          </div>

          <div className="flex items-center gap-1 self-end sm:self-auto" aria-label="فترة التحليل">
            {periods.map(([key, label]) => (
              <button
                key={key}
                onClick={() => { setPeriod(key); setSelected(null); }}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  period === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Content */}
        <div className="p-4 sm:p-5">
          {chartTab === 'sales' && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-slate-500 font-medium">
                  إجمالي فواتير الفترة: <strong className="text-slate-900 font-mono">{formatEGP(analytics.days.reduce((sum, d) => sum + d.sales, 0))}</strong>
                </span>
                <span className="text-xs font-bold text-indigo-700 font-mono">
                  {selected !== null ? `${analytics.days[selected].label}: ${formatEGP(analytics.days[selected].sales)}` : ''}
                </span>
              </div>
              {analytics.days.some(d => d.sales !== 0) ? (
                <>
                  <div className="overflow-x-auto pb-2 no-scrollbar">
                    <div className="mt-4 flex h-48 sm:h-52 items-end gap-1.5 sm:gap-1 border-b border-slate-200 min-w-[340px] sm:min-w-0" dir="ltr">
                      {analytics.days.map((day, i) => (
                        <button
                          key={day.key}
                          className="group flex h-full min-w-0 flex-1 items-end justify-center cursor-pointer p-0.5 focus:outline-hidden"
                          aria-label={`${day.label}: ${formatEGP(day.sales)}`}
                          title={`${day.label}: ${formatEGP(day.sales)}`}
                          onFocus={() => setSelected(i)}
                          onMouseEnter={() => setSelected(i)}
                          onClick={() => setSelected(i)}
                        >
                          <span
                            className={`w-full max-w-10 rounded-t transition-all ${
                              selected === i ? 'bg-indigo-800 ring-2 ring-indigo-400' : 'bg-indigo-600 hover:bg-indigo-700'
                            }`}
                            style={{ height: `${Math.max(day.sales ? 3 : 0, (day.sales / maxSales) * 100)}%` }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-slate-500 font-mono" dir="ltr">
                    <span>{analytics.days[0].label}</span>
                    <span>{analytics.days.at(-1)?.label}</span>
                  </div>
                </>
              ) : (
                <div className="flex h-48 items-center justify-center text-xs text-slate-500">
                  لا توجد مبيعات مسجلة في هذه الفترة.
                </div>
              )}
            </div>
          )}

          {chartTab === 'flow' && (
            <div>
              <div className="flex items-center justify-between mb-2 text-xs">
                <span className="text-slate-500 font-medium">حركة الوارد والصادر بالقطع</span>
                <div className="flex gap-4 font-mono font-bold">
                  <span className="text-emerald-700">وارد: +{analytics.days.reduce((sum, d) => sum + d.inbound, 0)} ق</span>
                  <span className="text-indigo-700">صادر: -{analytics.days.reduce((sum, d) => sum + d.outbound, 0)} ق</span>
                </div>
              </div>
              {analytics.days.some(d => d.inbound || d.outbound) ? (
                <>
                  <div className="overflow-x-auto pb-2 no-scrollbar">
                    <div className="mt-4 flex h-44 sm:h-48 items-end gap-1.5 sm:gap-1 min-w-[340px] sm:min-w-0 border-b border-slate-200" dir="ltr">
                      {analytics.days.map(day => (
                        <div
                          key={day.key}
                          tabIndex={0}
                          title={`${day.label}: وارد ${day.inbound}، صادر ${day.outbound}`}
                          className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 cursor-pointer p-0.5"
                        >
                          <span className="w-1/2 max-w-4 rounded-t bg-emerald-600" style={{ height: `${(day.inbound / maxFlow) * 100}%` }} />
                          <span className="w-1/2 max-w-4 rounded-t bg-indigo-600" style={{ height: `${(day.outbound / maxFlow) * 100}%` }} />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-slate-500 font-mono" dir="ltr">
                    <span>{analytics.days[0].label}</span>
                    <span>{analytics.days.at(-1)?.label}</span>
                  </div>
                </>
              ) : (
                <div className="flex h-44 items-center justify-center text-xs text-slate-500">
                  لا توجد حركات وارد أو صادر في هذه الفترة.
                </div>
              )}
            </div>
          )}

          {chartTab === 'distribution' && (
            <div>
              {analytics.value > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                  <svg viewBox="0 0 160 160" className="mx-auto h-40 w-40 -rotate-90" role="img" aria-label="توزيع قيمة المخزون">
                    <circle cx="80" cy="80" r="58" fill="none" stroke="#F0F2F8" strokeWidth="22" />
                    {slices.map((slice, i) => (
                      <circle
                        key={slice.label}
                        cx="80"
                        cy="80"
                        r="58"
                        pathLength="100"
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={group === i ? 26 : 22}
                        strokeDasharray={`${slice.fraction * 100} ${100 - slice.fraction * 100}`}
                        strokeDashoffset={-slice.start * 100}
                      >
                        <title>{slice.label}: {formatEGP(slice.value)}</title>
                      </circle>
                    ))}
                  </svg>
                  <ul className="space-y-1.5 text-xs">
                    {slices.map((slice, i) => (
                      <li key={slice.label}>
                        <div
                          className={`flex items-center justify-between p-2 rounded-lg transition-colors ${
                            group === i ? 'bg-slate-100 font-bold' : 'hover:bg-slate-50'
                          }`}
                          onMouseEnter={() => setGroup(i)}
                          onMouseLeave={() => setGroup(null)}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span className="size-2 rounded-full shrink-0" style={{ background: slice.color }} />
                            <span className="truncate">{slice.label}</span>
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">{formatEGP(slice.value)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="flex h-44 items-center justify-center text-xs text-slate-500">
                  لا توجد قيمة مخزون لعرضها.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. Recent Movements Stream */}
      <div className="bg-white border border-slate-200/60 rounded-xl p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-bold text-xs sm:text-sm text-slate-900">آخر حركات المخزن</h3>
          <Button variant="ghost" size="sm" onClick={() => navigate('/movements')}>
            عرض السجل الكامل
          </Button>
        </div>
        {recent.length ? (
          <ul className="divide-y divide-slate-100 text-xs">
            {recent.map(movement => (
              <li key={movement.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-bold text-slate-900">{movement.productName}</p>
                  <span className="text-slate-500 text-[11px]">
                    {getMovementLabel(movement.type).title} · {formatDateArabic(movement.timestamp)}
                  </span>
                </div>
                <strong className="tabular-nums text-slate-900 font-mono font-bold">{Math.abs(movement.quantity)} قطعة</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-xs text-slate-500">لا توجد حركات مسجلة مؤخراً.</p>
        )}
      </div>
    </PageContainer>
  );
};
