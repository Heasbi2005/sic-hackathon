import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type {
  AttentionItem,
  DashboardAnalyticsResponse,
  TopDebtorItem,
} from '../../server/analytics/types';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useToast } from '../context/ToastContext';
import { useRouter } from '../router/Router';
import { useOptionalAiMention } from '../context/AiMentionContext';
import { apiFetch } from '../services/api';
import { normalizeRole } from '../config/navigation';
import { formatDashboardInteger, formatDashboardNumber } from '../utils/dashboardNumberFormat';
import { selectDailyBriefItems, type DailyBrief } from '../intelligence/dailyBrief';
import { DailyBriefCard } from '../components/intelligence/DailyBriefCard';
import type { DateRangePreset } from '../components/patterns';
import {
  Button,
  PageContainer,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
} from '../components/ui';

type AttentionTab = 'all' | 'stock' | 'expiry' | 'receivables';

function DeltaInline({ deltaPct }: { deltaPct: number | null }) {
  if (deltaPct === null) return null;
  const positive = deltaPct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ltr-isolate ${
        positive ? 'text-success-text' : 'text-danger-text'
      }`}
    >
      {positive ? <ArrowUpRight className="size-3.5" /> : <ArrowDownLeft className="size-3.5" />}
      {positive ? '+' : ''}
      {deltaPct}%
    </span>
  );
}

interface FormattedAttentionItem {
  item: AttentionItem;
  sentence: string;
  dotTone: 'danger' | 'warning';
  urgencyGroup: number;
  urgencySub: number;
}

function formatAttentionItem(
  item: AttentionItem,
  topDebtors: TopDebtorItem[],
  currency: string,
  locale: 'ar' | 'en'
): FormattedAttentionItem {
  if (item.type === 'expired' || item.type === 'expiring') {
    const match = item.subtitle.match(/^(\d{4}-\d{2}-\d{2})/);
    let daysLeft = item.type === 'expired' ? -1 : 30;
    if (match) {
      const now = new Date();
      const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const expiryUtc = new Date(`${match[1]}T00:00:00Z`).getTime();
      if (Number.isFinite(expiryUtc)) {
        daysLeft = Math.round((expiryUtc - todayUtc) / 86400000);
      }
    }

    let sentence: string;
    if (daysLeft < 0) {
      const ago = Math.abs(daysLeft);
      sentence =
        locale === 'ar'
          ? `منتهي الصلاحية منذ ${formatDashboardInteger(ago, locale)} يوم`
          : `expired ${formatDashboardInteger(ago, locale)} days ago`;
    } else if (daysLeft === 0) {
      sentence = locale === 'ar' ? 'ينتهي اليوم' : 'expires today';
    } else {
      sentence =
        locale === 'ar'
          ? `ينتهي خلال ${formatDashboardInteger(daysLeft, locale)} يوم`
          : `expires in ${formatDashboardInteger(daysLeft, locale)} days`;
    }

    return {
      item,
      sentence,
      dotTone: 'warning',
      urgencyGroup: daysLeft <= 0 ? 1 : 3,
      urgencySub: daysLeft,
    };
  }

  if (item.type === 'out_of_stock' || item.type === 'low_stock') {
    const match = item.subtitle.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    const qty = match ? Number(match[1]) : item.type === 'out_of_stock' ? 0 : 1;
    const minLimit = match ? Number(match[2]) : 0;

    let sentence: string;
    if (qty <= 0) {
      sentence =
        locale === 'ar'
          ? minLimit > 0
            ? `نفد المخزون، حد الطلب ${formatDashboardInteger(minLimit, locale)}`
            : 'نفد المخزون'
          : minLimit > 0
            ? `out of stock, reorder at ${formatDashboardInteger(minLimit, locale)}`
            : 'out of stock';
    } else {
      sentence =
        locale === 'ar'
          ? minLimit > 0
            ? `متبقي ${formatDashboardInteger(qty, locale)}، حد الطلب ${formatDashboardInteger(minLimit, locale)}`
            : `متبقي ${formatDashboardInteger(qty, locale)} قطعة`
          : minLimit > 0
            ? `${formatDashboardInteger(qty, locale)} left, reorder at ${formatDashboardInteger(minLimit, locale)}`
            : `${formatDashboardInteger(qty, locale)} left`;
    }

    const ratio = minLimit > 0 ? qty / minLimit : qty;
    return {
      item,
      sentence,
      dotTone: 'warning',
      urgencyGroup: qty <= 0 ? 2 : 4,
      urgencySub: qty <= 0 ? -minLimit : ratio,
    };
  }

  // Overdue receivables ('outstanding_invoice') -> red status dot
  const parts = item.subtitle.split('·').map(s => s.trim());
  const rawAmount = parts[parts.length - 1] || '0';
  const amount = Number(rawAmount.replace(/,/g, '')) || 0;
  const customerName = parts.length > 1 ? parts.slice(0, -1).join(' ').trim() : '';
  const matchedDebtor = customerName
    ? topDebtors.find(d => d.partyName === customerName)
    : undefined;
  const ageDays = matchedDebtor?.oldestInvoiceAgeDays || 0;

  let sentence: string;
  if (locale === 'ar') {
    if (ageDays > 0 && customerName) {
      sentence = `متأخر ${formatDashboardNumber(amount, locale, 0)} ${currency} منذ ${formatDashboardInteger(ageDays, locale)} يوم على ${customerName}`;
    } else if (ageDays > 0) {
      sentence = `متأخر ${formatDashboardNumber(amount, locale, 0)} ${currency} منذ ${formatDashboardInteger(ageDays, locale)} يوم`;
    } else if (customerName) {
      sentence = `مستحق ${formatDashboardNumber(amount, locale, 0)} ${currency} على ${customerName}`;
    } else {
      sentence = `مستحق ${formatDashboardNumber(amount, locale, 0)} ${currency}`;
    }
  } else {
    if (ageDays > 0 && customerName) {
      sentence = `${formatDashboardNumber(amount, locale, 0)} ${currency} overdue for ${formatDashboardInteger(ageDays, locale)} days · ${customerName}`;
    } else if (ageDays > 0) {
      sentence = `${formatDashboardNumber(amount, locale, 0)} ${currency} overdue for ${formatDashboardInteger(ageDays, locale)} days`;
    } else if (customerName) {
      sentence = `${formatDashboardNumber(amount, locale, 0)} ${currency} due · ${customerName}`;
    } else {
      sentence = `${formatDashboardNumber(amount, locale, 0)} ${currency} due`;
    }
  }

  return {
    item,
    sentence,
    dotTone: 'danger',
    urgencyGroup: 0,
    urgencySub: -(ageDays * 1000000 + amount),
  };
}

const DailySalesChart: React.FC<{
  points: Array<{ date: string; netSales: number }>;
  currency: string;
}> = ({ points, currency }) => {
  const { locale, t } = useLocale();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 480;
  const height = 280;
  const padStart = 46;
  const padEnd = 14;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padStart - padEnd;
  const plotH = height - padTop - padBottom;

  const maxVal = useMemo(() => {
    const m = Math.max(0, ...points.map(p => p.netSales));
    return m > 0 ? m * 1.12 : 100;
  }, [points]);

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    return points.map((p, i) => {
      const x =
        points.length === 1
          ? padStart + plotW / 2
          : padStart + (i / (points.length - 1)) * plotW;
      const clampedVal = Math.max(0, p.netSales);
      const y = padTop + plotH - (clampedVal / maxVal) * plotH;
      return { ...p, x, y };
    });
  }, [points, plotW, plotH, maxVal]);

  const polyline = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const baselineY = (padTop + plotH).toFixed(1);
  const areaPolygon =
    coords.length > 1
      ? `${coords[0].x.toFixed(1)},${baselineY} ${polyline} ${coords[coords.length - 1].x.toFixed(1)},${baselineY}`
      : '';

  const yTicks = [0, 0.5, 1];
  const hovered = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const xLabelIndices =
    coords.length <= 1
      ? [0]
      : coords.length === 2
        ? [0, 1]
        : [0, Math.floor((coords.length - 1) / 2), coords.length - 1];

  return (
    <section
      data-ai-section="sales-trend"
      data-ai-title={t('dash.salesTrend')}
      className="flex h-full flex-col rounded-lg border border-border-default bg-surface-card p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text-heading">{t('dash.salesTrend')}</h2>
      </div>

      {coords.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-base text-text-muted">
          {t('dash.noTopSelling')}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col" dir="ltr">
          {hovered && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-md border border-border-default bg-surface-card px-3 py-1.5 text-base font-medium text-text-heading shadow-sm tabular-nums">
                <span className="text-text-muted">{hovered.date}</span>
                <span>·</span>
                <span className="font-semibold">
                  {formatDashboardNumber(hovered.netSales, locale)} {currency}
                </span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-full min-h-[260px] w-full flex-1 overflow-visible"
            role="img"
            aria-label={t('dash.salesTrend')}
          >
            {yTicks.map(ratio => {
              const y = padTop + plotH - ratio * plotH;
              const val = Math.round(maxVal * ratio);
              return (
                <g key={ratio}>
                  {ratio === 0 && (
                    <line
                      x1={padStart}
                      y1={y}
                      x2={width - padEnd}
                      y2={y}
                      stroke="var(--color-border-default)"
                      strokeWidth="1"
                    />
                  )}
                  <text
                    x={padStart - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="var(--color-text-muted)"
                    fontSize="12"
                  >
                    {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                  </text>
                </g>
              );
            })}

            {coords.length > 1 && areaPolygon && (
              <polygon points={areaPolygon} fill="var(--color-navy)" fillOpacity="0.08" />
            )}

            {coords.length > 1 && (
              <polyline
                fill="none"
                stroke="var(--color-navy)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polyline}
              />
            )}

            {hovered && (
              <line
                x1={hovered.x}
                y1={padTop}
                x2={hovered.x}
                y2={padTop + plotH}
                stroke="var(--color-border-strong)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {coords.map((c, idx) => {
              const isActive = hoveredIdx === idx;
              return (
                <g key={c.date}>
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isActive ? 5 : coords.length <= 14 ? 3 : 0}
                    fill="var(--color-navy)"
                  />
                  <rect
                    x={c.x - Math.max(6, plotW / Math.max(coords.length * 2, 1))}
                    y={padTop}
                    width={Math.max(12, plotW / Math.max(coords.length, 1))}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  />
                </g>
              );
            })}

            {xLabelIndices.map(idx => {
              const c = coords[idx];
              if (!c) return null;
              return (
                <text
                  key={c.date}
                  x={c.x}
                  y={height - 6}
                  textAnchor="middle"
                  fill="var(--color-text-muted)"
                  fontSize="12"
                >
                  {c.date.slice(5)}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
};

export const DashboardPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const { navigate } = useRouter();
  const mention = useOptionalAiMention();

  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<DashboardAnalyticsResponse | null>(null);
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(true);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attentionTab, setAttentionTab] = useState<AttentionTab>('all');
  const [showMoreMetrics, setShowMoreMetrics] = useState(false);

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';

  const loadBrief = useCallback(async () => {
    setLoadingBrief(true);
    try {
      const res = await apiFetch('/api/intelligence/daily-brief', undefined, currentUser?.id);
      if (res.ok) {
        const payload = (await res.json()) as { success?: boolean; brief?: DailyBrief };
        if (payload.brief) setBrief(payload.brief);
      }
    } catch {
      // Best-effort: fallback alerts remain visible even if daily-brief is unreachable.
    } finally {
      setLoadingBrief(false);
    }
  }, [currentUser?.id]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    void loadBrief();
    try {
      const params = new URLSearchParams({ range: preset });
      if (preset === 'custom' && customFrom && customTo) {
        params.set('from', customFrom);
        params.set('to', customTo);
      }
      const res = await apiFetch(
        `/api/analytics/dashboard?${params.toString()}`,
        undefined,
        currentUser?.id
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as DashboardAnalyticsResponse;
      setData(payload);
    } catch {
      setError(t('dash.error'));
    } finally {
      setLoading(false);
    }
  }, [preset, customFrom, customTo, currentUser?.id, t, loadBrief]);

  const runTodaysAnalysis = useCallback(async () => {
    if (!canWrite || runningAnalysis) return;
    setRunningAnalysis(true);
    try {
      const res = await apiFetch(
        '/api/intelligence/plans',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
        currentUser?.id
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || t('dash.briefAnalysisError'));
      }
      showToast(t('dash.briefAnalysisDone'), 'success');
      await Promise.all([loadBrief(), loadDashboard()]);
    } catch (cause: unknown) {
      showToast(
        cause instanceof Error ? cause.message : t('dash.briefAnalysisError'),
        'error'
      );
    } finally {
      setRunningAnalysis(false);
    }
  }, [canWrite, runningAnalysis, currentUser?.id, showToast, t, loadBrief, loadDashboard]);

  useEffect(() => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;
    void loadDashboard();
  }, [loadDashboard, preset, customFrom, customTo]);

  const handlePresetChange = (next: DateRangePreset) => {
    setPreset(next);
    if (next === 'custom' && data) {
      setCustomFrom(data.range.from);
      setCustomTo(data.range.to);
    }
  };

  const formattedAttention = useMemo(() => {
    const items = data?.needsAttention || [];
    const debtors = data?.topDebtors || [];
    const currency = data?.currency || '';
    const lang = locale === 'en' ? 'en' : 'ar';

    return items
      .filter(item => attentionTab === 'all' || item.category === attentionTab)
      .map(item => formatAttentionItem(item, debtors, currency, lang))
      .sort((a, b) => {
        if (a.urgencyGroup !== b.urgencyGroup) return a.urgencyGroup - b.urgencyGroup;
        return a.urgencySub - b.urgencySub;
      })
      .slice(0, 5);
  }, [data?.needsAttention, data?.topDebtors, data?.currency, attentionTab, locale]);

  const dailyBriefItems = useMemo(
    () => selectDailyBriefItems(data?.needsAttention ?? []),
    [data?.needsAttention]
  );

  const viewAllHref = useMemo(() => {
    if (attentionTab === 'stock') return '/inventory/items?status=low';
    if (attentionTab === 'expiry') return '/inventory/items?status=expiring';
    if (attentionTab === 'receivables') return '/sales/invoices?status=outstanding';
    return '/inventory/items';
  }, [attentionTab]);

  const grossProfitVal = data?.profitability?.grossProfit ?? null;
  const marginVal = data?.profitability?.margin ?? null;

  return (
    <PageContainer className="gap-6 pb-16">
      <PageHeader
        title={t('dash.title')}
        primaryAction={
          canWrite ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/sales/new')}
              icon={<Plus className="size-4" />}
            >
              {t('nav.newSale')}
            </Button>
          ) : undefined
        }
        secondaryActions={[
          {
            id: 'refresh',
            label: t('dash.refresh'),
            icon: <RefreshCw className="size-4" />,
            onClick: () => void loadDashboard(),
            loading,
          },
          {
            id: 'pnl',
            label: t('nav.profitLoss'),
            onClick: () => navigate('/finance/profit-loss'),
          },
          {
            id: 'reports',
            label: t('nav.reports'),
            onClick: () => navigate('/finance/reports'),
          },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('dash.title')}
              value={preset}
              onChange={e => handlePresetChange(e.target.value as DateRangePreset)}
              className="w-36"
            >
              <option value="7d">{t('dash.period7d')}</option>
              <option value="30d">{t('dash.period30d')}</option>
              <option value="90d">{t('dash.period90d')}</option>
              <option value="ytd">{t('dash.periodYtd')}</option>
              <option value="custom">{t('dash.periodCustom')}</option>
            </Select>

            {preset === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  aria-label="from"
                  className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                />
                <span className="text-text-muted">—</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  aria-label="to"
                  className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                />
              </div>
            )}
          </div>
        }
      />

      {loading && !data ? (
        <div className="space-y-6" role="status" aria-label={t('app.loading')}>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-32 rounded-lg" />
            <Skeleton className="h-32 rounded-lg" />
            <Skeleton className="h-32 rounded-lg" />
            <Skeleton className="h-32 rounded-lg" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <Skeleton className="h-80 rounded-lg lg:col-span-3" />
            <Skeleton className="h-80 rounded-lg lg:col-span-2" />
          </div>
          <Skeleton className="h-64 rounded-lg" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg border border-danger/30 bg-danger-bg px-4 py-4 text-base text-danger-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-5 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="md" onClick={() => void loadDashboard()}>
            {t('dash.retry')}
          </Button>
        </div>
      ) : data && !data.onboarding.hasAnySale ? (
        <section className="rounded-lg border border-border-default bg-surface-card p-6">
          <h2 className="mb-4 text-lg font-semibold text-text-heading">
            {t('dash.onboardingTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                num: 1,
                title: t('dash.step1Title'),
                action: t('dash.step1Action'),
                done: data.onboarding.hasAnyProduct,
                href: '/inventory/items/new',
              },
              {
                num: 2,
                title: t('dash.step2Title'),
                action: t('dash.step2Action'),
                done: data.onboarding.hasAnyPurchase,
                href: '/purchases/new',
              },
              {
                num: 3,
                title: t('dash.step3Title'),
                action: t('dash.step3Action'),
                done: data.onboarding.hasAnySale,
                href: '/sales/new',
              },
            ].map(step => (
              <div
                key={step.num}
                className="flex items-center justify-between gap-4 rounded-lg border border-border-default bg-surface-page p-4"
              >
                <div className="flex items-center gap-3">
                  {step.done ? (
                    <CheckCircle2 className="size-5 shrink-0 text-success" />
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border-strong text-sm font-semibold text-text-muted ltr-isolate">
                      {step.num}
                    </span>
                  )}
                  <span className="text-base font-semibold text-text-heading">{step.title}</span>
                </div>
                <Button
                  size="md"
                  variant={step.done ? 'outline' : 'primary'}
                  onClick={() => navigate(step.href)}
                >
                  {step.done ? t('dash.done') : step.action}
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : data ? (
        <>
          <DailyBriefCard
            brief={brief}
            loadingBrief={loadingBrief}
            runningAnalysis={runningAnalysis}
            canWrite={canWrite}
            alertsCount={data.needsAttention.length}
            generatedAtFallback={data.generatedAt}
            timeZoneFallback={data.timeZone}
            onRunAnalysis={() => void runTodaysAnalysis()}
            fallbackAlertsSlot={
              <>
                {dailyBriefItems.length === 0 ? (
                  <p className="mt-4 text-sm text-text-muted">{t('dash.briefNoAlerts')}</p>
                ) : (
                  <ul className="mt-4 grid gap-2">
                    {dailyBriefItems.map(item => {
                      const formatted = formatAttentionItem(item, data.topDebtors, data.currency, locale);
                      return (
                        <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border-default p-2">
                          <button
                            type="button"
                            onClick={() => navigate(item.href)}
                            className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-1 text-start hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                          >
                            <span
                              aria-hidden="true"
                              className={`size-2.5 shrink-0 rounded-full ${formatted.dotTone === 'danger' ? 'bg-danger' : 'bg-warning'}`}
                            />
                            <span className="min-w-0 text-sm text-text-body">
                              <span className="font-semibold text-text-heading">{item.title}</span>
                              <span className="mx-1.5 text-text-muted">—</span>
                              {formatted.sentence}
                            </span>
                          </button>
                          {mention && (
                            <button
                              type="button"
                              data-ai-mention-ui="daily-brief"
                              onClick={() => mention.openAssistant({
                                title: item.title,
                                summary: formatted.sentence,
                                path: '/dashboard',
                              })}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-text-body hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                            >
                              <AtSign aria-hidden="true" className="size-4" />
                              {t('intel.askAbout')}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {data.pendingIntelligenceCount > 0 && (
                  <div className="mt-4">
                    <Button variant="outline" size="sm" onClick={() => navigate('/intelligence?tab=plan')}>
                      {t('dash.briefViewPlan')}
                    </Button>
                  </div>
                )}
              </>
            }
          />

          {/* ROW 1: 4 KPI cards in one row */}
          <div className="space-y-3">
            <section
              data-ai-section="kpis"
              data-ai-title={t('dash.title')}
              className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4"
            >
              <button
                type="button"
                onClick={() => navigate('/sales/invoices')}
                className="cursor-pointer text-start"
              >
                <StatCard
                  label={t('dash.netSales')}
                  value={formatDashboardNumber(data.salesActivity.netSales.current, locale)}
                  unit={data.currency}
                  hint={<DeltaInline deltaPct={data.salesActivity.netSales.deltaPct} />}
                />
              </button>

              <button
                type="button"
                onClick={() => navigate('/finance/profit-loss')}
                className="cursor-pointer text-start"
              >
                <StatCard
                  label={t('dash.grossProfit')}
                  value={grossProfitVal !== null ? formatDashboardNumber(grossProfitVal, locale) : '—'}
                  unit={grossProfitVal !== null ? data.currency : undefined}
                  hint={
                    marginVal !== null ? (
                      <span className="tabular-nums">
                        {t('dash.margin')} <span className="ltr-isolate">{marginVal}%</span>
                      </span>
                    ) : data.profitability?.missingCosts ? (
                      t('dash.missingCosts')
                    ) : undefined
                  }
                />
              </button>

              <button
                type="button"
                onClick={() => navigate('/finance/treasury')}
                className="cursor-pointer text-start"
              >
                <StatCard
                  label={t('dash.kpiTreasury')}
                  value={formatDashboardNumber(data.kpis.cashInBox, locale)}
                  unit={data.currency}
                  tone={data.kpis.cashInBox < 0 ? 'danger' : 'default'}
                />
              </button>

              <button
                type="button"
                onClick={() => navigate('/finance/treasury?tab=receivables')}
                className="cursor-pointer text-start"
              >
                <StatCard
                  label={t('dash.kpiReceivables')}
                  value={formatDashboardNumber(data.kpis.customersOwedToUs, locale)}
                  unit={data.currency}
                />
              </button>
            </section>

            {/* Collapsed by default: Payables & Inventory Value */}
            <div className="flex justify-start">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowMoreMetrics(prev => !prev)}
                icon={
                  showMoreMetrics ? (
                    <ChevronUp className="size-4" />
                  ) : (
                    <ChevronDown className="size-4" />
                  )
                }
              >
                {showMoreMetrics ? t('dash.hideMetrics') : t('dash.moreMetrics')}
              </Button>
            </div>

            {showMoreMetrics && (
              <section className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => navigate('/finance/treasury?tab=payables')}
                  className="cursor-pointer text-start"
                >
                  <StatCard
                    label={t('dash.kpiPayables')}
                    value={formatDashboardNumber(data.kpis.suppliersOwedByUs, locale)}
                    unit={data.currency}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/inventory/items')}
                  className="cursor-pointer text-start"
                >
                  <StatCard
                    label={t('dash.kpiInventoryValue')}
                    value={formatDashboardNumber(data.kpis.inventoryValueAtCost, locale)}
                    unit={data.currency}
                  />
                </button>
              </section>
            )}
          </div>

          {/* ROW 2: Chart (60%) + Needs attention (40%), equal height */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5 lg:items-stretch">
            <div className="lg:col-span-3">
              <DailySalesChart points={data.salesTrend} currency={data.currency} />
            </div>

            <section
              data-ai-section="needs-attention"
              data-ai-title={t('dash.needsAttention')}
              className="flex h-full flex-col rounded-lg border border-border-default bg-surface-card lg:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default px-6 py-4">
                <h2 className="text-base font-semibold text-text-heading">
                  {t('dash.needsAttention')}
                </h2>

                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['all', t('dash.tabAll')],
                      ['stock', t('dash.tabStock')],
                      ['expiry', t('dash.tabExpiry')],
                      ['receivables', t('dash.tabReceivables')],
                    ] as const
                  ).map(([tabKey, label]) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setAttentionTab(tabKey)}
                      className={`min-h-10 cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
                        attentionTab === tabKey
                          ? 'bg-surface-muted font-semibold text-text-heading'
                          : 'text-text-muted hover:bg-surface-muted/60'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 divide-y divide-border-default">
                {formattedAttention.length === 0 ? (
                  <p className="py-12 text-center text-base text-text-muted">
                    {t('dash.allClear')}
                  </p>
                ) : (
                  formattedAttention.map(({ item, sentence, dotTone }) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.href)}
                      className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-6 py-3 text-start text-base transition-colors duration-150 hover:bg-surface-muted/60"
                    >
                      <span
                        aria-hidden="true"
                        className={`size-2.5 shrink-0 rounded-full ${
                          dotTone === 'danger' ? 'bg-danger' : 'bg-warning'
                        }`}
                      />
                      <span className="min-w-0 truncate text-base text-text-body">
                        <span className="font-semibold text-text-heading">{item.title}</span>
                        <span className="mx-1.5 text-text-muted">—</span>
                        <span>{sentence}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="border-t border-border-default px-6 py-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => navigate(viewAllHref)}
                  className="min-h-10 cursor-pointer text-sm font-semibold text-text-heading transition-colors duration-150 hover:text-text-muted"
                >
                  {t('dash.viewAll')}
                </button>
              </div>
            </section>
          </div>

          {/* ROW 3: Top selling items, full width */}
          <section
            data-ai-section="top-selling"
            data-ai-title={t('dash.topSelling')}
            className="overflow-hidden rounded-lg border border-border-default bg-surface-card"
          >
            <div className="flex items-center justify-between gap-4 border-b border-border-default px-6 py-4">
              <h2 className="text-base font-semibold text-text-heading">
                {t('dash.topSelling')}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/finance/reports?report=sales-by-item')}
                className="min-h-10 cursor-pointer text-sm font-semibold text-text-heading transition-colors duration-150 hover:text-text-muted"
              >
                {t('dash.viewAll')}
              </button>
            </div>

            {data.topSellingItems.length === 0 ? (
              <p className="py-10 text-center text-base text-text-muted">
                {t('dash.noTopSelling')}
              </p>
            ) : (
              <table className="w-full table-fixed text-start text-base">
                <thead className="border-b border-border-default bg-surface-muted/60 text-sm text-text-muted">
                  <tr>
                    <th className="px-6 py-3 text-start font-medium">{t('dash.colItem')}</th>
                    <th className="w-[140px] px-4 py-3 text-end font-medium">
                      {t('dash.soldQty')}
                    </th>
                    <th className="w-[140px] px-6 py-3 text-end font-medium">
                      {t('dash.colNetSales')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {data.topSellingItems.slice(0, 5).map(item => (
                    <tr
                      key={item.productId}
                      onClick={() =>
                        navigate(`/inventory/items/${encodeURIComponent(item.productId)}`)
                      }
                      className="h-14 cursor-pointer transition-colors duration-150 hover:bg-surface-muted/60"
                    >
                      <td className="px-6 py-3">
                        <span className="line-clamp-2 text-base font-medium leading-snug text-text-heading">
                          {item.productName}
                        </span>
                      </td>
                      <td className="w-[140px] px-4 py-3 text-end text-base tabular-nums ltr-isolate">
                        {formatDashboardInteger(item.netQuantitySold, locale)}
                      </td>
                      <td className="w-[140px] px-6 py-3 text-end text-base font-medium tabular-nums ltr-isolate">
                        {formatDashboardNumber(item.netRevenue, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </PageContainer>
  );
};
