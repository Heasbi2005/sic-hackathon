import React, { useMemo } from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  Clock,
  History,
  XCircle,
} from 'lucide-react';
import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from '../../intelligence/types';
import { intelligencePageCopy } from '../../i18n/intelligencePageCopy';
import { useLocale } from '../../context/LocaleContext';
import { Button } from '../ui';

interface ActivityOutcomesViewProps {
  plan: InventoryPlan | null;
  readyToExecuteSlot?: React.ReactNode;
  approvalsInboxSlot: React.ReactNode;
  onReviewAction: (actionId: string) => void;
  onAskAdvisor: (prompt: string, context?: { title: string; summary: string }) => void;
}

const HISTORY_STATUSES = new Set<PlanActionStatus>([
  'accepted',
  'approved',
  'executed',
  'rejected',
  'failed',
  'stale',
  'expired',
]);

export const ActivityOutcomesView: React.FC<ActivityOutcomesViewProps> = ({
  plan,
  readyToExecuteSlot,
  approvalsInboxSlot,
  onReviewAction,
  onAskAdvisor,
}) => {
  const { locale, t } = useLocale();
  const ic = useMemo(() => intelligencePageCopy(locale), [locale]);

  const timeline = useMemo(() => {
    const actions = (plan?.actions ?? []).filter(a => HISTORY_STATUSES.has(a.status));
    return [...actions].sort((a, b) => {
      const aTs = a.executedAt || a.reviewedAt || '';
      const bTs = b.executedAt || b.reviewedAt || '';
      return bTs.localeCompare(aTs);
    });
  }, [plan]);

  const statusMeta = (status: PlanActionStatus) => {
    if (status === 'executed') {
      return {
        label: t('intel.ws.statusExecuted'),
        cls: 'border-success/30 bg-success-bg text-success-text',
        icon: CheckCircle2,
      };
    }
    if (status === 'accepted' || status === 'approved') {
      return {
        label: t('intel.ws.statusAccepted'),
        cls: 'border-border-strong bg-surface-card text-text-heading',
        icon: Clock,
      };
    }
    if (status === 'rejected') {
      return {
        label: t('intel.ws.statusRejected'),
        cls: 'border-border-default bg-surface-muted text-text-muted',
        icon: XCircle,
      };
    }
    if (status === 'stale') {
      return {
        label: t('intel.ws.statusStale'),
        cls: 'border-warning/30 bg-warning-bg text-warning-text',
        icon: AlertTriangle,
      };
    }
    if (status === 'failed') {
      return {
        label: t('intel.ws.statusFailed'),
        cls: 'border-danger/30 bg-danger-bg text-danger-text',
        icon: XCircle,
      };
    }
    return {
      label: t('intel.ws.statusSuggested'),
      cls: 'border-border-default bg-surface-muted text-text-muted',
      icon: Clock,
    };
  };

  const formatTimestamp = (iso?: string) => {
    if (!iso) return null;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return null;
    return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  };

  const renderTimelineItem = (action: InventoryPlanAction) => {
    const meta = statusMeta(action.status);
    const Icon = meta.icon;
    const actor = action.executedBy || action.reviewedBy || null;
    const ts = formatTimestamp(action.executedAt || action.reviewedAt);

    return (
      <li
        key={action.id}
        className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border-default bg-surface-page p-3.5"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}>
              <Icon className="size-3.5" aria-hidden="true" />
              {meta.label}
            </span>
            <span className="text-sm font-semibold text-text-heading">{action.productName}</span>
            <span className="text-xs text-text-muted">· {ic.actionLabels[action.actionType]}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
            {actor && (
              <span>
                {t('intel.ws.activityBy')}: <strong className="font-medium text-text-body">{actor}</strong>
              </span>
            )}
            {ts && <time className="ltr-isolate">{ts}</time>}
          </div>

          {action.reviewNote && (
            <p className="text-xs text-text-body">{action.reviewNote}</p>
          )}

          {action.staleReason && (
            <p className="text-xs text-warning-text">{action.staleReason}</p>
          )}

          {action.status === 'executed' && (
            <p className="text-xs text-text-muted">
              {t('intel.ws.activityOutcomeNote')}
            </p>
          )}
        </div>

        <Button variant="ghost" size="sm" onClick={() => onReviewAction(action.id)}>
          {t('intel.ws.reviewDecision')}
        </Button>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">
              <History className="size-5 text-brand-600" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-text-heading">
                {t('intel.ws.activityHeading')}
              </h2>
            </div>
            <p className="mt-1 text-sm leading-6 text-text-muted">
              {t('intel.ws.activitySub')}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            icon={<AtSign className="size-3.5" />}
            onClick={() =>
              onAskAdvisor(
                locale === 'ar'
                  ? 'لخصلي حالة القرارات اللي وافقت عليها أو نفذتها في خطة المخزون الحالية وهل في حاجة معلقة'
                  : 'Summarize the decisions I accepted, rejected, or executed in the current plan and highlight anything still waiting',
                {
                  title: t('intel.ws.tabActivity'),
                  summary: `Plan ${plan?.id ?? 'none'}: ${timeline.length} reviewed/acted items.`,
                }
              )
            }
          >
            {t('intel.ws.activityAskAi')}
          </Button>
        </div>
      </section>

      {/* Pending Approvals & Ready to Execute */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-text-heading">
          {t('intel.ws.activityPendingApproval')}
        </h3>
        {readyToExecuteSlot}
        {approvalsInboxSlot}
      </section>

      {/* Chronological Decision & Outcome Timeline */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
        <h3 className="mb-3 text-base font-semibold text-text-heading">
          {t('intel.ws.activityTimeline')}
        </h3>
        {timeline.length === 0 ? (
          <p className="text-sm text-text-muted">{t('intel.ws.activityEmptyTimeline')}</p>
        ) : (
          <ul className="space-y-2.5">{timeline.map(renderTimelineItem)}</ul>
        )}
      </section>
    </div>
  );
};
