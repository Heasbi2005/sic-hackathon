import { Printer, Download, Edit2, XCircle } from 'lucide-react';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';
import { InvoiceNotesField, InvoiceNotes } from '../components/invoices/InvoiceNotes';
import { buildPaymentVoucherPdfConfig, exportReportPdf, printCustomReportPdf, type PrintProfileName } from '../utils/pdfExport';
import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, Building2, CheckCircle2, Filter, Receipt, Search, Users } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { getDocumentLabel, getPaymentDocumentType } from '../domain/documentRegistry';
import { buildPartyAccounts, getInvoicePaymentSnapshot } from '../utils/accounting';
import { PartyAccountSummary, PaymentMethod } from '../types/inventory';

const methodLabels: Record<PaymentMethod, string> = {
  cash: 'نقدي (كاش)',
  wallet: 'محفظة إلكترونية / إنستاباي',
  bank_transfer: 'تحويل بنكي',
  cheque: 'شيك',
  credit: 'تسوية حسابية',
};

export const AccountsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    createPaymentVoucher,
    cancelPaymentVoucher,
    updateDocumentNotes,
  } = useInventory();

  const accounts = useMemo(() => buildPartyAccounts({
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
  }), [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers]);

  const [classification, setClassification] = useState<'all' | 'owed_to_us' | 'owed_by_us' | 'settled'>('all');
  const [partyType, setPartyType] = useState<'all' | 'supplier' | 'customer' | 'delegate'>('all');
  const [query, setQuery] = useState('');
  const [selectedPartyKey, setSelectedPartyKey] = useState('');
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [linkedInvoiceId, setLinkedInvoiceId] = useState('');
  const [amount, setAmount] = useState<number | ''>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [overpaymentHandling, setOverpaymentHandling] = useState<'credit' | 'fifo' | 'reject'>('fifo');
  const [notes, setNotes] = useState('');
  const [voucherNotesId,setVoucherNotesId]=useState('');
  const [voucherNotes,setVoucherNotes]=useState('');
  const [voucherProfile,setVoucherProfile]=useState<PrintProfileName>('STANDARD_WIDE');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredAccounts = useMemo(() => accounts.filter(account => {
    if (classification !== 'all' && account.classification !== classification) return false;
    if (partyType !== 'all' && account.partyType !== partyType) return false;
    const term = query.trim().toLowerCase();
    return !term || account.partyName.toLowerCase().includes(term) || account.partyId?.toLowerCase().includes(term);
  }), [accounts, classification, partyType, query]);

  const selectedParty = accounts.find(account => account.key === selectedPartyKey);
  const openInvoices = useMemo(() => {
    if (!selectedParty) return [];
    const sameParty = (id: string | undefined, name: string) =>
      Boolean(selectedParty.partyId && id ? selectedParty.partyId===id : selectedParty.partyName.trim().toLowerCase()===name.trim().toLowerCase());
    const refund=(selectedParty.partyType==='supplier' && direction==='IN') || (selectedParty.partyType!=='supplier' && direction==='OUT');
    if (selectedParty.partyType!=='supplier') {
      return stockOutInvoices
        .filter(invoice => sameParty(invoice.customerId, invoice.customerName))
        .map(invoice => ({
          id: invoice.id,
          number: invoice.invoiceNumber,
          type: 'stock_out' as const,
          date: invoice.date,
          remaining: getInvoicePaymentSnapshot(invoice).remainingAmount,
        }))
        .filter(invoice => refund?invoice.remaining<0:invoice.remaining>0)
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }
    return purchaseInvoices
      .filter(invoice => sameParty(invoice.supplierId, invoice.supplierName))
      .map(invoice => ({
        id: invoice.id,
        number: invoice.invoiceNumber,
        type: 'purchase' as const,
        date: invoice.date,
        remaining: getInvoicePaymentSnapshot(invoice).remainingAmount,
      }))
      .filter(invoice => refund?invoice.remaining<0:invoice.remaining>0)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [selectedParty, direction, purchaseInvoices, stockOutInvoices]);

  const selectedInvoice = openInvoices.find(invoice => invoice.id === linkedInvoiceId);
  const before = Math.abs(selectedInvoice?.remaining ?? selectedParty?.netBalance ?? 0);
  const after = typeof amount === 'number' ? before - amount : before;

  const selectForSettlement = (account: PartyAccountSummary) => {
    const nextDirection = account.netBalance >= 0 ? 'IN' : 'OUT';
    setSelectedPartyKey(account.key);
    setDirection(nextDirection);
    setLinkedInvoiceId('');
    setAmount('');
    window.setTimeout(() => document.getElementById('payment-voucher-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const submitVoucher = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedParty || typeof amount !== 'number' || amount <= 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const linked = openInvoices.find(invoice => invoice.id === linkedInvoiceId);
      const result = await createPaymentVoucher({
        direction,
        partyType: selectedParty.partyType,
        partyId: selectedParty.partyId,
        partyName: selectedParty.partyName,
        linkedInvoiceId: linked?.id,
        linkedInvoiceType: linked?.type,
        amount,
        paymentMethod,
        notes: notes.trim() || undefined,
        overpaymentHandling,
      });
      if (result.success) {
        setAmount('');
        setLinkedInvoiceId('');
        setNotes('');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const owedToUs = accounts.filter(account => account.netBalance > 0).reduce((sum, account) => sum + account.netBalance, 0);
  const owedByUs = accounts.filter(account => account.netBalance < 0).reduce((sum, account) => sum + Math.abs(account.netBalance), 0);
  const settled = accounts.filter(account => account.netBalance === 0).length;

  return (
    <PageContainer>
      <PageHeader
        title="الخزينة وحسابات الأطراف"
        description={`الشركات • المناديب • العملاء — أرصدة لحظية و${getDocumentLabel('payment_receipt')} و${getDocumentLabel('payment_voucher')}`}
      />

      {accounts.some(account=>account.paymentDataIncomplete) && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">توجد فواتير جزئية قديمة بلا مبلغ مدفوع مسجل. الأرصدة المجمعة تشمل القيم المؤكدة فقط؛ سجل المبلغ التاريخي من تفاصيل الفاتورة.</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border-default bg-white p-4">
          <span className="text-[11px] font-bold text-text-muted">إجمالي الفلوس لينا</span>
          <strong className="mt-1 block font-mono text-2xl text-success-text">{owedToUs.toFixed(2)} ج</strong>
        </div>
        <div className="rounded-2xl border border-border-default bg-white p-4">
          <span className="text-[11px] font-bold text-text-muted">إجمالي الفلوس علينا</span>
          <strong className="mt-1 block font-mono text-2xl text-danger-text">{owedByUs.toFixed(2)} ج</strong>
        </div>
        <div className="rounded-2xl border border-border-default bg-white p-4">
          <span className="text-[11px] font-bold text-text-muted">أطراف خالصة تماماً</span>
          <strong className="mt-1 block font-mono text-2xl text-info">{settled}</strong>
        </div>
      </div>

      <label className="block text-xs font-bold">مقاس طباعة السند<select aria-label="مقاس طباعة السند" value={voucherProfile} onChange={event=>setVoucherProfile(event.target.value as PrintProfileName)} className="ms-2 border rounded p-2"><option value="STANDARD_WIDE">مستند عريض</option><option value="THERMAL_80">حراري 80 مم</option><option value="THERMAL_58">حراري 58 مم</option></select></label>
      {voucherNotesId && <div className="border rounded-xl p-4 space-y-3"><InvoiceNotesField value={voucherNotes} onChange={setVoucherNotes} /><button type="button" onClick={async()=>{const result=await updateDocumentNotes('payment',voucherNotesId,voucherNotes);if(result.success)setVoucherNotesId('');}}>حفظ الملاحظات</button></div>}
      <section className="overflow-hidden rounded-2xl border border-border-default bg-white">
        <div className="flex flex-col gap-3 border-b border-border-default bg-surface-muted p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {([
              ['all', 'الكل'], ['owed_to_us', 'فلوس لينا'], ['owed_by_us', 'فلوس علينا'], ['settled', 'خالص'],
            ] as const).map(([value, label]) => (
              <button key={value} onClick={() => setClassification(value)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${classification === value ? 'bg-info text-white' : 'border border-border-default bg-white text-text-muted'}`}>{label}</button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Filter className="absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <select value={partyType} onChange={event => setPartyType(event.target.value as typeof partyType)} className="rounded-xl border border-border-default bg-white py-2 pe-3 ps-8 text-xs text-text-heading">
                <option value="all">كل التصنيفات</option><option value="supplier">شركات / موردون</option><option value="customer">عملاء</option><option value="delegate">مناديب</option>
              </select>
            </div>
            <div className="relative">
              <Search className="absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث عن طرف..." className="rounded-xl border border-border-default bg-white py-2 pe-3 ps-8 text-xs text-text-heading" />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-start text-xs">
            <thead className="bg-surface-muted text-text-muted"><tr><th className="p-3">الطرف</th><th className="p-3">التصنيف</th><th className="p-3">الفواتير المفتوحة</th><th className="p-3">صافي المركز</th><th className="p-3">الحالة</th><th className="p-3">إجراء</th></tr></thead>
            <tbody className="divide-y divide-border-default">
              {filteredAccounts.map(account => (
                <tr key={account.key} className="hover:bg-surface-muted">
                  <td className="p-3"><strong className="text-text-heading">{account.partyName}</strong>{account.partyId && <span className="ms-2 font-mono text-[10px] text-text-subtle">{account.partyId}</span>}</td>
                  <td className="p-3 text-text-muted">{account.partyType === 'supplier' ? 'شركة / مورد' : account.partyType === 'delegate' ? 'مندوب' : account.partyType === 'customer' ? 'عميل' : 'طرف آخر'}</td>
                  <td className="p-3 font-mono">{account.openInvoicesCount}</td>
                  <td className={`p-3 font-mono font-bold ${account.netBalance > 0 ? 'text-success-text' : account.netBalance < 0 ? 'text-danger-text' : 'text-text-muted'}`}>{account.paymentDataIncomplete?'غير متاح':`${Math.abs(account.netBalance).toFixed(2)} ج`}</td>
                  <td className="p-3">{account.paymentDataIncomplete?'مبلغ السداد التاريخي غير مسجل':account.netBalance > 0 ? 'فلوس لينا من الطرف' : account.netBalance < 0 ? 'فلوس علينا للطرف' : <span className="text-success-text">خالص بالكامل</span>}</td>
                  <td className="p-3">
                    {account.netBalance !== 0 && currentUser?.role === 'admin' && (
                      <button onClick={() => selectForSettlement(account)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold text-white ${account.netBalance > 0 ? 'bg-success' : 'bg-danger'}`}>
                        {account.netBalance > 0 ? `+ ${getDocumentLabel('payment_receipt')}` : `- ${getDocumentLabel('payment_voucher')}`}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {currentUser?.role === 'admin' && (
        <form id="payment-voucher-form" onSubmit={submitVoucher} className="scroll-mt-6 rounded-2xl border border-border-default bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border-default pb-3">
            <div className="flex items-center gap-2"><Receipt className="h-5 w-5 text-info" /><h2 className="text-sm font-bold text-text-heading">إصدار {getDocumentLabel(getPaymentDocumentType(direction))}</h2></div>
            <div className="flex rounded-xl border border-border-default bg-surface-muted p-1">
              <button type="button" onClick={() => { setDirection('IN'); setLinkedInvoiceId(''); }} className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${direction === 'IN' ? 'bg-success text-white' : 'text-text-muted'}`}><ArrowDownLeft className="h-3.5 w-3.5" />وارد IN</button>
              <button type="button" onClick={() => { setDirection('OUT'); setLinkedInvoiceId(''); }} className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${direction === 'OUT' ? 'bg-danger text-white' : 'text-text-muted'}`}><ArrowUpRight className="h-3.5 w-3.5" />صادر OUT</button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div><label className="mb-1 block text-[11px] font-bold text-text-heading">الطرف</label><select required value={selectedPartyKey} onChange={event => { setSelectedPartyKey(event.target.value); setLinkedInvoiceId(''); }} className="w-full rounded-xl border border-border-default bg-white px-3 py-2.5 text-xs"><option value="">اختر الطرف...</option>{accounts.map(account => <option key={account.key} value={account.key}>{account.partyName} ({account.netBalance.toFixed(2)} ج)</option>)}</select></div>
            <div><label className="mb-1 block text-[11px] font-bold text-text-heading">الفاتورة الأصلية</label><select value={linkedInvoiceId} onChange={event => { const id = event.target.value; setLinkedInvoiceId(id); setAmount(''); }} className="w-full rounded-xl border border-border-default bg-white px-3 py-2.5 text-xs"><option value="">سداد عام — توزيع FIFO</option>{openInvoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.number} • متبقي {invoice.remaining.toFixed(2)} ج</option>)}</select></div>
            <div><label className="mb-1 block text-[11px] font-bold text-text-heading">قيمة الدفعة الحالية</label><input aria-label="قيمة الدفعة الحالية" required type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value === '' ? '' : Number(event.target.value))} className="w-full rounded-xl border border-border-default bg-white px-3 py-2.5 font-mono text-sm font-bold" /></div>
            <div><label className="mb-1 block text-[11px] font-bold text-text-heading">طريقة الدفع</label><select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as PaymentMethod)} className="w-full rounded-xl border border-border-default bg-white px-3 py-2.5 text-xs">{Object.entries(methodLabels).filter(([key])=>key!=='credit').map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-border-default bg-surface-muted p-3 text-xs"><span className="text-text-muted">الرصيد قبل الدفعة</span><strong className="mt-1 block font-mono text-lg text-text-heading">{before.toFixed(2)} ج</strong></div>
            <div className={`rounded-xl border p-3 text-xs ${after < 0 ? 'border-warning/30 bg-warning-bg' : 'border-border-default bg-surface-muted'}`}><span className="text-text-muted">الرصيد بعد الدفعة</span><strong className={`mt-1 block font-mono text-lg ${after < 0 ? 'text-warning-text' : 'text-text-heading'}`}>{after.toFixed(2)} ج</strong></div>
            <div><label className="mb-1 block text-[11px] font-bold text-text-heading">معالجة المبلغ الزائد</label><select value={overpaymentHandling} onChange={event => setOverpaymentHandling(event.target.value as typeof overpaymentHandling)} className="w-full rounded-xl border border-border-default bg-white px-3 py-2.5 text-xs"><option value="fifo">ترحيل لأقدم فاتورة تالية FIFO</option><option value="credit">تسجيله فلوس زيادة للطرف</option><option value="reject">رفض الزيادة والتنبيه</option></select></div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1"><InvoiceNotesField value={notes} onChange={setNotes} /></div>
            <button
              type="submit"
              disabled={isSubmitting || !selectedParty || typeof amount !== 'number' || amount <= 0}
              className={`inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl border-2 px-4 py-2.5 text-[11px] font-extrabold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-border-default disabled:bg-surface-muted disabled:text-text-subtle disabled:shadow-none sm:w-auto ${direction === 'IN' ? 'border-success-text bg-success text-text-on-brand hover:bg-success-text focus-visible:ring-success' : 'border-danger-text bg-danger text-text-on-brand hover:bg-danger-text focus-visible:ring-danger'}`}
            >
              <Banknote className="h-4 w-4" aria-hidden="true" />
              {isSubmitting ? 'جاري الإصدار...' : `إصدار ${getDocumentLabel(getPaymentDocumentType(direction))}`}
            </button>
          </div>
        </form>
      )}

      <section className="overflow-hidden rounded-2xl border border-border-default bg-white">
        <div className="flex items-center gap-2 border-b border-border-default p-4"><Banknote className="h-4 w-4 text-info" /><h2 className="text-sm font-bold text-text-heading">سجل فواتير السداد والتحصيل</h2></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-start text-xs"><thead className="bg-surface-muted text-text-muted"><tr><th className="p-3">الرقم</th><th className="p-3">الاتجاه</th><th className="p-3">الطرف</th><th className="p-3">الفاتورة المرتبطة</th><th className="p-3">المبلغ</th><th className="p-3">قبل / بعد</th><th className="p-3">التاريخ</th><th className="p-3">الملاحظات / إجراء</th></tr></thead><tbody className="divide-y divide-border-default">{paymentVouchers.map(voucher => <tr key={voucher.id}><td className="p-3 font-mono font-bold text-info">{voucher.voucherNumber}</td><td className={`p-3 font-bold ${voucher.direction === 'IN' ? 'text-success-text' : 'text-danger-text'}`}>{voucher.direction === 'IN' ? 'وارد IN' : 'صادر OUT'}</td><td className="p-3 font-semibold">{voucher.partyName}</td><td className="p-3 font-mono text-text-muted">{voucher.linkedInvoiceNumber || 'توزيع عام FIFO'}</td><td className="p-3 font-mono font-bold">{voucher.amount.toFixed(2)} ج</td><td className="p-3 font-mono">{voucher.balanceBefore.toFixed(2)} ← {voucher.balanceAfter.toFixed(2)}</td><td className="p-3 text-text-muted">{new Date(voucher.date).toLocaleString('ar-EG-u-nu-latn')}</td><td className="p-3 min-w-52"><InvoiceNotes notes={voucher.notes} /><span className="block">{voucher.status==='void'?'ملغي':'معتمد'}</span><div className="mt-2"><RowActionsMenu actions={[
  { label: 'طباعة', icon: <Printer />, onSelect: () => printCustomReportPdf(buildPaymentVoucherPdfConfig(voucher, voucherProfile)) },
  { label: 'تصدير PDF', icon: <Download />, onSelect: () => void exportReportPdf(buildPaymentVoucherPdfConfig(voucher, voucherProfile), `${voucher.voucherNumber}.pdf`) },
  { label: 'تعديل الملاحظات', icon: <Edit2 />, onSelect: () => { setVoucherNotesId(voucher.id); setVoucherNotes(voucher.notes || ''); }, hidden: currentUser?.role !== 'admin' },
  { label: 'إلغاء السند', icon: <XCircle />, onSelect: () => void cancelPaymentVoucher(voucher.id), danger: true, hidden: !(currentUser?.role === 'admin' && voucher.status === 'confirmed') },
]} /></div></td></tr>)}</tbody></table></div>
      </section>
    </PageContainer>
  );
};
