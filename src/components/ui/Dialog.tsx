import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: DialogSize;
  closeDisabled?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

const sizeClasses: Record<DialogSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

/**
 * Accessible Dialog / Modal primitive with focus trap, Escape handling, and scroll lock.
 */
export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeDisabled = false,
  showCloseButton = true,
  className = '',
}) => {
  const { dir, t } = useLocale();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs animate-in fade-in duration-150"
      dir={dir}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descriptionId : undefined}
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={event => {
        if (event.key === 'Escape' && !closeDisabled) {
          event.preventDefault();
          onClose();
          return;
        }
        if (event.key !== 'Tab') return;
        const controls = Array.from(
          dialogRef.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'
          ) || []
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first) {
          event.preventDefault();
          return;
        }
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === dialogRef.current)
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || document.activeElement === dialogRef.current)
        ) {
          event.preventDefault();
          first.focus();
        }
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget && !closeDisabled) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full ${sizeClasses[size]} max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-xl border border-border-default bg-surface-card shadow-lg animate-in zoom-in-95 duration-150 ${className}`}
      >
        {(title || showCloseButton) && (
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-border-default shrink-0">
            <div className="min-w-0 flex-1 text-start">
              {title && (
                <h2 id={titleId} className="text-base font-bold text-text-heading">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descriptionId} className="mt-1 text-xs text-text-muted leading-relaxed">
                  {description}
                </p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                disabled={closeDisabled}
                aria-label={t('common.close', 'إغلاق')}
                className="rounded-md p-1.5 text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading cursor-pointer disabled:opacity-50 shrink-0"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 text-start">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-border-default bg-surface-muted/60 px-5 py-3.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export const Modal = Dialog;
