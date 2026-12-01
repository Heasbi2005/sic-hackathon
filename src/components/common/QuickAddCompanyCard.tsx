import React, { useState, useEffect, useRef } from 'react';
import { Building2, Plus, Check, X, ChevronUp, Loader2 } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';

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
  title = 'إضافة شركة / مورد جديد',
  autoFocus = true,
}) => {
  const { addCompany, createCompany, showToast } = useInventory();
  const companyCreator = createCompany || addCompany;

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [showOptional, setShowOptional] = useState(false);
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
      showToast('يرجى كتابة اسم الشركة / المورد', 'error');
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
      showToast('حدث خطأ أثناء حفظ الشركة', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={cardRef}
      dir="rtl"
      className={`bg-white border border-slate-200 rounded-xl p-4 shadow-xs mb-4 transition-all duration-200 animate-in fade-in slide-in-from-top-2 ${className}`}
    >
      {/* Light, Clean Header - No dark bg-slate-900 */}
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100/60 flex items-center justify-center text-indigo-600 shrink-0">
            <Building2 className="w-4 h-4 stroke-[2]" />
          </div>
          <h3 className="font-bold text-sm text-slate-800">
            {title}
          </h3>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          disabled={isSubmitting}
          className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          title="إلغاء وإغلاق"
          aria-label="إلغاء وإغلاق"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-0">
        {/* Fast Entry Row (السطر الأساسي) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="quick-add-company-name"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              اسم الشركة / المورد <span className="text-rose-500 font-bold">*</span>
            </label>
            <input
              id="quick-add-company-name"
              ref={nameInputRef}
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="مثال: شركة عبور لاند أو إيديتا"
              className="w-full h-10 px-3.5 bg-white rounded-lg border border-slate-300 text-slate-900 text-base md:text-sm font-medium outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/15 transition-all placeholder:text-slate-400"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="flex-1 sm:flex-none h-10 px-5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-medium text-sm transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>حفظ الشركة</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              disabled={isSubmitting}
              className="h-10 px-4 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-600 hover:text-slate-800 rounded-lg font-medium text-sm transition-all cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>

        {/* Progressive Disclosure: Optional Fields (الحقول الاختيارية القابلة للطي) */}
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setShowOptional(prev => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 py-1 transition-colors cursor-pointer select-none"
          >
            {showOptional ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>إخفاء بيانات المندوب والهاتف</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>+ إضافة بيانات المندوب والهاتف (اختياري)</span>
              </>
            )}
          </button>

          {showOptional && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-100 animate-in fade-in duration-150">
              <div>
                <label
                  htmlFor="quick-add-company-contact"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  اسم المندوب
                </label>
                <input
                  id="quick-add-company-contact"
                  type="text"
                  value={contactPerson}
                  onChange={e => setContactPerson(e.target.value)}
                  placeholder="اسم مسؤول التوزيع"
                  className="w-full h-10 px-3 bg-slate-50 hover:bg-white focus:bg-white rounded-lg border border-slate-200 text-slate-900 text-base md:text-sm font-medium outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/15 transition-all placeholder:text-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="quick-add-company-phone"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  رقم الهاتف
                </label>
                <input
                  id="quick-add-company-phone"
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  className="w-full h-10 px-3 bg-slate-50 hover:bg-white focus:bg-white rounded-lg border border-slate-200 text-slate-900 text-base md:text-sm font-mono dir-ltr text-right outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/15 transition-all placeholder:text-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="quick-add-company-notes"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  ملاحظات سريعة
                </label>
                <input
                  id="quick-add-company-notes"
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="أصناف الشركة، خط السير، مواعيد الزيارة..."
                  className="w-full h-10 px-3 bg-slate-50 hover:bg-white focus:bg-white rounded-lg border border-slate-200 text-slate-900 text-base md:text-sm font-medium outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/15 transition-all placeholder:text-slate-400"
                />
              </div>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
