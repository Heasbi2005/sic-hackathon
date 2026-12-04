import React, { useEffect, useState } from 'react';
import { brandConfig } from '../../config/brand';
import { getPlanByKey } from '../../config/plans';
import { useLocale } from '../../context/LocaleContext';
import { apiFetch } from '../../services/api';
import { Button, Card, CardContent, CardHeader, CardTitle } from '../ui';

interface UsagePayload {
  plan: string;
  enforcementEnabled: boolean;
  users: { used: number; limit: number | null };
  invoices: { used: number; limit: number | null };
}

function Bar({ used, limit }: { used: number; limit: number | null }) {
  const ratio = limit === null || limit === 0 ? 0 : Math.min(1, used / limit);
  const warning = limit !== null && ratio >= 0.8;
  const widthClass =
    ratio >= 1
      ? 'w-full'
      : ratio >= 0.8
        ? 'w-4/5'
        : ratio >= 0.5
          ? 'w-1/2'
          : ratio >= 0.25
            ? 'w-1/4'
            : ratio > 0
              ? 'w-1/12'
              : 'w-0';
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
      <div className={`h-full ${widthClass} ${warning ? 'bg-warning' : 'bg-brand-600'}`} />
    </div>
  );
}

export const PlanUsagePanel: React.FC = () => {
  const { locale, t } = useLocale();
  const [usage, setUsage] = useState<UsagePayload | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch('/api/billing/usage');
      if (!res.ok) return;
      setUsage(await res.json());
    })();
  }, []);

  const plan = getPlanByKey(usage?.plan);
  const contact = brandConfig.contact.email;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('plan.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm font-semibold text-text-heading">{plan?.displayName[locale] || usage?.plan}</p>
        {!usage?.enforcementEnabled && <p className="text-xs text-text-muted">{t('plan.enforcementOff')}</p>}
        {usage && (
          <>
            <UsageRow label={t('plan.users')} used={usage.users.used} limit={usage.users.limit} warningLabel={t('plan.warning')} />
            <UsageRow label={t('plan.invoices')} used={usage.invoices.used} limit={usage.invoices.limit} warningLabel={t('plan.warning')} />
          </>
        )}
        {contact && (
          <Button variant="outline" onClick={() => { window.location.href = `mailto:${contact}`; }}>
            {t('plan.contact')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

function UsageRow({ label, used, limit, warningLabel }: { label: string; used: number; limit: number | null; warningLabel: string }) {
  const ratio = limit === null || limit === 0 ? 0 : used / limit;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-text-muted">
        <span>{label}</span>
        <span className="tabular-nums ltr-isolate">{used} / {limit === null ? '∞' : limit}</span>
      </div>
      <Bar used={used} limit={limit} />
      {limit !== null && ratio >= 0.8 && <p className="text-xs text-warning-text">{warningLabel}</p>}
    </div>
  );
}
