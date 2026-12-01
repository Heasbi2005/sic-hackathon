/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { FinancialLedger } from '../components/FinancialLedger';
import type { accountingSummary } from '../utils/accounting';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Download,
  Landmark,
  PlusCircle,
  Receipt,
  TrendingUp,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import {
  buildPartyAccounts,
  calculateFinancialSummary,
  getInvoicePaymentSnapshot,
} from '../utils/accounting';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { PaymentSettlementModal, SettlementModalConfig } from '../components/payments/PaymentSettlementModal';
import { PartyAccountSummary } from '../types/inventory';

type DetailTab = 'supplier_payables' | 'supplier_credits' | 'customer_receivables' | 'customer_credits' | 'vouchers';

const money = (value: number) => `${value.toLocaleString('ar-EG-u-nu-latn', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;

export const ProfitLossPage: React.FC = () => {
  const {
    financialEntries,
    products,
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    inventoryAudits,
    showToast,
  } = useInventory();

  const [activeTab, setActiveTab] = useState<DetailTab>('supplier_payables');
  const [voucherFilter, setVoucherFilter] = useState<'all' | 'IN' | 'OUT'>('all');
  const [isExporting, setIsExporting] = useState(false);
  const [accounting, setAccounting] = useState<ReturnType<typeof accountingSummary> | null>(null);

  // Settlement Modal State
  const [settlementConfig, setSettlementConfig] = useState<SettlementModalConfig>({
    isOpen: false,
    direction: 'OUT',
    partyType: 'supplier',
    partyName: '',
  });

  const accounts = useMemo(() => buildPartyAccounts({
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
  }), [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers]);

  const summary = useMemo(() => calculateFinancialSummary({
    products,
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    inventoryAudits,
    openingCash: financialEntries
      .filter(entry => entry.kind === 'opening_balance')
      .reduce((total, entry) => total + entry.amount, 0),
    expenses: financialEntries
      .filter(entry => entry.kind === 'expense')
      .reduce((total, entry) => total + entry.amount, 0),
  }), [products, companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers, inventoryAudits, financialEntries]);

  const supplierPayables = useMemo(() => purchaseInvoices
    .map(invoice => ({ invoice, financial: getInvoicePaymentSnapshot(invoice) }))
    .filter(row => row.financial.remainingAmount > 0)
    .sort((a, b) => new Date(a.invoice.date).getTime() - new Date(b.invoice.date).getTime()), [purchaseInvoices]);

  const customerReceivables = useMemo(() => stockOutInvoices
    .map(invoice => ({ invoice, financial: getInvoicePaymentSnapshot(invoice) }))
    .filter(row => row.financial.remainingAmount > 0)
    .sort((a, b) => new Date(a.invoice.date).getTime() - new Date(b.invoice.date).getTime()), [stockOutInvoices]);

  const supplierCredits = useMemo(() => accounts.filter(account => account.partyType === 'supplier' && account.netBalance > 0), [accounts]);
  const customerCredits = useMemo(() => accounts.filter(account => account.partyType !== 'supplier' && account.netBalance < 0), [accounts]);
  const visibleVouchers = useMemo(() => paymentVouchers.filter(voucher => voucherFilter === 'all' || voucher.direction === voucherFilter), [paymentVouchers, voucherFilter]);

  const exportPdf = async () => {
    setIsExporting(true);
    const config: ReportPdfConfig = {
      title: 'الخلاصة المالية والتدفقات',
      subtitle: 'تقرير لحظي للسيولة والذمم التجارية وأداء المخزون والأرباح',
      badge: 'تقرير مالي',
      documentNumber: `FIN-${new Date().toISOString().slice(0, 10)}`,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: 'تاريخ الإصدار', value: new Date().toLocaleString('ar-EG-u-nu-latn') },
        { label: 'فواتير البيع', value: String(stockOutInvoices.length) },
        { label: 'فواتير الشراء', value: String(purchaseInvoices.length) },
        { label: 'فواتير السداد IN / OUT', value: String(paymentVouchers.length) },
      ],
      summaryCards: [
        { label: 'رصيد الخزينة الفعلي', value: money(summary.cashInBox), hint: summary.cashInBox < 0 ? 'عجز خزينة / سحب على المكشوف' : 'النقدية المتاحة حالياً بالخزينة' },
        { label: 'مستحقات لدى العملاء (أرصدة مدينة)', value: money(summary.customersOwedToUs), hint: 'فواتير العملاء غير المسددة' },
        { label: 'التزامات للموردين (أرصدة دائنة)', value: money(summary.suppliersOwedByUs), hint: 'فواتير الموردين غير المسددة' },
        { label: 'صافي المبيعات', value: money(summary.netSales), hint: 'بعد المرتجعات والخصومات' },
        { label: 'صافي الربح', value: money(summary.netProfit), hint: `بعد التكلفة والمصروفات - الخسائر ${money(summary.totalLosses)}` },
        { label: 'قيمة المخزون', value: money(summary.inventoryValueAtCost), hint: 'البضاعة الموجودة بسعر التكلفة' },
      ],
      columns: [
        { header: 'الطرف', key: 'party', align: 'right', width: '28%' },
        { header: 'التصنيف', key: 'type', align: 'center', width: '16%' },
        { header: 'الفواتير المفتوحة', key: 'open', align: 'center', width: '16%' },
        { header: 'الحالة', key: 'direction', align: 'center', width: '18%' },
        { header: 'صافي الرصيد', key: 'balance', align: 'left', width: '22%' },
      ],
      rows: accounts.map(account => ({
        party: account.partyName,
        type: account.partyType === 'supplier' ? 'شركة / مورد' : account.partyType === 'delegate' ? 'مندوب' : 'عميل',
        open: String(account.openInvoicesCount),
        direction: account.netBalance > 0 ? 'رصيد مدين لصالح المنشأة' : account.netBalance < 0 ? 'رصيد دائن على المنشأة' : 'مسدد',
        balance: money(Math.abs(account.netBalance)),
      })),
      signatures: [
        { role: 'المحاسب', name: '__________________' },
        { role: 'المراجع', name: '__________________' },
        { role: 'المدير المسؤول', name: '__________________' },
      ],
      footerNote: 'تم احتساب التقرير آلياً من الحركات المؤكدة وفواتير السداد والمرتجعات والجرد المعتمد.',
    };
    try {
      await exportReportPdf(config, `الخلاصة_المالية_${new Date().toISOString().slice(0, 10)}.pdf`);
      showToast('تم تصدير الخلاصة المالية بنجاح');
    } catch {
      printCustomReportPdf(config);
    } finally {
      setIsExporting(false);
    }
  };

  // Handlers for interactive actions
  const handleOpenSupplierPayable = (row: { id: string; party: string; number: string; total: number; paid: number; remaining: number }) => {
    setSettlementConfig({
      isOpen: true,
      direction: 'OUT',
      partyType: 'supplier',
      partyName: row.party,
      linkedInvoiceId: row.id,
      linkedInvoiceNumber: row.number,
      linkedInvoiceType: 'purchase',
      totalInvoiceAmount: row.total,
      remainingAmount: row.remaining,
      initialAmount: row.remaining,
      notes: `سداد دفعة من فاتورة شراء رقم ${row.number}`,
    });
  };

  const handleOpenCustomerReceivable = (row: { id: string; party: string; number: string; total: number; paid: number; remaining: number }) => {
    setSettlementConfig({
      isOpen: true,
      direction: 'IN',
      partyType: 'customer',
      partyName: row.party,
      linkedInvoiceId: row.id,
      linkedInvoiceNumber: row.number,
      linkedInvoiceType: 'stock_out',
      totalInvoiceAmount: row.total,
      remainingAmount: row.remaining,
      initialAmount: row.remaining,
      notes: `تحصيل دفعة من فاتورة مبيعات رقم ${row.number}`,
    });
  };

  const handleOpenSupplierCredit = (row: PartyAccountSummary) => {
    setSettlementConfig({
      isOpen: true,
      direction: 'IN',
      partyType: 'supplier',
      partyId: row.partyId,
      partyName: row.partyName,
      initialAmount: Math.abs(row.netBalance),
      notes: `تحصيل رصيد مستحق لدى المورد ${row.partyName} وإيداعه بالخزينة`,
    });
  };

  const handleOpenCustomerCredit = (row: PartyAccountSummary) => {
    setSettlementConfig({
      isOpen: true,
      direction: 'OUT',
      partyType: row.partyType,
      partyId: row.partyId,
      partyName: row.partyName,
      initialAmount: Math.abs(row.netBalance),
      notes: `تسوية رصيد دائن للعميل ${row.partyName} نقداً من الخزينة`,
    });
  };

  const handleOpenFreeVoucher = () => {
    setSettlementConfig({
      isOpen: true,
      direction: voucherFilter === 'OUT' ? 'OUT' : 'IN',
      partyType: 'customer',
      partyName: '',
      initialAmount: undefined,
      notes: '',
    });
  };

  const tabItems: Array<{ key: DetailTab; label: string; count: number }> = [
    { key: 'supplier_payables', label: 'التزامات الموردين', count: supplierPayables.length },
    { key: 'supplier_credits', label: 'أرصدة مدينة لدى الموردين', count: supplierCredits.length },
    { key: 'customer_receivables', label: 'مستحقات العملاء', count: customerReceivables.length },
    { key: 'customer_credits', label: 'أرصدة دائنة للعملاء', count: customerCredits.length },
    { key: 'vouchers', label: 'سجل القبض والصرف', count: paymentVouchers.length },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="الخلاصة المالية والتدفقات"
        actions={<Button size="sm" variant="secondary" onClick={exportPdf} isLoading={isExporting} icon={<Download aria-hidden="true" className="h-4 w-4" />} className="rounded-lg text-slate-700">تصدير PDF</Button>}
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <article className={`rounded-2xl border p-5 shadow-xs ${summary.cashInBox < 0 ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-500">السيولة النقدية</p>
              <h2 className="mt-1 text-sm font-extrabold text-slate-900">رصيد الخزينة الفعلي</h2>
            </div>
            <div className={`flex size-10 items-center justify-center rounded-xl ${summary.cashInBox < 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
              {summary.cashInBox < 0 ? <AlertTriangle aria-hidden="true" className="size-5" /> : <Landmark aria-hidden="true" className="size-5" />}
            </div>
          </div>
          <p className={`mt-5 whitespace-nowrap text-2xl font-bold tabular-nums ${summary.cashInBox < 0 ? 'text-rose-700' : 'text-emerald-600'}`}>
            {summary.paymentDataIncomplete ? 'غير متاح' : money(summary.cashInBox)}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-500">النقدية المتاحة حالياً بالخزينة</p>
          {summary.cashInBox < 0 && !summary.paymentDataIncomplete && (
            <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-white/70 p-3 text-xs font-bold leading-5 text-rose-700">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>عجز خزينة / سحب على المكشوف. راجع رصيد البداية وحركات الصرف المسجلة.</span>
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-bold text-slate-500">الذمم التجارية</p>
          <h2 className="mt-1 text-sm font-extrabold text-slate-900">المستحقات والالتزامات</h2>
          <dl className="mt-4 divide-y divide-slate-100">
            <div className="pb-4">
              <dt className="text-xs font-bold text-emerald-700">مستحقات لدى العملاء (أرصدة مدينة)</dt>
              <dd className="mt-2 whitespace-nowrap text-xl font-bold tabular-nums text-emerald-600">{summary.paymentDataIncomplete ? 'غير متاح' : money(summary.customersOwedToUs)}</dd>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">إجمالي فواتير العملاء غير المسددة</p>
            </div>
            <div className="pt-4">
              <dt className="text-xs font-bold text-amber-700">التزامات للموردين (أرصدة دائنة)</dt>
              <dd className="mt-2 whitespace-nowrap text-xl font-bold tabular-nums text-amber-700">{summary.paymentDataIncomplete ? 'غير متاح' : money(summary.suppliersOwedByUs)}</dd>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">إجمالي فواتير الموردين غير المسددة</p>
            </div>
          </dl>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-bold text-slate-500">أداء المخزون والأرباح</p>
          <h2 className="mt-1 text-sm font-extrabold text-slate-900">القيمة والربحية الفعلية</h2>
          <dl className="mt-4 grid gap-3">
            {[
              { label: 'قيمة المخزون الحالي', value: summary.inventoryValueAtCost, icon: Boxes, tone: 'text-slate-900' },
              { label: 'صافي المبيعات', value: summary.netSales, icon: Receipt, tone: 'text-indigo-700' },
              { label: 'صافي الربح الفعلي', value: summary.netProfit, icon: TrendingUp, tone: summary.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700' },
            ].map(metric => {
              const Icon = metric.icon;
              return <div key={metric.label} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
                <dt className="flex items-center gap-2 text-xs font-bold text-slate-600"><Icon aria-hidden="true" className={`size-4 ${metric.tone}`} />{metric.label}</dt>
                <dd className={`whitespace-nowrap text-sm font-bold tabular-nums ${metric.tone}`}>{money(metric.value)}</dd>
              </div>;
            })}
          </dl>
        </article>
      </div>

      {summary.paymentDataIncomplete && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">توجد فواتير تاريخية لا تتضمن قيمة الدفعة المسجلة. تعتمد الأرقام المعروضة على الحركات المؤكدة فقط؛ راجع الفاتورة وسجّل المبلغ الفعلي.</p>}

      {/* Dynamic Detail Tables & Tabs */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-extrabold text-slate-900">تفاصيل الذمم وسجل الحركات</h2>
          <p className="mt-1 text-xs text-slate-500">الفواتير المفتوحة، الأرصدة التجارية، وإيصالات القبض والصرف المؤكدة.</p>
        </div>
        <div className="overflow-x-auto border-b border-slate-200 bg-slate-50/70 p-2.5">
          <div className="flex min-w-max gap-1.5">
            {tabItems.map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                aria-pressed={activeTab === tab.key}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-all cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                {tab.label} <span className="font-mono text-[11px] font-bold">({tab.count})</span>
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'supplier_payables' && (
          <InvoiceBalancesTable
            rows={supplierPayables.map(({ invoice, financial }) => ({
              id: invoice.id,
              party: invoice.supplierName,
              number: invoice.invoiceNumber,
              total: financial.adjustedNetTotal,
              paid: financial.amountPaid,
              remaining: financial.remainingAmount,
              date: invoice.date,
            }))}
            actionLabel="سداد دفعة OUT"
            actionDirection="OUT"
            onAction={handleOpenSupplierPayable}
          />
        )}

        {activeTab === 'customer_receivables' && (
          <InvoiceBalancesTable
            rows={customerReceivables.map(({ invoice, financial }) => ({
              id: invoice.id,
              party: invoice.customerName,
              number: invoice.invoiceNumber,
              total: financial.adjustedNetTotal,
              paid: financial.amountPaid,
              remaining: financial.remainingAmount,
              date: invoice.date,
            }))}
            actionLabel="تحصيل دفعة IN"
            actionDirection="IN"
            onAction={handleOpenCustomerReceivable}
          />
        )}

        {activeTab === 'supplier_credits' && (
          <PartyCreditsTable
            rows={supplierCredits}
            actionLabel="استرداد / تسوية IN"
            actionDirection="IN"
            onAction={handleOpenSupplierCredit}
          />
        )}

        {activeTab === 'customer_credits' && (
          <PartyCreditsTable
            rows={customerCredits}
            actionLabel="صرف / تسوية OUT"
            actionDirection="OUT"
            onAction={handleOpenCustomerCredit}
          />
        )}

        {activeTab === 'vouchers' && (
          <div>
            <div className="flex items-center justify-between border-b border-slate-200 p-3.5">
              <div className="flex gap-1.5 p-1 bg-slate-100 rounded-xl">
                {(['all', 'IN', 'OUT'] as const).map(value => (
                  <button
                    key={value}
                    onClick={() => setVoucherFilter(value)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      voucherFilter === value
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {value === 'all' ? 'الكل' : value}
                  </button>
                ))}
              </div>
              <button
                onClick={handleOpenFreeVoucher}
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer active:scale-[0.99]"
              >
                <PlusCircle className="h-4 w-4" />
                <span>+ إصدار فاتورة سداد</span>
              </button>
            </div>
            {visibleVouchers.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs font-medium">
                لا توجد إيصالات سداد مسجلة حتى الآن.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-right text-xs">
                  <thead className="bg-slate-50/90 backdrop-blur sticky top-0 z-10 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="py-3 px-4">الرقم</th>
                      <th className="py-3 px-4">الاتجاه</th>
                      <th className="py-3 px-4">الطرف</th>
                      <th className="py-3 px-4">الفاتورة الأصلية</th>
                      <th className="py-3 px-4">المبلغ</th>
                      <th className="py-3 px-4">قبل</th>
                      <th className="py-3 px-4">بعد</th>
                      <th className="py-3 px-4">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleVouchers.map(voucher => (
                      <tr key={voucher.id} className="hover:bg-slate-50/70 transition-colors h-[52px]">
                        <td className="py-3.5 px-4 font-mono font-bold text-indigo-600 whitespace-nowrap">{voucher.voucherNumber}</td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            voucher.direction === 'IN' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {voucher.direction}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">{voucher.partyName}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">{voucher.linkedInvoiceNumber || 'FIFO عام'}</td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">{money(voucher.amount)}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">{money(voucher.balanceBefore)}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">{money(voucher.balanceAfter)}</td>
                        <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">{new Date(voucher.date).toLocaleDateString('ar-EG-u-nu-latn')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      <details className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-slate-800">
          تسجيل المصروفات والحركات النقدية - تفاصيل للمحاسبة
        </summary>
        <div className="space-y-3 border-t border-slate-200 p-4">
          <p className="text-sm leading-6 text-slate-600">
            يُستخدم هذا القسم لتسجيل مصروف فعلي، رصيد بداية الخزينة، أو تصحيح دفعة تاريخية. المجموعات العلوية تعرض الموقف المالي اليومي المختصر.
          </p>
          <FinancialLedger onSummary={setAccounting} />
          {accounting && (
            <p className="text-xs font-bold text-slate-600">
              رصيد الخزينة المؤكد:{' '}
              {accounting.cashBalance === null
                ? 'غير متاح لحد ما تسجل رصيد بداية الخزينة'
                : `${accounting.cashBalance.toLocaleString('ar-EG-u-nu-latn')} ج.م`}
            </p>
          )}
        </div>
      </details>

      {/* Payment Settlement Modal */}
      <PaymentSettlementModal
        config={settlementConfig}
        onClose={() => setSettlementConfig(prev => ({ ...prev, isOpen: false }))}
      />
    </PageContainer>
  );
};

const InvoiceBalancesTable: React.FC<{
  rows: Array<{ id: string; party: string; number: string; total: number; paid: number; remaining: number; date: string }>;
  actionLabel: string;
  actionDirection: 'IN' | 'OUT';
  onAction: (row: { id: string; party: string; number: string; total: number; paid: number; remaining: number; date: string }) => void;
}> = ({ rows, actionLabel, actionDirection, onAction }) => {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-3">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h4 className="text-sm font-bold text-slate-900">جميع الفواتير مسددة بالكامل</h4>
        <p className="text-xs text-slate-500 mt-1">لا توجد مبالغ متبقية مستحقة في هذه القائمة حالياً.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] text-right text-xs">
        <thead className="bg-slate-50/90 backdrop-blur sticky top-0 z-10 border-b border-slate-200 text-slate-600 font-bold">
          <tr>
            <th className="py-3 px-4">الطرف</th>
            <th className="py-3 px-4">رقم الفاتورة</th>
            <th className="py-3 px-4">الإجمالي</th>
            <th className="py-3 px-4">المدفوع</th>
            <th className="py-3 px-4">المتبقي</th>
            <th className="py-3 px-4">التاريخ</th>
            <th className="py-3 px-4 text-center">تسوية</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(row => (
            <tr key={row.id} className="hover:bg-slate-50/70 transition-colors h-[52px]">
              <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">{row.party}</td>
              <td className="py-3.5 px-4 font-mono font-bold text-indigo-600 whitespace-nowrap">{row.number}</td>
              <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">{money(row.total)}</td>
              <td className="py-3.5 px-4 font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">{money(row.paid)}</td>
              <td className="py-3.5 px-4 font-mono font-bold text-rose-600 tabular-nums whitespace-nowrap">{money(row.remaining)}</td>
              <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">{new Date(row.date).toLocaleDateString('ar-EG-u-nu-latn')}</td>
              <td className="py-3.5 px-4 text-center whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onAction(row)}
                  className={`h-9 px-3.5 rounded-xl text-[11px] font-bold text-white transition-all shadow-xs cursor-pointer active:scale-[0.98] ${
                    actionDirection === 'IN'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {actionLabel}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const PartyCreditsTable: React.FC<{
  rows: PartyAccountSummary[];
  actionLabel: string;
  actionDirection: 'IN' | 'OUT';
  onAction: (row: PartyAccountSummary) => void;
}> = ({ rows, actionLabel, actionDirection, onAction }) => {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-3">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h4 className="text-sm font-bold text-slate-900">لا توجد أرصدة معلقة</h4>
        <p className="text-xs text-slate-500 mt-1">لا توجد دفعات زائدة أو تسويات مرتجعات تحتاج إلى إجراء.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-right text-xs">
        <thead className="bg-slate-50/90 backdrop-blur sticky top-0 z-10 border-b border-slate-200 text-slate-600 font-bold">
          <tr>
            <th className="py-3 px-4">الطرف</th>
            <th className="py-3 px-4">سبب الرصيد</th>
            <th className="py-3 px-4">المبلغ</th>
            <th className="py-3 px-4 text-center">تسوية</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(row => (
            <tr key={row.key} className="hover:bg-slate-50/70 transition-colors h-[52px]">
              <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">{row.partyName}</td>
              <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">مرتجع / دفعة مقدمة / رصيد تحت الحساب</td>
              <td className="py-3.5 px-4 font-mono font-bold text-indigo-700 tabular-nums whitespace-nowrap">{money(Math.abs(row.netBalance))}</td>
              <td className="py-3.5 px-4 text-center whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onAction(row)}
                  className={`h-9 px-3.5 rounded-xl text-[11px] font-bold text-white transition-all shadow-xs cursor-pointer active:scale-[0.98] ${
                    actionDirection === 'IN'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {actionLabel}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
