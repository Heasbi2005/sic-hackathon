import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import type { DashboardAnalyticsResponse } from '../../server/analytics/types';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { apiFetch } from '../services/api';
import type { DateRangePreset } from '../components/patterns';
import {
  Button,
  PageContainer,
  PageHeader,
  Select,
  Skeleton,
  StatusDot,
} from '../components/ui';

type AttentionTab = 'all' | 'stock' | 'expiry' | 'receivables';

function fmtNumber(value: number, decimals = 2): string {
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtInt(value: number): string {
  return Math.round(Number(value || 0)).toLocaleString('en-US');
}

function DeltaInline({ deltaPct }: { deltaPct: number | null }) {
  if (deltaPct === null) return null;
  const positive = deltaPct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ltr-isolate ${
        positive ? 'text-success-text' : 'text-danger-text'
      }`}
    >
      {positive ? <ArrowUpRight className="size-3" /> : <ArrowDownLeft className="size-3" />}
      {positive ? '+' : ''}
      {deltaPct}%
    </span>
  );
}

const DailySalesChart: React.FC<{
  points: Array<{ date: string; netSales: number }>;
  currency: string;
}> = ({ points, currency }) => {
  const { t } = useLocale();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 560;
  const height = 190;
  const padStart = 44;
  const padEnd = 12;
  const padTop = 14;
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
  const gridTicks = [0, 0.5, 1];
  const hovered = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const xLabelIndices =
    coords.length <= 1
      ? [0]
      : coords.length === 2
        ? [0, 1]
        : [0, Math.floor((coords.length - 1) / 2), coords.length - 1];

  return (
    <div className="flex h-full flex-col rounded-lg border border-border-default bg-surface-card p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-text-heading">{t('dash.salesTrend')}</h2>
        {hovered ? (
          <span className="text-[11px] font-medium text-text-heading tabular-nums ltr-isolate">
            {hovered.date} · {fmtNumber(hovered.netSales)} {currency}
          </span>
        ) : (
          <span className="text-[11px] text-text-muted">{currency}</span>
        )}
      </div>

      {coords.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-text-muted">
          {t('dash.noTopSelling')}
        </div>
      ) : (
        <div className="relative flex-1" dir="ltr">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-44 w-full overflow-visible"
            role="img"
            aria-label={t('dash.salesTrend')}
          >
            {gridTicks.map(ratio => {
              const y = padTop + plotH - ratio * plotH;
              const val = Math.round(maxVal * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padStart}
                    y1={y}
                    x2={width - padEnd}
                    y2={y}
                    stroke="var(--color-border-default)"
                    strokeWidth="1"
                  />
                  <text
                    x={padStart - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="var(--color-text-muted)"
                    fontSize="10"
                  >
                    {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                  </text>
                </g>
              );
            })}

            {coords.length > 1 && (
              <polyline
                fill="none"
                stroke="var(--color-brand-600)"
                strokeWidth="2"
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
                    r={isActive ? 4.5 : coords.length <= 14 ? 2.5 : 0}
                    fill="var(--color-brand-600)"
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
                  fontSize="10"
                >
                  {c.date.slice(5)}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

export const DashboardPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { t } = useLocale();
  const { navigate } = useRouter();

  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<DashboardAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attentionTab, setAttentionTab] = useState<AttentionTab>('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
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
  }, [preset, customFrom, customTo, currentUser?.id, t]);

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

  const filteredAttention = useMemo(() => {
    const items = data?.needsAttention || [];
    const list =
      attentionTab === 'all' ? items : items.filter(item => item.category === attentionTab);
    return list.slice(0, 8);
  }, [data?.needsAttention, attentionTab]);

  const viewAllHref = useMemo(() => {
    if (attentionTab === 'stock') return '/inventory/items?status=low';
    if (attentionTab === 'expiry') return '/inventory/items?status=expiring';
    if (attentionTab === 'receivables') return '/sales/invoices?status=outstanding';
    return '/inventory/items';
  }, [attentionTab]);

  const showGrossProfit = Boolean(
    data?.profitability &&
      !data.profitability.missingCosts &&
      data.profitability.grossProfit !== null
  );

  const attentionTypeLabel = (type: DashboardAnalyticsResponse['needsAttention'][number]['type']) => {
    if (type === 'expired') return t('dash.badgeExpired');
    if (type === 'expiring') return t('dash.badgeExpiring');
    if (type === 'out_of_stock') return t('dash.badgeOut');
    if (type === 'low_stock') return t('dash.badgeLow');
    return t('dash.badgeOutstanding');
  };

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={t('dash.title')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('dash.title')}
              value={preset}
              onChange={e => handlePresetChange(e.target.value as DateRangePreset)}
              className="h-8 w-36 text-xs"
            >
              <option value="7d">{t('dash.period7d')}</option>
              <option value="30d">{t('dash.period30d')}</option>
              <option value="90d">{t('dash.period90d')}</option>
              <option value="ytd">{t('dash.periodYtd')}</option>
              <option value="custom">{t('dash.periodCustom')}</option>
            </Select>

            {preset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  aria-label="from"
                  className="h-8 rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                />
                <span className="text-text-muted">—</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  aria-label="to"
                  className="h-8 rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                />
              </div>
            )}

            {data?.range.from && data?.range.to && (
              <span className="hidden text-xs text-text-muted sm:inline-block ltr-isolate">
                {data.range.from} — {data.range.to}
              </span>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('dash.refresh')}
              title={t('dash.refresh')}
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="size-8 p-0"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        }
      />

      {loading && !data ? (
        <div className="space-y-3" role="status" aria-label={t('app.loading')}>
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <Skeleton className="h-60 rounded-lg lg:col-span-6" />
            <Skeleton className="h-60 rounded-lg lg:col-span-6" />
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <Skeleton className="h-56 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs text-danger-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => void loadDashboard()}>
            {t('dash.retry')}
          </Button>
        </div>
      ) : data && !data.onboarding.hasAnySale ? (
        <section className="rounded-lg border border-border-default bg-surface-card p-5">
          <h2 className="mb-4 text-sm font-semibold text-text-heading">
            {t('dash.onboardingTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
                className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-muted/40 px-4 py-3"
              >
                <div className="flex items-center gap-2.5">
                  {step.done ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border-strong text-[11px] font-semibold text-text-muted ltr-isolate">
                      {step.num}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-text-heading">{step.title}</span>
                </div>
                <Button
                  size="sm"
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
          {/* ROW 1: Single bordered KPI strip (~72px) */}
          <section
            className={`grid grid-cols-2 divide-y divide-border-default rounded-lg border border-border-default bg-surface-card lg:divide-y-0 lg:divide-x lg:rtl:divide-x-reverse ${
              showGrossProfit ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
            }`}
          >
            <button
              type="button"
              onClick={() => navigate('/sales/invoices')}
              className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
            >
              <span className="text-xs text-text-muted">
                {t('dash.netSales')} · {data.currency}
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-xl font-semibold tabular-nums text-text-heading ltr-isolate">
                  {fmtNumber(data.salesActivity.netSales.current)}
                </span>
                <DeltaInline deltaPct={data.salesActivity.netSales.deltaPct} />
              </div>
            </button>

            {showGrossProfit && (
              <button
                type="button"
                onClick={() => navigate('/finance/profit-loss')}
                className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
              >
                <span className="text-xs text-text-muted">
                  {t('dash.grossProfit')} · {data.currency}
                </span>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold tabular-nums text-text-heading ltr-isolate">
                    {fmtNumber(data.profitability!.grossProfit ?? 0)}
                  </span>
                  {data.profitability!.margin !== null && (
                    <span className="text-[11px] font-medium tabular-nums text-text-muted ltr-isolate">
                      {data.profitability!.margin}%
                    </span>
                  )}
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/finance/treasury?tab=receivables')}
              className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
            >
              <span className="text-xs text-text-muted">
                {t('dash.kpiReceivables')} · {data.currency}
              </span>
              <span className="mt-1 text-xl font-semibold tabular-nums text-text-heading ltr-isolate">
                {fmtNumber(data.kpis.customersOwedToUs)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/finance/treasury?tab=payables')}
              className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
            >
              <span className="text-xs text-text-muted">
                {t('dash.kpiPayables')} · {data.currency}
              </span>
              <span className="mt-1 text-xl font-semibold tabular-nums text-text-heading ltr-isolate">
                {fmtNumber(data.kpis.suppliersOwedByUs)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/finance/treasury')}
              className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
            >
              <span className="text-xs text-text-muted">
                {t('dash.kpiTreasury')} · {data.currency}
              </span>
              <span
                className={`mt-1 text-xl font-semibold tabular-nums ltr-isolate ${
                  data.kpis.cashInBox < 0 ? 'text-danger-text' : 'text-text-heading'
                }`}
              >
                {fmtNumber(data.kpis.cashInBox)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/inventory/items')}
              className="flex min-h-[72px] cursor-pointer flex-col justify-center px-3.5 py-2 text-start transition-colors hover:bg-surface-muted/50"
            >
              <span className="text-xs text-text-muted">
                {t('dash.kpiInventoryValue')} · {data.currency}
              </span>
              <span className="mt-1 text-xl font-semibold tabular-nums text-text-heading ltr-isolate">
                {fmtNumber(data.kpis.inventoryValueAtCost)}
              </span>
            </button>
          </section>

          {/* ROW 2: Needs Attention (6 cols) + Daily Net Sales Chart (6 cols) */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <section className="flex flex-col rounded-lg border border-border-default bg-surface-card lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-xs font-semibold text-text-heading">
                    {t('dash.needsAttention')}
                  </h2>
                  {data.pendingIntelligenceCount > 0 && (
                    <button
                      type="button"
                      onClick={() => navigate('/intelligence')}
                      className="cursor-pointer text-[11px] font-medium text-brand-600 hover:underline ltr-isolate"
                    >
                      {t('dash.smartPlanLink')} ({data.pendingIntelligenceCount})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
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
                      className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        attentionTab === tabKey
                          ? 'bg-brand-50 text-brand-700 font-semibold'
                          : 'text-text-muted hover:bg-surface-muted'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => navigate(viewAllHref)}
                    className="ms-1 cursor-pointer text-[11px] font-medium text-info hover:underline"
                  >
                    {t('dash.viewAll')}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-border-default">
                {filteredAttention.length === 0 ? (
                  <p className="py-10 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
                ) : (
                  filteredAttention.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.href)}
                      className="flex h-9 w-full cursor-pointer items-center justify-between gap-3 px-3 text-start text-xs transition-colors hover:bg-surface-muted/50"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <StatusDot
                          tone={item.severity === 'danger' ? 'danger' : item.severity === 'warning' ? 'warning' : 'info'}
                          label={attentionTypeLabel(item.type)}
                        />
                        <span className="truncate font-medium text-text-heading">{item.title}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="text-[11px] text-text-muted tabular-nums ltr-isolate">
                          {item.subtitle}
                        </span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </section>

            <div className="lg:col-span-6">
              <DailySalesChart points={data.salesTrend} currency={data.currency} />
            </div>
          </div>

          {/* ROW 3: Three compact tables (top 8 rows each) */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {/* 1. Top Selling Items */}
            <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
              <div className="border-b border-border-default px-3 py-2">
                <h2 className="text-xs font-semibold text-text-heading">{t('dash.topSelling')}</h2>
              </div>
              {data.topSellingItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">{t('dash.noTopSelling')}</p>
              ) : (
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-border-default bg-surface-muted/60 text-[11px] text-text-muted">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">{t('dash.colRank')}</th>
                      <th className="px-2.5 py-1.5 text-start font-medium">{t('dash.colItem')}</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">{t('dash.colPieces')}</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">
                        {t('dash.colNetSales')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {data.topSellingItems.slice(0, 8).map((item, idx) => (
                      <tr
                        key={item.productId}
                        onClick={() =>
                          navigate(`/inventory/items/${encodeURIComponent(item.productId)}`)
                        }
                        className="h-8 cursor-pointer transition-colors hover:bg-surface-muted/50"
                      >
                        <td className="px-2.5 py-1 text-text-muted tabular-nums ltr-isolate">
                          {idx + 1}
                        </td>
                        <td className="max-w-[140px] truncate px-2.5 py-1 font-medium text-text-heading">
                          {item.productName}
                        </td>
                        <td className="px-2.5 py-1 text-end tabular-nums ltr-isolate">
                          {fmtInt(item.netQuantitySold)}
                        </td>
                        <td className="px-2.5 py-1 text-end font-medium tabular-nums ltr-isolate">
                          {fmtNumber(item.netRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* 2. Top Debtors */}
            <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
              <div className="border-b border-border-default px-3 py-2">
                <h2 className="text-xs font-semibold text-text-heading">{t('dash.topDebtors')}</h2>
              </div>
              {data.topDebtors.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">{t('dash.noDebtors')}</p>
              ) : (
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-border-default bg-surface-muted/60 text-[11px] text-text-muted">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">
                        {t('dash.colCustomer')}
                      </th>
                      <th className="px-2.5 py-1.5 text-end font-medium">
                        {t('dash.colRemaining')}
                      </th>
                      <th className="px-2.5 py-1.5 text-end font-medium">{t('dash.colAge')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {data.topDebtors.slice(0, 8).map(row => (
                      <tr
                        key={row.key}
                        onClick={() =>
                          navigate(`/customers?q=${encodeURIComponent(row.partyName)}`)
                        }
                        className="h-8 cursor-pointer transition-colors hover:bg-surface-muted/50"
                      >
                        <td className="max-w-[160px] truncate px-2.5 py-1 font-medium text-text-heading">
                          {row.partyName}
                        </td>
                        <td className="px-2.5 py-1 text-end font-medium tabular-nums text-danger-text ltr-isolate">
                          {fmtNumber(row.remaining)}
                        </td>
                        <td className="px-2.5 py-1 text-end text-text-muted tabular-nums ltr-isolate">
                          {row.oldestInvoiceAgeDays} {t('dash.daysUnit')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* 3. Reorder Items */}
            <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
              <div className="border-b border-border-default px-3 py-2">
                <h2 className="text-xs font-semibold text-text-heading">
                  {t('dash.reorderTable')}
                </h2>
              </div>
              {data.reorderItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">{t('dash.noReorder')}</p>
              ) : (
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-border-default bg-surface-muted/60 text-[11px] text-text-muted">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">{t('dash.colItem')}</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">
                        {t('dash.colAvailable')}
                      </th>
                      <th className="px-2.5 py-1.5 text-end font-medium">
                        {t('dash.colReorder')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {data.reorderItems.slice(0, 8).map(row => (
                      <tr
                        key={row.productId}
                        onClick={() =>
                          navigate(`/inventory/items/${encodeURIComponent(row.productId)}`)
                        }
                        className="h-8 cursor-pointer transition-colors hover:bg-surface-muted/50"
                      >
                        <td className="max-w-[160px] truncate px-2.5 py-1 font-medium text-text-heading">
                          {row.productName}
                        </td>
                        <td
                          className={`px-2.5 py-1 text-end font-medium tabular-nums ltr-isolate ${
                            row.available <= 0 ? 'text-danger-text' : 'text-warning-text'
                          }`}
                        >
                          {fmtInt(row.available)}
                        </td>
                        <td className="px-2.5 py-1 text-end text-text-muted tabular-nums ltr-isolate">
                          {fmtInt(row.reorderLevel)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      ) : null}
    </PageContainer>
  );
};
