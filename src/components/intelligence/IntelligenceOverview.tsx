import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  AtSign,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  MessageSquare,
  Play,
  Send,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { DailyBrief } from '../../intelligence/dailyBrief';
import type { InventoryPlan, InventoryPlanAction } from '../../intelligence/types';
import { buildWhyExplanation } from '../../intelligence/explain';
import { PRIMARY_METRIC_FOR_ACTION, metricForAction } from '../../intelligence/metricDictionary';
import { summarizeWarnings } from '../../intelligence/warningGuide';
import { intelligencePageCopy } from '../../i18n/intelligencePageCopy';
import { useLocale } from '../../context/LocaleContext';
import { formatDashboardInteger } from '../../utils/dashboardNumberFormat';
import { Button } from '../ui';

export interface OverviewSectionTarget {
  tab: 'overview' | 'plan' | 'scenarios' | 'planning' | 'assistant' | 'approvals';
  actionId?: string;
  category?: 'all' | 'expiry' | 'replenishment' | 'pricing' | 'returns' | 'review';
}

interface IntelligenceOverviewProps {
  plan: InventoryPlan | null;
  brief: DailyBrief | null;
  loading: boolean;
  starting: boolean;
  isViewer: boolean;
  pendingApprovalsCount: number;
  onStartPlan: () => void;
  onNavigateSection: (target: OverviewSectionTarget) => void;
  onAskAdvisor: (prompt: string, context?: { title: string; summary: string }) => void;
}

const WAITING_STATUSES = new Set(['proposed', 'awaiting_approval']);
const READY_STATUSES = new Set(['accepted', 'approved']);

