import { useMemo, useState } from 'react';
import type { InventoryPlan } from '../../intelligence/types';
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
}

export function ScenarioComparePanel({ plan }: ScenarioComparePanelProps) {
  const { currentUser } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const [productId, setProductId] = useState('');
  const [units, setUnits] = useState('');
  const [result, setResult] = useState<ScenarioDisplayResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isViewer = currentUser?.role === 'viewer';

  const products = useMemo(() => {
    const unique = new Map<string, string>();
    for (const action of plan.actions) {
      if (action.productId && action.actionType === 'replenish') {
        unique.set(action.productId, action.productName);
      }
    }
    return [...unique.entries()].map(([id, name]) => ({ id, name }));
  }, [plan.actions]);
  const selectedProductId = productId || products[0]?.id || '';

  const compare = async (): Promise<void> => {
    const quantity = Number(units);
    if (!selectedProductId || !Number.isSafeInteger(quantity) || quantity <= 0 || isViewer) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await apiFetch(
        '/api/intelligence/scenarios',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base: plan.id,
            additionalOrderUnits: [{ productId: selectedProductId, units: quantity }],
          }),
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
      const scenario = payload;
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

  return (
    <section
      aria-labelledby="scenario-compare-heading"
      className="rounded-lg border border-border-default bg-surface-card p-4 sm:p-5"
    >
      <div>
        <h2 id="scenario-compare-heading" className="text-base font-semibold text-text-heading">
          {t('intel.scenario.title')}
        </h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-text-muted">
          {t('intel.scenario.description')}
        </p>
      </div>

      {products.length === 0 ? (
        <p className="mt-4 rounded-md bg-surface-muted px-3 py-2 text-sm text-text-muted">
          {t('intel.scenario.noProducts')}
        </p>
      ) : (
        <>
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_10rem_auto] sm:items-end"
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
            <div>
              <label htmlFor="scenario-units" className="mb-1 block text-sm font-medium text-text-body">
                {t('intel.scenario.additionalUnits')}
              </label>
              <input
                id="scenario-units"
                type="number"
                required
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
            <Button
              type="submit"
              variant="dark"
              size="md"
              disabled={isViewer || busy || !selectedProductId || !Number.isSafeInteger(Number(units)) || Number(units) <= 0}
              isLoading={busy}
            >
              {t('intel.scenario.compare')}
            </Button>
          </form>
          <p className="mt-3 text-xs leading-5 text-text-muted">{t('intel.scenario.assumption')}</p>
          <p className="mt-2 text-xs leading-5 text-warning-text">{t('intel.scenario.freshnessNote')}</p>
          {isViewer && <p className="mt-2 text-sm text-warning-text">{t('intel.scenario.viewerNotice')}</p>}
          {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p>}

          {result && delta && (
            <div className="mt-4" role="status" aria-live="polite">
              <div className="grid gap-3 md:grid-cols-2">
                {[
                  {
                    title: t('intel.scenario.base'),
                    actions: plan.summary.actionsProposed,
                    risk: plan.summary.totalInventoryValueAtRiskCents,
                  },
                  {
                    title: t('intel.scenario.alternative'),
                    actions: result.scenarioPlan.summary.actionsProposed,
                    risk: result.scenarioPlan.summary.totalInventoryValueAtRiskCents,
                  },
                ].map(scenario => (
                  <div key={scenario.title} className="rounded-md border border-border-default p-3">
                    <h3 className="text-sm font-semibold text-text-heading">{scenario.title}</h3>
                    <dl className="mt-2 space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-text-muted">{t('intel.scenario.proposedActions')}</dt>
                        <dd className="font-semibold tabular-nums text-text-heading">{formatDashboardInteger(scenario.actions, locale)}</dd>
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
              <p className="mt-3 rounded-md border border-warning/30 bg-warning-bg px-3 py-2 text-xs leading-5 text-warning-text">
                {t('intel.scenario.nonPersistent')}
              </p>
              <p className="mt-2 text-xs text-text-muted">
                {t('intel.scenario.change')}: {delta.actionsProposed > 0 ? '+' : ''}{formatDashboardInteger(delta.actionsProposed, locale)} {t('intel.scenario.proposedActions').toLowerCase()}
                {' · '}{t('intel.scenario.bookValueAtRisk')}: {delta.inventoryValueAtRiskCents > 0 ? '+' : ''}{copy.formatMoney(delta.inventoryValueAtRiskCents)}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
