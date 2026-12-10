import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  ChevronDown,
  Info,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { InventoryPlan, InventoryPlanAction } from '../../intelligence/types';
import {
  buildScenarioProductInsights,
  buildScenarioVerdict,
  localizeScenarioAssumption,
  scenarioComparisonDelta,
} from '../../intelligence/scenarioComparison';
import { isScenarioDisplayResult, type ScenarioDisplayResult } from '../../intelligence/scenarioResponse';
import { buildWhyExplanation } from '../../intelligence/explain';
import { intelligencePageCopy } from '../../i18n/intelligencePageCopy';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useToast } from '../../context/ToastContext';
import { apiFetch } from '../../services/api';
import { formatDashboardInteger } from '../../utils/dashboardNumberFormat';
import { Button, Select } from '../ui';

interface ScenarioComparePanelProps {
  plan: InventoryPlan;
  onAskAdvisor?: (prompt: string, context?: { title: string; summary: string }) => void;
}

type ScenarioMode = 'order' | 'price' | 'stop';

interface QueuedChange {
  id: string;
  mode: ScenarioMode;
  productId: string;
  productName: string;
  value?: number;
}

type ExtendedScenarioResult = ScenarioDisplayResult & {
  scenarioPlan: ScenarioDisplayResult['scenarioPlan'] & {
    actions?: InventoryPlanAction[];
  };
};

