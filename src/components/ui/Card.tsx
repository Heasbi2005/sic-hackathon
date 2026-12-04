import React from 'react';

export type CardVariant = 'default' | 'cream' | 'dark' | 'flat';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  noPadding?: boolean;
  variant?: CardVariant;
}

const variantStyles: Record<CardVariant, string> = {
  default: 'bg-surface-card border border-border-default shadow-xs text-text-body',
  cream: 'bg-surface-cream border border-border-default shadow-xs text-text-body',
  dark: 'bg-surface-dark border border-border-dark shadow-md text-text-on-dark',
  flat: 'bg-surface-card border border-border-default shadow-none text-text-body',
};

export const Card: React.FC<CardProps> = ({
  children,
  noPadding = false,
  variant = 'default',
  className = '',
  ...props
}) => (
  <div
    className={`rounded-lg ${variantStyles[variant]} ${noPadding ? '' : 'p-5'} ${className}`}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  ...props
}) => <div className={`flex items-center justify-between gap-3 pb-3 border-b border-border-default ${className}`} {...props} />;

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className = '',
  ...props
}) => <h3 className={`text-sm font-bold text-text-heading ${className}`} {...props} />;

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  ...props
}) => <div className={`pt-4 ${className}`} {...props} />;
