import React from 'react';
import { useLocale } from '../../context/LocaleContext';

interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const PageContainer: React.FC<PageContainerProps> = ({
  children,
  className = '',
  ...props
}) => {
  const { dir } = useLocale();
  return (
    <div className={`flex flex-col gap-6 pb-16 ${className}`} dir={dir} {...props}>
      {children}
    </div>
  );
};

interface PageHeaderProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  icon,
  badge,
  actions,
}) => (
  <header className="flex flex-col gap-3 sm:gap-4 md:flex-row md:items-start md:justify-between">
    <div className="min-w-0 text-start">
      <h1 className="flex flex-wrap items-center gap-2 sm:gap-2.5 text-xl sm:text-2xl font-bold leading-snug text-text-heading">
        {icon && <span className="shrink-0 text-brand-600">{icon}</span>}
        <span className="truncate max-w-[280px] sm:max-w-none">{title}</span>
        {badge && <span className="shrink-0">{badge}</span>}
      </h1>
      {description && (
        <p className="mt-1 text-xs sm:text-sm leading-relaxed text-text-muted">{description}</p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto md:shrink-0">
        {actions}
      </div>
    )}
  </header>
);
