/**
 * Inventory Planning — deterministic inventory decision workspace.
 * All numbers come from /api/intelligence; this page never computes business
 * decisions or calls an LLM.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  AtSign,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../services/api';
import { AgentChat, type QueuedAgentPrompt } from '../components/agent/AgentChat';
import { ApprovalsInbox } from '../components/agent/ApprovalsInbox';
import { fetchApprovals, fetchKillSwitch } from '../components/agent/client';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  PageContainer,
  PageHeader,
  Skeleton,
} from '../components/ui';
import type { DailyBrief } from '../intelligence/dailyBrief';
import type {
  ActionType,
  InventoryPlan,
  InventoryPlanAction,
  PlanActionStatus,
  PlanListEntry,
  PriorityClass,
} from '../intelligence/types';
import { explainEmptyPlan } from '../intelligence/planEmptyState';
import { metricForAction, PRIMARY_METRIC_FOR_ACTION } from '../intelligence/metricDictionary';
import { buildRecommendationCopy } from '../intelligence/recommendationCopy';
import type { RecommendationCopy } from '../intelligence/recommendationCopy';
import { summarizeWarnings } from '../intelligence/warningGuide';
import { groupFixesByProduct, type ProductFixGroup } from '../intelligence/warningFix';
import { DataFixDialog } from '../components/intelligence/DataFixDialog';
import { BulkFixDialog } from '../components/intelligence/BulkFixDialog';
import { ScenarioComparePanel } from '../components/intelligence/ScenarioComparePanel';
import { IntelligenceOverview, type OverviewSectionTarget } from '../components/intelligence/IntelligenceOverview';
import { FuturePlanningView } from '../components/intelligence/FuturePlanningView';
import { ActivityOutcomesView } from '../components/intelligence/ActivityOutcomesView';
import { buildAuditBundle, auditBundleFilename } from '../intelligence/auditBundle';
import {
  buildCalculationSteps,
  buildWhyExplanation,
  EVIDENCE_GROUP_ORDER,
  EVIDENCE_GROUP_TITLES,
  evidenceGroup,
  formatEvidenceValue,
  translateEvidenceLabel,
} from '../intelligence/explain';
import { useOptionalAiMention } from '../context/AiMentionContext';
import { intelligencePageCopy } from '../i18n/intelligencePageCopy';

/** Arabic inflection tests import this helper; default locale is Arabic. */
export function actionCountLabel(count: number): string {
  return intelligencePageCopy('ar').actionCountLabel(count);
}

const PRIORITY_ORDER: Record<PriorityClass, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const OPEN_STATUSES = new Set<PlanActionStatus>([
  'proposed',
  'awaiting_approval',
  'accepted',
  'approved',
]);

const NEEDS_DECISION_STATUSES = new Set<PlanActionStatus>(['proposed', 'awaiting_approval']);
const READY_TO_EXECUTE_STATUSES = new Set<PlanActionStatus>(['accepted', 'approved']);

const PRICE_ACTION_TYPES = new Set<ActionType>(['price_reduction', 'margin_review']);

/**
 * Unit price sits in its own column, always two lines, so a markdown and a
 * replenishment line up. Currency lives in the column header, not on the figure.
 */
const ActionPriceCell: React.FC<{ action: InventoryPlanAction }> = ({ action }) => {
  const { locale } = useLocale();
  const ic = intelligencePageCopy(locale);
  const current = action.financial.currentPriceCents;
  const proposed = action.proposedPriceCents ?? action.financial.proposedPriceCents;
  const discount = action.financial.proposedDiscountPct;
  const showPair = PRICE_ACTION_TYPES.has(action.actionType) && (current !== null || proposed !== null);

  if (!showPair) {
    return (
      <div className="text-end">
        <div className="text-sm leading-5 tabular-nums text-text-muted">—</div>
        <div className="text-[11px] leading-4 text-transparent" aria-hidden="true">—</div>
      </div>
    );
  }

  return (
    <div className="text-end">
      <div className="flex items-baseline justify-end gap-1 text-sm leading-5 tabular-nums ltr-isolate">
        <span className="text-text-muted">{current === null ? '—' : ic.formatAmountNumber(current)}</span>
        <span className="text-[11px] text-text-muted" aria-hidden="true">→</span>
        <span className="font-semibold text-text-heading">
          {proposed === null ? '—' : ic.formatAmountNumber(proposed)}
        </span>
      </div>
      <div className="text-[11px] leading-4 tabular-nums text-text-muted ltr-isolate">
        {discount != null ? `−${discount}%` : ic.perUnit}
      </div>
    </div>
  );
};

const ActionMoneyCell: React.FC<{ action: InventoryPlanAction }> = ({ action }) => {
  const { locale } = useLocale();
  const ic = intelligencePageCopy(locale);
  const metric = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);

  if (metric.cents === null) {
    return (
      <div className="text-end" title={metric.unavailableReasonAr ?? undefined}>
        <div className="text-sm leading-5 tabular-nums text-text-muted">—</div>
        <div className="truncate text-[11px] leading-4 text-text-muted">{ic.unavailable}</div>
      </div>
    );
  }

  return (
    <div className="text-end" title={metric.labelAr}>
      <div className="text-sm font-semibold leading-5 tabular-nums text-text-heading ltr-isolate">
        {ic.formatAmountNumber(metric.cents)}
      </div>
      <div className="truncate text-[11px] leading-4 text-text-muted">{ic.kindLabels[metric.kind]}</div>
    </div>
  );
};

function getStatusBadgeClasses(status: PlanActionStatus): string {
  if (NEEDS_DECISION_STATUSES.has(status)) {
    return 'bg-warning-bg text-warning-text border border-warning/30';
  }
  if (READY_TO_EXECUTE_STATUSES.has(status)) {
    return 'bg-transparent text-text-heading border border-text-heading';
  }
  if (status === 'executed') {
    return 'bg-success-bg text-success-text border border-success/30';
  }
  return 'bg-surface-muted text-text-muted border border-border-default';
}

function AskAboutRecommendation({
  action,
  compact = false,
}: {
  action: InventoryPlanAction;
  compact?: boolean;
}) {
  const mention = useOptionalAiMention();
  const { locale, t } = useLocale();
  const ic = intelligencePageCopy(locale);
  if (!mention) return null;

  return (
    <button
      type="button"
      data-ai-mention-ui="recommendation"
      aria-label={t('intel.askAboutAria')}
      title={t('intel.askAboutAria')}
      onClick={event => {
        event.stopPropagation();
        mention.openAssistant({
          title: `${action.productName}`,
          summary: ic.mentionSummaryLines(action, buildWhyExplanation(action)),
          path: '/intelligence',
        });
      }}
      className={
        compact
          ? 'inline-flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading'
          : 'inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-text-body transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading'
      }
    >
      <AtSign className="size-4" aria-hidden="true" />
      {!compact && <span>{t('intel.askAbout')}</span>}
    </button>
  );
}

