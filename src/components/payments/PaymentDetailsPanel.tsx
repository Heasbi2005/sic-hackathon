import React from 'react';
import { Banknote, CheckCircle2, Clock3, CreditCard, Landmark, WalletCards } from 'lucide-react';
import { PaymentMethod } from '../../types/inventory';
import { calculatePaymentStatus } from '../../utils/accounting';
import { roundMoney } from '../../utils/financialEngine';

interface PaymentDetailsPanelProps {
  netTotal: number;
  paidAmount: number | '';
  onPaidAmountChange: (value: number | '') => void;
  paymentMethod: PaymentMethod;
  onPaymentMethodChange: (value: PaymentMethod) => void;
  counterpartyLabel: string;
}

const paymentMethodOptions: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'cash', label: 'نقدي (كاش)' },
  { value: 'wallet', label: 'محفظة إلكترونية / إنستاباي' },
  { value: 'bank_transfer', label: 'تحويل بنكي' },
  { value: 'cheque', label: 'شيك' },
  { value: 'credit', label: 'آجل' },
];

export const PaymentDetailsPanel: React.FC<PaymentDetailsPanelProps> = ({
  netTotal,
  paidAmount,
  onPaidAmountChange,
  paymentMethod,
  onPaymentMethodChange,
  counterpartyLabel,
}) => {
  const paid = typeof paidAmount === 'number' ? Math.max(0, paidAmount) : 0;
  const remaining = roundMoney(netTotal - paid);
  const status = calculatePaymentStatus(netTotal, paid);
  const statusView = status === 'paid'
    ? { label: 'خالص - تم السداد بالكامل', className: 'bg-[#EAF7EE] text-[#159B62] border-[#159B62]/25', icon: CheckCircle2 }
    : status === 'partial'
      ? { label: `خالص جزئي - متبقي ${remaining.toFixed(2)} ج`, className: 'bg-[#FDF6E9] text-[#B97F22] border-[#D99A35]/25', icon: Clock3 }
      : status === 'overpaid'
        ? { label: `فلوس زيادة للطرف ${Math.abs(remaining).toFixed(2)} ج`, className: 'bg-[#EEF0FF] text-[#5148D8] border-[#5148D8]/25', icon: WalletCards }
        : { label: `لم يسدد (آجل) - مستحق ${remaining.toFixed(2)} ج`, className: 'bg-[#FDF0F0] text-[#DC5252] border-[#DC5252]/25', icon: CreditCard };
  const StatusIcon = statusView.icon;

  return (
    <section className="rounded-2xl border border-[#DDE3F0] bg-white p-4 sm:p-5 shadow-xs space-y-4">
      <div className="flex flex-col gap-2 border-b border-[#DDE3F0] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-[#151D3B]">تفاصيل السداد والموقف المالي</h3>
          <p className="mt-0.5 text-[11px] text-[#69738D]">يُحفظ المدفوع الفعلي والمتبقي ويظهران في كشف حساب {counterpartyLabel}</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${statusView.className}`}>
          <StatusIcon className="h-3.5 w-3.5" />
          {statusView.label}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3">
          <span className="block text-[10px] font-semibold text-[#69738D]">الصافي المطلوب سداده</span>
          <strong className="mt-1 block font-mono text-lg text-[#151D3B]">{netTotal.toFixed(2)} ج</strong>
        </div>

        <div className="md:col-span-1">
          <label className="mb-1 block text-[11px] font-bold text-[#151D3B]">المبلغ المدفوع الآن</label>
          <div className="relative">
            <Banknote className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#69738D]" />
            <input
              type="number"
              min="0"
              step="0.01"
              aria-label="المبلغ المدفوع الآن" value={paidAmount}
              onChange={event => onPaidAmountChange(event.target.value === '' ? '' : Math.max(0, Number(event.target.value)))}
              className="w-full rounded-xl border border-[#DDE3F0] bg-white py-2.5 pl-3 pr-9 font-mono text-sm font-bold text-[#151D3B] focus:border-[#5148D8] focus:outline-hidden"
              placeholder="0.00"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold text-[#151D3B]">طريقة الدفع</label>
          <div className="relative">
            <Landmark className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#69738D]" />
            <select
              aria-label="طريقة الدفع" value={paymentMethod}
              onChange={event => {const method=event.target.value as PaymentMethod;onPaymentMethodChange(method);if(method==='credit')onPaidAmountChange(0);}}
              className="w-full appearance-none rounded-xl border border-[#DDE3F0] bg-white py-2.5 pl-3 pr-9 text-xs font-semibold text-[#151D3B] focus:border-[#5148D8] focus:outline-hidden"
            >
              {paymentMethodOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </div>

        <div className={`rounded-xl border p-3 ${remaining > 0 ? 'border-[#D99A35]/30 bg-[#FDF6E9]' : remaining < 0 ? 'border-[#5148D8]/25 bg-[#EEF0FF]' : 'border-[#159B62]/25 bg-[#EAF7EE]'}`}>
          <span className="block text-[10px] font-semibold text-[#69738D]">{remaining < 0 ? 'فلوس زيادة للطرف' : 'المبلغ المتبقي'}</span>
          <strong className={`mt-1 block font-mono text-lg ${remaining > 0 ? 'text-[#B97F22]' : remaining < 0 ? 'text-[#5148D8]' : 'text-[#159B62]'}`}>
            {Math.abs(remaining).toFixed(2)} ج
          </strong>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => { onPaidAmountChange(netTotal); onPaymentMethodChange('cash'); }}
          className="rounded-lg bg-[#EAF7EE] px-3 py-1.5 text-[11px] font-bold text-[#159B62] hover:bg-[#D5EFDF]"
        >
          سداد بالكامل
        </button>
        <button
          type="button"
          onClick={() => { onPaidAmountChange(0); onPaymentMethodChange('credit'); }}
          className="rounded-lg bg-[#FDF0F0] px-3 py-1.5 text-[11px] font-bold text-[#DC5252] hover:bg-[#FAE1E1]"
        >
          آجل بالكامل
        </button>
      </div>
    </section>
  );
};
