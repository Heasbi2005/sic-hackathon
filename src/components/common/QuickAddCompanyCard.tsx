import React, { useState, useEffect, useRef } from 'react';
import { Building2, Plus, Check, X, ChevronUp } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { useLocale } from '../../context/LocaleContext';
import { companyComponentsCopy } from '../../i18n/companyComponentsCopy';
import { Button, Input } from '../ui';

export interface QuickAddCompanyCardProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (company: any) => void;
  initialName?: string;
  className?: string;
  title?: string;
  autoFocus?: boolean;
}

export const QuickAddCompanyCard: React.FC<QuickAddCompanyCardProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialName = '',
  className = '',
  title,
  autoFocus = true,
}) => {
  const { addCompany, createCompany, showToast } = useInventory();
  const { locale, t } = useLocale();
  const cc = companyComponentsCopy(locale);
  const resolvedTitle = title ?? cc.quickAddDefaultTitle;
  const companyCreator = createCompany || addCompany;

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const { dir } = useLocale();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Sync initialName when opening or initialName changes
  useEffect(() => {
    if (isOpen) {
      if (initialName) {
        setName(initialName);
      }
      if (autoFocus) {
        const timer = setTimeout(() => {
          nameInputRef.current?.focus();
          cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
        return () => clearTimeout(timer);
      }
    } else {
      // Reset state when closed
      setName('');
      setContactPerson('');
      setPhone('');
      setNotes('');
      setShowOptional(false);
      setIsSubmitting(false);
    }
  }, [isOpen, initialName, autoFocus]);

  // Handle ESC key to dismiss
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCancel = () => {
    setName('');
    setContactPerson('');
    setPhone('');
    setNotes('');
    setShowOptional(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast(cc.errName, 'error');
      nameInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await companyCreator({
        name: trimmedName,
        contactPerson: contactPerson.trim() || undefined,
        phone: phone.trim() || undefined,
        notes: notes.trim() || undefined,
        active: true,
      });

      if (res && res.success && res.company) {
        // Success: callback & close
        onSuccess?.(res.company);
        handleCancel();
      } else if (res && !res.success) {
        // Error toast is already triggered by context, or fallback:
        if (res.error) {
          showToast(res.error, 'error');
        }
      }
    } catch (err: any) {
      console.error('Error saving company:', err);
      showToast(cc.errSave, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={cardRef}
      dir={dir}
      className={`bg-surface-card border border-border-default rounded-lg p-4 shadow-xs mb-4 transition-all duration-200 animate-in fade-in slide-in-from-top-2 ${className}`}
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-default">
        <div className="flex items-center gap-2">
          <div className="size-7 rounded-md bg-brand-50 border border-brand-500/20 flex items-center justify-center text-brand-600 shrink-0">
            <Building2 className="size-4 stroke-[2]" />
          </div>
          <h3 className="font-bold text-sm text-text-heading">{resolvedTitle}</h3>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          disabled={isSubmitting}
          className="size-7 rounded-md text-text-muted hover:text-text-heading hover:bg-surface-muted flex items-center justify-center transition-colors cursor-pointer"
          title={cc.cancelCloseTitle}
          aria-label={cc.cancelCloseAria}
        >
          <X className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-0">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1 min-w-0 text-start">
            <label
              htmlFor="quick-add-company-name"
              className="block text-xs font-bold text-text-body mb-1.5"
            >
              {cc.labelName} <span className="text-danger font-bold">*</span>
            </label>
            <Input
              id="quick-add-company-name"
              ref={nameInputRef}
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={cc.namePlaceholder}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmitting || !name.trim()}
              isLoading={isSubmitting}
              icon={<Check className="size-4 stroke-[2.5]" />}
            >
              {isSubmitting ? cc.saving : cc.saveCompany}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={handleCancel}
              disabled={isSubmitting}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>

        <div className="mt-2.5 text-start">
          <button
            type="button"
            onClick={() => setShowOptional(prev => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 py-1 transition-colors cursor-pointer select-none"
          >
            {showOptional ? (
              <>
                <ChevronUp className="size-3.5" />
                <span>{cc.hideOptional}</span>
              </>
            ) : (
              <>
                <Plus className="size-3.5" />
                <span>{cc.showOptional}</span>
              </>
            )}
          </button>

          {showOptional && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 pt-3 border-t border-border-default animate-in fade-in duration-150">
              <Input
                id="quick-add-company-contact"
                label={cc.labelContact}
                type="text"
                value={contactPerson}
                onChange={e => setContactPerson(e.target.value)}
                placeholder={cc.contactPlaceholder}
              />
              <Input
                id="quick-add-company-phone"
                label={cc.labelPhone}
                type="tel"
                dir="ltr"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="ltr-isolate text-start"
              />
              <Input
                id="quick-add-company-notes"
                label={cc.labelNotes}
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder={cc.notesPlaceholder}
              />
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
