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
  ListChecks,
  Package,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../services/api';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageContainer,
  PageHeader,
  Spinner,
  StatCard,
} from '../components/ui';
import type {
  ActionType,
  ConditionType,
  InventoryPlan,
  InventoryPlanAction,
  PlanActionStatus,
  PlanListEntry,
  PriorityClass,
  ScenarioResult,
} from '../intelligence/types';

const CONDITION_LABELS: Record<ConditionType, string> = {
  expired_stock: 'مخزون منتهي الصلاحية',
  expiry_risk: 'قرب انتهاء الصلاحية',
  overstock: 'تكدس مخزون',
  slow_moving: 'حركة بطيئة',
  dead_stock: 'مخزون راكد',
  replenishment_shortage: 'نقص توريد',
  warehouse_imbalance: 'اختلال بين المخازن',
  margin_floor_breach: 'هامش ربح أقل من الحد',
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
  stale: 'قديم / يحتاج إعادة حساب',
};

const PRIORITY_LABELS: Record<PriorityClass, string> = {
  critical: 'حرج',
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
};

const PRIORITY_CLASSES: Record<PriorityClass, string> = {
  critical: 'bg-danger-bg text-danger-text',
  high: 'bg-warning-bg text-warning-text',
  medium: 'bg-info-bg text-info-text',
  low: 'bg-surface-muted text-text-muted',
};

const STATUS_CLASSES: Record<PlanActionStatus, string> = {
  proposed: 'bg-surface-muted text-text-muted',
  accepted: 'bg-info-bg text-info-text',
  rejected: 'bg-danger-bg text-danger-text',
  awaiting_approval: 'bg-warning-bg text-warning-text',
  approved: 'bg-success-bg text-success-text',
  executed: 'bg-success-bg text-success-text',
  failed: 'bg-danger-bg text-danger-text',
  expired: 'bg-surface-muted text-text-muted',
  stale: 'bg-warning-bg text-warning-text',
};

