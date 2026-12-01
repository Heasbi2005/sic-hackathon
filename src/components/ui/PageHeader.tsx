import React from 'react';

interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/**
 * Standard page wrapper: one vertical rhythm (24px) for every screen.
 * Width is controlled by the app shell (<main>), never by individual pages.
 */
export const PageContainer: React.FC<PageContainerProps> = ({ children, className = '', ...props }) => (
  <div className={`flex flex-col gap-6 pb-16 ${className}`} dir="rtl" {...props}>
    {children}
  </div>
);

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Icon placed before the title. Keep it a 20px Lucide icon. */
  icon?: React.ReactNode;
  /** Optional badge or counter rendered next to the title. */
  badge?: React.ReactNode;
  /** Actions render at the start (left in RTL): secondary first, primary last. */
  actions?: React.ReactNode;
}

/**
 * Standard page header: title + one-line description on the right, actions on the left.
 * Rule: exactly one primary action per page; the rest are secondary.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({ title, description, icon, badge, actions }) => (
  <header className="flex flex-col gap-3 sm:gap-4 md:flex-row md:items-start md:justify-between">
    <div className="min-w-0">
      <h1 className="flex flex-wrap items-center gap-2 sm:gap-2.5 text-xl sm:text-2xl font-bold leading-snug tracking-tight text-[#151D3B]">
        {icon && <span className="shrink-0 text-[#5148D8]">{icon}</span>}
        <span className="truncate max-w-[280px] sm:max-w-none">{title}</span>
        {badge && <span className="shrink-0">{badge}</span>}
      </h1>
      {description && <p className="mt-1 text-xs sm:text-sm leading-relaxed text-[#69738D]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto md:shrink-0">{actions}</div>}
  </header>
);
