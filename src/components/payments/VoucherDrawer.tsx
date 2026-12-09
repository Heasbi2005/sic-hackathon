import React, { useEffect, useMemo, useState } from 'react';
import { useInventory } from '../../context/InventoryContext';
import { useLocale } from '../../context/LocaleContext';
import { getDocumentLabel, getPaymentDocumentType } from '../../domain/documentRegistry';
import { buildPartyAccounts, getInvoicePaymentSnapshot } from '../../utils/accounting';
import type { PartyType, PaymentMethod } from '../../types/inventory';
import { paymentsCopy, voucherMethodLabels } from '../../i18n/paymentsCopy';
import { Button, Input, Select, Textarea } from '../ui';
import { EntityDrawer } from '../patterns';

export interface VoucherDrawerPreset {
  direction: 'IN' | 'OUT';
  partyKey?: string;
  partyType?: PartyType;
  partyId?: string;
  partyName?: string;
  initialAmount?: number;
}

export const VoucherDrawer: React.FC<{
  open: boolean;
  preset: VoucherDrawerPreset | null;
  onClose: () => void;
}> = ({ open, preset, onClose }) => {
  const {
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    currency,
    createPaymentVoucher,
  } = useInventory();
  const { t, locale } = useLocale();
  const copy = useMemo(() => paymentsCopy(locale), [locale]);
  const methodLabels = useMemo(() => voucherMethodLabels(locale), [locale]);

  const accounts = useMemo(
    () =>
      buildPartyAccounts({
        companies,
        suppliers,
        delegates,
        purchaseInvoices,
        stockOutInvoices,
        returns,
        paymentVouchers,
      }),
    [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers]
  );

  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [selectedPartyKey, setSelectedPartyKey] = useState('');
  const [linkedInvoiceId, setLinkedInvoiceId] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<Exclude<PaymentMethod, 'credit'>>('cash');
  const [overpaymentHandling, setOverpaymentHandling] = useState<'fifo' | 'credit' | 'reject'>('fifo');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !preset) return;
    setDirection(preset.direction);
    let resolvedKey = preset.partyKey || '';
    if (!resolvedKey && preset.partyName) {
      const found = accounts.find(
        a =>
          (preset.partyId && a.partyId === preset.partyId) ||
          a.partyName.trim().toLowerCase() === preset.partyName!.trim().toLowerCase()
      );
      resolvedKey = found?.key || '';
    }
    setSelectedPartyKey(resolvedKey);
    setLinkedInvoiceId('');
    setAmount(preset.initialAmount && preset.initialAmount > 0 ? String(preset.initialAmount) : '');
    setNotes('');
  }, [open, preset, accounts]);

  const selectedParty = accounts.find(a => a.key === selectedPartyKey);

  const openInvoices = useMemo(() => {
    if (!selectedParty) return [];
    const sameParty = (id: string | undefined, name: string) =>
      Boolean(
        selectedParty.partyId && id
          ? selectedParty.partyId === id
          : selectedParty.partyName.trim().toLowerCase() === name.trim().toLowerCase()
      );
    const refund =
      (selectedParty.partyType === 'supplier' && direction === 'IN') ||
      (selectedParty.partyType !== 'supplier' && direction === 'OUT');

    if (selectedParty.partyType !== 'supplier') {
      return stockOutInvoices
        .filter(inv => sameParty(inv.customerId, inv.customerName))
        .map(inv => ({
          id: inv.id,
          number: inv.invoiceNumber,
          type: 'stock_out' as const,
          date: inv.date,
          remaining: getInvoicePaymentSnapshot(inv).remainingAmount,
        }))
        .filter(inv => (refund ? inv.remaining < 0 : inv.remaining > 0))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }
    return purchaseInvoices
      .filter(inv => sameParty(inv.supplierId, inv.supplierName))
      .map(inv => ({
        id: inv.id,
        number: inv.invoiceNumber,
        type: 'purchase' as const,
        date: inv.date,
        remaining: getInvoicePaymentSnapshot(inv).remainingAmount,
      }))
      .filter(inv => (refund ? inv.remaining < 0 : inv.remaining > 0))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [selectedParty, direction, purchaseInvoices, stockOutInvoices]);

  const selectedInvoice = openInvoices.find(inv => inv.id === linkedInvoiceId);
  const parsedAmount = Number(amount);
  const before = Math.abs(selectedInvoice?.remaining ?? selectedParty?.netBalance ?? 0);
  const after = Number.isFinite(parsedAmount) && parsedAmount > 0 ? before - parsedAmount : before;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParty || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || submitting) return;
    setSubmitting(true);
    try {
      const linked = openInvoices.find(inv => inv.id === linkedInvoiceId);
      const res = await createPaymentVoucher({
        direction,
        partyType: selectedParty.partyType,
        partyId: selectedParty.partyId,
        partyName: selectedParty.partyName,
        linkedInvoiceId: linked?.id,
        linkedInvoiceType: linked?.type,
        amount: parsedAmount,
        paymentMethod,
        overpaymentHandling,
        notes: notes.trim() || undefined,
      });
      if (res.success) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const docTitle = getDocumentLabel(getPaymentDocumentType(direction), locale);

  return (
    <EntityDrawer
      open={open}
      onClose={onClose}
      title={docTitle}
      subtitle={direction === 'IN' ? copy.voucherSubtitleIn : copy.voucherSubtitleOut}
      footer={
        <>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form="voucher-drawer-form"
            variant={direction === 'IN' ? 'primary' : 'danger'}
            size="sm"
            isLoading={submitting}
            disabled={!selectedParty || !Number.isFinite(parsedAmount) || parsedAmount <= 0}
          >
            {copy.issueDoc(docTitle)}
          </Button>
        </>
      }
    >
      <form id="voucher-drawer-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface-muted p-1">
          <button
            type="button"
            onClick={() => {
              setDirection('IN');
              setLinkedInvoiceId('');
            }}
            className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
              direction === 'IN' ? 'bg-success text-text-on-brand' : 'text-text-muted'
            }`}
          >
            {copy.receiptIn}
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('OUT');
              setLinkedInvoiceId('');
            }}
            className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
              direction === 'OUT' ? 'bg-danger text-text-on-brand' : 'text-text-muted'
            }`}
          >
            {copy.paymentOut}
          </button>
        </div>

        <Select
          label={copy.party}
          required
          value={selectedPartyKey}
          onChange={e => {
            setSelectedPartyKey(e.target.value);
            setLinkedInvoiceId('');
          }}
        >
          <option value="">{copy.chooseParty}</option>
          {accounts.map(acc => (
            <option key={acc.key} value={acc.key}>
              {acc.partyName} ({acc.netBalance.toFixed(2)} {currency})
            </option>
          ))}
        </Select>

        <Select
          label={copy.linkedInvoice}
          value={linkedInvoiceId}
          onChange={e => setLinkedInvoiceId(e.target.value)}
        >
          <option value="">{copy.generalFifo}</option>
          {openInvoices.map(inv => (
            <option key={inv.id} value={inv.id}>
              {copy.invoiceRemaining(
                inv.number,
                Math.abs(inv.remaining).toFixed(2),
                currency
              )}
            </option>
          ))}
        </Select>

        <div className="grid grid-cols-2 gap-3">
          <Input
            label={copy.amount(currency)}
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={e => setAmount(e.target.value)}
          />
          <Select
            label={copy.paymentMethod}
            value={paymentMethod}
            onChange={e => setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'credit'>)}
          >
            {Object.entries(methodLabels).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </Select>
        </div>

        <Select
          label={copy.overpaymentHandling}
          value={overpaymentHandling}
          onChange={e => setOverpaymentHandling(e.target.value as typeof overpaymentHandling)}
        >
          <option value="fifo">{copy.overpayFifo}</option>
          <option value="credit">{copy.overpayCredit}</option>
          <option value="reject">{copy.overpayReject}</option>
        </Select>

        <div className="grid grid-cols-2 divide-x rtl:divide-x-reverse divide-border-default rounded-lg border border-border-default bg-surface-muted/40">
          <div className="px-3 py-2 text-xs">
            <span className="text-text-muted">{copy.balanceBefore}</span>
            <div className="mt-0.5 font-semibold tabular-nums ltr-isolate">
              {before.toFixed(2)} {currency}
            </div>
          </div>
          <div className="px-3 py-2 text-xs">
            <span className="text-text-muted">{copy.balanceAfter}</span>
            <div className="mt-0.5 font-semibold tabular-nums ltr-isolate">
              {after.toFixed(2)} {currency}
            </div>
          </div>
        </div>

        <Textarea
          label={copy.notes}
          rows={2}
          value={notes}
          onChange={e => setNotes(e.target.value)}
        />
      </form>
    </EntityDrawer>
  );
};