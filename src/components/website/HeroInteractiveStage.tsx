import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  BellRing,
  Bot,
  Boxes,
  CheckCircle2,
  LayoutDashboard,
  PackageCheck,
  Pause,
  Play,
  Receipt,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Badge, Button, StatusPill } from '../ui';
import { useLocale } from '../../context/LocaleContext';

type StageTab = 'overview' | 'batches' | 'ai';

interface DayMetric {
  id: string;
  labelAr: string;
  labelEn: string;
  sales: number;
  orders: number;
  heightClass: string;
}

const WEEK_DATA: DayMetric[] = [
  { id: 'sat', labelAr: 'السبت', labelEn: 'Sat', sales: 31400, orders: 64, heightClass: 'h-12' },
  { id: 'sun', labelAr: 'الأحد', labelEn: 'Sun', sales: 36800, orders: 72, heightClass: 'h-16' },
  { id: 'mon', labelAr: 'الاثنين', labelEn: 'Mon', sales: 34200, orders: 69, heightClass: 'h-14' },
  { id: 'tue', labelAr: 'الثلاثاء', labelEn: 'Tue', sales: 42900, orders: 86, heightClass: 'h-20' },
  { id: 'wed', labelAr: 'الأربعاء', labelEn: 'Wed', sales: 39500, orders: 78, heightClass: 'h-[72px]' },
  { id: 'thu', labelAr: 'الخميس', labelEn: 'Thu', sales: 51200, orders: 104, heightClass: 'h-24' },
  { id: 'fri', labelAr: 'الجمعة', labelEn: 'Fri', sales: 48650, orders: 96, heightClass: 'h-[88px]' },
];

const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const;
const CYCLE_DURATION_MS = 3000;
const TAB_ORDER: StageTab[] = ['overview', 'batches', 'ai'];

