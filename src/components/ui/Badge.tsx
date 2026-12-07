import React from 'react';

export type BadgeVariant = 'success' | 'warning' | 'error' | 'danger' | 'info' | 'brand' | 'neutral';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: React.ReactNode;
  icon?: React.ReactNode;
}

const variantStyles: Record<BadgeVariant, string> = {
  success: 'bg-success-bg text-success-text',
  warning: 'bg-warning-bg text-warning-text',
  error: 'bg-danger-bg text-danger-text',
  danger: 'bg-danger-bg text-danger-text',
  info: 'bg-surface-muted text-text-body',
  brand: 'bg-brand-50 text-brand-700',
  neutral: 'bg-surface-muted text-text-muted',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  children,
  className = '',
  ...props
}) => {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${variantStyles[variant]} ${className}`}
      {...props}
    >
      <span>{children}</span>
    </span>
  );
};