function qty(milli: number | null): string {
  if (milli === null) return '—';
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function evidenceValue(action: InventoryPlanAction, label: string): string | null {
  return action.evidence.find(item => item.label === label)?.value ?? null;
}

/** Short deterministic Arabic explanation built only from the action's own evidence. */
function whyNow(action: InventoryPlanAction): string {
  const value = (label: string) => evidenceValue(action, label) ?? '—';
  switch (action.condition) {
    case 'expired_stock':
      return `الصلاحية انتهت في ${value('Expiry date')}؛ ${value('Batch quantity')} وحدة لا يجوز بيعها.`;
    case 'expiry_risk':
      return `متبقي ${value('Remaining shelf life')} على الصلاحية؛ من ${value('Batch quantity')} وحدة يُتوقع تصريف ${value('Expected demand before expiry')}، والباقي معرض للخطر.`;
    case 'overstock':
      return `المخزون ${value('Available quantity')} يتجاوز الحد الأقصى ${value('Maximum stock (configured cover)')} بـ ${value('Excess above maximum')}.`;
    case 'slow_moving':
      return `تغطية ${value('Days of cover')} يوم بمتوسط بيع ${value('Sales velocity (selling days)')}.`;
    case 'dead_stock':
      return `لا توجد مبيعات مسجلة، وعمر المخزون ${value('Age since last confirmed stock-in')} منذ آخر توريد.`;
    case 'replenishment_shortage':
      return `المخزون القابل للاستخدام ${value('Inventory position')} أقل من نقطة إعادة الطلب ${value('Reorder point')}؛ المقترح ${qty(action.proposedQuantityMilli)} وحدة.`;
    case 'margin_floor_breach':
      return `السعر الحالي ${value('Current selling price')} أقل من الحد الأدنى المسموح ${value('Minimum permitted price')}.`;
    default:
      return `${CONDITION_LABELS[action.condition]} — ${ACTION_LABELS[action.actionType]}.`;
  }
}

export const IntelligencePage: React.FC = () => {
  const { currentUser } = useAuth();
  const { currency } = useInventory();
  const { showToast } = useToast();

  const [plans, setPlans] = useState<PlanListEntry[]>([]);
  const [plan, setPlan] = useState<InventoryPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ConditionType>('all');
  const [scenario, setScenario] = useState<ScenarioResult | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const isViewer = currentUser?.role === 'viewer';

  const money = useCallback(
    (cents: number | null) =>
      cents === null ? '—' : `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`,
    [currency],
  );

  const loadPlan = useCallback(
    async (planId: string) => {
      const res = await apiFetch(`/api/intelligence/plans/${encodeURIComponent(planId)}`, undefined, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تحميل الخطة');
      setPlan(payload.plan as InventoryPlan);
    },
    [currentUser?.id],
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
    setScenario(null);
    try {
      const res = await apiFetch('/api/intelligence/plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر إنشاء الخطة');
      setPlan(payload.plan as InventoryPlan);
      setPlans(prev => [
        {
          id: payload.plan.id,
          createdAt: payload.plan.createdAt,
          analysisDate: payload.plan.analysisDate,
          snapshotHash: payload.plan.snapshotHash,
          planHash: payload.plan.planHash,
          status: payload.plan.status,
          summary: payload.plan.summary,
          criticalIssues: payload.plan.summary.criticalIssues,
        },
        ...prev,
      ]);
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
        currentUser?.id,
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

  const execute = async (action: InventoryPlanAction) => {
    if (!plan) return;
    if (!window.confirm('سيتم تنفيذ الإجراء المخزني المعتمد الآن. هل تريد المتابعة؟')) return;
    setBusyAction(action.id);
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/actions/${encodeURIComponent(action.id)}/execute`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id,
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تنفيذ الإجراء');
      setPlan(payload.plan as InventoryPlan);
      showToast('تم تنفيذ الإجراء وتحديث المخزون', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر تنفيذ الإجراء', 'error');
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  const recalculate = async () => {
    if (!plan) return;
    setBusyAction('recalculate');
    try {
      const res = await apiFetch(`/api/intelligence/plans/${encodeURIComponent(plan.id)}/recalculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر إعادة الحساب');
      setPlan(payload.plan as InventoryPlan);
      await load();
      showToast('تم إنشاء خطة جديدة من الحالة الحالية', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر إعادة الحساب', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const runScenario = async () => {
    if (!plan) return;
    const productIds = [...new Set(plan.actions.map(action => action.productId))].slice(0, 100);
    if (!productIds.length) return;
    setScenarioBusy(true);
    try {
      const res = await apiFetch('/api/intelligence/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base: plan.id,
          priceChangePct: productIds.map(productId => ({ productId, pct: -10 })),
        }),
      }, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تشغيل السيناريو');
      setScenario(payload as ScenarioResult);
    } catch (err: any) {
      showToast(err?.message || 'تعذر تشغيل السيناريو', 'error');
    } finally {
      setScenarioBusy(false);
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
    [plan, filter],
  );

  const activeActions = useMemo(
    () => (plan?.actions || []).filter(action => !['rejected', 'executed', 'expired'].includes(action.status)),
    [plan],
  );

  const topActions = useMemo(() => activeActions.slice(0, 3), [activeActions]);
  const topActionIds = useMemo(() => new Set(topActions.map(action => action.id)), [topActions]);
  const remainingActions = useMemo(
    () => activeActions.filter(action => !topActionIds.has(action.id)),
    [activeActions, topActionIds],
  );

  const groupedActions = useMemo(() => {
    const source = filter === 'all' ? remainingActions : visibleActions;
    const groups = new Map<ConditionType, InventoryPlanAction[]>();
    for (const action of source) {
      const list = groups.get(action.condition) || [];
      list.push(action);
      groups.set(action.condition, list);
    }
    return [...groups.entries()];
  }, [filter, remainingActions, visibleActions]);

  const executableActions = useMemo(
    () => activeActions.filter(action => action.executionSupported && action.actionType !== 'hold_review'),
    [activeActions],
  );
  const manualActions = useMemo(
    () => activeActions.filter(action => !action.executionSupported || action.actionType === 'hold_review'),
    [activeActions],
  );
  const planIsStale = useMemo(() => (plan?.actions || []).some(action => action.status === 'stale'), [plan]);
  const planConditionalRecovery = useMemo(
    () => (plan?.actions || []).reduce((sum, action) => sum + action.financial.potentialRecoveryCents, 0),
    [plan],
  );

  const previousPlan = plans.find(entry => entry.id !== plan?.id);

  return (
    <PageContainer className="gap-5">
      <PageHeader
        title="خطة المخزون"
        description="قرارات تشغيلية مبنية على بيانات المخزن الحالية، مع دليل وحساب لكل إجراء. المحرك حتمي ولا يحدد الذكاء الاصطناعي أي كمية أو سعر."
        icon={<BrainCircuit className="size-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void load()}
              disabled={loading || starting}
            >
              تحديث
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Play className="size-4" />}
              onClick={() => void startPlan()}
              disabled={starting || isViewer}
            >
              {starting ? 'جاري التخطيط…' : 'إنشاء خطة جديدة'}
            </Button>
          </div>
        }
      />

      <div className="rounded-xl border border-border-default bg-surface-card px-4 py-3 text-xs leading-relaxed text-text-muted">
        <span className="font-bold text-text-heading">كيف تعمل؟ </span>
        اللقطة مخزنة بتاريخ تحليلي ثابت، والقواعد والأوزان معرّفة في الإعدادات. نفس بيانات المخزون ونفس الإعدادات
        تنتجان نفس الخطة. التخفيضات لا تفترض زيادة في الطلب؛ تُعرض الكميات المطلوبة للتعادل وأثر الطلب يظل «غير معروف».
      </div>

      {error ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <AlertTriangle className="size-8 text-danger" />
            <p className="text-sm font-medium text-text-heading">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              إعادة المحاولة
            </Button>
          </CardContent>
        </Card>
      ) : loading ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-3 py-16 text-sm text-text-muted" role="status">
            <Spinner size="md" tone="brand" />
            قراءة الخطط المحفوظة…
          </CardContent>
        </Card>
      ) : starting ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center" role="status" aria-live="polite">
            <Spinner size="lg" tone="brand" />
            <p className="text-sm font-bold text-text-heading">جاري تنفيذ مراحل المحرك الحتمي…</p>
            <p className="max-w-md text-xs leading-relaxed text-text-muted">
              قراءة المخزون، التحقق من الصلاحيات، حساب الطلب والتغطية، تقييم قواعد الصلاحية والتكدس والتموين، ثم مقارنة
              الإجراءات واحتساب الأثر المالي. ستظهر مراحل التنفيذ الفعلية بعد اكتمال الطلب.
            </p>
          </CardContent>
        </Card>
      ) : !plan ? (
        <EmptyState
          title="لا توجد خطة بعد"
          description="ابدأ الخطة لتحليل المخزون الحالي وتوليد إجراءات تشغيلية مع أدلة وحسابات قابلة للمراجعة."
          action={
            <Button variant="primary" size="md" icon={<Play className="size-4" />} onClick={() => void startPlan()} disabled={isViewer}>
              ابدأ الخطة
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-default bg-surface-band px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <span className="font-bold text-text-heading">خطة {plan.analysisDate}</span>
              <span className={`rounded-full px-2 py-0.5 font-bold ${planIsStale || plan.status === 'superseded' ? 'bg-warning-bg text-warning-text' : 'bg-success-bg text-success-text'}`}>
                {plan.status === 'superseded' ? 'مستبدلة' : planIsStale ? 'تحتاج إعادة تحليل' : 'محدثة'}
              </span>
              <span className="rounded-md bg-surface-muted px-2 py-0.5 ltr-isolate" title={plan.planHash}>
                بصمة {plan.planHash.slice(0, 12)}
              </span>
              <span>قواعد {plan.rulesetVersion}</span>
              <span>إعدادات {plan.configurationVersion}</span>
              <span>محرك {plan.algorithmVersion}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" icon={<Sparkles className="size-4" />} onClick={() => void runScenario()} disabled={scenarioBusy || !plan.actions.length}>
                {scenarioBusy ? 'محاكاة…' : 'محاكاة خفض ١٠٪'}
              </Button>
              <Button variant="outline" size="sm" icon={<Download className="size-4" />} onClick={exportPlan}>
                تصدير JSON
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className={`size-4 ${busyAction === 'recalculate' ? 'animate-spin' : ''}`} />}
                onClick={() => void recalculate()}
                disabled={isViewer || busyAction === 'recalculate'}
              >
                إعادة حساب الخطة
              </Button>
            </div>
          </div>

          {previousPlan && (
            <div className="text-xs text-text-muted">
              مقارنة بالخطة السابقة ({new Date(previousPlan.createdAt).toLocaleString('ar-EG')}): عدد الإجراءات الآن{' '}
              <span className="font-bold text-text-heading">{plan.summary.actionsProposed}</span> مقابل{' '}
              <span className="font-bold text-text-heading">{previousPlan.summary.actionsProposed}</span>، والتعرض المالي{' '}
              <span className="font-bold text-text-heading">{money(plan.summary.totalInventoryValueAtRiskCents)}</span> مقابل{' '}
              <span className="font-bold text-text-heading">{money(previousPlan.summary.totalInventoryValueAtRiskCents)}</span>.
            </div>
          )}

          {scenario && (
            <Card className="border-brand-600/30">
              <CardContent className="space-y-1 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-text-heading">نتيجة السيناريو الافتراضي (غير محفوظ ولا يعدّل المخزون)</span>
                  <Button variant="ghost" size="sm" onClick={() => setScenario(null)} aria-label="إخفاء السيناريو">
                    <X className="size-4" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>الإجراءات: <span className="font-bold ltr-isolate">{scenario.deltas.actionsProposed > 0 ? '+' : ''}{scenario.deltas.actionsProposed}</span></div>
                  <div>التعرض: <span className="font-bold ltr-isolate">{scenario.deltas.inventoryValueAtRiskCents > 0 ? '+' : ''}{money(scenario.deltas.inventoryValueAtRiskCents)}</span></div>
                  <div>الاسترداد المشروط: <span className="font-bold ltr-isolate">{scenario.deltas.potentialRecoveryCents > 0 ? '+' : ''}{money(scenario.deltas.potentialRecoveryCents)}</span></div>
                  <div>صافي الأثر: <span className="font-bold ltr-isolate">{scenario.deltas.netBenefitCents > 0 ? '+' : ''}{money(scenario.deltas.netBenefitCents)}</span></div>
                </div>
                <p className="text-[11px] text-text-muted">{scenario.assumptions.join(' ')}</p>
              </CardContent>
            </Card>
          )}

          <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <StatCard label="أصناف تم تحليلها" value={plan.summary.productsAnalyzed} icon={<Package className="size-3.5" />} />
            <StatCard label="أصناف تحتاج متابعة" value={plan.summary.productsRequiringAttention} tone="warning" icon={<ListChecks className="size-3.5" />} />
            <StatCard label="حالات حرجة" value={plan.summary.criticalIssues} tone="danger" icon={<ShieldAlert className="size-3.5" />} />
            <StatCard label="مدعومة بالتنفيذ داخل النظام" value={executableActions.length} tone="success" icon={<Check className="size-3.5" />} />
            <StatCard label="تحتاج تدخلًا يدويًا" value={manualActions.length} icon={<ListChecks className="size-3.5" />} />
            <StatCard label="قيمة المخزون المعرضة (بالتكلفة)" value={money(plan.summary.totalInventoryValueAtRiskCents)} tone="warning" />
          </section>

          <div className="rounded-xl border border-border-default bg-surface-muted/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-text-muted">
            <span className="font-bold text-text-heading">العائد المشروط: </span>
            {money(planConditionalRecovery)} إذا بيعت الكميات المقترحة بالكامل وبالأسعار المقترحة. هذا ليس نقدًا محققًا ولا
            ربحًا مضمونًا؛ أثر الخصم على الطلب غير معروف في البيانات الحالية.
          </div>

          {filter === 'all' && topActions.length > 0 && (
            <section className="space-y-3" aria-labelledby="start-here-heading">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id="start-here-heading" className="text-base font-bold text-text-heading">ابدأ من هنا</h2>
                  <p className="text-xs text-text-muted">أهم ثلاث قرارات حسب الأولوية، ثم تبقى بقية الإجراءات مجمّعة بالأسفل.</p>
                </div>
                <span className="rounded-full bg-surface-muted px-2.5 py-1 text-[11px] font-semibold text-text-muted">
                  {topActions.length} من {activeActions.length} إجراء
                </span>
              </div>
              <div className="grid gap-3 lg:grid-cols-3">
                {topActions.map(action => (
                  <Card key={action.id} className="border-brand-600/30">
                    <CardContent className="flex h-full flex-col gap-2 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-text-heading">{action.productName}</div>
                          <div className="text-[11px] text-text-muted ltr-isolate">
                            {action.sku}
                            {action.batchNumber ? ` · ${action.batchNumber}` : ''}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_CLASSES[action.priority.class]}`}>
                          {PRIORITY_LABELS[action.priority.class]}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-text-heading">
                        {ACTION_LABELS[action.actionType]}{action.proposedQuantityMilli !== null ? ` · ${qty(action.proposedQuantityMilli)} وحدة` : ''}
                      </div>
                      <p className="text-[11px] leading-relaxed text-text-muted">{whyNow(action)}</p>
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-2">
                        <span className="text-[11px] text-text-muted">
                          قيمة معرضة <span className="font-bold text-text-heading ltr-isolate">{money(action.financial.inventoryValueAtRiskCents)}</span>
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setExpanded(action.id);
                            const target = document.getElementById(`action-${action.id}`);
                            const group = target?.closest('details');
                            if (group instanceof HTMLDetailsElement) group.open = true;
                            target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                        >
                          مراجعة الإجراء
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          )}

          <details className="rounded-xl border border-border-default bg-surface-card px-4 py-3">
            <summary className="cursor-pointer text-sm font-bold text-text-heading">
              كيف وصلنا للنتيجة؟
              <span className="ms-2 text-xs font-medium text-text-muted">
                {plan.stages.length} مراحل · {plan.summary.batchesAnalyzed} تشغيلة · {plan.summary.expiredBatchCount} منتهية · {plan.dataQuality.length} تحذيرات بيانات
              </span>
            </summary>
            <div className="mt-3 space-y-3">
              <ol className="grid gap-1.5 sm:grid-cols-2">
                {plan.stages.map(stage => (
                  <li key={stage.stage} className={`rounded-md border px-2.5 py-2 text-xs ${stage.status === 'failed' ? 'border-danger/30 bg-danger-bg/40' : 'border-border-default bg-surface-muted/40'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-text-heading">{stage.stage}</span>
                      <span className="tabular-nums text-text-muted ltr-isolate">{stage.durationMs} ms</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-text-muted">{stage.detail}</div>
                  </li>
                ))}
              </ol>
              {plan.dataQuality.length > 0 && (
                <div className="space-y-1.5 border-t border-border-default pt-3">
                  <h3 className="text-xs font-bold text-text-heading">حدود البيانات المستخدمة (لم يتم افتراض أي بيانات ناقصة)</h3>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {plan.dataQuality.slice(0, 12).map((warning, index) => (
                      <div key={`${warning.code}-${index}`} className="text-[11px] leading-relaxed text-text-muted">
                        <span className={`me-1 inline-block rounded px-1 font-bold ${warning.severity === 'blocking' ? 'bg-danger-bg text-danger-text' : warning.severity === 'warning' ? 'bg-warning-bg text-warning-text' : 'bg-info-bg text-info-text'}`}>
                          {warning.severity === 'blocking' ? 'حاجب' : warning.severity === 'warning' ? 'تحذير' : 'معلومة'}
                        </span>
                        {warning.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[10px] text-text-muted ltr-isolate">
                snapshot {plan.snapshotHash.slice(0, 16)} · plan {plan.planHash.slice(0, 16)} · {plan.rulesetVersion} · {plan.algorithmVersion}
              </p>
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${filter === 'all' ? 'border-brand-600 bg-brand-600 text-white' : 'border-border-default bg-surface-card text-text-muted hover:text-text-heading'}`}
            >
              الكل ({plan.actions.length})
            </button>
            {conditions.map(condition => (
              <button
                key={condition}
                type="button"
                onClick={() => setFilter(condition)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${filter === condition ? 'border-brand-600 bg-brand-600 text-white' : 'border-border-default bg-surface-card text-text-muted hover:text-text-heading'}`}
              >
                {CONDITION_LABELS[condition]} ({plan.actions.filter(action => action.condition === condition).length})
              </button>
            ))}
          </div>

          {groupedActions.length === 0 ? (
            filter === 'all' && topActions.length > 0 ? null : (
              <EmptyState
                title="لا توجد إجراءات لهذا التصنيف"
                description="المحرك لا يولّد إجراءات لتحسين المظهر؛ عدم وجود إجراء هو نتيجة صحيحة عند عدم تحقق الشروط."
              />
            )
          ) : (
            <div className="space-y-3">
              {groupedActions.map(([condition, groupActions]) => {
                const groupExposure = groupActions.reduce(
                  (sum, action) => sum + action.financial.inventoryValueAtRiskCents,
                  0,
                );
                return (
                  <details
                    key={condition}
                    open={filter !== 'all' ? true : undefined}
                    className="rounded-xl border border-border-default bg-surface-card px-4 py-3"
                  >
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-bold text-text-heading">
                      <span>
                        {CONDITION_LABELS[condition]}
                        <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-text-muted">
                          {groupActions.length}
                        </span>
                      </span>
                      <span className="text-[11px] font-medium text-text-muted">
                        قيمة معرضة <span className="font-bold text-text-heading ltr-isolate">{money(groupExposure)}</span>
                      </span>
                    </summary>
                    <div className="space-y-3 pt-3">
                      {groupActions.map(action => {
                        const isOpen = expanded === action.id;
                        const canExecute = action.status === 'accepted' && action.executionSupported;
                        return (
                          <Card key={action.id} id={`action-${action.id}`} className={action.status === 'stale' ? 'border-warning/40' : undefined}>
                    <CardContent className="space-y-3 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-text-heading">{action.productName}</h3>
                            <span className="text-[11px] text-text-muted ltr-isolate">{action.sku}</span>
                            {action.batchNumber && (
                              <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-text-muted ltr-isolate">
                                {action.batchNumber}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-text-muted">
                            {CONDITION_LABELS[action.condition]} ← <span className="font-bold text-text-heading">{ACTION_LABELS[action.actionType]}</span>
                            {action.proposedQuantityMilli !== null && (
                              <span className="ltr-isolate"> · الكمية {qty(action.proposedQuantityMilli)}</span>
                            )}
                            {action.proposedPriceCents !== null && (
                              <span className="ltr-isolate"> · السعر المقترح {money(action.proposedPriceCents)}</span>
                            )}
                          </p>
                          <p className="mt-1 text-[11px] leading-relaxed text-text-muted">{whyNow(action)}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_CLASSES[action.priority.class]}`}>
                            {PRIORITY_LABELS[action.priority.class]} · {action.priority.score.toFixed(2)}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_CLASSES[action.status]}`}>
                            {STATUS_LABELS[action.status]}
                          </span>
                          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] text-text-muted">
                            {action.dataQuality === 'validated'
                              ? 'بيانات متحقق منها'
                              : action.dataQuality === 'partially_validated'
                                ? 'بيانات جزئية'
                                : action.dataQuality === 'insufficient_data'
                                  ? 'بيانات غير كافية'
                                  : 'محجوب'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                        <div className="rounded-md bg-surface-muted/60 px-2 py-1.5">
                          <div className="text-text-muted">قيمة المخزون المعرضة (بالتكلفة)</div>
                          <div className="font-bold text-text-heading ltr-isolate">{money(action.financial.inventoryValueAtRiskCents)}</div>
                        </div>
                        <div className="rounded-md bg-surface-muted/60 px-2 py-1.5">
                          <div className="text-text-muted">
                            {action.financial.benefitBasis === 'modeled' ? 'قيمة مستردة محسوبة' : 'عائد مشروط إذا بيعت الكمية'}
                          </div>
                          <div className="font-bold text-text-heading ltr-isolate">{money(action.financial.potentialRecoveryCents)}</div>
                        </div>
                        <div className="rounded-md bg-surface-muted/60 px-2 py-1.5">
                          <div className="text-text-muted">الفرق النظري (ليس ربحًا محققًا)</div>
                          <div className="font-bold text-text-heading ltr-isolate">{money(action.financial.netBenefitCents)}</div>
                        </div>
                        <div className="rounded-md bg-surface-muted/60 px-2 py-1.5">
                          <div className="text-text-muted">التنفيذ</div>
                          <div className="font-bold text-text-heading">
                            {!action.executionSupported
                              ? 'تدخل يدوي'
                              : action.actionType === 'hold_review'
                                ? 'إقرار فقط'
                                : action.status === 'accepted' && isAdmin
                                  ? 'جاهز للتنفيذ'
                                  : 'يحتاج اعتمادًا'}
                          </div>
                        </div>
                      </div>
                      <div className="text-[10px] text-text-muted">
                        أساس القيمة: {action.financial.benefitBasis === 'modeled'
                          ? 'محسوب من بيانات مسجلة، ويظل مشروطًا بقبول المورد'
                          : 'مشروط ببيع الكمية كاملة — أثر الطلب غير معروف'}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={isOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                          onClick={() => setExpanded(isOpen ? null : action.id)}
                        >
                          {isOpen ? 'إخفاء الأدلة والحساب' : 'عرض الأدلة والحساب'}
                        </Button>
                        {!isViewer && ['proposed', 'awaiting_approval'].includes(action.status) && (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              icon={<Check className="size-4" />}
                              onClick={() => void decide(action, 'accept')}
                              disabled={busyAction === action.id}
                            >
                              قبول
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              icon={<X className="size-4" />}
                              onClick={() => void decide(action, 'reject')}
                              disabled={busyAction === action.id}
                            >
                              رفض
                            </Button>
                          </>
                        )}
                        {canExecute && isAdmin && (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<Play className="size-4" />}
                            onClick={() => void execute(action)}
                            disabled={busyAction === action.id}
                          >
                            تنفيذ
                          </Button>
                        )}
                        {action.status === 'accepted' && !action.executionSupported && (
                          <span className="text-[11px] text-text-muted">{action.executionNote}</span>
                        )}
                        {action.status === 'accepted' && action.executionSupported && !isAdmin && (
                          <span className="text-[11px] text-text-muted">التنفيذ يحتاج صلاحية مدير.</span>
                        )}
                        {action.approvalRequired && (
                          <span className="text-[11px] text-warning-text">يتطلب اعتماداً إدارياً قبل التنفيذ.</span>
                        )}
                      </div>

                      {action.status === 'stale' && action.staleReason && (
                        <div className="rounded-md border border-warning/30 bg-warning-bg px-2.5 py-2 text-[11px] text-warning-text">
                          الخطة قديمة: {action.staleReason} أعد حساب الخطة قبل التنفيذ.
                        </div>
                      )}

                      {isOpen && (
                        <div className="grid gap-3 border-t border-border-default pt-3 lg:grid-cols-3">
                          <div>
                            <h4 className="mb-1.5 text-xs font-bold text-text-heading">الأدلة</h4>
                            <ul className="space-y-1 text-[11px]">
                              {action.evidence.map(evidence => (
                                <li key={evidence.label} className="flex flex-wrap justify-between gap-2 border-b border-border-default/50 pb-1">
                                  <span className="text-text-muted">{evidence.label}</span>
                                  <span className="font-semibold text-text-heading ltr-isolate">{evidence.value}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <h4 className="mb-1.5 text-xs font-bold text-text-heading">الحساب الرياضي</h4>
                            <div className="space-y-1 rounded-md bg-surface-muted/60 p-2 text-[11px]">
                              <p className="font-mono text-text-heading ltr-isolate">{action.calculationTrace.formula}</p>
                              {action.calculationTrace.inputs.map(input => (
                                <p key={input.name} className="text-text-muted">
                                  {input.name} = <span className="font-semibold text-text-heading ltr-isolate">{input.value} {input.unit}</span>
                                </p>
                              ))}
                              <p className="font-bold text-text-heading ltr-isolate">⇒ {action.calculationTrace.result}</p>
                              <p className="text-text-muted">الدقة: {action.calculationTrace.precision}</p>
                            </div>
                          </div>
                          <div className="space-y-2">
                            <div>
                              <h4 className="mb-1.5 text-xs font-bold text-text-heading">الأثر المالي</h4>
                              <div className="space-y-0.5 text-[11px] text-text-muted">
                                <p>حد السعر الأدنى: <span className="font-semibold text-text-heading ltr-isolate">{money(action.financial.minimumPriceCents)}</span></p>
                                <p>التكلفة/الوحدة: <span className="font-semibold text-text-heading ltr-isolate">{money(action.financial.unitCostCents)}</span></p>
                                <p>الخصم المقترح: <span className="font-semibold text-text-heading ltr-isolate">{action.financial.proposedDiscountPct === null ? '—' : `${action.financial.proposedDiscountPct}%`}</span></p>
                                <p>وحدات استرداد التكلفة: <span className="font-semibold text-text-heading ltr-isolate">{action.financial.requiredUnitsToRecoverCost ?? '—'}</span></p>
                                <p>أثر الطلب: <span className="font-semibold text-text-heading">{action.financial.demandImpact === 'unknown' ? 'غير معروف' : 'محسوب من الطلب التاريخي'}</span></p>
                                <p>أساس القيمة: <span className="font-semibold text-text-heading">{action.financial.benefitBasis === 'modeled' ? 'محسوب (modeled)' : 'مشروط بطلب غير معروف'}</span></p>
                              </div>
                            </div>
                            <div>
                              <h4 className="mb-1 text-xs font-bold text-text-heading">الافتراضات</h4>
                              <ul className="list-inside list-disc space-y-0.5 text-[11px] text-text-muted">
                                {action.assumptions.map(assumption => <li key={assumption}>{assumption}</li>)}
                                {action.financial.notes.map(note => <li key={note}>{note}</li>)}
                              </ul>
                            </div>
                            <p className="text-[10px] text-text-muted ltr-isolate">action id: {action.id}</p>
                          </div>
                        </div>
                      )}
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </div>
          )}

          {plan.status === 'superseded' && (
            <div className="rounded-md border border-border-default bg-surface-muted px-3 py-2 text-xs text-text-muted">
              هذه الخطة محفوظة للمراجعة فقط وتم استبدالها بخطة أحدث. لا يمكن تنفيذ إجراءات منها.
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
};
