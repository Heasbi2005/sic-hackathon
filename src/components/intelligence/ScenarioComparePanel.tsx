import { useMemo, useState } from 'react';
import { AtSign, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { InventoryPlan, InventoryPlanAction } from '../../intelligence/types';
import { scenarioComparisonDelta } from '../../intelligence/scenarioComparison';
import { isScenarioDisplayResult, type ScenarioDisplayResult } from '../../intelligence/scenarioResponse';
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
  const [result, setResult] = useState<ExtendedScenarioResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isViewer = currentUser?.role === 'viewer';

  const replenishProducts = useMemo(() => {
    const unique = new Map<string, string>();
    for (const action of plan.actions) {
      if (action.productId && action.actionType === 'replenish') {
        unique.set(action.productId, action.productName);
      }
    }
    return [...unique.entries()].map(([id, name]) => ({ id, name }));
  }, [plan.actions]);

  const allPlanProducts = useMemo(() => {
    const unique = new Map<string, string>();
    for (const action of plan.actions) {
      if (action.productId) {
        unique.set(action.productId, action.productName);
      }
    }
    return [...unique.entries()].map(([id, name]) => ({ id, name }));
  }, [plan.actions]);

  const products = mode === 'price' ? allPlanProducts : replenishProducts;
  const selectedProduct = products.find(p => p.id === productId) ?? products[0] ?? null;
  const selectedProductId = selectedProduct?.id || '';

  const draftChangeValid = useMemo(() => {
    if (!selectedProductId) return false;
    if (mode === 'order') {
      const q = Number(units);
      return Number.isSafeInteger(q) && q > 0;
    }
    if (mode === 'price') {
      const pct = Number(pricePct);
      return Number.isFinite(pct) && pct !== 0 && pct >= -90 && pct <= 90;
    }
    return true;
  }, [selectedProductId, mode, units, pricePct]);

  const buildCurrentDraftChange = (): QueuedChange | null => {
    if (!draftChangeValid || !selectedProduct) return null;
    const value =
      mode === 'order' ? Number(units) : mode === 'price' ? Number(pricePct) : undefined;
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
  const copy = intelligencePageCopy(locale);

  const actionDiff = useMemo(() => {
    const altActions = result?.scenarioPlan.actions;
    if (!Array.isArray(altActions)) return null;
    const baseIds = new Set(plan.actions.map(a => `${a.productId}:${a.actionType}`));
    const altIds = new Set(altActions.map(a => `${a.productId}:${a.actionType}`));
    const added = altActions.filter(a => !baseIds.has(`${a.productId}:${a.actionType}`));
    const removed = plan.actions.filter(a => !altIds.has(`${a.productId}:${a.actionType}`));
    return { added, removed };
  }, [plan.actions, result]);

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
                  setResult(null);
                }}
                disabled={isViewer || busy}
              >
                {products.map(product => (
                  <option key={product.id} value={product.id}>{product.name}</option>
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
                  value={units}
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

          <p className="mt-3 text-xs leading-5 text-text-muted">{t('intel.scenario.assumption')}</p>
          <p className="mt-1.5 text-xs leading-5 text-warning-text">{t('intel.scenario.freshnessNote')}</p>
          {isViewer && <p className="mt-2 text-sm text-warning-text">{t('intel.scenario.viewerNotice')}</p>}
          {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p>}

          {result && delta && (
            <div className="mt-5 space-y-4" role="status" aria-live="polite">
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
                    className={`rounded-lg border p-4 ${
                      scenario.highlight
                        ? 'border-brand-600/40 bg-brand-50/30'
                        : 'border-border-default bg-surface-page'
                    }`}
                  >
                    <h3 className="text-sm font-semibold text-text-heading">{scenario.title}</h3>
                    <dl className="mt-2.5 space-y-2 text-sm">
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

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-bg px-3.5 py-2.5 text-xs leading-5 text-warning-text">
                <span>
                  {t('intel.scenario.nonPersistent')}{' '}
                  <strong>
                    ({t('intel.scenario.change')}: {delta.actionsProposed > 0 ? '+' : ''}
                    {formatDashboardInteger(delta.actionsProposed, locale)} ·{' '}
                    {delta.inventoryValueAtRiskCents > 0 ? '+' : ''}
                    {copy.formatMoney(delta.inventoryValueAtRiskCents)})
                  </strong>
                </span>
                {onAskAdvisor && (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<AtSign className="size-3.5" />}
                    onClick={() =>
                      onAskAdvisor(
                        locale === 'ar'
                          ? 'اشرحلي نتيجة مقارنة السيناريو ده وإيه الأفضل لمتجري مع ذكر الافتراضات'
                          : 'Explain this scenario comparison result and the trade-offs for my store, including its assumptions',
                        {
                          title: t('intel.ws.tabScenarios'),
                          summary: `Base actions: ${plan.summary.actionsProposed} -> Alternative: ${result.scenarioPlan.summary.actionsProposed}. Risk delta: ${copy.formatMoney(delta.inventoryValueAtRiskCents)}. Assumptions: ${result.assumptions.join(' | ')}`,
                        }
                      )
                    }
                  >
                    {t('intel.ws.scenarioAskAi')}
                  </Button>
                )}
              </div>

              {/* Action-level diff */}
              {actionDiff && (
                <div className="rounded-lg border border-border-default bg-surface-page p-3.5">
                  <div className="text-xs font-semibold text-text-heading">
                    {t('intel.ws.scenarioWhatChanged')}
                  </div>
                  {actionDiff.added.length === 0 && actionDiff.removed.length === 0 ? (
                    <p className="mt-1 text-xs text-text-muted">{t('intel.ws.scenarioNoActionDiff')}</p>
                  ) : (
                    <div className="mt-2 grid gap-3 sm:grid-cols-2 text-xs">
                      {actionDiff.removed.length > 0 && (
                        <div>
                          <div className="font-medium text-success-text">
                            {t('intel.ws.scenarioRemovedActions')} ({actionDiff.removed.length})
                          </div>
                          <ul className="mt-1 space-y-1 text-text-body">
                            {actionDiff.removed.slice(0, 6).map(a => (
                              <li key={a.id}>
                                {a.productName} · {copy.actionLabels[a.actionType]}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {actionDiff.added.length > 0 && (
                        <div>
                          <div className="font-medium text-warning-text">
                            {t('intel.ws.scenarioAddedActions')} ({actionDiff.added.length})
                          </div>
                          <ul className="mt-1 space-y-1 text-text-body">
                            {actionDiff.added.slice(0, 6).map(a => (
                              <li key={a.id}>
                                {a.productName} · {copy.actionLabels[a.actionType]}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {result.assumptions.length > 0 && (
                <div className="rounded-lg border border-border-default bg-surface-muted/40 p-3.5">
                  <div className="text-xs font-semibold text-text-heading">
                    {t('intel.scenario.assumptionsTitle')}
                  </div>
                  <ul className="mt-1.5 space-y-1 text-xs leading-5 text-text-muted">
                    {result.assumptions.map(item => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-2 size-1 shrink-0 rounded-full bg-text-muted" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
