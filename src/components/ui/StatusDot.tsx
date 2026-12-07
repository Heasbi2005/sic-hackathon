import React from 'react';

export type StatusDotTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

interface StatusDotProps {
  tone?: StatusDotTone;
  label: string;
  className?: string;
}

const BADGE_TONES: Record<StatusDotTone, string> = {
  neutral: 'bg-surface-muted text-text-muted',
  success: 'bg-success-bg text-success-text',
  warning: 'bg-warning-bg text-warning-text',
  danger: 'bg-danger-bg text-danger-text',
  info: 'bg-surface-muted text-text-body',
};

/**
 * Small text status badge (neutral, green, amber, red only).
 */
export const StatusDot: React.FC<StatusDotProps> = ({
  tone = 'neutral',
  label,
  className = '',
}) => (
  <span
    className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${BADGE_TONES[tone]} ${className}`}
  >
    {label}
  </span>
);
