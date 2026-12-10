import React from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  FileUp,
  Play,
  Sparkles,
} from 'lucide-react';
import type { DailyBrief, DailyBriefDecision, DailyBriefHighlight } from '../../intelligence/dailyBrief';
import { intelligencePageCopy } from '../../i18n/intelligencePageCopy';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { useOptionalAiMention } from '../../context/AiMentionContext';
import { formatDashboardInteger } from '../../utils/dashboardNumberFormat';
import { Button } from '../ui';

interface DailyBriefCardProps {
  brief: DailyBrief | null;
  loadingBrief: boolean;
  runningAnalysis: boolean;
  canWrite: boolean;
  alertsCount: number;
  generatedAtFallback: string;
  timeZoneFallback: string;
  onRunAnalysis: () => void;
  fallbackAlertsSlot?: React.ReactNode;
}

function categoryBadgeClass(category: DailyBriefHighlight['category']): string {
  if (category === 'risk') return 'bg-danger-bg text-danger-text border-danger/30';
  if (category === 'opportunity') return 'bg-success-bg text-success-text border-success/30';
  if (category === 'data_quality') return 'bg-warning-bg text-warning-text border-warning/30';
  return 'bg-surface-muted text-text-heading border-border-default';
}

function priorityBadgeClass(priority: DailyBriefDecision['priorityClass']): string {
  if (priority === 'critical') return 'bg-danger-bg text-danger-text border-danger/30';
  if (priority === 'high') return 'bg-warning-bg text-warning-text border-warning/30';
  return 'bg-surface-muted text-text-muted border-border-default';
}

