import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Clock,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import type { DashboardAnalyticsResponse } from '../../server/analytics/types';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { apiFetch } from '../services/api';
import {
  DateRangePicker,
  type DateRangePreset,
  DateText,
  MoneyText,
  PageContainer,
  PageHeader,
  PermissionGate,
  QuantityText,
} from '../components/patterns';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
  StatCard,
  StatusPill,
  type StatusPillTone,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';

function DeltaBadge({ deltaPct }: { deltaPct: number | null }) {
  const { t } = useLocale();
  if (deltaPct === null) return null;
  const positive = deltaPct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ltr-isolate ${
        positive ? 'bg-success-bg text-success-text' : 'bg-danger-bg text-danger-text'
      }`}
      title={t('dash.vsPrevious')}
    >
      {positive ? <ArrowUpRight className="size-3" /> : <ArrowDownLeft className="size-3" />}
      {positive ? '+' : ''}
      {deltaPct}%
    </span>
  );
}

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

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range: preset });
      if (preset === 'custom' && customFrom && customTo) {
        params.set('from', customFrom);
        params.set('to', customTo);
      }
      const res = await apiFetch(`/api/analytics/dashboard?${params.toString()}`, undefined, currentUser?.id);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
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

  const isEmptyTenant =
    data &&
    data.productDetails.allItems === 0 &&
    data.salesActivity.invoicesCount.current === 0 &&
    data.purchasesSummary.invoicesCount.current === 0;

  const paymentStatusMeta: Record<
    'paid' | 'partial' | 'credit' | 'overpaid',
    { label: string; status: StatusPillTone }
  > = {
    paid: { label: t('dash.statusPaid'), status: 'closed' },
    partial: { label: t('dash.statusPartial'), status: 'pending' },
    credit: { label: t('dash.statusCredit'), status: 'cancelled' },
    overpaid: { label: t('dash.statusOverpaid'), status: 'confirmed' },
  };

  const attentionBadge = (type: DashboardAnalyticsResponse['needsAttention'][number]['type']) => {
    switch (type) {
      case 'expired':
        return { label: t('dash.badgeExpired'), status: 'cancelled' as StatusPillTone };
      case 'expiring':
        return { label: t('dash.badgeExpiring'), status: 'pending' as StatusPillTone };
      case 'out_of_stock':
        return { label: t('dash.badgeOut'), status: 'cancelled' as StatusPillTone };
      case 'low_stock':
        return { label: t('dash.badgeLow'), status: 'pending' as StatusPillTone };
      default:
        return { label: t('dash.badgeOutstanding'), status: 'confirmed' as StatusPillTone };
    }
  };

  const donutRadius = 38;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const abovePct = data?.productDetails.aboveThresholdPct ?? 0;
  const donutDashOffset = donutCircumference - (abovePct / 100) * donutCircumference;

  return (
    <PageContainer>
      <PageHeader
        title={t('dash.title')}
        description={t('dash.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data?.generatedAt && (
              <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
                <Clock className="size-3.5" />
                <span>{t('dash.lastUpdated')}:</span>
                <DateText value={data.generatedAt} includeTime />
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadDashboard()}
              disabled={loading}
            >
              {t('dash.refresh')}
            </Button>
            <PermissionGate allowedRoles={['admin', 'staff']}>
              <Button
                variant="primary"
                size="sm"
                icon={<ShoppingCart className="size-4" />}
                onClick={() => navigate('/quick-sell')}
              >
                {t('dash.quickSell')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/stock-in')}
              >
                {t('dash.stockIn')}
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <DateRangePicker
          preset={preset}
          from={customFrom || data?.range.from || ''}
          to={customTo || data?.range.to || ''}
          onPresetChange={handlePresetChange}
          onCustomChange={(f, toDate) => {
            setCustomFrom(f);
            setCustomTo(toDate);
          }}
        />
        {data && (
          <span className="text-xs text-text-muted tabular-nums ltr-isolate">
            {data.range.from} — {data.range.to}
          </span>
        )}
      </div>

      {loading && !data ? (
        <div className="space-y-5" role="status" aria-label={t('app.loading')}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Skeleton className="lg:col-span-8 h-44 rounded-xl" />
            <Skeleton className="lg:col-span-4 h-44 rounded-xl" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Skeleton className="lg:col-span-6 h-56 rounded-xl" />
            <Skeleton className="lg:col-span-6 h-56 rounded-xl" />
          </div>
        </div>
      ) : error ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <AlertTriangle className="mx-auto size-8 text-danger" />
            <p className="text-sm font-medium text-text-heading">{error}</p>
            <Button variant="primary" size="sm" onClick={() => void loadDashboard()}>
              {t('dash.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : isEmptyTenant ? (
        <EmptyState
          title={t('dash.emptyTitle')}
          description={t('dash.emptyDesc')}
          action={
            <PermissionGate allowedRoles={['admin', 'staff']}>
              <Button
                variant="primary"
                size="md"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/products/new')}
              >
                {t('dash.addProduct')}
              </Button>
            </PermissionGate>
          }
        />
      ) : data ? (
        <>
          {/* Row 1: Sales Activity (tinted band, 8 cols) + Inventory Summary (4 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section className="lg:col-span-8 rounded-xl border border-border-default bg-surface-band p-4 sm:p-5 flex flex-col justify-between">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-text-heading">{t('dash.salesActivity')}</h2>
                <span className="text-xs text-text-muted">{t('dash.vsPrevious')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/invoices?type=stock_out')}
                  className="text-start focus-visible:outline-2 focus-visible:outline-focus-ring rounded-lg"
                >
                  <StatCard
                    label={t('dash.salesInvoices')}
                    value={<QuantityText value={data.salesActivity.invoicesCount.current} />}
                    unit={t('dash.invoiceUnit')}
                    tone="info"
                    hint={<DeltaBadge deltaPct={data.salesActivity.invoicesCount.deltaPct} />}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/invoices?type=stock_out')}
                  className="text-start focus-visible:outline-2 focus-visible:outline-focus-ring rounded-lg"
                >
                  <StatCard
                    label={t('dash.netSales')}
                    value={<MoneyText amount={data.salesActivity.netSales.current} currency={data.currency} />}
                    tone="success"
                    hint={<DeltaBadge deltaPct={data.salesActivity.netSales.deltaPct} />}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/invoices?status=outstanding')}
                  className="text-start focus-visible:outline-2 focus-visible:outline-focus-ring rounded-lg"
                >
                  <StatCard
                    label={t('dash.outstandingInvoices')}
                    value={<QuantityText value={data.salesActivity.outstandingInvoices.count} />}
                    unit={t('dash.invoiceUnit')}
                    tone="warning"
                    hint={
                      <span className="inline-flex items-center gap-1.5">
                        <MoneyText amount={data.salesActivity.outstandingInvoices.amount} currency={data.currency} />
                        <DeltaBadge deltaPct={data.salesActivity.outstandingInvoices.deltaPct} />
                      </span>
                    }
                  />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/smart-returns')}
                  className="text-start focus-visible:outline-2 focus-visible:outline-focus-ring rounded-lg"
                >
                  <StatCard
                    label={t('dash.customerReturns')}
                    value={<QuantityText value={data.salesActivity.customerReturns.count} />}
                    unit={t('dash.returnUnit')}
                    tone="danger"
                    hint={
                      <span className="inline-flex items-center gap-1.5">
                        <MoneyText amount={data.salesActivity.customerReturns.amount} currency={data.currency} />
                        <DeltaBadge deltaPct={data.salesActivity.customerReturns.deltaPct} />
                      </span>
                    }
                  />
                </button>
              </div>
            </section>

            <Card className="lg:col-span-4 flex flex-col justify-between">
              <CardHeader>
                <CardTitle>{t('dash.inventorySummary')}</CardTitle>
                <Boxes className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent className="flex-1 flex flex-col justify-center divide-y divide-border-default">
                <button
                  type="button"
                  onClick={() => navigate('/inventory')}
                  className="flex items-center justify-between py-3.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                >
                  <span className="text-xs font-medium text-text-muted">{t('dash.quantityInHand')}</span>
                  <QuantityText
                    value={data.inventorySummary.quantityInHand}
                    unit={t('dash.units')}
                    className="text-lg font-bold text-text-heading"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/inventory?status=damaged')}
                  className="flex items-center justify-between py-3.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                >
                  <span className="text-xs font-medium text-text-muted">{t('dash.damagedQuarantined')}</span>
                  <QuantityText
                    value={data.inventorySummary.damagedAndQuarantinedQuantity}
                    unit={t('dash.units')}
                    className="text-lg font-bold text-warning-text"
                  />
                </button>
              </CardContent>
            </Card>
          </div>

          {/* Row 2: Product Details (list + donut) & Top Selling Items */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-6">
              <CardHeader>
                <CardTitle>{t('dash.productDetails')}</CardTitle>
                <Package className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-7 divide-y divide-border-default">
                  <button
                    type="button"
                    onClick={() => navigate('/inventory?status=low')}
                    className="w-full flex items-center justify-between py-2.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                  >
                    <span className="text-xs font-medium text-danger-text">{t('dash.lowStockItems')}</span>
                    <QuantityText value={data.productDetails.lowStockItems} className="text-sm font-bold text-text-heading" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/inventory?status=expiring')}
                    className="w-full flex items-center justify-between py-2.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                  >
                    <span className="text-xs font-medium text-warning-text">{t('dash.expiringBatches')}</span>
                    <QuantityText value={data.productDetails.expiringBatches} className="text-sm font-bold text-text-heading" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/inventory?status=out')}
                    className="w-full flex items-center justify-between py-2.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                  >
                    <span className="text-xs font-medium text-text-muted">{t('dash.outOfStockItems')}</span>
                    <QuantityText value={data.productDetails.outOfStockItems} className="text-sm font-bold text-text-heading" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/inventory')}
                    className="w-full flex items-center justify-between py-2.5 text-start hover:bg-surface-muted/50 px-2 -mx-2 rounded-md transition-colors"
                  >
                    <span className="text-xs font-medium text-text-muted">{t('dash.allItems')}</span>
                    <QuantityText value={data.productDetails.allItems} className="text-sm font-bold text-text-heading" />
                  </button>
                </div>

                <div className="sm:col-span-5 flex flex-col items-center justify-center gap-2 border-t sm:border-t-0 sm:border-s border-border-default pt-4 sm:pt-0 sm:ps-4">
                  <div className="relative size-28 flex items-center justify-center">
                    <svg
                      viewBox="0 0 100 100"
                      className="size-28 -rotate-90"
                      role="img"
                      aria-label={`${t('dash.donutAria')}: ${abovePct}%`}
                    >
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="none"
                        stroke="var(--color-border-default)"
                        strokeWidth="10"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="none"
                        stroke="var(--color-success)"
                        strokeWidth="10"
                        strokeDasharray={donutCircumference}
                        strokeDashoffset={donutDashOffset}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute text-base font-bold text-text-heading tabular-nums ltr-isolate">
                      {abovePct}%
                    </span>
                  </div>
                  <span className="text-xs text-center text-text-muted">{t('dash.aboveThreshold')}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader>
                <CardTitle>{t('dash.topSelling')}</CardTitle>
                <TrendingUp className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent>
                {data.topSellingItems.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">{t('dash.noTopSelling')}</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {data.topSellingItems.map(item => (
                      <button
                        key={item.productId}
                        type="button"
                        onClick={() => navigate(`/products/${encodeURIComponent(item.productId)}`)}
                        className="flex flex-col justify-between rounded-lg border border-border-default bg-surface-card p-3 text-start hover:border-border-strong transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-2">
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-muted text-text-muted">
                            <Package className="size-4" />
                          </div>
                          <span className="text-xs font-semibold text-text-heading line-clamp-2">
                            {item.productName}
                          </span>
                        </div>
                        <div className="space-y-0.5 border-t border-border-default pt-2">
                          <div className="flex items-center justify-between text-[11px] text-text-muted">
                            <span>{t('dash.soldQty')}</span>
                            <QuantityText value={item.netQuantitySold} className="font-bold text-text-heading" />
                          </div>
                          <div className="text-xs font-semibold text-success-text text-end">
                            <MoneyText amount={item.netRevenue} currency={data.currency} />
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Row 3: Purchases Summary & Sales by Payment Status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle>{t('dash.purchasesSummary')}</CardTitle>
                <ShoppingBag className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent className="space-y-4">
                <button
                  type="button"
                  onClick={() => navigate('/invoices?type=purchase')}
                  className="w-full rounded-lg border border-border-default bg-surface-muted/50 p-4 text-start hover:border-border-strong transition-colors space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-text-muted">{t('dash.purchaseInvoices')}</span>
                    <div className="flex items-center gap-2">
                      <QuantityText
                        value={data.purchasesSummary.invoicesCount.current}
                        unit={t('dash.invoiceUnit')}
                        className="text-base font-bold text-text-heading"
                      />
                      <DeltaBadge deltaPct={data.purchasesSummary.invoicesCount.deltaPct} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-border-default pt-3">
                    <span className="text-xs font-medium text-text-muted">{t('dash.totalPurchases')}</span>
                    <div className="flex items-center gap-2">
                      <MoneyText
                        amount={data.purchasesSummary.totalValue.current}
                        currency={data.currency}
                        className="text-base font-bold text-info"
                      />
                      <DeltaBadge deltaPct={data.purchasesSummary.totalValue.deltaPct} />
                    </div>
                  </div>
                </button>

                {data.profitability && (
                  <div className="rounded-lg border border-border-default bg-surface-card p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-text-heading">{t('dash.profitability')}</span>
                      {data.profitability.margin !== null && (
                        <StatusPill status={data.profitability.margin >= 0 ? 'closed' : 'cancelled'}>
                          {t('dash.margin')}: {data.profitability.margin}%
                        </StatusPill>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">{t('dash.grossProfit')}</span>
                      <MoneyText
                        amount={data.profitability.grossProfit}
                        currency={data.currency}
                        className="font-bold text-text-heading"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">{t('dash.cogs')}</span>
                      <MoneyText
                        amount={data.profitability.cogs}
                        currency={data.currency}
                        className="font-medium text-text-body"
                      />
                    </div>
                    {data.profitability.missingCosts && (
                      <p className="text-[11px] text-warning-text">{t('dash.missingCosts')}</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle>{t('dash.salesByStatus')}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <TableContainer className="border-0 rounded-none">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>{t('dash.status')}</TableHead>
                        <TableHead className="text-end">{t('dash.count')}</TableHead>
                        <TableHead className="text-end">{t('dash.netValue')}</TableHead>
                        <TableHead className="text-end">{t('dash.collected')}</TableHead>
                        <TableHead className="text-end">{t('dash.outstanding')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.salesByPaymentStatus.map(row => {
                        const meta = paymentStatusMeta[row.status];
                        return (
                          <TableRow
                            key={row.status}
                            className="cursor-pointer"
                            onClick={() => navigate(`/invoices?type=stock_out&status=${row.status}`)}
                          >
                            <TableCell>
                              <StatusPill status={meta.status}>{meta.label}</StatusPill>
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              <QuantityText value={row.count} />
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              <MoneyText amount={row.netValue} currency={data.currency} />
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              <MoneyText amount={row.collected} currency={data.currency} />
                            </TableCell>
                            <TableCell className="text-end tabular-nums">
                              <MoneyText amount={row.outstanding} currency={data.currency} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>
          </div>

          {/* Row 4: Needs Attention */}
          <Card>
            <CardHeader>
              <CardTitle>{t('dash.needsAttention')}</CardTitle>
              <RotateCcw className="size-4 text-text-muted" />
            </CardHeader>
            <CardContent>
              {data.needsAttention.length === 0 ? (
                <p className="py-4 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
              ) : (
                <div className="divide-y divide-border-default">
                  {data.needsAttention.map(item => {
                    const badge = attentionBadge(item.type);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigate(item.href)}
                        className="w-full flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-md text-start hover:bg-surface-muted/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StatusPill status={badge.status}>{badge.label}</StatusPill>
                          <span className="text-sm font-medium text-text-heading truncate">{item.title}</span>
                        </div>
                        <span className="text-xs text-text-muted tabular-nums shrink-0 ltr-isolate">
                          {item.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </PageContainer>
  );
};