export const HeroInteractiveStage: React.FC = () => {
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const shouldReduceMotion = useReducedMotion();

  const [activeTab, setActiveTab] = useState<StageTab>('overview');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(WEEK_DATA.length - 1);
  const [clearanceApplied, setClearanceApplied] = useState(false);
  const [aiApproved, setAiApproved] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const [cycleProgress, setCycleProgress] = useState(0);

  // Faster, smooth auto-rotation with live progress tracking
  useEffect(() => {
    if (shouldReduceMotion || isPaused || userInteracted) return;
    const tickMs = 40;
    const step = tickMs / CYCLE_DURATION_MS;
    const timer = window.setInterval(() => {
      setCycleProgress(prev => {
        const next = prev + step;
        if (next >= 1) {
          setActiveTab(current => TAB_ORDER[(TAB_ORDER.indexOf(current) + 1) % TAB_ORDER.length]);
          return 0;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion, isPaused, userInteracted]);

  const selectTab = (tab: StageTab) => {
    setUserInteracted(true);
    setCycleProgress(1);
    setActiveTab(tab);
  };

  const toggleAutoPlay = () => {
    if (userInteracted) {
      setUserInteracted(false);
      setCycleProgress(0);
    } else {
      setUserInteracted(true);
      setCycleProgress(1);
    }
  };

  const selectedDay = WEEK_DATA[selectedDayIndex] ?? WEEK_DATA[WEEK_DATA.length - 1];
  const currency = isAr ? 'ج.م' : 'EGP';
  const todaySales = clearanceApplied ? 51420 : 48650;
  const forecastPct = aiApproved ? '+26%' : '+22%';
  const activeStockCount = aiApproved ? '3,750' : '3,250';

  const tabs: Array<{ id: StageTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: isAr ? 'نظرة عامة' : 'Overview', icon: LayoutDashboard },
    { id: 'batches', label: isAr ? 'التشغيلات' : 'FEFO', icon: Boxes },
    { id: 'ai', label: isAr ? 'الذكاء' : 'AI Copilot', icon: Sparkles },
  ];

  const batches = [
    {
      code: 'BATCH-2409',
      name: isAr ? 'لبن كامل الدسم 1 لتر' : 'Whole Milk 1L',
      qty: isAr ? '140 عبوة' : '140 units',
      days: isAr ? '118 يوم' : '118d left',
      status: 'closed' as const,
      statusLabel: isAr ? 'آمن' : 'Safe',
      barWidth: 'w-4/5',
      barColor: 'bg-success',
      actionable: false,
    },
    {
      code: 'BATCH-2318',
      name: isAr ? 'زبادي طبيعي 180 جم' : 'Plain Yogurt 180g',
      qty: isAr ? '36 عبوة' : '36 units',
      days: isAr ? '9 أيام' : '9d left',
      status: clearanceApplied ? ('closed' as const) : ('pending' as const),
      statusLabel: clearanceApplied
        ? isAr
          ? 'تصريف نشط'
          : 'Clearance active'
        : isAr
          ? 'قريب الانتهاء'
          : 'Near expiry',
      barWidth: clearanceApplied ? 'w-3/5' : 'w-1/3',
      barColor: clearanceApplied ? 'bg-success' : 'bg-warning',
      actionable: true,
    },
    {
      code: 'BATCH-2290',
      name: isAr ? 'عصير برتقال طازج 500 مل' : 'Fresh Orange Juice 500ml',
      qty: isAr ? '64 عبوة' : '64 units',
      days: isAr ? '42 يوم' : '42d left',
      status: 'confirmed' as const,
      statusLabel: isAr ? 'مراقب' : 'Tracked',
      barWidth: 'w-3/5',
      barColor: 'bg-info',
      actionable: false,
    },
  ];

  return (
    <div
      className="relative mx-auto w-full max-w-[640px] pt-4 sm:pt-9 pb-3 sm:px-4"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Subtle architectural backdrop halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-6 inset-y-2 rounded-3xl bg-gradient-to-br from-brand-600/12 via-surface-card/40 to-accent-yellow/15 blur-xl"
      />

      {/* Main Interactive Product Workspace Shell */}
      <div className="relative rounded-2xl border border-border-default bg-surface-card shadow-lg overflow-hidden">
        {/* Top Navy App Chrome */}
        <div className="bg-navy text-text-on-dark px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-border-dark-subtle">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="size-7 rounded-md bg-brand-600 text-text-on-brand inline-flex items-center justify-center shrink-0 shadow-xs">
              <Boxes className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-bold tracking-tight truncate">
                  {isAr ? 'لوحة حسابي الذكية' : 'Hesabi Workspace'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-card/10 px-2 py-0.5 text-[10px] font-semibold text-accent-yellow">
                  <span className="relative flex size-1.5" aria-hidden="true">
                    {!shouldReduceMotion && (
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                    )}
                    <span className="relative inline-flex size-1.5 rounded-full bg-success" />
                  </span>
                  <span>{isAr ? 'مباشر' : 'Live'}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Interactive View Tabs */}
          <div
            role="tablist"
            aria-label={isAr ? 'معاينة أقسام المنصة' : 'Workspace preview tabs'}
            className="inline-flex items-center rounded-lg bg-surface-sunken/35 p-1 gap-1"
          >
            {tabs.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
                  onClick={() => selectTab(tab.id)}
                  className={`relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-surface-card text-text-heading shadow-xs'
                      : 'text-text-on-dark-muted hover:text-text-on-dark'
                  }`}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Workspace Body: Mini Sidebar Rail + Live Canvas */}
        <div className="flex min-h-[340px] sm:min-h-[360px]">
          {/* Mini Brand Sidebar Rail */}
          <div
            aria-hidden="true"
            className="hidden sm:flex w-12 shrink-0 flex-col items-center justify-between bg-navy/95 py-3.5 border-e border-border-dark-subtle text-text-on-dark-muted"
          >
            <div className="flex flex-col items-center gap-2">
              {tabs.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <span
                    key={tab.id}
                    className={`size-8 rounded-lg inline-flex items-center justify-center transition-colors ${
                      isActive
                        ? 'bg-brand-600 text-text-on-brand shadow-xs'
                        : 'text-text-on-dark-muted/75'
                    }`}
                  >
                    <Icon className="size-4" />
                  </span>
                );
              })}
              <span className="size-8 rounded-lg inline-flex items-center justify-center text-text-on-dark-muted/60">
                <Receipt className="size-4" />
              </span>
            </div>
            <span className="size-7 rounded-full bg-surface-card/10 text-[10px] font-bold text-text-on-dark inline-flex items-center justify-center">
              AI
            </span>
          </div>

          {/* Main Interactive Canvas */}
          <div className="flex-1 min-w-0 bg-surface-page/70 p-3.5 sm:p-4 space-y-3.5">
            {/* Live KPI Strip */}
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 text-start">
              <div className="rounded-xl border border-border-default bg-surface-card p-2.5 sm:p-3 shadow-xs">
                <p className="text-[11px] text-text-muted truncate">
                  {isAr ? 'مبيعات اليوم' : "Today's Sales"}
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-1 flex-wrap">
                  <span className="text-sm sm:text-base font-bold text-text-heading ltr-isolate">
                    {todaySales.toLocaleString('en-US')}
                  </span>
                  <span className="text-[10px] font-semibold text-success-text bg-success-bg rounded px-1.5 py-0.5 ltr-isolate">
                    {clearanceApplied ? '+18.4%' : '+14.2%'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-border-default bg-surface-card p-2.5 sm:p-3 shadow-xs">
                <p className="text-[11px] text-text-muted truncate">
                  {isAr ? 'المخزون النشط' : 'Active Stock'}
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-1 flex-wrap">
                  <span className="text-sm sm:text-base font-bold text-text-heading ltr-isolate">
                    {activeStockCount}
                  </span>
                  <span className="text-[10px] font-semibold text-info-text bg-info-bg rounded px-1.5 py-0.5">
                    {isAr ? 'متوازن' : 'Healthy'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-border-default bg-surface-card p-2.5 sm:p-3 shadow-xs">
                <p className="text-[11px] text-text-muted truncate">
                  {isAr ? 'توقع النمو' : 'AI Forecast'}
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-1 flex-wrap">
                  <span className="text-sm sm:text-base font-bold text-brand-600 ltr-isolate">
                    {forecastPct}
                  </span>
                  <span className="text-[10px] font-semibold text-brand-700 bg-brand-50 rounded px-1.5 py-0.5">
                    {isAr ? 'الشهر القادم' : 'Next mo.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Animated Active Panel */}
            <AnimatePresence mode="wait">
              {activeTab === 'overview' && (
                <motion.div
                  key="overview"
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                  className="space-y-3"
                >
                  {/* Interactive 7-Day Revenue Bar Chart */}
                  <div className="rounded-xl border border-border-default bg-surface-card p-3.5 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-start">
                        <span className="size-7 rounded-md bg-brand-50 text-brand-600 inline-flex items-center justify-center shrink-0">
                          <BarChart3 className="size-4" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-text-heading">
                            {isAr ? 'أداء المبيعات الأسبوعي' : 'Weekly Sales Velocity'}
                          </p>
                          <p className="text-[11px] text-text-muted">
                            {isAr
                              ? `${selectedDay.labelAr}: ${selectedDay.sales.toLocaleString('en-US')} ${currency} (${selectedDay.orders} فاتورة)`
                              : `${selectedDay.labelEn}: ${selectedDay.sales.toLocaleString('en-US')} ${currency} (${selectedDay.orders} orders)`}
                          </p>
                        </div>
                      </div>
                      <Badge variant="success">
                        {isAr ? 'تحديث لحظي' : 'Real-time sync'}
                      </Badge>
                    </div>

                    {/* Interactive Bars */}
                    <div className="grid grid-cols-7 items-end gap-1.5 sm:gap-2 pt-2 h-32 border-b border-border-default pb-2">
                      {WEEK_DATA.map((day, index) => {
                        const isSelected = index === selectedDayIndex;
                        return (
                          <motion.button
                            key={day.id}
                            type="button"
                            whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
                            onClick={() => {
                              setUserInteracted(true);
                              setSelectedDayIndex(index);
                            }}
                            aria-label={isAr ? day.labelAr : day.labelEn}
                            className="group flex flex-col items-center justify-end gap-1.5 h-full cursor-pointer focus-visible:outline-2 focus-visible:outline-focus-ring rounded-md"
                          >
                            <motion.span
                              initial={shouldReduceMotion ? false : { scaleY: 0.35, opacity: 0.5 }}
                              animate={{ scaleY: 1, opacity: 1 }}
                              transition={{
                                duration: 0.4,
                                delay: index * 0.04,
                                ease: EASE_SMOOTH,
                              }}
                              className={`w-full max-w-7 origin-bottom rounded-t-md transition-colors ${day.heightClass} ${
                                isSelected
                                  ? 'bg-brand-600 shadow-xs'
                                  : 'bg-brand-500/25 group-hover:bg-brand-500/55'
                              }`}
                            />
                            <span
                              className={`text-[9px] sm:text-[10px] font-medium truncate max-w-full ${
                                isSelected ? 'text-brand-600 font-bold' : 'text-text-muted'
                              }`}
                            >
                              {isAr ? day.labelAr : day.labelEn}
                            </span>
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* Live Activity Footer */}
                    <div className="flex items-center justify-between gap-2 text-xs pt-0.5 flex-wrap">
                      <div className="flex items-center gap-2 text-text-body">
                        <PackageCheck className="size-4 text-success-text shrink-0" aria-hidden="true" />
                        <span>
                          {isAr
                            ? 'أحدث فاتورة: INV-1048 • 1,420 ج.م'
                            : 'Latest POS: INV-1048 • 1,420 EGP'}
                        </span>
                      </div>
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => selectTab('ai')}
                        className="text-brand-600 hover:text-brand-700 text-[11px] font-semibold"
                        icon={<ArrowUpRight className="size-3.5 rtl-flip" aria-hidden="true" />}
                        iconPosition="end"
                      >
                        {isAr ? 'مراجعة توصية AI' : 'Inspect AI action'}
                      </Button>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === 'batches' && (
                <motion.div
                  key="batches"
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                  className="rounded-xl border border-border-default bg-surface-card p-3.5 shadow-xs space-y-2.5 text-start"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border-default pb-2">
                    <div>
                      <p className="text-xs font-bold text-text-heading">
                        {isAr ? 'رادار التشغيلات والصلاحية (FEFO)' : 'Batch & Expiry Radar (FEFO)'}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        {isAr
                          ? 'الأولوية لصرف التشغيلات الأقرب للانتهاء تلقائياً'
                          : 'Automatically prioritizes batches closest to expiry'}
                      </p>
                    </div>
                    <Badge variant={clearanceApplied ? 'success' : 'warning'}>
                      {clearanceApplied
                        ? isAr
                          ? 'تم إنقاذ 2,770 ج.م'
                          : '2,770 EGP protected'
                        : isAr
                          ? '1 تشغيلة تحتاج إجراء'
                          : '1 batch needs action'}
                    </Badge>
                  </div>

                  <div className="divide-y divide-border-default">
                    {batches.map(batch => (
                      <div key={batch.code} className="py-2.5 flex items-center justify-between gap-2.5">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-text-heading truncate">
                              {batch.name}
                            </span>
                            <span className="text-[10px] font-medium text-text-muted ltr-isolate">
                              {batch.code}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 rounded-full bg-surface-muted overflow-hidden">
                              <div className={`h-full rounded-full transition-all duration-300 ${batch.barWidth} ${batch.barColor}`} />
                            </div>
                            <span className="text-[11px] text-text-muted">
                              {batch.qty} • {batch.days}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <StatusPill status={batch.status} label={batch.statusLabel} />
                          {batch.actionable && !clearanceApplied && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setUserInteracted(true);
                                setClearanceApplied(true);
                              }}
                              className="min-h-8 px-2.5 py-1 text-[11px]"
                            >
                              {isAr ? 'تفعيل خصم 15%' : 'Apply 15% off'}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {activeTab === 'ai' && (
                <motion.div
                  key="ai"
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                  className="rounded-xl border border-border-default bg-surface-card p-3.5 sm:p-4 shadow-xs space-y-3 text-start"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="size-8 rounded-lg bg-brand-50 text-brand-600 inline-flex items-center justify-center shrink-0">
                        <Bot className="size-4.5" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-text-heading">
                          {isAr ? 'توصية مساعد حسابي الذكي' : 'Hesabi AI Recommendation'}
                        </p>
                        <p className="text-[11px] text-text-muted">
                          {isAr ? 'تحليل سرعة الدوران والموسمية' : 'Velocity & seasonal demand analysis'}
                        </p>
                      </div>
                    </div>
                    <Badge variant="brand" className="ltr-isolate">
                      {isAr ? 'ثقة 94%' : '94% confidence'}
                    </Badge>
                  </div>

                  <div className="rounded-lg bg-brand-50/75 border border-brand-500/20 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-text-heading leading-relaxed">
                      {isAr
                        ? 'اطلب 500 وحدة من صنف (لبن كامل الدسم 1 لتر) قبل نفاده خلال 4 أيام لتجنب خسارة مبيعات متوقعة.'
                        : 'Reorder 500 units of Whole Milk 1L before stockout in 4 days to capture projected demand.'}
                    </p>
                    <p className="text-[11px] text-text-body">
                      {isAr
                        ? 'العائد المتوقع: +4,800 ج.م صافي ربح إضافي هذا الشهر'
                        : 'Projected impact: +4,800 EGP net margin this month'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                    {aiApproved ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-success-text">
                        <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                        <span>
                          {isAr
                            ? 'تمت جدولة أمر الشراء #PO-884 وتحديث التوقع'
                            : 'PO #PO-884 scheduled & forecast updated'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[11px] font-medium text-text-muted">
                        {isAr ? 'بانتظار موافقتك لتنفيذ الأمر' : 'Ready for your one-click approval'}
                      </span>
                    )}

                    <Button
                      variant={aiApproved ? 'outline' : 'primary'}
                      size="sm"
                      onClick={() => {
                        setUserInteracted(true);
                        setAiApproved(prev => !prev);
                      }}
                      className="min-h-8 px-3 py-1 text-xs"
                    >
                      {aiApproved
                        ? isAr
                          ? 'إعادة التجربة'
                          : 'Reset demo'
                        : isAr
                          ? 'اعتماد الخطة الآن'
                          : 'Approve Plan'}
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Simple Progress Bar below Workspace showing animation timing */}
      <div className="mt-3.5 px-1 flex items-center gap-3">
        <div
          className="flex-1 grid grid-cols-3 gap-2"
          aria-label={isAr ? 'تقدم العرض التلقائي' : 'Animation cycle progress'}
        >
          {tabs.map(tab => {
            const isActive = activeTab === tab.id;
            const fillScale = !isActive ? 0 : userInteracted || shouldReduceMotion ? 1 : cycleProgress;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                onClick={() => selectTab(tab.id)}
                aria-label={tab.label}
                className="group py-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-focus-ring rounded-full"
              >
                <div className="h-1.5 w-full rounded-full bg-border-strong/35 overflow-hidden">
                  <motion.div
                    initial={false}
                    animate={{ scaleX: fillScale }}
                    transition={{ duration: 0.08, ease: 'linear' }}
                    className={`h-full w-full rounded-full ltr:origin-left rtl:origin-right transition-colors ${
                      isActive ? 'bg-brand-600' : 'bg-transparent'
                    }`}
                  />
                </div>
              </motion.button>
            );
          })}
        </div>

        <motion.button
          type="button"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.94 }}
          onClick={toggleAutoPlay}
          aria-label={
            userInteracted
              ? isAr
                ? 'تشغيل العرض التلقائي'
                : 'Resume auto cycle'
              : isAr
                ? 'إيقاف العرض التلقائي'
                : 'Pause auto cycle'
          }
          className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-card/90 px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text-heading hover:border-border-strong transition-colors shadow-xs shrink-0 cursor-pointer"
        >
          {userInteracted ? (
            <Play className="size-3 text-brand-600" aria-hidden="true" />
          ) : (
            <Pause className="size-3 text-brand-600" aria-hidden="true" />
          )}
          <span className="ltr-isolate">
            {userInteracted
              ? isAr
                ? 'متوقف'
                : 'Paused'
              : isPaused
                ? isAr
                  ? 'مؤقت'
                  : 'Hold'
                : `${Math.max(1, Math.ceil(((1 - cycleProgress) * CYCLE_DURATION_MS) / 1000))}s`}
          </span>
        </motion.button>
      </div>

      {/* Satellite 1 (Top-End): Live Sales Forecast Card */}
      <motion.button
        type="button"
        onClick={() => selectTab('overview')}
        animate={
          shouldReduceMotion
            ? undefined
            : { y: [0, -7, 0], x: [0, 3, 0], rotate: [0, 0.7, 0] }
        }
        whileHover={shouldReduceMotion ? undefined : { y: -4, scale: 1.03 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 4.4, repeat: Infinity, ease: 'easeInOut' }
        }
        className={`hidden sm:flex items-center gap-2.5 rounded-xl border bg-surface-card/95 backdrop-blur-md px-3.5 py-2.5 cursor-pointer sm:absolute sm:top-0 sm:end-2 z-10 text-start transition-shadow ${
          activeTab === 'overview'
            ? 'border-brand-500/50 ring-2 ring-brand-500/15 shadow-lg'
            : 'border-border-default shadow-md hover:shadow-lg hover:border-brand-500/35'
        }`}
      >
        <span className="size-8 rounded-lg bg-brand-50 text-brand-600 inline-flex items-center justify-center shrink-0">
          <TrendingUp className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-[10px] font-medium text-text-muted">
            {isAr ? 'توقعات المبيعات' : 'Sales Forecast'}
          </p>
          <p className="text-sm font-bold text-brand-600 ltr-isolate">
            {forecastPct}{' '}
            <span className="text-[11px] font-medium text-text-body">
              {isAr ? 'الشهر القادم' : 'Next Month'}
            </span>
          </p>
        </div>
        <svg viewBox="0 0 36 18" className="w-9 h-4.5 shrink-0 text-brand-600" aria-hidden="true" fill="none">
          <motion.path
            d="M2 14 L10 10 L18 12 L26 5 L34 2"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={shouldReduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1, delay: 0.25, ease: EASE_SMOOTH }}
          />
        </svg>
      </motion.button>

      {/* Satellite 2 (Bottom-Start): Live FEFO Stock Alert Card */}
      <motion.button
        type="button"
        onClick={() => selectTab('batches')}
        animate={
          shouldReduceMotion
            ? undefined
            : { y: [0, 6, 0], x: [0, -4, 0], rotate: [0, -0.7, 0] }
        }
        whileHover={shouldReduceMotion ? undefined : { y: -4, scale: 1.03 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
        transition={
          shouldReduceMotion
            ? undefined
            : { duration: 5.4, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }
        }
        className={`hidden sm:flex items-center gap-2.5 rounded-xl border bg-surface-card/95 backdrop-blur-md px-3.5 py-2.5 cursor-pointer sm:absolute sm:bottom-12 sm:-start-1 z-10 text-start transition-shadow ${
          activeTab === 'batches'
            ? 'border-brand-500/50 ring-2 ring-brand-500/15 shadow-lg'
            : 'border-border-default shadow-md hover:shadow-lg hover:border-brand-500/35'
        }`}
      >
        <span
          className={`size-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
            clearanceApplied
              ? 'bg-success-bg text-success-text'
              : 'bg-warning-bg text-warning-text'
          }`}
        >
          <BellRing className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-[10px] font-medium text-text-muted">
            {isAr ? 'تنبيه الصلاحية FEFO' : 'FEFO Stock Alert'}
          </p>
          <p className="text-xs font-bold text-text-heading">
            {clearanceApplied
              ? isAr
                ? 'تم تفعيل التصريف بنجاح'
                : 'Clearance active'
              : isAr
                ? '36 وحدة تقترب من الانتهاء'
                : '36 units near expiry'}
          </p>
        </div>
      </motion.button>
    </div>
  );
};
