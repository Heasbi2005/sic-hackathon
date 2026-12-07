/**
 * Smart Action Plan — deterministic inventory decision workspace.
 * All numbers come from /api/intelligence; this page never computes business
 * decisions or calls an LLM.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../services/api';
import { AgentChat } from '../components/agent/AgentChat';
import { ApprovalsInbox } from '../components/agent/ApprovalsInbox';
import { fetchApprovals, fetchKillSwitch } from '../components/agent/client';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  PageContainer,
  PageHeader,
  Spinner,
  StatusDot,
} from '../components/ui';
import type {
  ActionType,
  ConditionType,
  InventoryPlan,
  InventoryPlanAction,
  PlanActionStatus,
  PlanListEntry,
  PriorityClass,
} from '../intelligence/types';

const CONDITION_LABELS: Record<ConditionType, string> = {
  expired_stock: 'منتهي الصلاحية',
  expiry_risk: 'قرب انتهاء الصلاحية',
  overstock: 'تكدس مخزون',
  slow_moving: 'حركة بطيئة',
  dead_stock: 'مخزون راكد',
  replenishment_shortage: 'نقص توريد',
  warehouse_imbalance: 'اختلال مخازن',
  margin_floor_breach: 'هامش ربح منخفض',
};

const ACTION_LABELS: Record<ActionType, string> = {
  price_reduction: 'تخفيض سعر',
  supplier_return: 'مرتجع للمورد',
  warehouse_transfer: 'تحويل بين المخازن',
  replenish: 'إعادة تموين',
  stop_replenishment: 'إيقاف تموين',
  quarantine_disposal: 'حجر / إتلاف',
  promotion_review: 'مراجعة عرض ترويجي',
  margin_review: 'مراجعة تسعير',
  hold_review: 'مراجعة بدون إجراء',
};

const STATUS_LABELS: Record<PlanActionStatus, string> = {
  proposed: 'مقترح',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  awaiting_approval: 'بانتظار الموافقة',
  approved: 'معتمد',
  executed: 'تم التنفيذ',
  failed: 'فشل التنفيذ',
  expired: 'منتهي',
  stale: 'يحتاج إعادة حساب',
};

const PRIORITY_LABELS: Record<PriorityClass, string> = {
  critical: 'حرج',
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
};

function qty(milli: number | null): string {
  if (milli === null) return '—';
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function evidenceValue(action: InventoryPlanAction, label: string): string | null {
  return action.evidence.find(item => item.label === label)?.value ?? null;
}

function whyNow(action: InventoryPlanAction): string {
  const value = (label: string) => evidenceValue(action, label) ?? '—';
  switch (action.condition) {
    case 'expired_stock':
      return `انتهى في ${value('Expiry date')} (${value('Batch quantity')} وحدة)`;
    case 'expiry_risk':
      return `متبقي ${value('Remaining shelf life')}؛ معرض للخطر من ${value('Batch quantity')} وحدة`;
    case 'overstock':
      return `المخزون ${value('Available quantity')} يتجاوز الحد الأقصى ${value('Maximum stock (configured cover)')}`;
    case 'slow_moving':
      return `تغطية ${value('Days of cover')} يوم ببيع ${value('Sales velocity (selling days)')}`;
    case 'dead_stock':
      return `بدون مبيعات منذ ${value('Age since last confirmed stock-in')}`;
    case 'replenishment_shortage':
      return `المتاح ${value('Inventory position')} أقل من حد الطلب ${value('Reorder point')}`;
    case 'margin_floor_breach':
      return `السعر ${value('Current selling price')} أقل من الحد ${value('Minimum permitted price')}`;
    default:
      return `${CONDITION_LABELS[action.condition]} — ${ACTION_LABELS[action.actionType]}`;
  }
}

type IntelTab = 'plan' | 'assistant' | 'approvals';

export const IntelligencePage: React.FC = () => {
  const { currentUser } = useAuth();
  const { currency } = useInventory();
  const { t } = useLocale();
  const { search, navigate } = useRouter();
  const { showToast } = useToast();

  const requestedTab = new URLSearchParams(search).get('tab') as IntelTab | null;
  const activeTab: IntelTab =
    requestedTab === 'assistant' || requestedTab === 'approvals' ? requestedTab : 'plan';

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
  const [filter, setFilter] = useState<'all' | ConditionType>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [executeTarget, setExecuteTarget] = useState<InventoryPlanAction | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const isViewer = currentUser?.role === 'viewer';

  const money = useCallback(
    (cents: number | null) =>
      cents === null
        ? '—'
        : `${(cents / 100).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} ${currency}`,
    [currency]
  );

  const loadPlan = useCallback(
    async (planId: string) => {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(planId)}`,
        undefined,
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تحميل الخطة');
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
    },
    [currentUser?.id]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/intelligence/plans', undefined, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تحميل الخطط');
      const list = (payload.plans || []) as PlanListEntry[];
      setPlans(list);
      if (list[0]) await loadPlan(list[0].id);
      else setPlan(null);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الخطط');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, loadPlan]);

  useEffect(() => {
    void load();
  }, [load]);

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
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر إنشاء الخطة');
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      showToast('تم إنشاء خطة العمل من بيانات المخزون الحالية', 'success');
    } catch (err: any) {
      setError(err?.message || 'تعذر إنشاء الخطة');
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
      if (!res.ok) throw new Error(payload?.error || 'تعذر تسجيل القرار');
      setPlan(payload.plan as InventoryPlan);
      showToast(decision === 'accept' ? 'تم قبول الإجراء' : 'تم رفض الإجراء', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر تسجيل القرار', 'error');
      if (String(err?.message || '').includes('تغيّر') || String(err?.message || '').includes('قديم')) {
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
      showToast(`تم قبول ${approved} إجراء`, 'success');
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
      if (!res.ok) throw new Error(payload?.error || 'تعذر تنفيذ الإجراء');
      setPlan(payload.plan as InventoryPlan);
      setExecuteTarget(null);
      showToast('تم تنفيذ الإجراء وتحديث المخزون', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر تنفيذ الإجراء', 'error');
      setExecuteTarget(null);
      await load();
    } finally {
      setBusyAction(null);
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
      if (!res.ok) throw new Error(payload?.error || 'تعذر إعادة الحساب');
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      await load();
      showToast('تم إنشاء خطة جديدة من الحالة الحالية', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر إعادة الحساب', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const exportPlan = () => {
    if (!plan) return;
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `smart-action-plan-${plan.analysisDate}-${plan.planHash.slice(0, 8)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const conditions = useMemo(() => {
    const values = new Set<ConditionType>();
    for (const action of plan?.actions || []) values.add(action.condition);
    return [...values];
  }, [plan]);

  const visibleActions = useMemo(
    () => (plan?.actions || []).filter(action => filter === 'all' || action.condition === filter),
    [plan, filter]
  );

  const selectableIds = useMemo(
    () =>
      visibleActions
        .filter(a => ['proposed', 'awaiting_approval'].includes(a.status))
        .map(a => a.id),
    [visibleActions]
  );

  const allSelected =
    selectableIds.length > 0 && selectableIds.every(id => selectedIds.has(id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableIds));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={t('nav.smartInventory')}
        icon={<BrainCircuit className="size-5" />}
        tabs={[
          { id: 'plan', label: t('intel.tabPlan') },
          { id: 'assistant', label: t('intel.tabAssistant') },
          {
            id: 'approvals',
            label: t('intel.tabApprovals'),
            count: pendingApprovals > 0 ? pendingApprovals : undefined,
          },
        ]}
        activeTab={activeTab}
        onTabChange={next => {
          setInboxKey(k => k + 1);
          navigate(next === 'plan' ? '/intelligence' : `/intelligence?tab=${next}`);
        }}
        actions={
          activeTab === 'plan' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />}
                onClick={() => void load()}
                disabled={loading || starting}
              >
                تحديث
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Play className="size-3.5" />}
                onClick={() => void startPlan()}
                disabled={starting || isViewer}
              >
                {starting ? 'جاري التخطيط…' : 'إنشاء خطة جديدة'}
              </Button>
            </div>
          ) : undefined
        }
      />

      {killScope !== 'none' && activeTab !== 'plan' && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-xs font-semibold text-warning-text"
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>
            {t('agent.killPrefix')} ({killScope})
          </span>
        </div>
      )}

      {activeTab === 'assistant' ? (
        <div className="min-h-[540px] flex-1 overflow-hidden rounded-lg border border-border-default bg-surface-card">
          <AgentChat onProposalChange={() => setInboxKey(k => k + 1)} />
        </div>
      ) : activeTab === 'approvals' ? (
        <ApprovalsInbox refreshKey={inboxKey} />
      ) : error ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            {error}
          </span>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            إعادة المحاولة
          </Button>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-text-muted" role="status">
          <Spinner size="sm" tone="brand" />
          <span>جارٍ تحميل خطة العمل…</span>
        </div>
      ) : !plan ? (
        <EmptyState
          title="لا توجد خطة بعد"
          description="أنشئ خطة عمل حتمية من قواعد الصلاحية والتكدس والبطء والتموين."
          action={
            <Button
              variant="primary"
              size="sm"
              icon={<Play className="size-3.5" />}
              onClick={() => void startPlan()}
              disabled={isViewer}
            >
              إنشاء خطة جديدة
            </Button>
          }
        />
      ) : (
        <>
          {/* Compact plan metadata + filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-card px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-text-muted">
              <span className="font-semibold text-text-heading">خطة {plan.analysisDate}</span>
              <span className="ltr-isolate">· {plan.rulesetVersion}</span>
              <span className="ltr-isolate">· {plan.planHash.slice(0, 10)}</span>
              <span>· {plan.actions.length} إجراء</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isViewer && selectedIds.size > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={bulkBusy}
                  onClick={() => void handleBulkApprove()}
                >
                  اعتماد المحدد ({selectedIds.size})
                </Button>
              )}
              <Button variant="outline" size="sm" icon={<Download className="size-3.5" />} onClick={exportPlan}>
                JSON
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className={`size-3.5 ${busyAction === 'recalculate' ? 'animate-spin' : ''}`} />}
                onClick={() => void recalculate()}
                disabled={isViewer || busyAction === 'recalculate'}
              >
                إعادة حساب
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium ${
                filter === 'all'
                  ? 'border-brand-600 bg-brand-50 text-brand-700 font-semibold'
                  : 'border-border-default bg-surface-card text-text-muted hover:text-text-heading'
              }`}
            >
              الكل ({plan.actions.length})
            </button>
            {conditions.map(condition => (
              <button
                key={condition}
                type="button"
                onClick={() => setFilter(condition)}
                className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium ${
                  filter === condition
                    ? 'border-brand-600 bg-brand-50 text-brand-700 font-semibold'
                    : 'border-border-default bg-surface-card text-text-muted hover:text-text-heading'
                }`}
              >
                {CONDITION_LABELS[condition]} (
                {plan.actions.filter(action => action.condition === condition).length})
              </button>
            ))}
          </div>

          {/* Deterministic Recommendations Table */}
          {visibleActions.length === 0 ? (
            <EmptyState
              title="لا توجد توصيات في هذا التصنيف"
              description="تظهر التوصيات فقط عند تحقق شروط القواعد الحتمية."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border-default bg-surface-card">
              <table className="w-full text-start text-xs">
                <thead className="border-b border-border-default bg-surface-muted/70 text-[11px] font-semibold text-text-muted">
                  <tr>
                    <th className="w-9 px-3 py-2">
                      {!isViewer && selectableIds.length > 0 && (
                        <Checkbox
                          aria-label="تحديد الكل"
                          checked={allSelected}
                          onChange={toggleSelectAll}
                        />
                      )}
                    </th>
                    <th className="px-3 py-2 text-start">القاعدة</th>
                    <th className="px-3 py-2 text-start">الصنف</th>
                    <th className="px-3 py-2 text-start">السبب والإجراء</th>
                    <th className="px-3 py-2 text-end">الأثر المالي</th>
                    <th className="px-3 py-2 text-start">الحالة</th>
                    <th className="px-3 py-2 text-end">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {visibleActions.map(action => {
                    const isOpen = expandedId === action.id;
                    const canDecide =
                      !isViewer && ['proposed', 'awaiting_approval'].includes(action.status);
                    const canExecute =
                      isAdmin && action.status === 'accepted' && action.executionSupported;
                    const tone =
                      action.priority.class === 'critical'
                        ? 'danger'
                        : action.priority.class === 'high'
                          ? 'warning'
                          : 'info';

                    return (
                      <React.Fragment key={action.id}>
                        <tr className="hover:bg-surface-muted/40">
                          <td className="px-3 py-2 align-middle">
                            {canDecide && (
                              <Checkbox
                                aria-label={action.productName}
                                checked={selectedIds.has(action.id)}
                                onChange={() => toggleSelect(action.id)}
                              />
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <StatusDot
                              tone={tone}
                              label={`${CONDITION_LABELS[action.condition]} · ${PRIORITY_LABELS[action.priority.class]}`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-text-heading">{action.productName}</div>
                            <div className="text-[11px] text-text-muted ltr-isolate">
                              {action.sku}
                              {action.batchNumber ? ` · ${action.batchNumber}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-text-heading">
                              {ACTION_LABELS[action.actionType]}
                              {action.proposedQuantityMilli !== null && (
                                <span className="ms-1 text-text-muted ltr-isolate">
                                  ({qty(action.proposedQuantityMilli)})
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-text-muted">{whyNow(action)}</div>
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums ltr-isolate">
                            <div className="font-semibold text-text-heading">
                              {money(action.financial.inventoryValueAtRiskCents)}
                            </div>
                            {action.financial.potentialRecoveryCents > 0 && (
                              <div className="text-[10px] text-text-muted">
                                استرداد مشروط: {money(action.financial.potentialRecoveryCents)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-text-muted">
                            {STATUS_LABELS[action.status]}
                          </td>
                          <td className="px-3 py-2 text-end whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setExpandedId(isOpen ? null : action.id)}
                                icon={isOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                              >
                                الإثبات
                              </Button>
                              {canDecide && (
                                <>
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    icon={<Check className="size-3.5" />}
                                    disabled={busyAction === action.id}
                                    onClick={() => void decide(action, 'accept')}
                                  >
                                    قبول
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    icon={<X className="size-3.5" />}
                                    disabled={busyAction === action.id}
                                    onClick={() => void decide(action, 'reject')}
                                  >
                                    رفض
                                  </Button>
                                </>
                              )}
                              {canExecute && (
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  icon={<Play className="size-3.5" />}
                                  disabled={busyAction === action.id}
                                  onClick={() => setExecuteTarget(action)}
                                >
                                  تنفيذ
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-surface-muted/30">
                            <td colSpan={7} className="px-4 py-3">
                              <div className="grid gap-3 text-[11px] lg:grid-cols-3">
                                <div>
                                  <div className="mb-1 font-semibold text-text-heading">الأدلة ({CONDITION_LABELS[action.condition]})</div>
                                  <ul className="space-y-1">
                                    {action.evidence.map(ev => (
                                      <li key={ev.label} className="flex justify-between gap-2">
                                        <span className="text-text-muted">{ev.label}</span>
                                        <span className="font-medium text-text-heading ltr-isolate">{ev.value}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                                <div>
                                  <div className="mb-1 font-semibold text-text-heading">معادلة الحساب</div>
                                  <div className="rounded border border-border-default bg-surface-card p-2 font-mono ltr-isolate">
                                    <div>{action.calculationTrace.formula}</div>
                                    <div className="mt-1 font-semibold">⇒ {action.calculationTrace.result}</div>
                                  </div>
                                </div>
                                <div>
                                  <div className="mb-1 font-semibold text-text-heading">الأساس المالي</div>
                                  <div className="space-y-0.5 text-text-muted">
                                    <div>تكلفة الوحدة: {money(action.financial.unitCostCents)}</div>
                                    <div>حد السعر: {money(action.financial.minimumPriceCents)}</div>
                                    <div>أثر الطلب: {action.financial.demandImpact === 'unknown' ? 'غير معروف' : 'تاريخي'}</div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        isOpen={Boolean(executeTarget)}
        title="تنفيذ الإجراء المخزني"
        description={
          executeTarget
            ? `سيتم تنفيذ «${ACTION_LABELS[executeTarget.actionType]}» على الصنف «${executeTarget.productName}» وتحديث البيانات.`
            : ''
        }
        confirmText="تنفيذ"
        tone="brand"
        isLoading={Boolean(executeTarget && busyAction === executeTarget.id)}
        onConfirm={() => void confirmExecute()}
        onClose={() => setExecuteTarget(null)}
      />
    </PageContainer>
  );
};
