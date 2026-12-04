import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  Receipt,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { LinkedInvoiceType, PartyType, PaymentMethod } from '../../types/inventory';

export interface SettlementModalConfig {
  isOpen: boolean;
  direction: 'IN' | 'OUT';
  partyType: PartyType;
  partyId?: string;
  partyName: string;
  linkedInvoiceId?: string;
  linkedInvoiceNumber?: string;
  linkedInvoiceType?: LinkedInvoiceType;
  totalInvoiceAmount?: number;
  remainingAmount?: number;
  initialAmount?: number;
  notes?: string;
}

interface PaymentSettlementModalProps {
  config: SettlementModalConfig;
  onClose: () => void;
  onSuccess?: () => void;
}

const paymentMethods: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'cash', label: 'نقدي (كاش بالدرج)' },
  { value: 'wallet', label: 'محفظة إلكترونية / إنستاباي' },
  { value: 'bank_transfer', label: 'تحويل بنكي' },
  { value: 'cheque', label: 'شيك بنكي' },
];

export const PaymentSettlementModal: React.FC<PaymentSettlementModalProps> = ({
  config,
  onClose,
  onSuccess,
}) => {
  const { createPaymentVoucher, companies, suppliers, delegates, stockOutInvoices, purchaseInvoices } = useInventory();

  const [direction, setDirection] = useState<'IN' | 'OUT'>(config.direction);
  const [partyType, setPartyType] = useState<PartyType>(config.partyType);
  const [partyId, setPartyId] = useState<string | undefined>(config.partyId);
  const [partyName, setPartyName] = useState<string>(config.partyName);
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string | undefined>(config.linkedInvoiceId);
  const [linkedInvoiceNumber, setLinkedInvoiceNumber] = useState<string | undefined>(config.linkedInvoiceNumber);
  const [linkedInvoiceType, setLinkedInvoiceType] = useState<LinkedInvoiceType | undefined>(config.linkedInvoiceType);
  const [amount, setAmount] = useState<number | ''>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState<string>(config.notes || '');
  const [overpaymentHandling, setOverpaymentHandling] = useState<'credit' | 'fifo' | 'reject'>('credit');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state whenever config changes
  useEffect(() => {
    if (config.isOpen) {
      setDirection(config.direction);
      setPartyType(config.partyType);
      setPartyId(config.partyId);
      setPartyName(config.partyName);
      setLinkedInvoiceId(config.linkedInvoiceId);
      setLinkedInvoiceNumber(config.linkedInvoiceNumber);
      setLinkedInvoiceType(config.linkedInvoiceType);
      setAmount('');
      setPaymentMethod('cash');
      setDate(new Date().toISOString().slice(0, 10));
      setNotes(config.notes || '');
      setOverpaymentHandling('credit');
      setErrorMsg(null);
      setIsSubmitting(false);
    }
  }, [config]);

  if (!config.isOpen) return null;

  const isLinked = Boolean(linkedInvoiceId || linkedInvoiceNumber);
  const isInvoiceSettlement = Boolean(config.linkedInvoiceId);
  const maxInvoiceRemaining = config.remainingAmount;

  // Build candidate party names for autocompletion / selection in free mode
  const partyOptions = Array.from(
    new Set([
      ...companies.map(c => c.name),
      ...suppliers.map(s => s.name),
      ...delegates.map(d => d.name),
      ...stockOutInvoices.map(s => s.customerName).filter(Boolean),
      ...purchaseInvoices.map(p => p.supplierName).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, 'ar'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = typeof amount === 'number' ? amount : parseFloat(String(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('يرجى إدخال مبلغ صحيح أكبر من الصفر');
      return;
    }

    if (!partyName.trim()) {
      setErrorMsg('يرجى تحديد أو إدخال اسم الطرف المعني (الشركة أو العميل)');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await createPaymentVoucher({
        direction,
        partyType,
        partyId,
        partyName: partyName.trim(),
        linkedInvoiceId: linkedInvoiceId || undefined,
        linkedInvoiceType: linkedInvoiceType || (direction === 'OUT' ? 'purchase' : 'stock_out'),
        amount: parsedAmount,
        paymentMethod,
        date,
        notes: notes.trim() || undefined,
        overpaymentHandling,
      });

      if (res.success) {
        onSuccess?.();
        onClose();
      } else {
        setErrorMsg(res.error || 'تعذر إتمام تسجيل فاتورة السداد');
      }
    } catch {
      setErrorMsg('حدث خطأ غير متوقع أثناء الحفظ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectFullRemaining = () => {
    if (maxInvoiceRemaining !== undefined && maxInvoiceRemaining > 0) {
      setAmount(maxInvoiceRemaining);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Top Header */}
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            direction === 'IN'
              ? 'bg-emerald-50/80 border-emerald-100 text-emerald-950'
              : 'bg-rose-50/80 border-rose-100 text-rose-950'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`flex size-10 items-center justify-center rounded-xl shadow-xs ${
                direction === 'IN' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
              }`}
            >
              {direction === 'IN' ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                {direction === 'IN' ? 'إيصال تحصيل نقدية (وارد للخزينة +IN)' : 'إيصال صرف نقدية (سداد من الخزينة -OUT)'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isInvoiceSettlement
                  ? `تسوية مرتبطة بالفاتورة ${linkedInvoiceNumber || ''}`
                  : 'تسوية حركة نقدية وإيصال مالي لحظي'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Linked Invoice Summary Box if pre-linked */}
          {isLinked && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 text-xs space-y-2">
              <div className="flex items-center justify-between font-medium text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Receipt className="h-3.5 w-3.5 text-indigo-600" />
                  رقم الفاتورة: <span className="font-mono font-bold text-slate-900">{linkedInvoiceNumber}</span>
                </span>
                <span className="text-slate-500">
                  {linkedInvoiceType === 'purchase' ? 'فاتورة مشتريات (مورد)' : 'فاتورة مبيعات (عميل)'}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200/70 pt-2">
                <span className="text-slate-500">الطرف: <strong className="text-slate-900">{partyName}</strong></span>
                {maxInvoiceRemaining !== undefined && (
                  <span className="font-mono font-bold text-rose-600">
                    المتبقي: {maxInvoiceRemaining.toLocaleString('ar-EG-u-nu-latn', { minimumFractionDigits: 2 })} ج
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Direction & Party Type (shown / selectable when not pre-linked to an invoice) */}
          {!isInvoiceSettlement && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">نوع الحركة</label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl h-12 items-center">
                  <button
                    type="button"
                    onClick={() => setDirection('IN')}
                    className={`h-9 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      direction === 'IN'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    + وارد IN
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('OUT')}
                    className={`h-9 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      direction === 'OUT'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    - صادر OUT
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">تصنيف الطرف</label>
                <div className="relative">
                  <select
                    value={partyType}
                    onChange={e => setPartyType(e.target.value as PartyType)}
                    className="w-full h-12 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none cursor-pointer"
                  >
                    <option value="supplier">شركة / مورد</option>
                    <option value="customer">عميل / تاجر</option>
                    <option value="delegate">مندوب مبيعات</option>
                    <option value="other">طرف آخر</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Party Name Field */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              اسم الطرف (الشركة / العميل) <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                list="settlement-parties-list"
                value={partyName}
                onChange={e => setPartyName(e.target.value)}
                disabled={isInvoiceSettlement}
                placeholder="ابحث عن اسم الشركة أو العميل..."
                className={`w-full h-10 ps-10 pe-3 rounded-md border border-border-input text-xs font-semibold focus:outline-none focus:ring-3 focus:ring-brand-600/15 focus:border-brand-600 transition-colors ${
                  isInvoiceSettlement ? 'bg-surface-muted text-text-muted cursor-not-allowed' : 'bg-surface-card text-text-heading'
                }`}
              />
              <div className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted">
                {partyType === 'supplier' ? <Building2 className="h-4 w-4" /> : <Users className="h-4 w-4" />}
              </div>
              <datalist id="settlement-parties-list">
                {partyOptions.map(name => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Amount Field with Quick-Fill Remaining Button */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-700">
                المبلغ المسدد / المحصل <span className="text-rose-500">*</span>
              </label>
              {maxInvoiceRemaining !== undefined && maxInvoiceRemaining > 0 && (
                <button
                  type="button"
                  onClick={handleSelectFullRemaining}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                >
                  سداد المتبقي كاملاً ({maxInvoiceRemaining.toFixed(2)} ج)
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="0.00"
                className="w-full h-10 ps-10 pe-12 rounded-md border border-border-input bg-surface-card text-text-heading font-bold text-base focus:outline-none focus:ring-3 focus:ring-brand-600/15 focus:border-brand-600 transition-colors text-start tabular-nums"
                required
              />
              <div className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted">
                <Banknote className="size-4" />
              </div>
              <div className="absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none text-xs font-bold text-text-muted">
                ج.م
              </div>
            </div>
          </div>

          {/* Payment Method & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">طريقة الدفع</label>
              <div className="relative">
                <select
                  value={paymentMethod}
                  onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full h-10 ps-10 pe-3 rounded-md border border-border-input bg-surface-card text-xs font-bold text-text-heading focus:outline-none focus:ring-3 focus:ring-brand-600/15 focus:border-brand-600 appearance-none cursor-pointer"
                >
                  {paymentMethods.map(method => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
                <div className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted">
                  <CreditCard className="size-4" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-text-body mb-1.5">تاريخ الحركة</label>
              <div className="relative">
                <input
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full h-10 ps-10 pe-3 rounded-md border border-border-input bg-surface-card text-xs font-bold text-text-heading focus:outline-none focus:ring-3 focus:ring-brand-600/15 focus:border-brand-600 transition-colors cursor-pointer"
                />
                <div className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted">
                  <Calendar className="size-4" />
                </div>
              </div>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-text-body mb-1.5">ملاحظات أو بيان السداد</label>
            <div className="relative">
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="مثال: دفعة نقدية تحت الحساب / تحصيل شيك..."
                className="w-full h-10 ps-10 pe-3 rounded-md border border-border-input bg-surface-card text-xs font-semibold text-text-heading focus:outline-none focus:ring-3 focus:ring-brand-600/15 focus:border-brand-600 transition-colors"
              />
              <div className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted">
                <FileText className="h-4 w-4" />
              </div>
            </div>
          </div>

          {/* Footer Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-12 px-5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`h-12 px-6 rounded-xl text-xs font-bold text-white shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99] ${
                direction === 'IN'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري تسجيل الحركة...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>تأكيد وتسجيل الإيصال فوراً</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
