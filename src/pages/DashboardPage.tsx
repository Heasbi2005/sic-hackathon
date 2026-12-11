import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  PackagePlus,
  Plus,
  Receipt,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useToast } from '../context/ToastContext';
import { useRouter } from '../router/Router';
import { useOptionalAiMention } from '../context/AiMentionContext';
import { normalizeRole } from '../config/navigation';
import { dashboardCopy } from '../i18n/dashboardCopy';
import { selectDailyBriefItems } from '../intelligence/dailyBrief';
import { DailyBriefCard } from '../components/intelligence/DailyBriefCard';
import { useOwnerDashboard } from '../hooks/useOwnerDashboard';
import { downloadDashboardSummaryCsv } from '../utils/dashboardExport';
import {
  Button,
  PageContainer,
  PageHeader,
  Skeleton,
  type PageHeaderSecondaryAction,
  type PageHeaderTab,
} from '../components/ui';
import { DashboardFilters } from '../components/dashboard/DashboardFilters';
import { FinancialKpiGrid } from '../components/dashboard/FinancialKpiGrid';
import { OwnerAlertsSection } from '../components/dashboard/OwnerAlertsSection';
import { ProfitabilityAndOverviewSection } from '../components/dashboard/ProfitabilityAndOverviewSection';
import { CashAndDebtSection } from '../components/dashboard/CashAndDebtSection';
import { CommercialPerformanceSection } from '../components/dashboard/CommercialPerformanceSection';
import { InventoryCapitalSection } from '../components/dashboard/InventoryCapitalSection';
import { ExpensesAndActivitySection } from '../components/dashboard/ExpensesAndActivitySection';
import { DataCoverageNotice } from '../components/dashboard/DataCoverageNotice';

type DashboardTab = 'executive' | 'cashDebt' | 'commercial' | 'inventory' | 'operations';