export function ScenarioComparePanel({ plan, onAskAdvisor }: ScenarioComparePanelProps) {
  const { currentUser } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const [mode, setMode] = useState<ScenarioMode>('order');
  const [productId, setProductId] = useState('');
  const [units, setUnits] = useState('');
  const [pricePct, setPricePct] = useState('-10');
  const [queuedChanges, setQueuedChanges] = useState<QueuedChange[]>([]);
  const [lastTestedChanges, setLastTestedChanges] = useState<QueuedChange[]>([]);
  const [result, setResult] = useState<ExtendedScenarioResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isViewer = currentUser?.role === 'viewer';

  const copy = intelligencePageCopy(locale);

  const replenishProducts = useMemo(() => {
    const unique = new Map<string, { id: string; name: string; label: string; suggestedUnits: number }>();
    for (const action of plan.actions) {
      if (action.productId && action.actionType === 'replenish') {
        const suggestedUnits =
          action.proposedQuantityMilli !== null
            ? Math.max(1, Math.round(action.proposedQuantityMilli / 1000))
            : 10;
        const hint =
          locale === 'ar'
            ? `مطلوب طلب ${formatDashboardInteger(suggestedUnits, locale)} قطعة`
            : `suggested order: ${formatDashboardInteger(suggestedUnits, locale)}`;
        unique.set(action.productId, {
          id: action.productId,
          name: action.productName,
          label: `${action.productName} (${hint})`,
          suggestedUnits,
        });
      }
    }
    return [...unique.values()];
  }, [plan.actions, locale]);

  // Never offer expired / quarantined stock for price-change scenarios: expired
  // stock is legally blocked from sale so changing its price has zero effect.
  const sellablePlanProducts = useMemo(() => {
    const unique = new Map<string, { id: string; name: string; label: string; suggestedUnits: number }>();
    for (const action of plan.actions) {
      if (!action.productId) continue;
      if (action.condition === 'expired_stock' || action.actionType === 'quarantine_disposal') continue;
      if (unique.has(action.productId)) continue;
      const priceText =
        action.financial.currentPriceCents !== null
          ? locale === 'ar'
            ? `السعر الحالي ${copy.formatMoney(action.financial.currentPriceCents)}`
            : `current ${copy.formatMoney(action.financial.currentPriceCents)}`
          : copy.actionLabels[action.actionType];
      unique.set(action.productId, {
        id: action.productId,
        name: action.productName,
        label: `${action.productName} (${priceText})`,
        suggestedUnits: 10,
      });
    }
    return [...unique.values()];
  }, [plan.actions, locale, copy]);

  const products = mode === 'price' ? sellablePlanProducts : replenishProducts;
  const selectedProduct = products.find(p => p.id === productId) ?? products[0] ?? null;
  const selectedProductId = selectedProduct?.id || '';
  const effectiveUnits = units !== '' ? units : selectedProduct ? String(selectedProduct.suggestedUnits) : '';

  const draftChangeValid = useMemo(() => {
    if (!selectedProductId) return false;
    if (mode === 'order') {
      const q = Number(effectiveUnits);
      return Number.isSafeInteger(q) && q > 0;
    }
    if (mode === 'price') {
      const pct = Number(pricePct);
      return Number.isFinite(pct) && pct !== 0 && pct >= -90 && pct <= 90;
    }
    return true;
  }, [selectedProductId, mode, effectiveUnits, pricePct]);

  const buildCurrentDraftChange = (): QueuedChange | null => {
    if (!draftChangeValid || !selectedProduct) return null;
    const value =
      mode === 'order' ? Number(effectiveUnits) : mode === 'price' ? Number(pricePct) : undefined;
    return {
      id: `${mode}:${selectedProduct.id}`,
      mode,
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      value,
    };
  };

  const addDraftToQueue = () => {
    const next = buildCurrentDraftChange();
    if (!next) return;
    setQueuedChanges(prev => [...prev.filter(item => item.id !== next.id), next]);
    setResult(null);
    setError(null);
  };

  const canSubmit = !isViewer && !busy && (queuedChanges.length > 0 || draftChangeValid);

  const compare = async (): Promise<void> => {
    if (!canSubmit) return;
    const draft = buildCurrentDraftChange();
    const effectiveChanges =
      queuedChanges.length > 0
        ? draft && !queuedChanges.some(c => c.id === draft.id)
          ? [...queuedChanges, draft]
          : queuedChanges
        : draft
          ? [draft]
          : [];
    if (effectiveChanges.length === 0) return;

    setBusy(true);
    setError(null);
    setResult(null);
    setLastTestedChanges(effectiveChanges);
    try {
      const additionalOrderUnits = effectiveChanges
        .filter(c => c.mode === 'order' && typeof c.value === 'number')
        .map(c => ({ productId: c.productId, units: c.value! }));
      const priceChangePct = effectiveChanges
        .filter(c => c.mode === 'price' && typeof c.value === 'number')
        .map(c => ({ productId: c.productId, pct: c.value! }));
      const stopReplenishmentFor = effectiveChanges
        .filter(c => c.mode === 'stop')
        .map(c => c.productId);

      const bodyPayload: Record<string, unknown> = { base: plan.id };
      if (additionalOrderUnits.length > 0) bodyPayload.additionalOrderUnits = additionalOrderUnits;
      if (priceChangePct.length > 0) bodyPayload.priceChangePct = priceChangePct;
      if (stopReplenishmentFor.length > 0) bodyPayload.stopReplenishmentFor = stopReplenishmentFor;

      const response = await apiFetch(
        '/api/intelligence/scenarios',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        },
        currentUser?.id
      );
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
            ? payload.error
            : t('intel.scenario.error');
        throw new Error(message);
      }
      if (!isScenarioDisplayResult(payload)) {
        throw new Error(t('intel.scenario.invalidResponse'));
      }
      const scenario = payload as ExtendedScenarioResult;
      if (scenario.basePlanId !== plan.id || scenario.persisted !== false) {
        throw new Error(t('intel.scenario.invalidResponse'));
      }
      setResult(scenario);
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : t('intel.scenario.error');
      setError(message);
      showToast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const delta = result
    ? scenarioComparisonDelta(plan.summary, result.scenarioPlan.summary)
    : null;

  const testedProductIds = useMemo(
    () => new Set(lastTestedChanges.map(c => c.productId)),
    [lastTestedChanges]
  );

  const productInsights = useMemo(() => {
    const altActions = result?.scenarioPlan.actions;
    if (!Array.isArray(altActions)) return [];
    return buildScenarioProductInsights(plan.actions, altActions, testedProductIds);
  }, [plan.actions, result, testedProductIds]);

  const verdict = useMemo(
    () => (result ? buildScenarioVerdict(productInsights, locale === 'ar' ? 'ar' : 'en') : null),
    [result, productInsights, locale]
  );

  const localizedAssumptions = useMemo(
    () =>
      (result?.assumptions ?? []).map(item =>
        localizeScenarioAssumption(item, locale === 'ar' ? 'ar' : 'en')
      ),
    [result?.assumptions, locale]
  );

  const modes: Array<{ id: ScenarioMode; label: string }> = [
    { id: 'order', label: t('intel.scenario.modeOrder') },
    { id: 'price', label: t('intel.scenario.modePrice') },
    { id: 'stop', label: t('intel.scenario.modeStop') },
  ];

  const formatChangeChip = (c: QueuedChange) => {
    if (c.mode === 'order') return `${c.productName}: +${c.value}`;
    if (c.mode === 'price') return `${c.productName}: ${c.value! > 0 ? '+' : ''}${c.value}%`;
    return `${c.productName}: ${t('intel.scenario.modeStop')}`;
  };

  const buildAdvisorContext = () => {
    const lines: string[] = [];
    for (const change of lastTestedChanges) {
      const baseAction = plan.actions.find(a => a.productId === change.productId);
      const insight = productInsights.find(i => i.productId === change.productId);
      const why = baseAction ? buildWhyExplanation(baseAction) : '';
      lines.push(
        `Product: ${change.productName} (product_record_id=${change.productId})`,
        `Tested change: ${formatChangeChip(change)}`,
        baseAction ? `Original reason in plan: ${why}` : '',
        insight
          ? `Scenario effect: ${locale === 'ar' ? insight.headlineAr : insight.headlineEn} — ${locale === 'ar' ? insight.adviceAr : insight.adviceEn}`
          : ''
      );
    }
    if (result && delta) {
      lines.push(
        `Overall plan actions: ${plan.summary.actionsProposed} -> ${result.scenarioPlan.summary.actionsProposed}`,
        `Book value at risk: ${copy.formatMoney(plan.summary.totalInventoryValueAtRiskCents)} -> ${copy.formatMoney(result.scenarioPlan.summary.totalInventoryValueAtRiskCents)}`
      );
    }
    return lines.filter(Boolean).join('\n');
  };

  const askAdvisorAboutScenario = () => {
    if (!onAskAdvisor || !result) return;
    const primary = lastTestedChanges[0];
    // Keep the visible user bubble short and natural — put structured details
    // in the pinned screen context rather than leaking prompt instructions.
    const prompt =
      locale === 'ar'
        ? primary
          ? `إيه رأيك في السيناريو ده لصنف «${primary.productName}»؟`
          : 'إيه رأيك في نتيجة السيناريو ده لمتجري؟'
        : primary
          ? `What do you think of this scenario for "${primary.productName}"?`
          : 'What do you think of this scenario result for my store?';

    onAskAdvisor(prompt, {
      title: primary ? `${t('intel.ws.tabScenarios')} — ${primary.productName}` : t('intel.ws.tabScenarios'),
      summary: buildAdvisorContext(),
    });
  };

  return (
    <section
      aria-labelledby="scenario-compare-heading"
      className="rounded-xl border border-border-default bg-surface-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-5 text-brand-600" aria-hidden="true" />
            <h2 id="scenario-compare-heading" className="text-lg font-semibold text-text-heading">
              {t('intel.ws.scenarioHeading')}
            </h2>
          </div>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-text-muted">
            {t('intel.ws.scenarioSub')}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('intel.scenario.title')}>
          {modes.map(item => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  setMode(item.id);
                  setResult(null);
                  setError(null);
                }}
                className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-text-on-dark'
                    : 'border-border-default bg-surface-card text-text-body hover:bg-surface-muted'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {products.length === 0 ? (
        <p className="mt-4 rounded-md bg-surface-muted px-3 py-2 text-sm text-text-muted">
          {t('intel.scenario.noProducts')}
        </p>
      ) : (
        <>
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_10rem_auto_auto] sm:items-end"
            onSubmit={event => {
              event.preventDefault();
              void compare();
            }}
          >
            <div>
              <label htmlFor="scenario-product" className="mb-1 block text-sm font-medium text-text-body">
                {t('intel.scenario.product')}
              </label>
              <Select
                id="scenario-product"
                value={selectedProductId}
                onChange={event => {
                  setProductId(event.target.value);
                  setUnits('');
                  setResult(null);
                }}
                disabled={isViewer || busy}
              >
                {products.map(product => (
                  <option key={product.id} value={product.id}>{product.label}</option>
                ))}
              </Select>
            </div>

            {mode === 'order' && (
              <div>
                <label htmlFor="scenario-units" className="mb-1 block text-sm font-medium text-text-body">
                  {t('intel.scenario.additionalUnits')}
                </label>
                <input
                  id="scenario-units"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  value={effectiveUnits}
                  onChange={event => {
                    setUnits(event.target.value);
                    setResult(null);
                  }}
                  disabled={isViewer || busy}
                  className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base tabular-nums ltr-isolate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                />
              </div>
            )}

            {mode === 'price' && (
              <div>
                <label htmlFor="scenario-price-pct" className="mb-1 block text-sm font-medium text-text-body">
                  {t('intel.scenario.pricePct')}
                </label>
                <input
                  id="scenario-price-pct"
                  type="number"
                  min="-90"
                  max="90"
                  step="1"
                  inputMode="numeric"
                  value={pricePct}
                  onChange={event => {
                    setPricePct(event.target.value);
                    setResult(null);
                  }}
                  disabled={isViewer || busy}
                  className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base tabular-nums ltr-isolate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                />
              </div>
            )}

            {mode === 'stop' && (
              <p className="text-xs leading-5 text-text-muted sm:pb-2.5">
                {t('intel.scenario.stopHint')}
              </p>
            )}

            <Button
              type="button"
              variant="outline"
              size="md"
              icon={<Plus className="size-4" />}
              disabled={isViewer || busy || !draftChangeValid}
              onClick={addDraftToQueue}
            >
              {t('intel.ws.scenarioAddChange')}
            </Button>

            <Button
              type="submit"
              variant="dark"
              size="md"
              disabled={!canSubmit}
              isLoading={busy}
            >
              {t('intel.scenario.compare')}
            </Button>
          </form>

          {/* Queued multi-item scenario changes */}
          {queuedChanges.length > 0 && (
            <div className="mt-3 rounded-lg border border-border-default bg-surface-page p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-text-heading">
                  {t('intel.ws.scenarioQueuedChanges')} ({queuedChanges.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setQueuedChanges([]);
                    setResult(null);
                  }}
                  className="cursor-pointer text-text-muted hover:text-text-heading"
                >
                  {t('intel.ws.scenarioClearChanges')}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {queuedChanges.map(item => (
                  <span
                    key={item.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-card px-2.5 py-1 text-xs text-text-body"
                  >
                    <span>{formatChangeChip(item)}</span>
                    <button
                      type="button"
                      aria-label={t('intel.ws.scenarioClearChanges')}
                      onClick={() => {
                        setQueuedChanges(prev => prev.filter(c => c.id !== item.id));
                        setResult(null);
                      }}
                      className="cursor-pointer text-text-muted hover:text-danger-text"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {isViewer && <p className="mt-2 text-sm text-warning-text">{t('intel.scenario.viewerNotice')}</p>}
          {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p>}

          {result && delta && verdict && (
            <div className="mt-5 space-y-4" role="status" aria-live="polite">
              {/* 1. Plain-language Practical Verdict */}
              <div
                className={`rounded-xl border p-4 ${
                  verdict.tone === 'success'
                    ? 'border-success/30 bg-success-bg/70'
                    : verdict.tone === 'warning'
                      ? 'border-warning/40 bg-warning-bg'
                      : 'border-border-default bg-surface-page'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    {verdict.tone === 'success' ? (
                      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success-text" aria-hidden="true" />
                    ) : verdict.tone === 'warning' ? (
                      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning-text" aria-hidden="true" />
                    ) : (
                      <Info className="mt-0.5 size-5 shrink-0 text-text-muted" aria-hidden="true" />
                    )}
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-text-heading">{verdict.title}</h3>
                      <p className="text-sm leading-6 text-text-body">{verdict.body}</p>
                    </div>
                  </div>
                  {onAskAdvisor && (
                    <Button
                      variant="dark"
                      size="sm"
                      icon={<AtSign className="size-3.5" />}
                      onClick={askAdvisorAboutScenario}
                    >
                      {t('intel.ws.scenarioAskAi')}
                    </Button>
                  )}
                </div>
              </div>

              {/* 2. Per-product Impact Breakdown (Before -> After quantities/status/advice) */}
              {productInsights.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-text-muted">
                    {t('intel.ws.scenarioWhatChanged')}
                  </h3>
                  <ul className="space-y-2">
                    {productInsights.slice(0, 6).map(item => {
                      const badgeCls =
                        item.status === 'resolved' || item.status === 'qty_reduced'
                          ? 'border-success/30 bg-success-bg text-success-text'
                          : item.status === 'new_action' || item.status === 'qty_increased'
                            ? 'border-warning/30 bg-warning-bg text-warning-text'
                            : 'border-border-default bg-surface-muted text-text-muted';
                      return (
                        <li
                          key={item.key}
                          className="rounded-lg border border-border-default bg-surface-page p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-text-heading">
                              {locale === 'ar' ? item.headlineAr : item.headlineEn}
                            </span>
                            {item.baseQty !== null && item.altQty !== null && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ltr-isolate ${badgeCls}`}
                              >
                                {formatDashboardInteger(item.baseQty, locale)} → {formatDashboardInteger(item.altQty, locale)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-xs leading-5 text-text-body">
                            {locale === 'ar' ? item.adviceAr : item.adviceEn}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* 3. Side-by-side Store Totals (only when store-level totals actually changed, so we never show two confusing identical boxes) */}
              {delta.actionsProposed !== 0 || delta.inventoryValueAtRiskCents !== 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {[
                    {
                      title: t('intel.scenario.base'),
                      actions: plan.summary.actionsProposed,
                      risk: plan.summary.totalInventoryValueAtRiskCents,
                      highlight: false,
                    },
                    {
                      title: t('intel.scenario.alternative'),
                      actions: result.scenarioPlan.summary.actionsProposed,
                      risk: result.scenarioPlan.summary.totalInventoryValueAtRiskCents,
                      highlight: true,
                    },
                  ].map(scenario => (
                    <div
                      key={scenario.title}
                      className={`rounded-lg border p-3.5 ${
                        scenario.highlight
                          ? 'border-brand-600/40 bg-brand-50/30'
                          : 'border-border-default bg-surface-page'
                      }`}
                    >
                      <h3 className="text-xs font-semibold text-text-muted">{scenario.title}</h3>
                      <dl className="mt-2 space-y-1.5 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-text-muted">{t('intel.scenario.proposedActions')}</dt>
                          <dd className="font-semibold tabular-nums text-text-heading">
                            {formatDashboardInteger(scenario.actions, locale)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-text-muted">{t('intel.scenario.bookValueAtRisk')}</dt>
                          <dd className="font-semibold tabular-nums text-text-heading ltr-isolate">
                            {copy.formatMoney(scenario.risk)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-border-default bg-surface-page px-3.5 py-2.5 text-xs text-text-muted">
                  {locale === 'ar'
                    ? `باقي أصناف المتجر لم تتأثر (إجمالي التوصيات ما زال ${formatDashboardInteger(plan.summary.actionsProposed, locale)} توصية) — الأثر الفعلي موضّح على الصنف المختبر أعلاه.`
                    : `The rest of the store plan is unchanged (${formatDashboardInteger(plan.summary.actionsProposed, locale)} total actions) — see the per-product impact above.`}
                </p>
              )}

              {/* 4. Quiet localized assumptions disclosure (never raw English wall) */}
              {localizedAssumptions.length > 0 && (
                <details className="rounded-lg border border-border-default bg-surface-muted/30 px-3.5 py-2.5 text-xs text-text-muted">
                  <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-text-body">
                    <span>
                      {t('intel.scenario.assumptionsTitle')} ({localizedAssumptions.length})
                    </span>
                    <ChevronDown className="size-4 text-text-muted" aria-hidden="true" />
                  </summary>
                  <ul className="mt-2 space-y-1 border-t border-border-default pt-2 leading-5">
                    {localizedAssumptions.map(item => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-2 size-1 shrink-0 rounded-full bg-text-muted" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[11px] text-warning-text">{t('intel.scenario.freshnessNote')}</p>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
