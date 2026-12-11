import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import type { DataCoverageItem } from '../../../server/analytics/types';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { Badge } from '../ui';

export interface DataCoverageNoticeProps {
  coverage: DataCoverageItem[];
  copy: DashboardCopy;
}

export const DataCoverageNotice: React.FC<DataCoverageNoticeProps> = ({ coverage, copy }) => {
  const [expanded, setExpanded] = useState(false);

  const issueItems = coverage.filter(
    c =>
      c.code === 'missing_historical_costs' ||
      c.code === 'unconfigured_opening_balance' ||
      c.code === 'incomplete_payment_data' ||
      c.code === 'uncategorized_expenses' ||
      c.code === 'negative_stock_items' ||
      c.code === 'missing_product_prices_or_costs'
  );

  return (
    <section
      data-ai-section="data-coverage"
      data-ai-title={copy.sections.coverageTitle}
      className="rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs"
    >
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-start transition-colors duration-150 hover:bg-surface-muted/40"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-info" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-text-heading">
                {copy.sections.coverageTitle}
              </h2>
              {issueItems.length > 0 ? (
                <Badge variant="warning">
                  <span className="ltr-isolate">{issueItems.length}</span>{' '}
                  {copy.ar ? 'ملاحظات بيانات' : 'data notices'}
                </Badge>
              ) : (
                <Badge variant="success">
                  {copy.ar ? 'تطابق محاسبي سليم' : 'Reconciled'}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-text-muted">{copy.sections.coverageSub}</p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
        )}
      </button>

      {expanded && (
        <div className="border-t-2 border-border-dash-divider px-5 py-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {coverage.map(item => {
              const info = copy.coverageCopy(item);
              const badgeVariant =
                item.status === 'unavailable'
                  ? 'danger'
                  : item.status === 'partial'
                    ? 'warning'
                    : 'success';
              const statusLabel =
                item.status === 'unavailable'
                  ? copy.ar
                    ? 'غير متاح'
                    : 'Unavailable'
                  : item.status === 'partial'
                    ? copy.ar
                      ? 'تغطية جزئية / نطاق محدد'
                      : 'Scoped / Partial'
                    : copy.ar
                      ? 'مكتمل'
                      : 'Complete';
              return (
                <div
                  key={item.id}
                  className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-heading">{info.title}</span>
                    <Badge variant={badgeVariant}>{statusLabel}</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-text-muted">{info.detail}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
