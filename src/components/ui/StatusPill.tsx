import React from 'react';

export type StatusPillTone = 'confirmed' | 'closed' | 'pending' | 'cancelled' | 'draft';

export interface StatusPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: StatusPillTone;
  label?: string;
  showDot?: boolean;
}

const statusConfig: Record<StatusPillTone, { defaultLabel: string; classes: string; dot: string }> = {
  confirmed: {
    defaultLabel: 'مؤكد',
    classes: 'bg-info-bg text-info-text',
    dot: 'bg-info',
  },
  closed: {
    defaultLabel: 'مغلق',
    classes: 'bg-success-bg text-success-text',
    dot: 'bg-success',
  },
  pending: {
    defaultLabel: 'قيد المراجعة',
    classes: 'bg-warning-bg text-warning-text',
    dot: 'bg-warning-text',
  },
  cancelled: {
    defaultLabel: 'ملغي',
    classes: 'bg-danger-bg text-danger-text',
    dot: 'bg-danger',
  },
  draft: {
    defaultLabel: 'مسودة',
    classes: 'bg-surface-muted text-text-muted',
    dot: 'bg-text-muted',
  },
};

/**
 * Compact semantic status pill (e.g. Confirmed light blue, Closed light green).
 */
export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  label,
  showDot = true,
  className = '',
  children,
  ...props
}) => {
  const cfg = statusConfig[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${cfg.classes} ${className}`}
      {...props}
    >
      {showDot && <span aria-hidden="true" className={`size-1.5 rounded-full shrink-0 ${cfg.dot}`} />}
      <span>{children ?? label ?? cfg.defaultLabel}</span>
    </span>
  );
};
