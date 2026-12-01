import React from 'react';
import { Calculator, X } from 'lucide-react';
import { CalculatorPad } from './CalculatorPad';

interface QuickCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Compact general-purpose calculator shell.
 * Slides up from the bottom on mobile (thumb zone) and centers on desktop.
 */
export const QuickCalculatorModal: React.FC<QuickCalculatorModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-xs animate-in fade-in duration-150 sm:items-center sm:p-4"
      dir="rtl"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl animate-in slide-in-from-bottom-2 duration-150 sm:rounded-2xl sm:slide-in-from-bottom-0"
        role="dialog"
        aria-modal="true"
        aria-label="حاسبة سريعة"
      >
        <header className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Calculator className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">حاسبة سريعة</h3>
              <p className="text-[10px] text-slate-500">جمع، طرح، ضرب وقسمة</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق الحاسبة"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <CalculatorPad onClose={onClose} />
        </div>
      </div>
    </div>
  );
};
