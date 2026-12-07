import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileText,
  Printer,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { normalizeRole } from '../config/navigation';
import {
  buildPartyAging,
  buildTreasuryLedger,
  calculateFinancialSummary,
  hasConfiguredOpeningBalance,
  type PartyAgingRow,
  type TreasuryLedgerRow,
  type TreasuryLedgerType,
} from '../utils/accounting';
import {
  buildPaymentVoucherPdfConfig,
  exportReportPdf,
  printCustomReportPdf,
} from '../utils/pdfExport';
import {
  Button,
  ConfirmDialog,
  DataGrid,
  type DataGridColumn,
  PageContainer,
  PageHeader,
  RowActionsMenu,
} from '../components/ui';
import {
  PartyStatementDrawer,
  type StatementTarget,
} from '../components/payments/PartyStatementDrawer';
import {
  VoucherDrawer,
  type VoucherDrawerPreset,
} from '../components/payments/VoucherDrawer';
import type { PaymentVoucher } from '../types/inventory';

type TreasuryTab = 'ledger' | 'receivables' | 'payables';

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const ledgerTypeLabel: Record<TreasuryLedgerType, string> = {
  opening_balance: 'رصيد افتتاحي',
  sale_cash: 'تحصيل بيع',
  purchase_cash: 'سداد شراء',
  voucher_in: 'سند قبض',
  voucher_out: 'سند صرف',
  return_refund: 'تسوية مرتجع',
  expense: 'مصروف',
  manual_entry: 'قيد نقدي',
};