export const DashboardPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const { navigate } = useRouter();
  const mention = useOptionalAiMention();

  const copy = useMemo(() => dashboardCopy(locale), [locale]);
  const role = normalizeRole(currentUser?.role);
  const canWrite = role !== 'viewer';
  const isViewer = role === 'viewer';

  const [activeTab, setActiveTab] = useState<DashboardTab>('executive');

  const dash = useOwnerDashboard({
    userId: currentUser?.id,
    canWrite,
    errorFallbackText: t('dash.error'),
    analysisDoneText: t('dash.briefAnalysisDone'),
    analysisErrorText: t('dash.briefAnalysisError'),
    showToast,
  });

  const secondaryActions = useMemo<PageHeaderSecondaryAction[]>(() => {
    const actions: PageHeaderSecondaryAction[] = [];
    if (canWrite) {
      actions.push(
        {
          id: 'receive-stock',
          label: copy.header.receiveStock,
          icon: <PackagePlus className="size-4" />,
          onClick: () => navigate('/purchases/new'),
        },
        {
          id: 'add-expense',
          label: copy.header.addExpense,
          icon: <Receipt className="size-4" />,
          onClick: () => navigate('/finance/expenses'),
        },
        {
          id: 'receive-payment',
          label: copy.header.receivePayment,
          icon: <Wallet className="size-4" />,
          onClick: () => navigate('/finance/treasury?tab=receivables'),
        },
        {
          id: 'pay-supplier',
          label: copy.header.paySupplier,
          icon: <Wallet className="size-4" />,
          onClick: () => navigate('/finance/treasury?tab=payables'),
        }
      );
    }
    actions.push(
      {
        id: 'pnl',
        label: t('nav.profitLoss'),
        onClick: () => navigate('/finance/profit-loss'),
      },
      {
        id: 'reports',
        label: copy.header.viewReports,
        onClick: () => navigate('/finance/reports'),
      }
    );
    return actions;
  }, [canWrite, copy.header, navigate, t]);

  const headerTabs = useMemo<PageHeaderTab[]>(
    () => [
      { id: 'executive', label: copy.tabs.executive, count: dash.data?.ownerAlerts.length },
      { id: 'cashDebt', label: copy.tabs.cashDebt },
      { id: 'commercial', label: copy.tabs.commercial },
      { id: 'inventory', label: copy.tabs.inventory },
      { id: 'operations', label: copy.tabs.operations },
    ],
    [copy.tabs, dash.data?.ownerAlerts.length]
  );

  const dailyBriefItems = useMemo(
    () => selectDailyBriefItems(dash.data?.needsAttention ?? []),
    [dash.data?.needsAttention]
  );

  const hasOperationalData = Boolean(
    dash.data &&
      (dash.data.onboarding.hasAnySale ||
        dash.data.onboarding.hasAnyPurchase ||
        dash.data.onboarding.hasAnyProduct)
  );

  return (
    <PageContainer data-dashboard-root="true" className="gap-6 pb-16">
      <PageHeader
        title={copy.header.title}
        subtitle={copy.header.subtitle}
        primaryAction={
          canWrite ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/sales/new')}
              icon={<Plus className="size-4" />}
            >
              {copy.header.newSale}
            </Button>
          ) : undefined
        }
        secondaryActions={secondaryActions}
        tabs={hasOperationalData ? headerTabs : undefined}
        activeTab={activeTab}
        onTabChange={id => setActiveTab(id as DashboardTab)}
        tabVariant="underline"
      />

      {/* Global Persistent Filter Toolbar */}
      <DashboardFilters
        copy={copy}
        preset={dash.preset}
        customFrom={dash.customFrom}
        customTo={dash.customTo}
        comparison={dash.comparison}
        hasActiveNonDefaultFilters={dash.hasActiveNonDefaultFilters}
        data={dash.data}
        isRefreshing={dash.isRefreshing}
        onPresetChange={dash.setPreset}
        onCustomFromChange={dash.setCustomFrom}
        onCustomToChange={dash.setCustomTo}
        onComparisonChange={dash.setComparison}
        onReset={dash.resetFilters}
        onRefresh={() => void dash.refresh()}
        onExportCsv={() => {
          if (dash.data) {
            downloadDashboardSummaryCsv(dash.data, copy, isViewer);
          }
        }}
      />

      {/* Non-blocking warning if refresh failed while last good snapshot remains visible */}
      {dash.refreshWarning && dash.data && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-warning/70 bg-warning-bg px-4 py-3 text-sm text-warning-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
            {copy.header.staleRefreshWarning}
          </span>
          <Button variant="outline" size="sm" onClick={() => void dash.refresh()}>
            {t('dash.retry')}
          </Button>
        </div>
      )}

      {dash.loading && !dash.data ? (
        <div className="space-y-6" role="status" aria-label={t('app.loading')}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
            <Skeleton className="h-36 rounded-lg" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Skeleton className="h-72 rounded-lg" />
            <Skeleton className="h-72 rounded-lg" />
          </div>
          <Skeleton className="h-56 rounded-lg" />
        </div>
      ) : dash.error && !dash.data ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border-2 border-danger/60 bg-danger-bg px-4 py-4 text-base text-danger-text"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
            {dash.error}
          </span>
          <Button variant="outline" size="md" onClick={() => void dash.refresh()}>
            {t('dash.retry')}
          </Button>
        </div>
      ) : dash.data && !hasOperationalData ? (
        <section className="rounded-lg border-2 border-border-dash-section bg-surface-card p-6 shadow-xs">
          <h2 className="mb-4 text-lg font-semibold text-text-heading">
            {t('dash.onboardingTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                num: 1,
                title: t('dash.step1Title'),
                action: t('dash.step1Action'),
                done: dash.data.onboarding.hasAnyProduct,
                href: '/inventory/items/new',
              },
              {
                num: 2,
                title: t('dash.step2Title'),
                action: t('dash.step2Action'),
                done: dash.data.onboarding.hasAnyPurchase,
                href: '/purchases/new',
              },
              {
                num: 3,
                title: t('dash.step3Title'),
                action: t('dash.step3Action'),
                done: dash.data.onboarding.hasAnySale,
                href: '/sales/new',
              },
            ].map(step => (
              <div
                key={step.num}
                className="flex items-center justify-between gap-4 rounded-lg border-2 border-border-dash-inner bg-surface-page p-4"
              >
                <div className="flex items-center gap-3">
                  {step.done ? (
                    <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-success" />
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border-strong text-sm font-semibold text-text-muted ltr-isolate">
                      {step.num}
                    </span>
                  )}
                  <span className="text-base font-semibold text-text-heading">{step.title}</span>
                </div>
                {canWrite && (
                  <Button
                    size="md"
                    variant={step.done ? 'outline' : 'primary'}
                    onClick={() => navigate(step.href)}
                  >
                    {step.done ? t('dash.done') : step.action}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : dash.data ? (
        <div className="space-y-6">
          {/* Always-visible Executive Financial Health KPI Strip */}
          <FinancialKpiGrid
            data={dash.data}
            locale={locale}
            copy={copy}
            isViewer={isViewer}
            onNavigate={navigate}
          />

          {/* Tabbed Progressive Disclosure Views */}
          {activeTab === 'executive' && (
            <div className="space-y-6">
              <OwnerAlertsSection
                alerts={dash.data.ownerAlerts}
                currency={dash.data.currency}
                copy={copy}
                onNavigate={navigate}
              />

              <ProfitabilityAndOverviewSection
                data={dash.data}
                locale={locale}
                copy={copy}
                isViewer={isViewer}
                onNavigate={navigate}
              />

              <DailyBriefCard
                brief={dash.brief}
                loadingBrief={dash.loadingBrief}
                runningAnalysis={dash.runningAnalysis}
                canWrite={canWrite}
                alertsCount={dash.data.needsAttention.length}
                generatedAtFallback={dash.data.generatedAt}
                timeZoneFallback={dash.data.timeZone}
                onRunAnalysis={() => void dash.runTodaysAnalysis()}
                fallbackAlertsSlot={
                  <>
                    {dailyBriefItems.length === 0 ? (
                      <p className="mt-4 text-sm text-text-muted">{t('dash.briefNoAlerts')}</p>
                    ) : (
                      <ul className="mt-4 grid gap-2">
                        {dailyBriefItems.map(item => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center gap-2 rounded-md border-2 border-border-dash-inner p-2"
                          >
                            <button
                              type="button"
                              onClick={() => navigate(item.href)}
                              className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md px-1 py-1 text-start hover:bg-surface-muted/60"
                            >
                              <span
                                aria-hidden="true"
                                className={`size-2.5 shrink-0 rounded-full ${
                                  item.severity === 'danger' ? 'bg-danger' : 'bg-warning'
                                }`}
                              />
                              <span className="min-w-0 text-sm text-text-body">
                                <span className="font-semibold text-text-heading">{item.title}</span>
                                <span className="mx-1.5 text-text-muted">—</span>
                                <span className="ltr-isolate">{item.subtitle}</span>
                              </span>
                            </button>
                            {mention && (
                              <button
                                type="button"
                                data-ai-mention-ui="daily-brief"
                                onClick={() =>
                                  mention.openAssistant({
                                    title: item.title,
                                    summary: item.subtitle,
                                    path: '/dashboard',
                                  })
                                }
                                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2 text-sm font-medium text-text-body hover:bg-surface-muted"
                              >
                                <AtSign aria-hidden="true" className="size-4" />
                                {t('intel.askAbout')}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {dash.data.pendingIntelligenceCount > 0 && (
                      <div className="mt-4">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate('/intelligence?tab=plan')}
                        >
                          {t('dash.briefViewPlan')}
                        </Button>
                      </div>
                    )}
                  </>
                }
              />

              <DataCoverageNotice coverage={dash.data.coverage} copy={copy} />
            </div>
          )}

          {activeTab === 'cashDebt' && (
            <CashAndDebtSection
              data={dash.data}
              locale={locale}
              copy={copy}
              onNavigate={navigate}
            />
          )}

          {activeTab === 'commercial' && (
            <CommercialPerformanceSection
              data={dash.data}
              locale={locale}
              copy={copy}
              isViewer={isViewer}
              onNavigate={navigate}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryCapitalSection
              data={dash.data}
              locale={locale}
              copy={copy}
              isViewer={isViewer}
              onNavigate={navigate}
            />
          )}

          {activeTab === 'operations' && (
            <div className="space-y-6">
              <ExpensesAndActivitySection
                data={dash.data}
                locale={locale}
                copy={copy}
                isViewer={isViewer}
                onNavigate={navigate}
              />
              <DataCoverageNotice coverage={dash.data.coverage} copy={copy} />
            </div>
          )}
        </div>
      ) : null}
    </PageContainer>
  );
};
