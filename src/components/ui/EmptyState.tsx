import React from 'react';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon,
  action,
  className = '',
}) => (
  <div className={`mx-auto flex max-w-sm flex-col items-center gap-2 px-4 py-12 text-center ${className}`}>
    {icon && (
      <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-surface-muted text-text-muted">
        {icon}
      </span>
    )}
    <p className="text-sm font-semibold text-text-heading">{title}</p>
    {description && <p className="text-xs leading-relaxed text-text-muted">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);
