import React from 'react';

export type StatusDotTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

interface StatusDotProps {
  tone?: StatusDotTone;
  label: string;
  className?: string;
}

const DOT_TONES: Record<StatusDotTone, string> = {
  neutral: 'bg-text-subtle',
  success: 'bg-success',
  warning: 'bg-accent-yellow',
  danger: 'bg-danger',
  info: 'bg-info',
};

const TEXT_TONES: Record<StatusDotTone, string> = {
  neutral: 'text-text-muted',
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
  info: 'text-info-text',
};

/**
 * Compact status indicator: small colored dot + plain text (no heavy filled pills).
 */
export const StatusDot: React.FC<StatusDotProps> = ({
  tone = 'neutral',
  label,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${TEXT_TONES[tone]} ${className}`}>
    <span className={`size-1.5 shrink-0 rounded-full ${DOT_TONES[tone]}`} aria-hidden="true" />
    <span>{label}</span>
  </span>
);
