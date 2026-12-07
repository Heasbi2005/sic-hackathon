import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  BrainCircuit,
  ArrowUpRight,
  Boxes,
  Clock,
  FileText,
  History,
  LayoutDashboard,
  Package,
  PackagePlus,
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
  MoneyText,
  PageContainer,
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
  PageHeader,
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
  const { locale, t } = useLocale();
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
      const res = await apiFetch(
        `/api/analytics/dashboard?${params.toString()}`,
        undefined,
        currentUser?.id
      );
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

  const attentionBadge = (
    type: DashboardAnalyticsResponse['needsAttention'][number]['type']
  ) => {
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

  const labelCase = locale === 'en' ? 'uppercase tracking-wide' : '';

  const summaryRow = (
    label: string,
    value: React.ReactNode,
    onClick: () => void,
    alert = false
  ) => (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md border-b border-border-default px-2 py-2.5 text-start transition-colors hover:bg-surface-muted/60 last:border-b-0"
    >
      <span className={`text-sm ${alert ? 'font-semibold text-danger' : 'text-text-body'}`}>
        {label}
      </span>
      <span className="shrink-0 text-end text-sm font-bold text-text-heading">{value}</span>
    </button>
  );

  return (
    <PageContainer className="gap-5">
      {/* Executive Header + Primary Quick Actions */}
      <PageHeader
        title={t('dash.title')}
        description={t('dash.subtitle')}
        icon={<LayoutDashboard className="size-5" />}
        actions={
          <PermissionGate allowedRoles={['admin', 'staff']}>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                icon={<ShoppingCart className="size-4" />}
                onClick={() => navigate('/quick-sell')}
              >
                {t('dash.quickSell')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<PackagePlus className="size-4" />}
                onClick={() => navigate('/stock-in')}
              >
                {t('dash.stockIn')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/products/new')}
              >
                {t('dash.addProduct')}
              </Button>
            </div>
          </PermissionGate>
        }
      />

      {/* Period Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-surface-card px-3.5 py-2.5 shadow-xs">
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
        <div className="flex items-center gap-2">
          {data?.range.from && data?.range.to && (
            <span className="hidden sm:inline-block text-xs font-medium text-text-muted ltr-isolate">
              {data.range.from} — {data.range.to}
            </span>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            {t('dash.refresh')}
          </Button>
        </div>
      </div>

      {/* Deterministic planning entry point */}
      <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-surface-card p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-cream text-text-heading">
            <BrainCircuit className="size-5" />
          </span>
          <div className="text-start">
            <h2 className="text-sm font-bold text-text-heading">{t('nav.intelligence')}</h2>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-text-muted">
              حلّل المخزون بقواعد حتمية: الصلاحية، التكدس، البطء، والتموين — مع دليل حساب وأثر مالي لكل إجراء قبل اعتماده.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          icon={<BrainCircuit className="size-4" />}
          onClick={() => navigate('/intelligence')}
          className="shrink-0"
        >
          ابدأ الخطة
        </Button>
      </div>

      {loading && !data ? (
        <div className="space-y-5" role="status" aria-label={t('app.loading')}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Skeleton className="h-44 rounded-xl lg:col-span-8" />
            <Skeleton className="h-44 rounded-xl lg:col-span-4" />
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Skeleton className="h-56 rounded-xl lg:col-span-7" />
            <Skeleton className="h-56 rounded-xl lg:col-span-5" />
          </div>
        </div>
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 py-10 text-center">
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
          {/* Section 1: Sales Activity & Inventory Snapshot Band */}
          <section className="rounded-xl border border-border-default/60 bg-surface-band p-4 sm:p-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x lg:rtl:divide-x-reverse lg:divide-white/80">
              <div className="lg:col-span-8 lg:pe-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className={`text-sm font-bold text-text-heading ${labelCase}`}>
                    {t('dash.salesActivity')}
                  </h2>
                  <span className="text-xs text-text-muted">{t('dash.vsPrevious')}</span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => navigate('/invoices?type=stock_out')}
                    className="cursor-pointer rounded-lg text-start focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <StatCard
                      align="center"
                      labelClassName={labelCase}
                      icon={<FileText className="size-3.5" strokeWidth={1.75} />}
                      label={t('dash.salesInvoices')}
                      value={<QuantityText value={data.salesActivity.invoicesCount.current} />}
                      unit={t('dash.invoiceUnit')}
                      tone="default"
                      className="transition-colors hover:border-border-strong"
                      hint={<DeltaBadge deltaPct={data.salesActivity.invoicesCount.deltaPct} />}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/invoices?type=stock_out')}
                    className="cursor-pointer rounded-lg text-start focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <StatCard
                      align="center"
                      labelClassName={labelCase}
                      icon={<TrendingUp className="size-3.5" strokeWidth={1.75} />}
                      label={t('dash.netSales')}
                      value={
                        <MoneyText
                          amount={data.salesActivity.netSales.current}
                          currency={data.currency}
                        />
                      }
                      tone="default"
                      className="transition-colors hover:border-border-strong"
                      hint={<DeltaBadge deltaPct={data.salesActivity.netSales.deltaPct} />}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/invoices?status=outstanding')}
                    className="cursor-pointer rounded-lg text-start focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <StatCard
                      align="center"
                      labelClassName={labelCase}
                      icon={<Clock className="size-3.5" strokeWidth={1.75} />}
                      label={t('dash.outstandingInvoices')}
                      value={
                        <QuantityText value={data.salesActivity.outstandingInvoices.count} />
                      }
                      unit={t('dash.invoiceUnit')}
                      tone="default"
                      className="transition-colors hover:border-border-strong"
                      hint={
                        <span className="inline-flex items-center gap-1.5">
                          <MoneyText
                            amount={data.salesActivity.outstandingInvoices.amount}
                            currency={data.currency}
                          />
                          <DeltaBadge
                            deltaPct={data.salesActivity.outstandingInvoices.deltaPct}
                          />
                        </span>
                      }
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/smart-returns')}
                    className="cursor-pointer rounded-lg text-start focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <StatCard
                      align="center"
                      labelClassName={labelCase}
                      icon={<RotateCcw className="size-3.5" strokeWidth={1.75} />}
                      label={t('dash.customerReturns')}
                      value={<QuantityText value={data.salesActivity.customerReturns.count} />}
                      unit={t('dash.returnUnit')}
                      tone="default"
                      className="transition-colors hover:border-border-strong"
                      hint={
                        <span className="inline-flex items-center gap-1.5">
                          <MoneyText
                            amount={data.salesActivity.customerReturns.amount}
                            currency={data.currency}
                          />
                          <DeltaBadge deltaPct={data.salesActivity.customerReturns.deltaPct} />
                        </span>
                      }
                    />
                  </button>
                </div>
              </div>

              <div className="mt-4 flex flex-col justify-between lg:col-span-4 lg:mt-0 lg:ps-5">
                <div>
                  <h2 className={`mb-3 text-sm font-bold text-text-heading ${labelCase}`}>
                    {t('dash.inventorySummary')}
                  </h2>
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => navigate('/inventory')}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-3.5 py-3 text-start shadow-xs transition-colors hover:border-border-strong"
                    >
                      <span className={`text-xs font-medium text-text-muted ${labelCase}`}>
                        {t('dash.quantityInHand')}
                      </span>
                      <QuantityText
                        value={data.inventorySummary.quantityInHand}
                        unit={t('dash.units')}
                        className="text-end text-base font-bold text-text-heading"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/inventory?status=damaged')}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-3.5 py-3 text-start shadow-xs transition-colors hover:border-border-strong"
                    >
                      <span className={`text-xs font-medium text-text-muted ${labelCase}`}>
                        {t('dash.damagedQuarantined')}
                      </span>
                      <QuantityText
                        value={data.inventorySummary.damagedAndQuarantinedQuantity}
                        unit={t('dash.units')}
                        className="text-end text-base font-bold text-text-heading"
                      />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/inventory')}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
                  >
                    <Boxes className="size-3.5" />
                    <span>{t('dash.viewInventory')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/movements')}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text-heading"
                  >
                    <History className="size-3.5" />
                    <span>{t('dash.viewLedger')}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Actionable Alerts (7 cols) & Stock Health Details (5 cols) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CardTitle className={labelCase}>{t('dash.needsAttention')}</CardTitle>
                  {data.needsAttention.length > 0 && (
                    <span className="ltr-isolate rounded-full bg-danger-bg px-2 py-0.5 text-[11px] font-bold text-danger-text">
                      {data.needsAttention.length}
                    </span>
                  )}
                </div>
                <AlertTriangle className="size-4 text-warning-text" />
              </CardHeader>
              <CardContent>
                {data.needsAttention.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
                ) : (
                  <div className="divide-y divide-border-default">
                    {data.needsAttention.map(item => {
                      const badge = attentionBadge(item.type);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.href)}
                          className="-mx-2 flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-2.5 text-start transition-colors hover:bg-surface-muted/60"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <StatusPill status={badge.status}>{badge.label}</StatusPill>
                            <span className="truncate text-sm font-medium text-text-heading">
                              {item.title}
                            </span>
                          </div>
                          <span className="ltr-isolate shrink-0 text-xs tabular-nums text-text-muted">
                            {item.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className={labelCase}>{t('dash.productDetails')}</CardTitle>
                <Boxes className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
                <div className="sm:col-span-7">
                  {summaryRow(
                    t('dash.lowStockItems'),
                    <QuantityText value={data.productDetails.lowStockItems} />,
                    () => navigate('/inventory?status=low'),
                    data.productDetails.lowStockItems > 0
                  )}
                  {summaryRow(
                    t('dash.expiringBatches'),
                    <QuantityText value={data.productDetails.expiringBatches} />,
                    () => navigate('/inventory?status=expiring'),
                    data.productDetails.expiringBatches > 0
                  )}
                  {summaryRow(
                    t('dash.outOfStockItems'),
                    <QuantityText value={data.productDetails.outOfStockItems} />,
                    () => navigate('/inventory?status=out'),
                    data.productDetails.outOfStockItems > 0
                  )}
                  {summaryRow(
                    t('dash.allItems'),
                    <QuantityText value={data.productDetails.allItems} />,
                    () => navigate('/inventory')
                  )}
                </div>

                <div className="flex flex-col items-center justify-center gap-2 border-t border-border-default pt-4 sm:col-span-5 sm:border-s sm:border-t-0 sm:ps-4 sm:pt-0">
                  <div className="relative flex size-28 items-center justify-center">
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
                    <span className="ltr-isolate absolute text-base font-bold tabular-nums text-text-heading">
                      {abovePct}%
                    </span>
                  </div>
                  <span className="text-center text-xs text-text-muted">
                    {t('dash.aboveThreshold')}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Section 3: Sales by Payment Status (7 cols) & Purchases/Profitability (5 cols) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className={labelCase}>{t('dash.salesByStatus')}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <TableContainer className="rounded-none border-0">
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
                            onClick={() =>
                              navigate(`/invoices?type=stock_out&status=${row.status}`)
                            }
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

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className={labelCase}>{t('dash.purchasesSummary')}</CardTitle>
                <ShoppingBag className="size-4 text-text-muted" />
              </CardHeader>
              <CardContent className="space-y-4">
                <button
                  type="button"
                  onClick={() => navigate('/invoices?type=purchase')}
                  className="w-full cursor-pointer space-y-3 rounded-lg border border-border-default bg-surface-muted/50 p-4 text-start transition-colors hover:border-border-strong"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-text-muted">
                      {t('dash.purchaseInvoices')}
                    </span>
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
                    <span className="text-xs font-medium text-text-muted">
                      {t('dash.totalPurchases')}
                    </span>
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
                  <div className="space-y-2 rounded-lg border border-border-default bg-surface-card p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-text-heading">
                        {t('dash.profitability')}
                      </span>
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
          </div>

          {/* Section 4: Top Selling Items */}
          <Card>
            <CardHeader>
              <CardTitle className={labelCase}>{t('dash.topSelling')}</CardTitle>
              <TrendingUp className="size-4 text-text-muted" />
            </CardHeader>
            <CardContent>
              {data.topSellingItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">{t('dash.noTopSelling')}</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:rtl:divide-x-reverse sm:divide-border-default">
                  {data.topSellingItems.map((item, idx) => (
                    <button
                      key={item.productId}
                      type="button"
                      title={item.productName}
                      onClick={() => navigate(`/products/${encodeURIComponent(item.productId)}`)}
                      className="relative flex cursor-pointer flex-col items-center gap-2 rounded-lg px-4 py-3 text-center transition-colors hover:bg-surface-muted/50 sm:rounded-none"
                    >
                      <span className="ltr-isolate rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold text-text-muted">
                        #{idx + 1}
                      </span>
                      <div className="flex size-14 items-center justify-center rounded-lg bg-surface-muted text-text-muted">
                        <Package className="size-6" strokeWidth={1.5} />
                      </div>
                      <span
                        className="w-full truncate text-xs font-semibold text-text-heading"
                        title={item.productName}
                      >
                        {item.productName}
                      </span>
                      <span className="text-sm font-bold text-text-heading">
                        <QuantityText value={item.netQuantitySold} />
                        <span className="ms-1 text-xs font-medium text-text-muted">
                          {t('dash.units')}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </PageContainer>
  );
};