export const DailyBriefCard: React.FC<DailyBriefCardProps> = ({
  brief,
  loadingBrief,
  runningAnalysis,
  canWrite,
  alertsCount,
  generatedAtFallback,
  timeZoneFallback,
  onRunAnalysis,
  fallbackAlertsSlot,
}) => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const mention = useOptionalAiMention();
  const ic = intelligencePageCopy(locale);

  const updatedIso = brief?.generatedAt ?? generatedAtFallback;
  const tz = brief?.analysisWindow.timezone ?? timeZoneFallback;

  const sourceLabels: Record<'sales' | 'purchases' | 'movements', string> = {
    sales: t('dash.briefSourceSales'),
    purchases: t('dash.briefSourcePurchases'),
    movements: t('dash.briefSourceMovements'),
  };

  const categoryLabels: Record<DailyBriefHighlight['category'], string> = {
    risk: t('dash.briefCatRisk'),
    opportunity: t('dash.briefCatOpportunity'),
    decision: t('dash.briefCatDecision'),
    data_quality: t('dash.briefCatData'),
  };

  const staleSources = brief?.freshness.staleSources ?? [];

  return (
    <section
      aria-labelledby="dashboard-daily-brief-title"
      className="rounded-lg border border-border-default bg-surface-card p-5 sm:p-6"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="dashboard-daily-brief-title" className="text-lg font-semibold text-text-heading">
              {t('dash.briefTitle')}
            </h2>
            {brief && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
                  staleSources.length === 0
                    ? 'border-success/30 bg-success-bg text-success-text'
                    : 'border-warning/30 bg-warning-bg text-warning-text'
                }`}
              >
                {staleSources.length === 0 ? (
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                )}
                {staleSources.length === 0
                  ? t('dash.briefFreshnessOk')
                  : `${t('dash.briefFreshnessStale')}: ${staleSources.map(s => sourceLabels[s]).join(' · ')}`}
              </span>
            )}
          </div>
          <p className="mt-1 max-w-3xl text-sm text-text-muted">
            {t('dash.briefDescription')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={<Sparkles className="size-3.5" />}
            onClick={() => navigate('/intelligence')}
          >
            {t('intel.ws.openWorkspace')}
          </Button>
          {canWrite && (
            <>
              <Button
                variant="outline"
                size="sm"
                icon={<FileUp className="size-4" />}
                onClick={() => navigate('/purchases/intake')}
              >
                {t('dash.briefUploadInvoice')}
              </Button>
              <Button
                variant="dark"
                size="sm"
                icon={<Play className="size-3.5" />}
                isLoading={runningAnalysis}
                onClick={onRunAnalysis}
              >
                {runningAnalysis ? t('dash.briefRunningAnalysis') : t('dash.briefRunAnalysis')}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Metadata & counts strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-md bg-surface-muted px-3 py-1.5 text-text-body">
            {t('dash.briefPlanActions')}:{' '}
            <bdi className="font-semibold tabular-nums">
              {formatDashboardInteger(brief?.counts.decisionsWaiting ?? 0, locale)}
            </bdi>
          </span>
          <span className="rounded-md bg-surface-muted px-3 py-1.5 text-text-body">
            {t('dash.briefAlerts')}:{' '}
            <bdi className="font-semibold tabular-nums">
              {formatDashboardInteger(alertsCount, locale)}
            </bdi>
          </span>
          {(brief?.counts.readyToExecute ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => navigate('/intelligence?tab=approvals')}
              className="cursor-pointer rounded-md border border-border-default bg-surface-card px-3 py-1.5 text-text-heading hover:bg-surface-muted"
            >
              {t('dash.briefReadyExecute')}:{' '}
              <bdi className="font-semibold tabular-nums">
                {formatDashboardInteger(brief?.counts.readyToExecute ?? 0, locale)}
              </bdi>
            </button>
          )}
          {(brief?.counts.staleDecisions ?? 0) > 0 && (
            <span className="rounded-md border border-warning/30 bg-warning-bg px-3 py-1.5 text-warning-text">
              {t('dash.briefStale')}:{' '}
              <bdi className="font-semibold tabular-nums">
                {formatDashboardInteger(brief?.counts.staleDecisions ?? 0, locale)}
              </bdi>
            </span>
          )}
          {(brief?.counts.dataBlockers ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => navigate('/intelligence?tab=plan')}
              className="cursor-pointer rounded-md border border-warning/30 bg-warning-bg px-3 py-1.5 text-warning-text hover:opacity-90"
            >
              {t('dash.briefDataBlockers')}:{' '}
              <bdi className="font-semibold tabular-nums">
                {formatDashboardInteger(brief?.counts.dataBlockers ?? 0, locale)}
              </bdi>
            </button>
          )}
        </div>

        <span className="shrink-0 text-xs text-text-muted">
          {t('dash.briefUpdated')}:{' '}
          <time dateTime={updatedIso}>
            {new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', {
              hour: 'numeric',
              minute: '2-digit',
              timeZone: tz,
            }).format(new Date(updatedIso))}
          </time>
          {brief?.analysisWindow && (
            <span className="ms-2 ltr-isolate">
              ({brief.analysisWindow.from} → {brief.analysisWindow.to})
            </span>
          )}
        </span>
      </div>

      {/* Highlights strip */}
      {!loadingBrief && brief && brief.highlights.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {brief.highlights.slice(0, 3).map(highlight => (
            <button
              key={highlight.id}
              type="button"
              onClick={() => {
                if (highlight.relatedActionId) {
                  navigate(`/intelligence?tab=plan&action=${encodeURIComponent(highlight.relatedActionId)}`);
                } else {
                  navigate('/intelligence?tab=plan');
                }
              }}
              className="flex cursor-pointer flex-col gap-1.5 rounded-md border border-border-default bg-surface-page p-3 text-start transition-colors hover:bg-surface-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${categoryBadgeClass(highlight.category)}`}
                >
                  {categoryLabels[highlight.category]}
                </span>
                <Sparkles className="size-3.5 text-text-muted" aria-hidden="true" />
              </div>
              <div className="text-sm font-semibold text-text-heading">
                {locale === 'ar' ? highlight.titleAr : highlight.titleEn}
              </div>
              <p className="line-clamp-2 text-xs leading-5 text-text-muted">
                {locale === 'ar' ? highlight.explanationAr : highlight.explanationEn}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Top deterministic decisions queue */}
      {!loadingBrief && brief && brief.topDecisions.length > 0 ? (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-heading">
              {t('dash.briefPriorityQueue')}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => navigate('/intelligence?tab=plan')}>
              {t('dash.briefViewPlan')}
            </Button>
          </div>
          <ul className="grid gap-2">
            {brief.topDecisions.map(decision => (
              <li
                key={decision.actionId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-default p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${priorityBadgeClass(decision.priorityClass)}`}
                    >
                      {ic.priorityLabels[decision.priorityClass]}
                    </span>
                    <span className="truncate text-sm font-semibold text-text-heading">
                      {decision.productName}
                    </span>
                    <span className="text-xs text-text-muted ltr-isolate">({decision.sku})</span>
                    <span className="rounded-full border border-border-default bg-surface-muted px-2 py-0.5 text-[11px] text-text-body">
                      {ic.actionLabels[decision.actionType]}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] ${
                        decision.benefitBasis === 'modeled'
                          ? 'border-success/30 bg-success-bg text-success-text'
                          : 'border-border-default bg-surface-muted text-text-muted'
                      }`}
                    >
                      {decision.benefitBasis === 'modeled'
                        ? t('dash.briefBasisModeled')
                        : t('dash.briefBasisAssumption')}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-xs text-text-muted">{decision.why}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {decision.amountCents !== null && (
                    <div className="text-end">
                      <div className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                        {ic.formatMoney(decision.amountCents)}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {ic.kindLabels[decision.amountKind as keyof typeof ic.kindLabels] ?? decision.amountLabelAr}
                      </div>
                    </div>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      navigate(`/intelligence?tab=plan&action=${encodeURIComponent(decision.actionId)}`)
                    }
                  >
                    {t('dash.briefReviewDecision')}
                  </Button>
                  {mention && (
                    <button
                      type="button"
                      data-ai-mention-ui="daily-brief-decision"
                      aria-label={t('intel.askAboutAria')}
                      title={t('intel.askAboutAria')}
                      onClick={() =>
                        mention.openAssistant({
                          title: decision.productName,
                          summary: decision.why,
                          path: '/dashboard',
                        })
                      }
                      className="inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      <AtSign className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        fallbackAlertsSlot
      )}
    </section>
  );
};
