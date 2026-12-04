import React from 'react';

export interface FormSectionProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const FormSection: React.FC<FormSectionProps> = ({
  title,
  description,
  actions,
  children,
  className = '',
}) => (
  <section
    className={`rounded-lg border border-border-default bg-surface-card p-4 sm:p-5 shadow-xs ${className}`}
  >
    <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-border-default pb-3 text-start">
      <div>
        <h2 className="text-sm font-bold text-text-heading">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-text-muted">{description}</p>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
    <div className="space-y-4">{children}</div>
  </section>
);
