import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from './Button';

export type ConfirmTone = 'danger' | 'warning' | 'brand';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  isLoading?: boolean;
  loadingText?: string;
}

const toneStyles: Record<ConfirmTone, { icon: string; button: 'danger' | 'primary' }> = {
  danger: { icon: 'bg-[#FDF0F0] text-[#C94242] border-[#F9D6D6]', button: 'danger' },
  warning: { icon: 'bg-[#FDF6E9] text-[#946619] border-[#F8E5C4]', button: 'primary' },
  brand: { icon: 'bg-[#EEF0FF] text-[#5148D8] border-[#DCE0FA]', button: 'primary' },
};

/**
 * One confirmation dialog for every destructive or irreversible action.
 * Keeps the message, tone and loading state consistent across the app.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText = 'تأكيد',
  cancelText = 'إلغاء',
  tone = 'danger',
  isLoading = false,
  loadingText = 'جارٍ التنفيذ...',
}) => {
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

  const styles = toneStyles[tone];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#151D3B]/40 p-4 backdrop-blur-xs animate-in fade-in duration-150"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={isLoading}
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={event => {
        if (event.key === 'Escape' && !isLoading) {
          event.preventDefault();
          onClose();
        }
        if (event.key !== 'Tab') return;
        const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || []);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
          event.preventDefault(); first.focus();
        }
      }}
      onMouseDown={event => {
        if (event.target === event.currentTarget && !isLoading) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-[#DDE3F0] bg-white shadow-xl animate-in zoom-in-95 duration-150">
        <div className="flex items-start gap-3 p-5 pb-4">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${styles.icon}`}>
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h2 id={titleId} className="text-base font-bold text-[#151D3B]">
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                disabled={isLoading}
                aria-label="إغلاق النافذة"
                className="rounded-lg p-1 text-[#69738D] transition-colors hover:bg-[#F5F6FA] hover:text-[#151D3B] cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div id={descriptionId} className="mt-1 text-sm leading-relaxed text-[#69738D]">{description}</div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
          <Button variant="secondary" size="md" onClick={onClose} disabled={isLoading}>
            {cancelText}
          </Button>
          <Button
            variant={styles.button}
            size="md"
            onClick={onConfirm}
            isLoading={isLoading}
          >
            {isLoading ? loadingText : confirmText}
          </Button>
        </div>
      </div>
    </div>
  );
};
