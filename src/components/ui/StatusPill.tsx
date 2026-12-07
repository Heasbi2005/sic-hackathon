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
    classes: 'text-info-text',
    dot: 'bg-info',
  },
  closed: {
    defaultLabel: 'مغلق',
    classes: 'text-success-text',
    dot: 'bg-success',
  },
  pending: {
    defaultLabel: 'قيد المراجعة',
    classes: 'text-warning-text',
    dot: 'bg-warning-text',
  },
  cancelled: {
    defaultLabel: 'ملغي',
    classes: 'text-danger-text',
    dot: 'bg-danger',
  },
  draft: {
    defaultLabel: 'مسودة',
    classes: 'text-text-muted',
    dot: 'bg-text-muted',
  },
};

/**
 * Compact semantic status pill (e.g. Confirmed light blue, Closed light green).
 */
export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  label,
  showDot = false,
  className = '',
  children,
  ...props
}) => {
  const cfg = statusConfig[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${cfg.classes} ${className}`}
      {...props}
    >
      {showDot && <span aria-hidden="true" className={`size-1.5 rounded-full shrink-0 ${cfg.dot}`} />}
      <span>{children ?? label ?? cfg.defaultLabel}</span>
    </span>
  );
};
