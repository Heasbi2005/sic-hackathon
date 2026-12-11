import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, Info } from 'lucide-react';
import type { OwnerAlert } from '../../../server/analytics/types';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { Badge } from '../ui';

type DomainFilter = 'all' | 'financial' | 'debt' | 'inventory';

export interface OwnerAlertsSectionProps {
  alerts: OwnerAlert[];
  currency: string;
  copy: DashboardCopy;
  onNavigate: (path: string) => void;
}

export const OwnerAlertsSection: React.FC<OwnerAlertsSectionProps> = ({
  alerts,
  currency,
  copy,
  onNavigate,
}) => {
  const [domain, setDomain] = useState<DomainFilter>('all');

  const filtered = useMemo(() => {
    return alerts.filter(a => {
      if (domain === 'all') return true;
      if (domain === 'debt') return a.domain === 'receivables' || a.domain === 'payables';
      return a.domain === domain;
    });
  }, [alerts, domain]);

  const counts = useMemo(
    () => ({
      all: alerts.length,
      financial: alerts.filter(a => a.domain === 'financial').length,
      debt: alerts.filter(a => a.domain === 'receivables' || a.domain === 'payables').length,
      inventory: alerts.filter(a => a.domain === 'inventory').length,
    }),
    [alerts]
  );

  return (
    <section
      data-ai-section="needs-attention"
      data-ai-title={copy.sections.alertsTitle}
      className="flex flex-col rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border-dash-divider px-5 py-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-text-heading">
            {copy.sections.alertsTitle}
          </h2>
          {alerts.length > 0 && (
            <Badge variant={alerts.some(a => a.severity === 'critical') ? 'danger' : 'warning'}>
              <span className="ltr-isolate">{alerts.length}</span>
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={copy.sections.alertsTitle}>
          {(
            [
              ['all', copy.sections.alertDomainAll, counts.all],
              ['financial', copy.sections.alertDomainFinancial, counts.financial],
              ['debt', copy.sections.alertDomainReceivables, counts.debt],
              ['inventory', copy.sections.alertDomainInventory, counts.inventory],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={domain === key}
              onClick={() => setDomain(key)}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                domain === key
                  ? 'bg-surface-muted font-semibold text-text-heading'
                  : 'text-text-muted hover:bg-surface-muted/60 hover:text-text-heading'
              }`}
            >
              <span>{label}</span>
              <span className="tabular-nums ltr-isolate text-text-muted">({count})</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-text-muted">
          <CheckCircle2 aria-hidden="true" className="size-4 text-success" />
          <span>{copy.sections.alertsEmpty}</span>
        </div>
      ) : (
        <ul className="divide-y-2 divide-border-dash-divider">
          {filtered.slice(0, 8).map(alert => {
            const text = copy.alertCopy(alert, currency);
            const Icon =
              alert.severity === 'critical'
                ? AlertCircle
                : alert.severity === 'warning'
                  ? AlertTriangle
                  : Info;
            const iconClass =
              alert.severity === 'critical'
                ? 'text-danger'
                : alert.severity === 'warning'
                  ? 'text-warning-text'
                  : 'text-info';
            const badgeVariant =
              alert.severity === 'critical'
                ? 'danger'
                : alert.severity === 'warning'
                  ? 'warning'
                  : 'info';
            const sevLabel =
              alert.severity === 'critical'
                ? copy.ar
                  ? 'عاجل'
                  : 'Critical'
                : alert.severity === 'warning'
                  ? copy.ar
                    ? 'تنبيه'
                    : 'Warning'
                  : copy.ar
                    ? 'متابعة'
                    : 'Advisory';

            return (
              <li
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-surface-muted/40"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${iconClass}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-text-heading">{text.title}</span>
                      <Badge variant={badgeVariant}>{sevLabel}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-text-muted">{text.reason}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(alert.href)}
                  className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md border-2 border-border-dash-inner bg-surface-card px-3 py-1.5 text-xs font-semibold text-text-heading transition-colors duration-150 hover:border-border-dash-hover hover:bg-surface-muted"
                >
                  <span>{text.actionLabel}</span>
                  <ArrowUpRight aria-hidden="true" className="size-3.5 rtl-flip" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