export const IntelligenceOverview: React.FC<IntelligenceOverviewProps> = ({
  plan,
  brief,
  loading,
  starting,
  isViewer,
  pendingApprovalsCount,
  onStartPlan,
  onNavigateSection,
  onAskAdvisor,
}) => {
  const { locale, t } = useLocale();
  const ic = useMemo(() => intelligencePageCopy(locale), [locale]);
  const [question, setQuestion] = useState('');

  const metrics = useMemo(() => {
    const actions = plan?.actions ?? [];
    const open = actions.filter(a => WAITING_STATUSES.has(a.status));
    const ready = actions.filter(a => READY_STATUSES.has(a.status));
    const opportunities = open.filter(
      a =>
        a.actionType === 'price_reduction' ||
        a.actionType === 'supplier_return' ||
        a.actionType === 'promotion_review' ||
        a.actionType === 'margin_review'
    ).length;
    const risks = open.filter(
      a =>
        a.condition === 'expired_stock' ||
        a.condition === 'expiry_risk' ||
        a.condition === 'replenishment_shortage' ||
        a.priority.class === 'critical'
    ).length;
    const warningSummary = summarizeWarnings(plan?.dataQuality);

    return {
      opportunities,
      risks,
      pendingDecisions: open.length + ready.length + pendingApprovalsCount,
      dataGaps: warningSummary.actionableCount,
      topMoves: open.slice(0, 4),
    };
  }, [plan, pendingApprovalsCount]);

  const prompts = [
    t('intel.ws.prompt1'),
    t('intel.ws.prompt2'),
    t('intel.ws.prompt3'),
    t('intel.ws.prompt4'),
    t('intel.ws.prompt5'),
    t('intel.ws.prompt6'),
  ];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    setQuestion('');
    onAskAdvisor(trimmed);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const trimmed = question.trim();
      if (!trimmed) return;
      setQuestion('');
      onAskAdvisor(trimmed);
    }
  };

  const renderMoveCard = (action: InventoryPlanAction) => {
    const metric = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);
    const why = buildWhyExplanation(action);
    const isRisk =
      action.priority.class === 'critical' ||
      action.condition === 'expired_stock' ||
      action.condition === 'expiry_risk';

    return (
      <article
        key={action.id}
        className="flex flex-col justify-between gap-3 rounded-lg border border-border-default bg-surface-card p-4 transition-colors hover:border-border-strong"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                isRisk
                  ? 'border-warning/30 bg-warning-bg text-warning-text'
                  : 'border-border-default bg-surface-muted text-text-heading'
              }`}
            >
              {ic.priorityLabels[action.priority.class]} · {ic.actionLabels[action.actionType]}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] ${
                action.financial.benefitBasis === 'modeled'
                  ? 'border-success/30 bg-success-bg text-success-text'
                  : 'border-border-default bg-surface-muted text-text-muted'
              }`}
            >
              {action.financial.benefitBasis === 'modeled'
                ? t('intel.evidence.modeled')
                : t('intel.evidence.assumption')}
            </span>
          </div>

          <div>
            <h3 className="text-base font-semibold text-text-heading">{action.productName}</h3>
            <p className="mt-1 line-clamp-2 text-sm leading-6 text-text-muted">{why}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-3">
          {metric.cents !== null ? (
            <div>
              <div className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                {ic.formatMoney(metric.cents)}
              </div>
              <div className="text-[11px] text-text-muted">{ic.kindLabels[metric.kind]}</div>
            </div>
          ) : (
            <span className="text-xs text-text-muted">{ic.ui.manualExecution}</span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onAskAdvisor(
                  locale === 'ar'
                    ? `اشرحلي ليه حسابي اقترح ${ic.actionLabels[action.actionType]} لصنف ${action.productName}`
                    : `Explain why Hesabi recommended ${ic.actionLabels[action.actionType]} for ${action.productName}`,
                  {
                    title: action.productName,
                    summary: ic.mentionSummaryLines(action, why),
                  }
                )
              }
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading"
            >
              <AtSign className="size-3.5" aria-hidden="true" />
              <span>{t('intel.ws.askWhy')}</span>
            </button>
            <Button
              variant="dark"
              size="sm"
              onClick={() => onNavigateSection({ tab: 'plan', actionId: action.id })}
            >
              {t('intel.ws.reviewDecision')}
            </Button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Prominent Conversational Command Entry */}
      <section
        aria-labelledby="intel-ask-heading"
        className="rounded-xl border border-border-default bg-surface-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="intel-ask-heading" className="text-xl font-semibold text-text-heading sm:text-2xl">
              {t('intel.ws.askHeading')}
            </h2>
            <p className="mt-1 text-sm leading-6 text-text-muted">
              {t('intel.ws.askSubtitle')}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-muted px-3 py-1 text-xs font-medium text-text-body">
            <Sparkles className="size-3.5 text-brand-600" aria-hidden="true" />
            <span>{t('intel.ws.basedOnStore')}</span>
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <label htmlFor="intel-overview-prompt" className="sr-only">
            {t('intel.ws.askHeading')}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea
              id="intel-overview-prompt"
              rows={2}
              value={question}
              onChange={event => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t('intel.ws.askPlaceholder')}
              className="min-h-[3.5rem] w-full flex-1 resize-y rounded-lg border border-border-input bg-surface-page px-3.5 py-2.5 text-base leading-6 text-text-heading placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            />
            <Button
              type="submit"
              variant="dark"
              size="md"
              disabled={!question.trim()}
              icon={<Send className="size-4" />}
              className="shrink-0 sm:h-12"
            >
              {t('intel.ws.askSend')}
            </Button>
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-medium text-text-muted">{t('intel.ws.tryAsking')}</div>
            <div className="flex flex-wrap gap-2">
              {prompts.map(prompt => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onAskAdvisor(prompt)}
                  className="cursor-pointer rounded-full border border-border-default bg-surface-page px-3 py-1.5 text-xs font-medium text-text-body transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>

      {/* 2. Business Pulse (strictly grounded in real plan / brief) */}
      {!loading && !plan ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-default bg-surface-card p-5">
          <div>
            <h3 className="text-base font-semibold text-text-heading">{t('intel.ws.pulseNoPlan')}</h3>
            <p className="mt-1 text-sm text-text-muted">{ic.ui.emptyDesc}</p>
          </div>
          <Button
            variant="dark"
            size="md"
            icon={<Play className="size-4" />}
            disabled={isViewer || starting}
            isLoading={starting}
            onClick={onStartPlan}
          >
            {t('intel.ws.pulseStartAnalysis')}
          </Button>
        </section>
      ) : (
        <section aria-label={t('intel.ws.brand')} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              key: 'opp',
              count: metrics.opportunities,
              label: t('intel.ws.pulseOpportunities'),
              sub: t('intel.ws.pulseOpportunitiesSub'),
              icon: TrendingUp,
              tone: 'text-success-text',
              target: { tab: 'plan', category: 'pricing' } as OverviewSectionTarget,
            },
            {
              key: 'risk',
              count: metrics.risks,
              label: t('intel.ws.pulseRisks'),
              sub: t('intel.ws.pulseRisksSub'),
              icon: AlertTriangle,
              tone: metrics.risks > 0 ? 'text-warning-text' : 'text-text-muted',
              target: { tab: 'plan', category: 'expiry' } as OverviewSectionTarget,
            },
            {
              key: 'pending',
              count: metrics.pendingDecisions,
              label: t('intel.ws.pulsePending'),
              sub: t('intel.ws.pulsePendingSub'),
              icon: ClipboardList,
              tone: 'text-text-heading',
              target: { tab: 'plan', category: 'all' } as OverviewSectionTarget,
            },
            {
              key: 'gaps',
              count: metrics.dataGaps,
              label: t('intel.ws.pulseDataGaps'),
              sub: t('intel.ws.pulseDataGapsSub'),
              icon: CheckCircle2,
              tone: metrics.dataGaps > 0 ? 'text-warning-text' : 'text-success-text',
              target: { tab: 'planning' } as OverviewSectionTarget,
            },
          ].map(card => {
            const Icon = card.icon;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => onNavigateSection(card.target)}
                className="flex cursor-pointer flex-col justify-between gap-3 rounded-xl border border-border-default bg-surface-card p-4 text-start transition-colors hover:border-border-strong hover:bg-surface-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-text-muted">{card.label}</span>
                  <Icon className={`size-4 ${card.tone}`} aria-hidden="true" />
                </div>
                <div>
                  <div className="text-2xl font-semibold tabular-nums text-text-heading ltr-isolate">
                    {formatDashboardInteger(card.count, locale)}
                  </div>
                  <div className="mt-0.5 text-xs text-text-muted">{card.sub}</div>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* 3. Recommended Next Moves */}
      {plan && (
        <section aria-labelledby="intel-next-moves-heading" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="intel-next-moves-heading" className="text-base font-semibold text-text-heading">
                {t('intel.ws.nextMovesTitle')}
              </h2>
              <p className="mt-0.5 text-sm text-text-muted">{t('intel.ws.nextMovesSubtitle')}</p>
            </div>
            {brief?.analysisWindow && (
              <span className="text-xs text-text-muted ltr-isolate">
                {brief.analysisWindow.from} → {brief.analysisWindow.to}
              </span>
            )}
          </div>

          {metrics.topMoves.length === 0 ? (
            <div className="rounded-xl border border-border-default bg-surface-card p-6 text-center">
              <CheckCircle2 className="mx-auto size-7 text-success" aria-hidden="true" />
              <h3 className="mt-2 text-base font-semibold text-text-heading">{t('intel.ws.noMovesTitle')}</h3>
              <p className="mx-auto mt-1 max-w-lg text-sm text-text-muted">{t('intel.ws.noMovesDesc')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {metrics.topMoves.map(renderMoveCard)}
            </div>
          )}
        </section>
      )}

      {/* 4. Explore Workspace Tools */}
      <section aria-labelledby="intel-explore-heading" className="space-y-3">
        <h2 id="intel-explore-heading" className="text-base font-semibold text-text-heading">
          {t('intel.ws.exploreTitle')}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              tab: 'plan' as const,
              icon: ClipboardList,
              title: t('intel.ws.tabDecisions'),
              desc: t('intel.ws.toolDecisionsDesc'),
            },
            {
              tab: 'scenarios' as const,
              icon: SlidersHorizontal,
              title: t('intel.ws.tabScenarios'),
              desc: t('intel.ws.toolScenariosDesc'),
            },
            {
              tab: 'planning' as const,
              icon: CalendarClock,
              title: t('intel.ws.tabPlanning'),
              desc: t('intel.ws.toolPlanningDesc'),
            },
            {
              tab: 'assistant' as const,
              icon: MessageSquare,
              title: t('intel.ws.tabAdvisor'),
              desc: t('intel.ws.toolAdvisorDesc'),
            },
          ].map(tool => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.tab}
                type="button"
                onClick={() => onNavigateSection({ tab: tool.tab })}
                className="group flex cursor-pointer flex-col justify-between gap-2 rounded-xl border border-border-default bg-surface-card p-4 text-start transition-colors hover:border-border-strong hover:bg-surface-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-muted text-text-heading">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <ArrowUpRight className="size-4 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-heading">{tool.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-text-muted">{tool.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