export const TreasuryPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    financialEntries,
    expenses,
    openingBalance,
    products,
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    inventoryAudits,
    currency,
    appSettings,
    cancelPaymentVoucher,
  } = useInventory();
  const { t } = useLocale();
  const { search, navigate } = useRouter();

  const readTab = (): TreasuryTab => {
    const tab = new URLSearchParams(search).get('tab');
    if (tab === 'receivables' || tab === 'payables') return tab;
    return 'ledger';
  };

  const [activeTab, setActiveTab] = useState<TreasuryTab>(readTab);
  useEffect(() => {
    setActiveTab(readTab());
  }, [search]);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TreasuryLedgerType>('all');
  const [voucherDrawer, setVoucherDrawer] = useState<{
    open: boolean;
    preset: VoucherDrawerPreset | null;
  }>({ open: false, preset: null });
  const [statementTarget, setStatementTarget] = useState<StatementTarget | null>(null);
  const [voidTarget, setVoidTarget] = useState<PaymentVoucher | null>(null);
  const [voiding, setVoiding] = useState(false);

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';
  const isAdmin = normalizeRole(currentUser?.role) === 'admin';
  const defaultPrintProfile = appSettings?.defaultPrintProfile === 'THERMAL_80'
    ? 'THERMAL_80'
    : appSettings?.defaultPrintProfile === 'THERMAL_58'
      ? 'THERMAL_58'
      : 'A4';

  const summary = useMemo(
    () =>
      calculateFinancialSummary({
        products,
        companies,
        suppliers,
        delegates,
        purchaseInvoices,
        stockOutInvoices,
        returns,
        paymentVouchers,
        inventoryAudits,
        expensesList: expenses,
        openingBalance,
        financialEntries,
      }),
    [
      products,
      companies,
      suppliers,
      delegates,
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
      inventoryAudits,
      expenses,
      openingBalance,
      financialEntries,
    ]
  );

  const hasOpening = useMemo(
    () => hasConfiguredOpeningBalance(openingBalance, financialEntries),
    [openingBalance, financialEntries]
  );

  const ledgerRows = useMemo(
    () =>
      buildTreasuryLedger({
        purchaseInvoices,
        stockOutInvoices,
        returns,
        paymentVouchers,
        expensesList: expenses,
        openingBalance,
        financialEntries,
      }),
    [
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
      expenses,
      openingBalance,
      financialEntries,
    ]
  );

  const filteredLedger = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ledgerRows.filter(row => {
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      if (!q) return true;
      return (
        row.docNumber.toLowerCase().includes(q) ||
        row.partyName.toLowerCase().includes(q) ||
        (row.note && row.note.toLowerCase().includes(q))
      );
    });
  }, [ledgerRows, typeFilter, query]);

  const customerAging = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = buildPartyAging({
      partyKind: 'customer',
      companies,
      suppliers,
      delegates,
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
    });
    return q ? rows.filter(r => r.partyName.toLowerCase().includes(q)) : rows;
  }, [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers, query]);

  const supplierAging = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = buildPartyAging({
      partyKind: 'supplier',
      companies,
      suppliers,
      delegates,
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
    });
    return q ? rows.filter(r => r.partyName.toLowerCase().includes(q)) : rows;
  }, [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers, query]);

  const handleConfirmVoid = async () => {
    if (!voidTarget || voiding) return;
    setVoiding(true);
    try {
      await cancelPaymentVoucher(voidTarget.id, 'إلغاء من شاشة الخزينة');
      setVoidTarget(null);
    } finally {
      setVoiding(false);
    }
  };

  const ledgerColumns = useMemo<Array<DataGridColumn<TreasuryLedgerRow>>>(
    () => [
      {
        id: 'date',
        header: 'التاريخ',
        width: 110,
        accessorFn: r => r.date,
        cell: r => (
          <span className="text-text-muted tabular-nums ltr-isolate">
            {new Date(r.date).toLocaleDateString('ar-EG-u-nu-latn')}
          </span>
        ),
      },
      {
        id: 'docNumber',
        header: 'رقم المستند',
        width: 130,
        stickyStart: true,
        accessorFn: r => r.docNumber,
        cell: r => <span className="font-medium text-text-heading ltr-isolate">{r.docNumber}</span>,
      },
      {
        id: 'partyName',
        header: 'الطرف / البند',
        width: 180,
        accessorFn: r => r.partyName,
      },
      {
        id: 'type',
        header: 'النوع',
        width: 115,
        accessorFn: r => ledgerTypeLabel[r.type],
      },
      {
        id: 'amountIn',
        header: `وارد · ${currency}`,
        width: 120,
        numeric: true,
        accessorFn: r => r.amountIn,
        footerAggregate: 'sum',
        cell: r =>
          r.amountIn > 0 ? (
            <span className="font-medium text-success-text">{fmt(r.amountIn)}</span>
          ) : (
            <span className="text-text-subtle">—</span>
          ),
      },
      {
        id: 'amountOut',
        header: `صادر · ${currency}`,
        width: 120,
        numeric: true,
        accessorFn: r => r.amountOut,
        footerAggregate: 'sum',
        cell: r =>
          r.amountOut > 0 ? (
            <span className="font-medium text-danger-text">{fmt(r.amountOut)}</span>
          ) : (
            <span className="text-text-subtle">—</span>
          ),
      },
      {
        id: 'runningBalance',
        header: `الرصيد · ${currency}`,
        width: 130,
        numeric: true,
        accessorFn: r => r.runningBalance,
        cell: r => (
          <span className={`font-semibold ${r.runningBalance < 0 ? 'text-danger-text' : 'text-text-heading'}`}>
            {fmt(r.runningBalance)}
          </span>
        ),
      },
    ],
    [currency]
  );

  const agingColumns = (partyKind: 'customer' | 'supplier'): Array<DataGridColumn<PartyAgingRow>> => [
    {
      id: 'partyName',
      header: partyKind === 'customer' ? 'العميل' : 'المورد',
      width: 190,
      stickyStart: true,
      accessorFn: r => r.partyName,
      cell: r => <span className="font-semibold text-text-heading">{r.partyName}</span>,
    },
    {
      id: 'totalBilled',
      header: `الإجمالي · ${currency}`,
      width: 115,
      numeric: true,
      accessorFn: r => r.totalBilled,
      footerAggregate: 'sum',
      cell: r => fmt(r.totalBilled),
    },
    {
      id: 'totalPaid',
      header: `المدفوع · ${currency}`,
      width: 115,
      numeric: true,
      accessorFn: r => r.totalPaid,
      footerAggregate: 'sum',
      cell: r => <span className="text-success-text">{fmt(r.totalPaid)}</span>,
    },
    {
      id: 'remaining',
      header: `المتبقي · ${currency}`,
      width: 120,
      numeric: true,
      accessorFn: r => r.remaining,
      footerAggregate: 'sum',
      cell: r => (
        <span className={`font-semibold ${r.remaining > 0 ? 'text-danger-text' : 'text-text-muted'}`}>
          {fmt(r.remaining)}
        </span>
      ),
    },
    {
      id: 'b0to30',
      header: '0–30 يوم',
      width: 100,
      numeric: true,
      accessorFn: r => r.bucket0to30,
      footerAggregate: 'sum',
      cell: r => fmt(r.bucket0to30),
    },
    {
      id: 'b31to60',
      header: '31–60 يوم',
      width: 100,
      numeric: true,
      accessorFn: r => r.bucket31to60,
      footerAggregate: 'sum',
      cell: r => fmt(r.bucket31to60),
    },
    {
      id: 'b61Plus',
      header: '61+ يوم',
      width: 100,
      numeric: true,
      accessorFn: r => r.bucket61Plus,
      footerAggregate: 'sum',
      cell: r => (
        <span className={r.bucket61Plus > 0 ? 'font-semibold text-danger-text' : ''}>
          {fmt(r.bucket61Plus)}
        </span>
      ),
    },
    {
      id: 'oldestAge',
      header: 'أقدم فاتورة',
      width: 95,
      numeric: true,
      accessorFn: r => r.oldestInvoiceAgeDays,
      cell: r => (
        <span className="text-text-muted">
          {r.oldestInvoiceAgeDays > 0 ? `${r.oldestInvoiceAgeDays} يوم` : '—'}
        </span>
      ),
    },
  ];

  const receivableColumns = useMemo(() => agingColumns('customer'), [currency]);
  const payableColumns = useMemo(() => agingColumns('supplier'), [currency]);

  const showOpeningNotice = summary.cashInBox < 0 || !hasOpening;

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={t('treasury.title')}
        icon={<Wallet className="size-5" />}
        badge={
          <span
            className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums ltr-isolate ${
              summary.cashInBox < 0
                ? 'border-danger/30 bg-danger-bg text-danger-text'
                : 'border-border-default bg-surface-muted text-text-heading'
            }`}
          >
            {summary.paymentDataIncomplete ? '—' : `${fmt(summary.cashInBox)} ${currency}`}
          </span>
        }
        tabs={[
          { id: 'ledger', label: t('treasury.tabLedger'), count: ledgerRows.length },
          { id: 'receivables', label: t('treasury.tabReceivables'), count: customerAging.length },
          { id: 'payables', label: t('treasury.tabPayables'), count: supplierAging.length },
        ]}
        activeTab={activeTab}
        onTabChange={next => {
          const tab = next as TreasuryTab;
          setActiveTab(tab);
          navigate(tab === 'ledger' ? '/finance/treasury' : `/finance/treasury?tab=${tab}`, {
            replace: true,
          });
        }}
        actions={
          canWrite ? (
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowDownLeft className="size-4" />}
                onClick={() => setVoucherDrawer({ open: true, preset: { direction: 'IN' } })}
              >
                {t('treasury.receiveVoucher')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<ArrowUpRight className="size-4" />}
                onClick={() => setVoucherDrawer({ open: true, preset: { direction: 'OUT' } })}
              >
                {t('treasury.payVoucher')}
              </Button>
            </div>
          ) : undefined
        }
      />

      {showOpeningNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-warning-bg px-3 py-2 text-xs text-warning-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>{t('treasury.setOpeningNotice')}</span>
          </span>
          <button
            type="button"
            onClick={() => navigate('/settings?tab=opening')}
            className="cursor-pointer font-semibold underline hover:opacity-80"
          >
            {t('treasury.setOpeningAction')}
          </button>
        </div>
      )}

      {activeTab === 'ledger' && (
        <DataGrid
          gridId="treasury-ledger-v2"
          rows={filteredLedger}
          columns={ledgerColumns}
          getRowId={r => r.id}
          searchValue={query}
          onSearchChange={setQuery}
          searchPlaceholder="ابحث برقم المستند أو الطرف..."
          toolbarExtra={
            <select
              aria-label="نوع الحركة"
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value as typeof typeFilter)}
              className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs text-text-heading"
            >
              <option value="all">كل الحركات</option>
              {Object.entries(ledgerTypeLabel).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          }
          emptyMessage="لا توجد حركات مسجلة في الخزينة بعد."
          rowActions={row =>
            row.voucher ? (
              <RowActionsMenu
                actions={[
                  {
                    label: 'طباعة السند',
                    icon: <Printer />,
                    onSelect: () =>
                      printCustomReportPdf(
                        buildPaymentVoucherPdfConfig(row.voucher!, defaultPrintProfile as any)
                      ),
                  },
                  {
                    label: 'تصدير PDF',
                    icon: <Download />,
                    onSelect: () =>
                      void exportReportPdf(
                        buildPaymentVoucherPdfConfig(row.voucher!, defaultPrintProfile as any),
                        `${row.voucher!.voucherNumber}.pdf`
                      ),
                  },
                  {
                    label: 'إلغاء السند',
                    icon: <XCircle />,
                    danger: true,
                    hidden: !(isAdmin && row.voucher!.status === 'confirmed'),
                    onSelect: () => setVoidTarget(row.voucher!),
                  },
                ]}
              />
            ) : null
          }
        />
      )}

      {activeTab === 'receivables' && (
        <DataGrid
          gridId="treasury-receivables-v2"
          rows={customerAging}
          columns={receivableColumns}
          getRowId={r => r.key}
          searchValue={query}
          onSearchChange={setQuery}
          searchPlaceholder="ابحث عن عميل..."
          emptyMessage="لا توجد أرصدة عملاء مفتوحة."
          rowActions={row => (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<FileText className="size-3.5" />}
                onClick={() =>
                  setStatementTarget({
                    partyKind: 'customer',
                    partyId: row.partyId,
                    partyName: row.partyName,
                  })
                }
              >
                {t('treasury.statement')}
              </Button>
              {canWrite && row.remaining > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setVoucherDrawer({
                      open: true,
                      preset: {
                        direction: 'IN',
                        partyKey: row.key,
                        partyType: row.partyType,
                        partyId: row.partyId,
                        partyName: row.partyName,
                        initialAmount: row.remaining,
                      },
                    })
                  }
                >
                  {t('treasury.settle')}
                </Button>
              )}
            </div>
          )}
        />
      )}

      {activeTab === 'payables' && (
        <DataGrid
          gridId="treasury-payables-v2"
          rows={supplierAging}
          columns={payableColumns}
          getRowId={r => r.key}
          searchValue={query}
          onSearchChange={setQuery}
          searchPlaceholder="ابحث عن مورد..."
          emptyMessage="لا توجد التزامات موردين مفتوحة."
          rowActions={row => (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<FileText className="size-3.5" />}
                onClick={() =>
                  setStatementTarget({
                    partyKind: 'supplier',
                    partyId: row.partyId,
                    partyName: row.partyName,
                  })
                }
              >
                {t('treasury.statement')}
              </Button>
              {canWrite && row.remaining > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setVoucherDrawer({
                      open: true,
                      preset: {
                        direction: 'OUT',
                        partyKey: row.key,
                        partyType: 'supplier',
                        partyId: row.partyId,
                        partyName: row.partyName,
                        initialAmount: row.remaining,
                      },
                    })
                  }
                >
                  {t('treasury.settle')}
                </Button>
              )}
            </div>
          )}
        />
      )}

      <VoucherDrawer
        open={voucherDrawer.open}
        preset={voucherDrawer.preset}
        onClose={() => setVoucherDrawer({ open: false, preset: null })}
      />

      <PartyStatementDrawer
        target={statementTarget}
        onClose={() => setStatementTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(voidTarget)}
        title="إلغاء سند السداد"
        description={
          voidTarget
            ? `سيتم إلغاء السند ${voidTarget.voucherNumber} وعكس أثره على الخزينة والفواتير المرتبطة.`
            : ''
        }
        confirmText="تأكيد الإلغاء"
        tone="danger"
        isLoading={voiding}
        onConfirm={() => void handleConfirmVoid()}
        onClose={() => setVoidTarget(null)}
      />
    </PageContainer>
  );
};
