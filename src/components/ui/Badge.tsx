import React from 'react';

export type BadgeVariant = 'success' | 'warning' | 'error' | 'danger' | 'info' | 'brand' | 'neutral';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: React.ReactNode;
  icon?: React.ReactNode;
}

const variantStyles: Record<BadgeVariant, string> = {
  success: 'bg-success-bg text-success-text border-success/25',
  warning: 'bg-warning-bg text-warning-text border-warning/40',
  error: 'bg-danger-bg text-danger-text border-danger/25',
  danger: 'bg-danger-bg text-danger-text border-danger/25',
  info: 'bg-info-bg text-info-text border-info/25',
  brand: 'bg-brand-50 text-brand-700 border-brand-500/25',
  neutral: 'bg-surface-muted text-text-body border-border-default',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  children,
  icon,
  className = '',
  ...props
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap border ${variantStyles[variant]} ${className}`}
      {...props}
    >
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      <span>{children}</span>
    </span>
  );
};
