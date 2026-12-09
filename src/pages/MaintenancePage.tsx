import React, { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, RotateCcw } from 'lucide-react';
import { Button, Input, PageContainer, PageHeader, StatCard } from '../components/ui';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { apiFetch } from '../services/api';
import { MAINTENANCE_CONFIRM_PHRASE, maintenanceCopy } from '../i18n/assistantPagesCopy';

type Summary = { counts: Record<string, number>; storeName: string; userCount: number };
type ResetResult = { backupName: string; backupUrl: string; after: Record<string, number>; preservedUsers: number };

const COUNT_KEYS = [
  'products',
  'companies',
  'suppliers',
  'delegates',
  'purchaseInvoices',
  'stockOutInvoices',
  'returns',
  'movements',
  'paymentVouchers',
  'inventoryAudits',
  'financialEntries',
] as const;

export const MaintenancePage: React.FC = () => {
  const { refreshData } = useInventory();
  const { currentUser } = useAuth();
  const { locale } = useLocale();
  const copy = maintenanceCopy(locale);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ResetResult | null>(null);

  useEffect(() => {
    void (async () => {
      const response = await apiFetch('/api/maintenance/summary', undefined, currentUser?.id);
      if (response.ok) setSummary(await response.json());
      else setError(copy.loadSummaryFailed);
    })();
  }, [currentUser?.id, copy.loadSummaryFailed]);

  const reset = async () => {
    if (confirmation !== MAINTENANCE_CONFIRM_PHRASE || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch(
        '/api/maintenance/clean-slate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmation }),
        },
        currentUser?.id
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || copy.resetFailed);
      setResult(body);
      setSummary(previous => (previous ? { ...previous, counts: body.after } : previous));
      setConfirmation('');
      await refreshData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : copy.resetFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer className="mx-auto max-w-4xl">
      <PageHeader
        title={copy.title}
        subtitle={copy.subtitleUsers(summary?.storeName || 'Hesabi', summary?.userCount ?? '—')}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {COUNT_KEYS.slice(0, 4).map(key => (
          <StatCard
            key={key}
            label={copy.countLabel(key)}
            value={
              typeof summary?.counts?.[key] === 'number'
                ? summary.counts[key].toLocaleString('en-US')
                : '—'
            }
          />
        ))}
      </div>

      <section className="rounded-lg border border-danger/30 bg-surface-card p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-1 size-5 shrink-0 text-danger-text" />
          <div>
            <h2 className="text-lg font-bold text-text-heading">{copy.cleanSlateHeading}</h2>
            <p className="mt-1 text-base text-text-body">{copy.cleanSlateBody}</p>
          </div>
        </div>

        <Input
          label={copy.confirmLabel}
          value={confirmation}
          onChange={event => setConfirmation(event.target.value)}
          autoComplete="off"
        />

        <Button
          type="button"
          variant="danger"
          size="md"
          onClick={() => void reset()}
          disabled={confirmation !== MAINTENANCE_CONFIRM_PHRASE || busy}
          isLoading={busy}
          icon={<RotateCcw className="size-4" />}
        >
          {busy ? copy.resetBusy : copy.resetButton}
        </Button>

        {error && (
          <p role="alert" className="text-sm font-semibold text-danger-text">
            {error}
          </p>
        )}
      </section>

      {result && (
        <section className="rounded-lg border border-success/30 bg-success-bg p-6 space-y-3">
          <h2 className="text-lg font-bold text-success-text">{copy.successHeading}</h2>
          <p className="text-base text-text-heading">
            {copy.successBody(result.preservedUsers, result.backupName)}
          </p>
          <a
            href={result.backupUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border-input bg-surface-card px-4 py-2 text-base font-semibold text-text-heading"
          >
            {copy.openBackup}
            <ExternalLink className="size-4" />
          </a>
        </section>
      )}
    </PageContainer>
  );
};