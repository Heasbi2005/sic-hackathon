import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { CalculatorPad } from './CalculatorPad';

interface CalculatorPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  anchorEl: HTMLElement | null;
}

export const CalculatorPopover: React.FC<CalculatorPopoverProps> = ({
  isOpen,
  onClose,
  anchorEl,
}) => {
  const { dir, isRtl, t } = useLocale();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !anchorEl?.contains(target)) {
        onClose();
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, anchorEl, onClose]);

  useLayoutEffect(() => {
    if (!isOpen || !panelRef.current) return;
    const panel = panelRef.current;
    const updatePosition = () => {
      const rect = anchorEl?.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const width = Math.min(340, vw - 24);
      const top = rect ? Math.max(12, rect.bottom + 8) : 64;
      const insetInlineEnd = rect
        ? Math.min(Math.max(isRtl ? rect.left : vw - rect.right, 12), vw - width - 12)
        : 16;

      panel.style.top = `${top}px`;
      panel.style.insetInlineEnd = `${insetInlineEnd}px`;
      panel.style.width = `${width}px`;
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen, anchorEl, isRtl]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t('calc.title')}
      dir={dir}
      className="fixed z-[110] overflow-hidden rounded-xl border border-border-default bg-surface-card p-3.5 shadow-lg"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border-default pb-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-brand-600 text-text-on-brand">
            <Calculator className="size-3.5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold text-text-heading">{t('calc.title')}</p>
            <p className="text-[10px] text-text-muted">F9</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="flex size-7 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading"
        >
          <X className="size-4" />
        </button>
      </div>
      <CalculatorPad onClose={onClose} />
    </div>,
    document.body
  );
};