interface ActionDetailsPanelProps {
  action: InventoryPlanAction;
}

const ActionDetailsPanel: React.FC<ActionDetailsPanelProps> = ({ action }) => {
  const { locale, t } = useLocale();
  const ic = intelligencePageCopy(locale);
  const calc = buildCalculationSteps(action);
  const why = buildWhyExplanation(action);
  const copy = buildRecommendationCopy(action);
  const visibleEvidence = action.evidence.filter(
    ev => ev.label !== 'Allocated quantity after overlap check' || action.evidence.length <= 4
  );
  const qualityLabelMap: Record<InventoryPlanAction['dataQuality'], string> = {
    validated: t('intel.evidence.qualityValidated'),
    partially_validated: t('intel.evidence.qualityPartial'),
    insufficient_data: t('intel.evidence.qualityInsufficient'),
    blocked: t('intel.evidence.qualityBlocked'),
  };
  const isModeled = action.financial.benefitBasis === 'modeled';

  return (
    <div className="space-y-5 text-sm">
      {/*
        The four questions the screen never answered in one place: what is the
        action, what will change, can the system do it, and what happens next.
        Decision status and execution status are deliberately separate — being
        «مقبول» is not the same as having been executed.
      */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-border-default bg-surface-card p-3">
          <div className="text-xs font-medium text-text-muted">{ic.ui.whatWillChange}</div>
          <dl className="mt-2 space-y-1.5">
            {copy.changes.map(change => {
              const pair = change.before ? `${change.before} → ${change.after}` : change.after;
              const numeric = /\d/.test(pair);
              return (
                <div key={change.label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-text-muted">{change.label}</dt>
                  <dd
                    className={`text-end font-semibold text-text-heading ${
                      numeric ? 'shrink-0 tabular-nums ltr-isolate' : ''
                    }`}
                  >
                    {change.before ? (
                      <>
                        <span className="font-medium text-text-muted">{change.before}</span>
                        <span className="mx-1 font-medium text-text-muted" aria-hidden="true">
                          →
                        </span>
                        <span>{change.after}</span>
                      </>
                    ) : (
                      change.after
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {copy.impacts.length > 0 && (
            <dl className="mt-2 space-y-1.5 border-t border-border-default pt-2">
              {copy.impacts.map(impact => {
                const numeric = /\d/.test(impact.value);
                return (
                  <div key={impact.kind} className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted">{impact.label}</dt>
                    <dd className="text-end">
                      <div
                        className={`font-semibold text-text-heading ${
                          numeric ? 'tabular-nums ltr-isolate' : ''
                        } ${impact.value.startsWith('خسارة') ? 'text-danger-text' : ''}`}
                      >
                        {impact.value}
                      </div>
                      {impact.note && <div className="text-[11px] leading-4 text-text-muted">{impact.note}</div>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {copy.caveatAr && <p className="mt-2 text-[11px] leading-4 text-text-muted">{copy.caveatAr}</p>}
        </div>
        <div className="rounded-md border border-border-default bg-surface-card p-3">
          <div className="text-xs font-medium text-text-muted">{ic.ui.execution}</div>
          <p className="mt-1 leading-6 text-text-body">{copy.executionAr}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-full border border-border-default px-2 py-0.5 text-text-muted">
              {ic.ui.decisionPrefix} {ic.statusLabels[action.status]}
            </span>
            <span className="rounded-full border border-border-default px-2 py-0.5 text-text-muted">
              {action.executionSupported ? ic.ui.automatedPath : ic.ui.manualExecution}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 font-medium ${
                isModeled
                  ? 'border-success/30 bg-success-bg text-success-text'
                  : 'border-warning/30 bg-warning-bg text-warning-text'
              }`}
            >
              {isModeled ? t('intel.evidence.modeled') : t('intel.evidence.assumption')}
            </span>
            <span className="rounded-full border border-border-default bg-surface-muted px-2 py-0.5 text-text-muted">
              {t('intel.evidence.qualityLabel')}: {qualityLabelMap[action.dataQuality]}
            </span>
          </div>
        </div>
      </div>

      {action.assumptions.length > 0 && (
        <div className="rounded-md border border-border-default bg-surface-card p-3">
          <div className="text-xs font-semibold text-text-heading">{t('intel.evidence.assumptionsHeading')}</div>
          <ul className="mt-1.5 space-y-1 text-xs leading-5 text-text-muted">
            {action.assumptions.map(item => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-text-muted" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-text-heading">{ic.ui.whyHeading}</div>
          <AskAboutRecommendation action={action} />
        </div>
        <p className="leading-7 text-text-body">{why}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="font-medium text-text-heading">{ic.ui.numbersUsed}</span>
            <span className="text-xs text-text-muted">{ic.ui.fromSnapshot}</span>
          </div>
          {/*
            Grouped rather than flat: a reader needs to know which numbers
            describe the shelf, which describe demand, and which are settings.
            Order and values are the engine's; only the presentation is ours.
          */}
          <div className="space-y-2">
            {EVIDENCE_GROUP_ORDER.map(group => {
              const items = visibleEvidence.filter(ev => evidenceGroup(ev.label) === group);
              if (items.length === 0) return null;
              return (
                <div
                  key={group}
                  className="overflow-hidden rounded-md border border-border-default bg-surface-card"
                >
                  <div className="border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-xs font-semibold text-text-muted">
                    {EVIDENCE_GROUP_TITLES[group]}
                  </div>
                  <dl className="divide-y divide-border-default">
                    {items.map(ev => (
                      <div key={ev.label} className="flex items-baseline justify-between gap-3 px-3 py-2">
                        <dt className="min-w-0 text-text-muted">{translateEvidenceLabel(ev.label)}</dt>
                        <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                          {formatEvidenceValue(ev.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}

            <div className="overflow-hidden rounded-md border border-border-default bg-surface-card">
              <div className="border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-xs font-semibold text-text-muted">
                {ic.ui.priceAndCost}
              </div>
              <dl className="divide-y divide-border-default">
                <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <dt className="text-text-muted">{ic.ui.inventoryAtRisk}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                    {ic.formatMoney(action.financial.inventoryValueAtRiskCents)}
                  </dd>
                </div>
                {action.financial.unitCostCents !== null && (
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <dt className="text-text-muted">{ic.ui.unitCost}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                      {ic.formatMoney(action.financial.unitCostCents)}
                    </dd>
                  </div>
                )}
                {action.financial.minimumPriceCents !== null && (
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <dt className="text-text-muted">{ic.ui.minAllowedPrice}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                      {ic.formatMoney(action.financial.minimumPriceCents)}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-2 font-medium text-text-heading">{ic.ui.calculationMethod}</div>
          <div className="rounded-md border border-border-default bg-surface-card p-3">
            <p className="text-text-muted">{calc.intro}</p>
            <ol className="mt-2 space-y-1.5 text-text-body">
              {calc.steps.map(step => (
                <li key={step} className="flex gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-600" />
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-border-default pt-2 font-medium text-text-heading">
              {calc.result}
            </p>
            <p className="mt-2 text-xs text-text-muted">
              {ic.ui.priorityPrefix} {ic.priorityLabels[action.priority.class]}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export type IntelTab = 'overview' | 'plan' | 'scenarios' | 'planning' | 'assistant' | 'approvals';

const VALID_FULL_TABS = new Set<IntelTab>([
  'overview',
  'plan',
  'scenarios',
  'planning',
  'assistant',
  'approvals',
]);

interface IntelligencePageProps {
  /** Keeps tab changes inside the floating panel instead of navigating away. */
  embedded?: boolean;
  panelTab?: IntelTab;
  onPanelTabChange?: (tab: IntelTab) => void;
  /** Accepted recommendations still waiting to be carried out. */
  onReadyCount?: (count: number) => void;
}

export const IntelligencePage: React.FC<IntelligencePageProps> = ({
  embedded = false,
  panelTab,
  onPanelTabChange,
  onReadyCount,
}) => {
  const { currentUser } = useAuth();
  const { locale, t } = useLocale();
  const ic = useMemo(() => intelligencePageCopy(locale), [locale]);
  const { path, search, navigate } = useRouter();
  const { showToast } = useToast();
  const mention = useOptionalAiMention();
  const [embeddedTab, setEmbeddedTab] = useState<IntelTab>('assistant');
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<QueuedAgentPrompt | null>(null);

  // `/intelligence/approvals` is a legacy alias; resolve it here too so the first
  // paint is already correct and a deep link never flashes another section.
  const searchParams = new URLSearchParams(search);
  const requestedTab = searchParams.get('tab') as IntelTab | null;
  const hasActionParam = Boolean(searchParams.get('action'));
  const routedTab: IntelTab = /^\/intelligence\/approvals\/?$/.test(path)
    ? 'approvals'
    : requestedTab && VALID_FULL_TABS.has(requestedTab)
      ? requestedTab
      : hasActionParam
        ? 'plan'
        : 'overview';
  const activeTab: IntelTab = embedded ? (panelTab ?? embeddedTab) : routedTab;

  const changeTab = useCallback(
    (tab: IntelTab) => {
      if (embedded) {
        onPanelTabChange?.(tab);
        setEmbeddedTab(tab);
        return;
      }
      navigate(tab === 'overview' ? '/intelligence' : `/intelligence?tab=${tab}`, {
        replace: true,
        scroll: false,
      });
    },
    [embedded, onPanelTabChange, navigate]
  );

  const handleAskAdvisor = useCallback(
    (prompt: string, context?: { title: string; summary: string }) => {
      if (context && mention) {
        mention.setMentionedSection({
          title: context.title,
          summary: context.summary,
          path: '/intelligence',
        });
      }
      setQueuedPrompt({ id: Date.now() + Math.random(), text: prompt });
      changeTab('assistant');
    },
    [mention, changeTab]
  );

  useEffect(() => {
    if (!mention?.assistantOpenNonce) return;
    if (embedded) {
      setEmbeddedTab('assistant');
      onPanelTabChange?.('assistant');
      return;
    }
    if (routedTab !== 'assistant') {
      navigate('/intelligence?tab=assistant', { scroll: false });
    }
  }, [embedded, mention?.assistantOpenNonce, onPanelTabChange, routedTab, navigate]);

  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [killScope, setKillScope] = useState('none');
  const [inboxKey, setInboxKey] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [ks, app] = await Promise.all([
          fetchKillSwitch(),
          fetchApprovals('pending_approval'),
        ]);
        if (alive) {
          setKillScope(ks.effective_scope);
          setPendingApprovals((app.items ?? []).length);
        }
      } catch {
        // best-effort
      }
    })();
    return () => {
      alive = false;
    };
  }, [inboxKey]);

  const [, setPlans] = useState<PlanListEntry[]>([]);
  const [plan, setPlan] = useState<InventoryPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'expiry' | 'replenishment' | 'pricing' | 'returns' | 'review'
  >('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [executeTarget, setExecuteTarget] = useState<InventoryPlanAction | null>(null);
  const [showPlanInfo, setShowPlanInfo] = useState(false);
  /** What the last run reused from earlier reviews, and what it could not. */
  const [warningsCollapsed, setWarningsCollapsed] = useState(false);
  const [fixTarget, setFixTarget] = useState<ProductFixGroup | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [carryInfo, setCarryInfo] = useState<{
    carried: Array<{ actionId: string; status: string; fromPlanId: string; reviewedBy?: string }>;
    notCarried: Array<{ actionId: string; previousStatus: string; reason: string }>;
  } | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const isViewer = currentUser?.role === 'viewer';

  const loadPlan = useCallback(
    async (planId: string) => {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(planId)}`,
        undefined,
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.loadPlan);
      const loaded = payload.plan as InventoryPlan;
      setPlan(loaded);
      setSelectedIds(new Set());
      // The plan carries its own explanation of what it reused. Reading it from
      // the record (not from the create response) is what makes the explanation
      // survive a reload.
      const storedCarry = loaded?.reviewCarry;
      setCarryInfo(
        storedCarry && (storedCarry.carried.length > 0 || storedCarry.notCarried.length > 0)
          ? { carried: storedCarry.carried as any, notCarried: storedCarry.notCarried as any }
          : null
      );
    },
    [currentUser?.id, ic.errors.loadPlan]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    void apiFetch('/api/intelligence/daily-brief', undefined, currentUser?.id)
      .then(r => (r.ok ? r.json() : null))
      .then((payload: { brief?: DailyBrief } | null) => {
        if (payload?.brief) setBrief(payload.brief);
      })
      .catch(() => {
        /* best-effort daily brief */
      });
    try {
      const res = await apiFetch('/api/intelligence/plans', undefined, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.loadPlans);
      const list = (payload.plans || []) as PlanListEntry[];
      setPlans(list);
      if (list[0]) await loadPlan(list[0].id);
      else setPlan(null);
    } catch (err: any) {
      setError(err?.message || ic.errors.loadPlans);
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, ic.errors.loadPlans, loadPlan]);

  useEffect(() => {
    void load();
  }, [load]);

  // Deep-link from Today's Daily Brief (`/intelligence?tab=plan&action=<id>`):
  // automatically expand and scroll to the referenced recommendation.
  useEffect(() => {
    const requestedActionId = new URLSearchParams(search).get('action');
    if (!requestedActionId || !plan) return;
    if (plan.actions.some(a => a.id === requestedActionId)) {
      setExpandedId(requestedActionId);
      requestAnimationFrame(() => {
        const el = document.getElementById(`action-${requestedActionId}`);
        el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      });
    }
  }, [search, plan]);

  const startPlan = async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await apiFetch(
        '/api/intelligence/plans',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
        currentUser?.id
      ).catch(() => {
        throw new Error(ic.errors.serverUnreachable);
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.createPlan(res.status));
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      setShowPlanInfo(false);
      // A regenerated plan reuses earlier decisions; say so, otherwise a plan
      // that already shows "executed" items looks like it did work by itself.
      const carried = Array.isArray(payload?.carriedDecisions) ? payload.carriedDecisions : [];
      const notCarried = Array.isArray(payload?.notCarriedDecisions) ? payload.notCarriedDecisions : [];
      setCarryInfo(carried.length || notCarried.length ? { carried, notCarried } : null);
      showToast(
        carried.length ? ic.errors.planCreatedCarried(carried.length) : ic.errors.planCreatedFresh,
        'success'
      );
    } catch (err: any) {
      // Set BOTH the inline error and a toast: the empty state is centred, so an
      // error rendered above the fold was easy to miss and looked like a dead
      // button. A refusal must never be silent.
      const message = err?.message || ic.errors.createPlanGeneric;
      setError(message);
      showToast(message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const decide = async (action: InventoryPlanAction, decision: 'accept' | 'reject') => {
    if (!plan) return;
    setBusyAction(action.id);
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/actions/${encodeURIComponent(action.id)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.recordDecision);
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(action.id);
        return next;
      });
      showToast(decision === 'accept' ? ic.errors.acceptedToast : ic.errors.rejectedToast, 'success');
    } catch (err: any) {
      showToast(err?.message || ic.errors.recordDecision, 'error');
      const msg = String(err?.message || '');
      const stale =
        ic.errors.staleMarkers.some(m => msg.includes(m)) ||
        ic.errors.staleMarkersEn.some(m => msg.toLowerCase().includes(m));
      if (stale) {
        await load();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkApprove = async () => {
    if (!plan || selectedIds.size === 0 || bulkBusy || isViewer) return;
    setBulkBusy(true);
    let latestPlan = plan;
    let approved = 0;
    try {
      for (const actionId of selectedIds) {
        const res = await apiFetch(
          `/api/intelligence/plans/${encodeURIComponent(latestPlan.id)}/actions/${encodeURIComponent(actionId)}/decision`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ decision: 'accept' }),
          },
          currentUser?.id
        );
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload.plan) {
          latestPlan = payload.plan as InventoryPlan;
          approved++;
        }
      }
      setPlan(latestPlan);
      setSelectedIds(new Set());
      showToast(ic.errors.bulkAccepted(approved), 'success');
    } finally {
      setBulkBusy(false);
    }
  };

  const confirmExecute = async () => {
    if (!plan || !executeTarget) return;
    const action = executeTarget;
    setBusyAction(action.id);
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/actions/${encodeURIComponent(action.id)}/execute`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.executeFailed);
      setPlan(payload.plan as InventoryPlan);
      setExecuteTarget(null);
      showToast(ic.errors.executedToast, 'success');
    } catch (err: any) {
      showToast(err?.message || ic.errors.executeFailed, 'error');
      setExecuteTarget(null);
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * Re-run the plan after a data fix, without the manual button's busy state (the
   * dialog is already closed). The data is saved either way, so a failed
   * recalculation must not read as a failed save.
   */
  const recalculateQuietly = async () => {
    if (!plan) return;
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/recalculate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id,
      );
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.plan) {
        setPlan(payload.plan as InventoryPlan);
        setSelectedIds(new Set());
        await load();
        showToast(ic.errors.savedAndRecalc, 'success');
      } else {
        showToast(ic.errors.savedRecalcFailed, 'info');
      }
    } catch {
      showToast(ic.errors.savedRecalcFailed, 'info');
    }
  };

  const recalculate = async () => {
    if (!plan) return;
    setBusyAction('recalculate');
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/recalculate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || ic.errors.recalcFailed);
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      const carried = Array.isArray(payload?.carriedDecisions) ? payload.carriedDecisions : [];
      const notCarried = Array.isArray(payload?.notCarriedDecisions) ? payload.notCarriedDecisions : [];
      setCarryInfo(carried.length || notCarried.length ? { carried, notCarried } : null);
      await load();
      showToast(carried.length ? ic.errors.recalcCarried(carried.length) : ic.errors.recalcFresh, 'success');
    } catch (err: any) {
      showToast(err?.message || ic.errors.recalcFailed, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * The export is the audit record, so it carries more than the plan object: the
   * versions needed to reproduce the numbers, and the capability notes that are
   * deliberately kept OFF the screen. "No reservations" is true of every tenant on
   * every plan; leaving it under a warning icon on every plan teaches the reader
   * to skip the warning area, which is where the one fixable problem appears. It
   * must not be deleted, though — an auditor reviewing a price recommendation
   * needs to know the engine could not see reserved stock when it made it.
   */
  const exportPlan = () => {
    if (!plan) return;
    const bundle = buildAuditBundle(plan, new Date().toISOString());
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = auditBundleFilename(plan);
    anchor.click();
    URL.revokeObjectURL(url);
    showToast(ic.errors.exported, 'success');
  };

  const sortedVisibleActions = useMemo(() => {
    return [...(plan?.actions || [])].sort((a, b) => {
      const priorityDiff =
        PRIORITY_ORDER[a.priority.class] - PRIORITY_ORDER[b.priority.class];
      if (priorityDiff !== 0) return priorityDiff;
      return b.financial.potentialRecoveryCents - a.financial.potentialRecoveryCents;
    });
  }, [plan]);

  const groupedSections = useMemo(() => {
    const needsDecision: InventoryPlanAction[] = [];
    const readyToExecute: InventoryPlanAction[] = [];
    const archive: InventoryPlanAction[] = [];

    for (const action of sortedVisibleActions) {
      if (NEEDS_DECISION_STATUSES.has(action.status)) {
        needsDecision.push(action);
      } else if (READY_TO_EXECUTE_STATUSES.has(action.status)) {
        readyToExecute.push(action);
      } else {
        archive.push(action);
      }
    }

    return { needsDecision, readyToExecute, archive };
  }, [sortedVisibleActions]);

  const matchesCategory = useCallback(
    (action: InventoryPlanAction, filter: typeof categoryFilter): boolean => {
      if (filter === 'all') return true;
      if (filter === 'expiry') {
        return (
          action.condition === 'expired_stock' ||
          action.condition === 'expiry_risk' ||
          action.actionType === 'quarantine_disposal'
        );
      }
      if (filter === 'replenishment') {
        return (
          action.actionType === 'replenish' ||
          action.actionType === 'stop_replenishment' ||
          action.condition === 'replenishment_shortage'
        );
      }
      if (filter === 'pricing') {
        return (
          action.actionType === 'price_reduction' ||
          action.actionType === 'margin_review' ||
          action.actionType === 'promotion_review'
        );
      }
      if (filter === 'returns') {
        return action.actionType === 'supplier_return';
      }
      return action.actionType === 'hold_review' || action.actionType === 'warehouse_transfer';
    },
    []
  );

  const filteredNeedsDecision = useMemo(
    () => groupedSections.needsDecision.filter(action => matchesCategory(action, categoryFilter)),
    [groupedSections.needsDecision, categoryFilter, matchesCategory]
  );

  const categoryCounts = useMemo(() => {
    const list = groupedSections.needsDecision;
    return {
      all: list.length,
      expiry: list.filter(a => matchesCategory(a, 'expiry')).length,
      replenishment: list.filter(a => matchesCategory(a, 'replenishment')).length,
      pricing: list.filter(a => matchesCategory(a, 'pricing')).length,
      returns: list.filter(a => matchesCategory(a, 'returns')).length,
      review: list.filter(a => matchesCategory(a, 'review')).length,
    };
  }, [groupedSections.needsDecision, matchesCategory]);

  // "7 تحذيرات" was 5 design notes and 2 fixable data gaps. Split them.
  const warningSummary = useMemo(() => summarizeWarnings(plan?.dataQuality), [plan?.dataQuality]);

  /**
   * The products whose missing price/cost is blocking pricing decisions.
   *
   * Names come from the plan's own actions, so the dialog says "كيك شوكولاتة"
   * rather than a product id — the plan already knows the name it used when it
   * decided to block.
   */
  const fixGroups = useMemo(() => {
    const names: Record<string, string> = {};
    for (const action of plan?.actions ?? []) {
      if (action.productId && action.productName) names[action.productId] = action.productName;
    }
    return groupFixesByProduct(warningSummary.data, names);
  }, [warningSummary.data, plan?.actions]);

  const readyCount = useMemo(
    () => (plan?.actions ?? []).filter(action => READY_TO_EXECUTE_STATUSES.has(action.status)).length,
    [plan],
  );

  useEffect(() => {
    onReadyCount?.(readyCount);
  }, [onReadyCount, readyCount]);

  const planMetaSubtitle = useMemo(() => {
    if (activeTab !== 'plan' || !plan) return undefined;
    const awaiting = plan.actions.filter(action => NEEDS_DECISION_STATUSES.has(action.status)).length;
    return ic.ui.planMeta(ic.formatPlanDate(plan.analysisDate), awaiting);
  }, [activeTab, ic, plan]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderActionButtons = (action: InventoryPlanAction, fullWidth = false) => {
    const canDecide = !isViewer && NEEDS_DECISION_STATUSES.has(action.status);
    const canExecute = isAdmin && action.status === 'accepted' && action.executionSupported;

    if (!canDecide && !canExecute) return null;

    if (canDecide) {
      return (
        <div
          className={fullWidth ? 'flex flex-col gap-2 w-full' : 'inline-flex items-center gap-3'}
          onClick={e => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="dark"
            size="sm"
            className={`h-10 min-h-10 px-4 ${fullWidth ? 'w-full' : ''}`}
            disabled={busyAction === action.id}
            onClick={() => void decide(action, 'accept')}
          >
            {ic.ui.accept}
          </Button>
          <button
            type="button"
            disabled={busyAction === action.id}
            onClick={() => void decide(action, 'reject')}
            className={`cursor-pointer text-sm font-medium text-text-muted transition-colors hover:text-text-heading disabled:opacity-50 ${
              fullWidth ? 'py-1.5 text-center' : ''
            }`}
          >
            {ic.ui.reject}
          </button>
        </div>
      );
    }

    return (
      <div
        className={fullWidth ? 'w-full' : 'inline-flex items-center'}
        onClick={e => e.stopPropagation()}
      >
        <Button
          type="button"
          variant="dark"
          size="sm"
          className={`h-10 min-h-10 px-4 ${fullWidth ? 'w-full' : ''}`}
          disabled={busyAction === action.id}
          onClick={() => setExecuteTarget(action)}
        >
          {ic.ui.execute}
        </Button>
      </div>
    );
  };

  const renderSection = (
    items: InventoryPlanAction[],
    options: { isNeedsDecision?: boolean } = {}
  ) => {
    if (items.length === 0 || !plan) return null;

    return (
      <div className="overflow-x-auto rounded-md border border-border-default bg-surface-card">
        <div className="min-w-[40rem]">
          <div className="grid grid-cols-[minmax(12rem,1fr)_7.75rem_6.25rem_auto] items-center gap-2 border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-[11px] font-medium text-text-muted">
            <span className="flex items-center gap-2">
              {options.isNeedsDecision && !isViewer ? <span className="size-4 shrink-0" aria-hidden="true" /> : null}
              {ic.ui.colProduct}
            </span>
            <span className="text-end">{ic.ui.colPrice}</span>
            <span className="text-end">{ic.ui.colImpact}</span>
            <span className="pe-1 text-end">{ic.ui.colStatus}</span>
          </div>
          <ul>
            {items.map(action => {
              const isOpen = expandedId === action.id;
              const isChecked = selectedIds.has(action.id);
              const toggle = () => setExpandedId(isOpen ? null : action.id);
              return (
                <li
                  key={action.id}
                  id={`action-${action.id}`}
                  className="scroll-mt-24 border-b border-border-default last:border-b-0"
                >
                  <div
                    onClick={toggle}
                    className="grid cursor-pointer grid-cols-[minmax(12rem,1fr)_7.75rem_6.25rem_auto] items-center gap-2 px-3 py-1.5 transition-colors duration-150 hover:bg-surface-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {options.isNeedsDecision && !isViewer && (
                        <div
                          onClick={event => event.stopPropagation()}
                          onKeyDown={event => event.stopPropagation()}
                        >
                          <Checkbox
                            aria-label={action.productName}
                            checked={isChecked}
                            onChange={() => toggleSelect(action.id)}
                          />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold leading-5 text-text-heading">
                          {action.productName}
                        </div>
                        <div className="truncate text-xs leading-4 text-text-muted">
                          <span className="ltr-isolate">{action.sku}</span>
                          <span> · {ic.actionLabels[action.actionType]}</span>
                          <span>
                            {' · '}
                            {action.financial.benefitBasis === 'modeled'
                              ? t('intel.evidence.modeled')
                              : t('intel.evidence.assumption')}
                          </span>
                        </div>
                      </div>
                    </div>
                    <ActionPriceCell action={action} />
                    <ActionMoneyCell action={action} />
                    <div className="flex items-center justify-end gap-1">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${getStatusBadgeClasses(
                          action.status
                        )}`}
                      >
                        {ic.statusLabels[action.status]}
                      </span>
                      <AskAboutRecommendation action={action} compact />
                      {renderActionButtons(action)}
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? ic.ui.hideDetails : ic.ui.showDetails}
                        onClick={event => {
                          event.stopPropagation();
                          toggle();
                        }}
                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading"
                      >
                        {isOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div
                      className="border-t border-border-default bg-surface-muted/25 px-4 py-3"
                      onClick={event => event.stopPropagation()}
                    >
                      <ActionDetailsPanel action={action} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  };

  const planActions = (activeTab === 'plan' || activeTab === 'overview') && (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="dark"
        size="md"
        onClick={() => void startPlan()}
        disabled={starting || isViewer}
      >
        {starting ? ic.ui.planning : ic.ui.newPlan}
      </Button>
      {plan && (
        <>
          <Button
            variant="outline"
            size="md"
            onClick={() => void recalculate()}
            disabled={isViewer || busyAction === 'recalculate'}
          >
            {ic.ui.recalculate}
          </Button>
          <Button variant="ghost" size="md" onClick={exportPlan}>
            {ic.ui.export}
          </Button>
          <Button variant="ghost" size="md" onClick={() => setShowPlanInfo(true)}>
            {ic.ui.planInfo}
          </Button>
        </>
      )}
    </div>
  );

  const handleNavigateSection = useCallback(
    (target: OverviewSectionTarget) => {
      if (target.category) {
        setCategoryFilter(target.category);
      }
      if (target.actionId) {
        setExpandedId(target.actionId);
        navigate(
          `/intelligence?tab=plan&action=${encodeURIComponent(target.actionId)}`,
          { scroll: false }
        );
        return;
      }
      changeTab(target.tab);
    },
    [changeTab, navigate]
  );

  const workspaceTabs = [
    { id: 'overview', label: t('intel.ws.tabOverview') },
    {
      id: 'plan',
      label: t('intel.ws.tabDecisions'),
      count: groupedSections.needsDecision.length > 0 ? groupedSections.needsDecision.length : undefined,
    },
    { id: 'scenarios', label: t('intel.ws.tabScenarios') },
    { id: 'planning', label: t('intel.ws.tabPlanning') },
    { id: 'assistant', label: t('intel.ws.tabAdvisor') },
    {
      id: 'approvals',
      label: t('intel.ws.tabActivity'),
      count: pendingApprovals + readyCount > 0 ? pendingApprovals + readyCount : undefined,
    },
  ];

  return (
    <PageContainer flush={embedded} className={embedded ? 'h-full min-h-0' : 'gap-5 pb-12'}>
      {embedded ? null : (
        <PageHeader
          title={t('intel.ws.brand')}
          subtitle={
            activeTab === 'plan'
              ? planMetaSubtitle
              : t('intel.ws.tagline')
          }
          tabVariant="underline"
          tabs={workspaceTabs}
          activeTab={activeTab}
          onTabChange={next => changeTab(next as IntelTab)}
          primaryAction={activeTab === 'plan' || activeTab === 'overview' ? planActions : undefined}
        />
      )}

      {killScope !== 'none' && activeTab !== 'plan' && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-bg px-4 py-3 text-sm font-semibold text-warning-text"
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>
            {t('agent.killPrefix')} ({killScope})
          </span>
        </div>
      )}

      {/* 01. Overview */}
      {!embedded && (
        <div className={activeTab === 'overview' ? 'flex flex-col gap-5' : 'hidden'}>
          <IntelligenceOverview
            plan={plan}
            brief={brief}
            loading={loading}
            starting={starting}
            isViewer={isViewer}
            pendingApprovalsCount={pendingApprovals}
            onStartPlan={() => void startPlan()}
            onNavigateSection={handleNavigateSection}
            onAskAdvisor={handleAskAdvisor}
          />
        </div>
      )}

      {/* 03. Scenario Studio */}
      {!embedded && (
        <div className={activeTab === 'scenarios' ? 'flex flex-col gap-4' : 'hidden'}>
          {loading ? (
            <div className="space-y-3 rounded-lg border border-border-default bg-surface-card p-4" role="status">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : !plan ? (
            <EmptyState
              title={ic.ui.emptyTitle}
              description={ic.ui.emptyDesc}
              action={
                <Button
                  variant="dark"
                  size="md"
                  onClick={() => void startPlan()}
                  disabled={isViewer}
                >
                  {ic.ui.newPlan}
                </Button>
              }
            />
          ) : (
            <ScenarioComparePanel
              key={plan.id}
              plan={plan}
              onAskAdvisor={handleAskAdvisor}
            />
          )}
        </div>
      )}

      {/* 04. Future Planning */}
      {!embedded && (
        <div className={activeTab === 'planning' ? 'flex flex-col gap-4' : 'hidden'}>
          {loading ? (
            <div className="space-y-3 rounded-lg border border-border-default bg-surface-card p-4" role="status">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : !plan ? (
            <EmptyState
              title={ic.ui.emptyTitle}
              description={ic.ui.emptyDesc}
              action={
                <Button
                  variant="dark"
                  size="md"
                  onClick={() => void startPlan()}
                  disabled={isViewer}
                >
                  {ic.ui.newPlan}
                </Button>
              }
            />
          ) : (
            <FuturePlanningView
              plan={plan}
              fixGroups={fixGroups}
              isAdmin={isAdmin}
              isViewer={isViewer}
              onReviewAction={actionId => handleNavigateSection({ tab: 'plan', actionId })}
              onFixProduct={group => setFixTarget(group)}
              onAskAdvisor={handleAskAdvisor}
            />
          )}
        </div>
      )}

      {/* 05. AI Business Advisor */}
      <div
        className={
          activeTab === 'assistant'
            ? `flex min-h-0 flex-col overflow-hidden bg-surface-card ${
                embedded
                  ? 'min-h-0 flex-1 rounded-md border border-border-default'
                  : 'h-[min(42rem,calc(100dvh-12rem))] rounded-xl border border-border-default'
              }`
            : 'hidden'
        }
      >
        <AgentChat
          active={activeTab === 'assistant'}
          queuedPrompt={queuedPrompt}
          onQueuedPromptConsumed={() => setQueuedPrompt(null)}
          onProposalChange={() => setInboxKey(k => k + 1)}
        />
      </div>

      {/* 06. Activity & Outcomes + Approvals */}
      <div
        className={
          activeTab === 'approvals'
            ? embedded
              ? 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto'
              : 'flex flex-col gap-4'
            : 'hidden'
        }
      >
        {embedded ? (
          <>
            {groupedSections.readyToExecute.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-text-heading">{ic.ui.acceptedSection}</h2>
                {renderSection(groupedSections.readyToExecute)}
              </section>
            )}
            <ApprovalsInbox
              refreshKey={inboxKey}
              quietEmpty={loading || groupedSections.readyToExecute.length + groupedSections.archive.length > 0}
            />
            {groupedSections.archive.length > 0 && (
              <details className="rounded-lg border border-border-default bg-surface-card">
                <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-text-heading">
                  {ic.ui.archiveSection}
                  <span className="ms-2 tabular-nums text-text-muted ltr-isolate">{groupedSections.archive.length}</span>
                </summary>
                <div className="border-t border-border-default p-3">
                  {renderSection(groupedSections.archive)}
                </div>
              </details>
            )}
          </>
        ) : (
          <ActivityOutcomesView
            plan={plan}
            readyToExecuteSlot={
              groupedSections.readyToExecute.length > 0 ? (
                <section className="space-y-2">
                  <h4 className="text-xs font-semibold text-text-muted">{ic.ui.acceptedSection}</h4>
                  {renderSection(groupedSections.readyToExecute)}
                </section>
              ) : undefined
            }
            approvalsInboxSlot={
              <ApprovalsInbox
                refreshKey={inboxKey}
                quietEmpty={loading || groupedSections.readyToExecute.length + groupedSections.archive.length > 0}
              />
            }
            onReviewAction={actionId => handleNavigateSection({ tab: 'plan', actionId })}
            onAskAdvisor={handleAskAdvisor}
          />
        )}
      </div>

      <div
        className={
          activeTab === 'plan'
            ? embedded
              ? 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto'
              : 'flex flex-col gap-4'
            : 'hidden'
        }
      >
      {embedded && activeTab === 'plan' ? <div className="shrink-0">{planActions}</div> : null}
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            {error}
          </span>
          <Button variant="outline" size="md" onClick={() => void load()}>
            {ic.ui.retry}
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-3 rounded-lg border border-border-default bg-surface-card p-4" role="status">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !plan ? (
        <EmptyState
          title={ic.ui.emptyTitle}
          description={ic.ui.emptyDesc}
          action={
            <Button
              variant="dark"
              size="md"
              onClick={() => void startPlan()}
              disabled={isViewer}
            >
              {ic.ui.newPlan}
            </Button>
          }
        />
      ) : (
        <>
          {/* What the run reused from earlier reviews, and what it could not. */}
          {carryInfo && (carryInfo.carried.length > 0 || carryInfo.notCarried.length > 0) && (
            <div className="rounded-lg border border-border-default bg-surface-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-text-heading">
                  <RotateCcw className="size-4 text-info" aria-hidden="true" />
                  {ic.ui.carryHeading}
                  {carryInfo.carried.length > 0 && (
                    <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs tabular-nums text-text-body ltr-isolate">
                      {carryInfo.carried.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCarryInfo(null)}
                  className="cursor-pointer text-xs text-text-muted underline-offset-2 hover:text-text-heading hover:underline"
                >
                  {ic.ui.hide}
                </button>
              </div>

              {carryInfo.carried.length > 0 && (
                <p className="mt-1 text-sm leading-6 text-text-muted">{ic.ui.carryBody}</p>
              )}

              {carryInfo.notCarried.length > 0 && (
                <div className="mt-3 rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-text">
                  <div className="mb-1 font-semibold">
                    {ic.ui.notCarriedTitle(carryInfo.notCarried.length)}
                  </div>
                  <p className="text-xs leading-6 opacity-90">{ic.ui.notCarriedBody}</p>
                </div>
              )}
            </div>
          )}

          {/*
            The warnings, split by what the reader can do about them. Before this
            the page listed raw codes flat, so five permanent design notes looked
            like five faults in the tenant's own inventory and buried the two real
            data gaps. Fixable items get a route to the screen that fixes them.
          */}
          {warningSummary.totalCount > 0 && !warningsCollapsed && (
            <div className="rounded-lg border border-border-default bg-surface-card p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {warningSummary.actionableCount > 0 ? (
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  )}
                  <span className="text-sm font-medium text-text-heading">{warningSummary.headline}</span>
                </div>
                <div className="flex items-center gap-3">
                  {fixGroups.length > 0 && isAdmin && !isViewer && (
                    <button
                      type="button"
                      // One product is not a batch: open the focused dialog rather
                      // than a one-row table dressed up as bulk editing.
                      onClick={() => (fixGroups.length === 1 ? setFixTarget(fixGroups[0]) : setBulkOpen(true))}
                      className="cursor-pointer rounded-md border border-brand-600 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
                    >
                      {fixGroups.length === 1 ? ic.ui.completeData : ic.ui.completeDataN(fixGroups.length)}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setWarningsCollapsed(true)}
                    className="cursor-pointer text-xs text-text-muted underline-offset-2 hover:text-text-heading hover:underline"
                  >
                    {ic.ui.hide}
                  </button>
                </div>
              </div>

              {warningSummary.dataGroups.length > 0 && (
                <ul className="mt-2.5 space-y-1.5">
                  {warningSummary.dataGroups.map(group => (
                    <li
                      key={group.code}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning-bg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-warning-text">
                          {group.title}
                          {group.productIds.length > 0 && (
                            <span className="ms-1.5 text-xs font-normal tabular-nums ltr-isolate">
                              ({group.productIds.length})
                            </span>
                          )}
                        </div>
                        {group.fix && (
                          <div className="mt-0.5 text-xs leading-5 text-warning-text/90">{group.fix}</div>
                        )}
                      </div>
                      {(() => {
                        // Fix it here when we know how, rather than sending the
                        // owner hunting for one product in the inventory screen.
                        const target = fixGroups.find(
                          candidate => candidate.codes.includes(group.code) && candidate.productId === group.productIds[0],
                        ) ?? fixGroups.find(candidate => candidate.codes.includes(group.code));
                        if (target && isAdmin && !isViewer) {
                          return (
                            <Button variant="outline" size="md" onClick={() => setFixTarget(target)}>
                              {ic.ui.completeData}
                            </Button>
                          );
                        }
                        if (!group.route) return null;
                        return (
                          <Button variant="outline" size="md" onClick={() => navigate(group.route!.href)}>
                            {group.route.label}
                          </Button>
                        );
                      })()}
                    </li>
                  ))}
                </ul>
              )}

              {/*
                Capability notes are NOT listed here. "No reservations", "no
                warehouse dimension", "no price elasticity" are true of every
                tenant on every plan, so showing them under a warning icon every
                single time teaches the reader to skip the warning area — which is
                exactly where the one fixable problem appears. They still reach the
                audit trail through «تصدير».
              */}
              {warningSummary.design.length + warningSummary.info.length > 0 && warningSummary.data.length === 0 && (
                <p className="mt-2 text-xs leading-5 text-text-muted">
                  {ic.ui.capabilityNotes(warningSummary.design.length + warningSummary.info.length)}
                </p>
              )}
            </div>
          )}

          <div id="plan-actions">
            {plan.actions.length === 0 ? (
              /*
                An empty plan is the most common first-run experience, and it used
                to say "no recommendations in this category" — a filter message —
                even when nothing had been filtered and the real answer was "we
                looked at your stock and every rule stayed quiet". The plan
                already carries what it analysed; show it.
              */
              (() => {
                const verdict = ic.localizeEmptyVerdict(
                  explainEmptyPlan(plan, plan.actions.length, 0)
                );
                return (
                  <div className="rounded-lg border border-border-default bg-surface-card p-6">
                    <div className="flex flex-col items-center gap-2 text-center">
                      {verdict.kind === 'noInventory' ? (
                        <AlertTriangle className="size-8 text-warning" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
                      )}
                      <h3 className="text-lg font-semibold text-text-heading">{verdict.headline}</h3>
                      <p className="max-w-xl text-sm leading-6 text-text-muted">{verdict.detail}</p>
                    </div>

                    <dl className="mx-auto mt-5 grid max-w-lg grid-cols-3 gap-2">
                      {verdict.facts.map(fact => (
                        <div
                          key={fact.label}
                          className="rounded-md border border-border-default bg-surface-muted/40 px-3 py-2 text-center"
                        >
                          <dt className="text-[11px] text-text-muted">{fact.label}</dt>
                          <dd className="mt-0.5 text-base font-semibold tabular-nums text-text-heading ltr-isolate">
                            {fact.value}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    {verdict.blockers.length > 0 && (
                      <div className="mx-auto mt-4 max-w-lg rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-text">
                        <div className="mb-1 font-semibold">{ic.ui.blockersHeading}</div>
                        <ul className="space-y-1">
                          {verdict.blockers.slice(0, 5).map(blocker => (
                            <li key={blocker.code} className="flex gap-2">
                              <span className="font-mono text-xs opacity-70 ltr-isolate">{blocker.code}</span>
                              <span>{blocker.message}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {verdict.kind === 'noInventory' && (
                      <p className="mx-auto mt-3 max-w-lg text-center text-xs text-text-muted">
                        {locale === 'en' ? (
                          <>
                            Start by adding an item under{' '}
                            <span className="font-medium text-text-body">Inventory → Items</span>, or receive
                            goods under{' '}
                            <span className="font-medium text-text-body">Purchases → Receive goods</span>.
                          </>
                        ) : (
                          <>
                            ابدأ بإضافة صنف من{' '}
                            <span className="font-medium text-text-body">المخزون ← الأصناف</span>، أو استلم بضاعة
                            من <span className="font-medium text-text-body">المشتريات ← استلام بضاعة</span>.
                          </>
                        )}
                      </p>
                    )}
                  </div>
                );
              })()
            ) : groupedSections.needsDecision.length === 0 ? (
              <div className="rounded-lg border border-border-default bg-surface-card px-4 py-8 text-center">
                <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden="true" />
                <h3 className="mt-2 text-base font-semibold text-text-heading">{ic.ui.reviewedAllTitle}</h3>
                <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-text-muted">
                  {ic.ui.reviewedAllBody}
                </p>
                <Button variant="outline" size="md" className="mt-4" onClick={() => changeTab('approvals')}>
                  {ic.ui.openApprovals}
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('intel.tabPlan')}>
                  {(
                    [
                      ['all', t('intel.filter.all')],
                      ['expiry', t('intel.filter.expiry')],
                      ['replenishment', t('intel.filter.replenishment')],
                      ['pricing', t('intel.filter.pricing')],
                      ['returns', t('intel.filter.returns')],
                      ['review', t('intel.filter.review')],
                    ] as const
                  )
                    .filter(([key]) => key === 'all' || categoryCounts[key] > 0)
                    .map(([key, label]) => {
                      const active = categoryFilter === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCategoryFilter(key)}
                          aria-pressed={active}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-brand-600 bg-brand-600 text-text-on-dark'
                              : 'border-border-default bg-surface-card text-text-body hover:bg-surface-muted'
                          }`}
                        >
                          <span>{label}</span>
                          <span className="tabular-nums opacity-80 ltr-isolate">{categoryCounts[key]}</span>
                        </button>
                      );
                    })}
                </div>
                {renderSection(filteredNeedsDecision, { isNeedsDecision: true })}
              </div>
            )}
          </div>

          {!isViewer && selectedIds.size > 0 && (
            <div className="sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-4 py-3 shadow-lg">
              <span className="text-sm font-semibold tabular-nums text-text-heading">
                {ic.ui.selectedCount(selectedIds.size)}
              </span>
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="dark"
                  size="sm"
                  isLoading={bulkBusy}
                  onClick={() => void handleBulkApprove()}
                >
                  {ic.ui.acceptSelected}
                </Button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setSelectedIds(new Set())}
                  className="cursor-pointer text-sm font-medium text-text-muted transition-colors hover:text-text-heading disabled:opacity-50"
                >
                  {ic.ui.clearSelection}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(executeTarget)}
        title={ic.ui.executeDialogTitle}
        description={
          executeTarget
            ? ic.ui.executeDialogBody(
                ic.actionLabels[executeTarget.actionType],
                executeTarget.productName
              )
            : ''
        }
        confirmText={ic.ui.execute}
        tone="brand"
        isLoading={Boolean(executeTarget && busyAction === executeTarget.id)}
        onConfirm={() => void confirmExecute()}
        onClose={() => setExecuteTarget(null)}
      />

      <Dialog
        isOpen={showPlanInfo && Boolean(plan)}
        onClose={() => setShowPlanInfo(false)}
        title={ic.ui.planInfoTitle}
      >
        {plan && (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">{ic.ui.analysisDate}</span>
              <span className="font-medium text-text-heading">
                {ic.formatPlanDate(plan.analysisDate)}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">{ic.ui.rulesetVersion}</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.rulesetVersion}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">{ic.ui.configVersion}</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.configurationVersion}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">{ic.ui.algorithmVersion}</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.algorithmVersion}
              </span>
            </div>
            <div className="flex flex-col gap-1 border-b border-border-default pb-2">
              <span className="text-text-muted">{ic.ui.planHash}</span>
              <span className="break-all font-mono text-xs text-text-heading ltr-isolate">
                {plan.planHash}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-text-muted">{ic.ui.snapshotHash}</span>
              <span className="break-all font-mono text-xs text-text-heading ltr-isolate">
                {plan.snapshotHash}
              </span>
            </div>
          </div>
        )}
      </Dialog>

      {/*
        Inline fix for a blocked product field. On save we re-run the plan, because
        the whole point of filling the field is that the recommendations it blocked
        should now appear — leaving the plan stale would look like nothing happened.
      */}
      <BulkFixDialog
        isOpen={bulkOpen}
        groups={fixGroups}
        onClose={() => setBulkOpen(false)}
        userId={currentUser?.id}
        onSaved={async () => {
          setBulkOpen(false);
          await recalculateQuietly();
        }}
      />

      <DataFixDialog
        group={fixTarget}
        onClose={() => setFixTarget(null)}
        userId={currentUser?.id}
        onSaved={async () => {
          await recalculateQuietly();
        }}
      />
    </PageContainer>
  );
};
