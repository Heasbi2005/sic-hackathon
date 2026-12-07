import React from 'react';

export type StatusPillTone = 'confirmed' | 'closed' | 'pending' | 'cancelled' | 'draft';

export interface StatusPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: StatusPillTone;
  label?: string;
  showDot?: boolean;
}

const statusConfig: Record<StatusPillTone, { defaultLabel: string; classes: string }> = {
  confirmed: {
    defaultLabel: 'مؤكد',
    classes: 'bg-surface-muted text-text-body',
  },
  closed: {
    defaultLabel: 'مغلق',
    classes: 'bg-success-bg text-success-text',
  },
  pending: {
    defaultLabel: 'قيد المراجعة',
    classes: 'bg-warning-bg text-warning-text',
  },
  cancelled: {
    defaultLabel: 'ملغي',
    classes: 'bg-danger-bg text-danger-text',
  },
  draft: {
    defaultLabel: 'مسودة',
    classes: 'bg-surface-muted text-text-muted',
  },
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
  const cfg = statusConfig[status];
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${cfg.classes} ${className}`}
      {...props}
    >
      <span>{children ?? label ?? cfg.defaultLabel}</span>
    </span>
  );
};
