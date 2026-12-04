import React, { createContext, useContext, useId } from 'react';
import { useLocale } from '../../context/LocaleContext';

interface TabsContextValue {
  value: string;
  onValueChange: (val: string) => void;
  baseId: string;
  variant: 'underline' | 'pill';
}

const TabsContext = createContext<TabsContextValue | undefined>(undefined);

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  variant?: 'underline' | 'pill';
  children: React.ReactNode;
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  value,
  onValueChange,
  variant = 'underline',
  children,
  className = '',
}) => {
  const baseId = useId();
  return (
    <TabsContext.Provider value={{ value, onValueChange, baseId, variant }}>
      <div className={className}>{children}</div>
    </TabsContext.Provider>
  );
};

export const TabsList: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...props
}) => {
  const ctx = useContext(TabsContext);
  const { isRtl } = useLocale();
  if (!ctx) throw new Error('TabsList must be used inside Tabs');

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const triggers = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')
    );
    const idx = triggers.findIndex(el => el === document.activeElement);
    if (idx === -1 || triggers.length === 0) return;

    let nextIdx = idx;
    const prevKey = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const nextKey = isRtl ? 'ArrowLeft' : 'ArrowRight';

    if (e.key === nextKey) nextIdx = (idx + 1) % triggers.length;
    else if (e.key === prevKey) nextIdx = (idx - 1 + triggers.length) % triggers.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = triggers.length - 1;
    else return;

    e.preventDefault();
    triggers[nextIdx].focus();
    triggers[nextIdx].click();
  };

  return (
    <div
      role="tablist"
      onKeyDown={handleKeyDown}
      className={`flex items-center gap-1 overflow-x-auto ${
        ctx.variant === 'underline'
          ? 'border-b border-border-default'
          : 'rounded-lg bg-surface-muted p-1'
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

export interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
}

export const TabsTrigger: React.FC<TabsTriggerProps> = ({
  value,
  children,
  className = '',
  disabled,
  ...props
}) => {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error('TabsTrigger must be used inside Tabs');
  const active = ctx.value === value;
  const tabId = `${ctx.baseId}-tab-${value}`;
  const panelId = `${ctx.baseId}-panel-${value}`;

  return (
    <button
      id={tabId}
      type="button"
      role="tab"
      aria-selected={active}
      aria-controls={panelId}
      tabIndex={active ? 0 : -1}
      disabled={disabled}
      onClick={() => ctx.onValueChange(value)}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${
        ctx.variant === 'underline'
          ? `px-4 py-2.5 border-b-2 -mb-px ${
              active
                ? 'border-brand-600 text-brand-600'
                : 'border-transparent text-text-muted hover:text-text-heading'
            }`
          : `px-3.5 py-1.5 rounded-md ${
              active
                ? 'bg-surface-card text-text-heading shadow-xs'
                : 'text-text-muted hover:text-text-heading'
            }`
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

export const TabsContent: React.FC<TabsContentProps> = ({
  value,
  children,
  className = '',
  ...props
}) => {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error('TabsContent must be used inside Tabs');
  if (ctx.value !== value) return null;

  return (
    <div
      id={`${ctx.baseId}-panel-${value}`}
      role="tabpanel"
      aria-labelledby={`${ctx.baseId}-tab-${value}`}
      className={`pt-4 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};
