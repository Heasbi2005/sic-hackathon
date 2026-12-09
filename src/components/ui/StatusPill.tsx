import React from 'react';
import { useLocale } from '../../context/LocaleContext';
import { sharedComponentsCopy } from '../../i18n/assistantPagesCopy';

export type StatusPillTone = 'confirmed' | 'closed' | 'pending' | 'cancelled' | 'draft';

export interface StatusPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: StatusPillTone;
  label?: string;
  showDot?: boolean;
}

const statusClasses: Record<StatusPillTone, string> = {
  confirmed: 'bg-surface-muted text-text-body',
  closed: 'bg-success-bg text-success-text',
  pending: 'bg-warning-bg text-warning-text',
  cancelled: 'bg-danger-bg text-danger-text',
  draft: 'bg-surface-muted text-text-muted',
};

/**
 * Compact semantic status text badge.
 */
export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  label,
  className = '',
  children,
  ...props
}) => {
  const { locale } = useLocale();
  const labels = sharedComponentsCopy(locale).statusPill;
  const defaultLabel = labels[status];
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${statusClasses[status]} ${className}`}
      {...props}
    >
      <span>{children ?? label ?? defaultLabel}</span>
    </span>
  );
};