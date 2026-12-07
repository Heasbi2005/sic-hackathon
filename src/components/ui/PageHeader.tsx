import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Button } from './Button';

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
    <div className={`flex flex-col gap-4 pb-10 ${className}`} dir={dir} {...props}>
      {children}
    </div>
  );
};

export interface PageHeaderSecondaryAction {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

export interface PageHeaderTab {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface PageHeaderProps {
  title: string;
  /** Optional single-line subtitle; keep concise and only when it adds real context. */
  subtitle?: string;
  /** Deprecated alias for subtitle; kept for gradual migration. */
  description?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  /** Primary action placed on the start side of the action group. */
  primaryAction?: React.ReactNode;
  /** Secondary actions rendered as compact buttons + overflow menu when >2. */
  secondaryActions?: PageHeaderSecondaryAction[];
  /** Custom action slot (used alongside or instead of primary/secondary). */
  actions?: React.ReactNode;
  /** Optional tabs row below the title bar. */
  tabs?: PageHeaderTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  description,
  icon,
  badge,
  primaryAction,
  secondaryActions,
  actions,
  tabs,
  activeTab,
  onTabChange,
}) => {
  const { t } = useLocale();
  const [overflowOpen, setOverflowOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const effectiveSubtitle = subtitle ?? description;

  useEffect(() => {
    if (!overflowOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOverflowOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverflowOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [overflowOpen]);

  const inlineSecondaries = secondaryActions && secondaryActions.length <= 2 ? secondaryActions : [];
  const overflowSecondaries = secondaryActions && secondaryActions.length > 2 ? secondaryActions : [];

  return (
    <header className="flex flex-col gap-3 border-b border-border-default pb-3">
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 text-start">
          <h1 className="flex flex-wrap items-center gap-2 text-[21px] font-semibold leading-tight text-text-heading">
            {icon && <span className="shrink-0 text-brand-600">{icon}</span>}
            <span className="truncate">{title}</span>
            {badge && <span className="shrink-0">{badge}</span>}
          </h1>
          {effectiveSubtitle && (
            <p className="mt-0.5 truncate text-xs text-text-muted">{effectiveSubtitle}</p>
          )}
        </div>

        {(primaryAction || (secondaryActions && secondaryActions.length > 0) || actions) && (
          <div className="flex flex-wrap items-center gap-2 md:shrink-0">
            {primaryAction}
            {inlineSecondaries.map(act => (
              <Button
                key={act.id}
                type="button"
                variant="secondary"
                size="sm"
                onClick={act.onClick}
                disabled={act.disabled}
                isLoading={act.loading}
                icon={act.icon}
              >
                {act.label}
              </Button>
            ))}
            {overflowSecondaries.length > 0 && (
              <div ref={menuRef} className="relative">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-haspopup="menu"
                  aria-expanded={overflowOpen}
                  aria-label={t('pageHeader.moreActions')}
                  onClick={() => setOverflowOpen(prev => !prev)}
                  icon={<MoreHorizontal className="size-4" />}
                >
                  {t('pageHeader.moreActions')}
                </Button>
                {overflowOpen && (
                  <div
                    role="menu"
                    className="absolute top-full end-0 z-40 mt-1.5 min-w-44 rounded-lg border border-border-default bg-surface-card p-1 shadow-md"
                  >
                    {overflowSecondaries.map(act => (
                      <button
                        key={act.id}
                        type="button"
                        role="menuitem"
                        disabled={act.disabled}
                        onClick={() => {
                          setOverflowOpen(false);
                          act.onClick();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading disabled:opacity-50"
                      >
                        {act.icon && <span className="shrink-0 text-text-muted">{act.icon}</span>}
                        <span className="truncate">{act.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {actions}
          </div>
        )}
      </div>

      {tabs && tabs.length > 0 && (
        <nav
          role="tablist"
          aria-label={title}
          className="flex items-center gap-1 overflow-x-auto pt-0.5"
        >
          {tabs.map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange?.(tab.id)}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-text-muted ltr-isolate">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
};
