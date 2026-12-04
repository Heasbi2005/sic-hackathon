import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';

export interface EntityDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  size?: 'md' | 'lg';
}

export const EntityDrawer: React.FC<EntityDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  size = 'md',
}) => {
  const { dir, locale } = useLocale();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const widthClass = size === 'lg' ? 'max-w-2xl' : 'max-w-lg';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-backdrop"
      dir={dir}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`relative flex h-full w-full ${widthClass} flex-col bg-surface-card shadow-lg border-s border-border-default`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-default px-5 py-4 text-start">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-text-heading truncate">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-text-muted truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'ar' ? 'إغلاق' : 'Close'}
            className="rounded-md p-1.5 text-text-muted hover:bg-surface-muted hover:text-text-heading transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">{children}</div>

        {footer && (
          <div className="border-t border-border-default bg-surface-muted/50 px-5 py-3 flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
