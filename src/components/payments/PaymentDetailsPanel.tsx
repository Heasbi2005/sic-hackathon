import React from 'react';
import { Banknote, CheckCircle2, Clock3, CreditCard, Landmark, WalletCards } from 'lucide-react';
import { PaymentMethod } from '../../types/inventory';
import { calculatePaymentStatus } from '../../utils/accounting';
import { roundMoney } from '../../utils/financialEngine';
import { Button, Card, Input, Select } from '../ui';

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
  const statusView =
    status === 'paid'
      ? {
          label: 'خالص - تم السداد بالكامل',
          className: 'bg-success-bg text-success-text border-success/25',
          icon: CheckCircle2,
        }
      : status === 'partial'
        ? {
            label: `خالص جزئي - متبقي ${remaining.toFixed(2)} ج`,
            className: 'bg-warning-bg text-warning-text border-warning/40',
            icon: Clock3,
          }
        : status === 'overpaid'
          ? {
              label: `فلوس زيادة للطرف ${Math.abs(remaining).toFixed(2)} ج`,
              className: 'bg-info-bg text-info-text border-info/25',
              icon: WalletCards,
            }
          : {
              label: `لم يسدد (آجل) - مستحق ${remaining.toFixed(2)} ج`,
              className: 'bg-danger-bg text-danger-text border-danger/25',
              icon: CreditCard,
            };
  const StatusIcon = statusView.icon;

  return (
    <Card className="space-y-4">
      <div className="flex flex-col gap-2 border-b border-border-default pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-start">
          <h3 className="text-sm font-bold text-text-heading">تفاصيل السداد والموقف المالي</h3>
          <p className="mt-0.5 text-xs text-text-muted">
            يُحفظ المدفوع الفعلي والمتبقي ويظهران في كشف حساب {counterpartyLabel}
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold ${statusView.className}`}
        >
          <StatusIcon className="size-3.5" aria-hidden="true" />
          {statusView.label}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-4 items-end">
        <div className="rounded-md border border-border-default bg-surface-muted p-3 text-start">
          <span className="block text-[11px] font-semibold text-text-muted">
            الصافي المطلوب سداده
          </span>
          <strong className="mt-1 block text-lg text-text-heading tabular-nums ltr-isolate">
            {netTotal.toFixed(2)} ج
          </strong>
        </div>

        <Input
          label="المبلغ المدفوع الآن"
          aria-label="المبلغ المدفوع الآن"
          type="number"
          min="0"
          step="0.01"
          icon={<Banknote className="size-4" />}
          iconPosition="start"
          value={paidAmount}
          onChange={event =>
            onPaidAmountChange(
              event.target.value === '' ? '' : Math.max(0, Number(event.target.value))
            )
          }
          placeholder="0.00"
        />

        <Select
          label="طريقة الدفع"
          aria-label="طريقة الدفع"
          icon={<Landmark className="size-4" />}
          value={paymentMethod}
          onChange={event => {
            const method = event.target.value as PaymentMethod;
            onPaymentMethodChange(method);
            if (method === 'credit') onPaidAmountChange(0);
          }}
        >
          {paymentMethodOptions.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>

        <div
          className={`rounded-md border p-3 text-start ${
            remaining > 0
              ? 'border-warning/40 bg-warning-bg'
              : remaining < 0
                ? 'border-info/25 bg-info-bg'
                : 'border-success/25 bg-success-bg'
          }`}
        >
          <span className="block text-[11px] font-semibold text-text-muted">
            {remaining < 0 ? 'فلوس زيادة للطرف' : 'المبلغ المتبقي'}
          </span>
          <strong
            className={`mt-1 block text-lg tabular-nums ltr-isolate ${
              remaining > 0
                ? 'text-warning-text'
                : remaining < 0
                  ? 'text-info-text'
                  : 'text-success-text'
            }`}
          >
            {Math.abs(remaining).toFixed(2)} ج
          </strong>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="bg-success-bg text-success-text border-success/25 hover:bg-success-bg/80"
          onClick={() => {
            onPaidAmountChange(netTotal);
            onPaymentMethodChange('cash');
          }}
        >
          سداد بالكامل
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            onPaidAmountChange(0);
            onPaymentMethodChange('credit');
          }}
        >
          آجل بالكامل
        </Button>
      </div>
    </Card>
  );
};
