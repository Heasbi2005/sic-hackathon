import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Button } from './Button';

interface PageContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Fill a parent drawer without the default page padding. */
  flush?: boolean;
}

export const PageContainer: React.FC<PageContainerProps> = ({
  children,
  className = '',
  flush = false,
  ...props
}) => {
  const { dir } = useLocale();
  return (
    <div
      className={
        flush
          ? `flex h-full min-h-0 flex-col gap-3 overflow-hidden ${className}`
          : `flex flex-col gap-6 pb-12 ${className}`
      }
      dir={dir}
      {...props}
    >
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
  /** Secondary actions rendered inside a single "More" (...) menu. */
  secondaryActions?: PageHeaderSecondaryAction[];
  /** Custom action slot (used alongside or instead of primary/secondary). */
  actions?: React.ReactNode;
  /** Optional tabs row below the title bar. */
  tabs?: PageHeaderTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  tabVariant?: 'pill' | 'underline';
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  description,
  badge,
  primaryAction,
  secondaryActions,
  actions,
  tabs,
  activeTab,
  onTabChange,
  tabVariant = 'pill',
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

  const menuSecondaries = secondaryActions && secondaryActions.length > 0 ? secondaryActions : [];

  return (
    <header className="flex flex-col gap-4 border-b border-border-default pb-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 text-start">
          <h1 className="flex flex-wrap items-center gap-3 text-2xl sm:text-[28px] font-bold leading-tight text-text-heading">
            <span className="truncate">{title}</span>
            {badge && <span className="shrink-0">{badge}</span>}
          </h1>
          {effectiveSubtitle && (
            <p className="mt-1 truncate text-base text-text-muted">{effectiveSubtitle}</p>
          )}
        </div>

        {(primaryAction || menuSecondaries.length > 0 || actions) && (
          <div className="flex flex-wrap items-center gap-2 md:shrink-0">
            {primaryAction}
            {menuSecondaries.length > 0 && (
              <div ref={menuRef} className="relative">
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  aria-haspopup="menu"
                  aria-expanded={overflowOpen}
                  aria-label={t('pageHeader.moreActions')}
                  onClick={() => setOverflowOpen(prev => !prev)}
                  icon={<MoreHorizontal className="size-5" />}
                >
                  {t('pageHeader.moreActions')}
                </Button>
                {overflowOpen && (
                  <div
                    role="menu"
                    className="absolute top-full end-0 z-40 mt-2 min-w-48 rounded-lg border border-border-default bg-surface-card p-1.5 shadow-md transition-opacity duration-150"
                  >
                    {menuSecondaries.map(act => (
                      <button
                        key={act.id}
                        type="button"
                        role="menuitem"
                        disabled={act.disabled || act.loading}
                        onClick={() => {
                          setOverflowOpen(false);
                          act.onClick();
                        }}
                        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-[15px] font-medium text-text-body transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading disabled:opacity-50"
                      >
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
          className={`flex items-center overflow-x-auto ${
            tabVariant === 'underline' ? 'gap-6 border-t border-border-default pt-1' : 'gap-2 pt-1'
          }`}
        >
          {tabs.map(tab => {
            const isActive = activeTab === tab.id;
            const isUnderline = tabVariant === 'underline';
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange?.(tab.id)}
                className={
                  isUnderline
                    ? `inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-1 text-[15px] transition-colors duration-150 ${
                        isActive
                          ? 'border-text-heading font-semibold text-text-heading'
                          : 'border-transparent font-medium text-text-muted hover:text-text-heading'
                      }`
                    : `inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-md px-4 text-[15px] font-medium transition-colors duration-150 ${
                        isActive
                          ? 'bg-brand-50 text-brand-700 font-semibold'
                          : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                      }`
                }
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={
                      isUnderline
                        ? 'rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium tabular-nums text-text-muted ltr-isolate'
                        : 'text-xs font-semibold tabular-nums text-text-muted ltr-isolate'
                    }
                  >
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
