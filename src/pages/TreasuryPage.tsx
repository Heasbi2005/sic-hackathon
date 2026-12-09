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
import { financePagesCopy } from '../i18n/financePagesCopy';

type TreasuryTab = 'ledger' | 'receivables' | 'payables';

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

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
  const { t, locale } = useLocale();
  const copy = useMemo(() => financePagesCopy(locale), [locale]);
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
      await cancelPaymentVoucher(voidTarget.id, copy.treasury.voidReason);
      setVoidTarget(null);
    } finally {
      setVoiding(false);
    }
  };

  const ledgerColumns = useMemo<Array<DataGridColumn<TreasuryLedgerRow>>>(
    () => [
      {
        id: 'date',
        header: copy.treasury.colDate,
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
        header: copy.treasury.colDocNumber,
        width: 130,
        stickyStart: true,
        accessorFn: r => r.docNumber,
        cell: r => <span className="font-medium text-text-heading ltr-isolate">{r.docNumber}</span>,
      },
      {
        id: 'partyName',
        header: copy.treasury.colParty,
        width: 180,
        accessorFn: r => r.partyName,
      },
      {
        id: 'type',
        header: copy.treasury.colType,
        width: 115,
        defaultHidden: true,
        accessorFn: r => copy.treasury.ledgerType(r.type),
      },
      {
        id: 'amountIn',
        header: copy.treasury.colIn(currency),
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
        header: copy.treasury.colOut(currency),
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
        header: copy.treasury.colBalance(currency),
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
    [currency, copy]
  );

  const agingColumns = (partyKind: 'customer' | 'supplier'): Array<DataGridColumn<PartyAgingRow>> => [
    {
      id: 'partyName',
      header: partyKind === 'customer' ? copy.treasury.colCustomer : copy.treasury.colSupplier,
      width: 190,
      stickyStart: true,
      accessorFn: r => r.partyName,
      cell: r => <span className="font-semibold text-text-heading">{r.partyName}</span>,
    },
    {
      id: 'totalBilled',
      header: copy.treasury.colTotal(currency),
      width: 115,
      numeric: true,
      accessorFn: r => r.totalBilled,
      footerAggregate: 'sum',
      cell: r => fmt(r.totalBilled),
    },
    {
      id: 'totalPaid',
      header: copy.treasury.colPaid(currency),
      width: 115,
      numeric: true,
      accessorFn: r => r.totalPaid,
      footerAggregate: 'sum',
      cell: r => <span className="text-success-text">{fmt(r.totalPaid)}</span>,
    },
    {
      id: 'remaining',
      header: copy.treasury.colRemaining(currency),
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
      header: copy.treasury.bucket0to30,
      width: 100,
      numeric: true,
      defaultHidden: true,
      accessorFn: r => r.bucket0to30,
      footerAggregate: 'sum',
      cell: r => fmt(r.bucket0to30),
    },
    {
      id: 'b31to60',
      header: copy.treasury.bucket31to60,
      width: 100,
      numeric: true,
      defaultHidden: true,
      accessorFn: r => r.bucket31to60,
      footerAggregate: 'sum',
      cell: r => fmt(r.bucket31to60),
    },
    {
      id: 'b61Plus',
      header: copy.treasury.bucket61Plus,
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
      header: copy.treasury.oldestInvoice,
      width: 95,
      numeric: true,
      defaultHidden: true,
      accessorFn: r => r.oldestInvoiceAgeDays,
      cell: r => (
        <span className="text-text-muted">
          {r.oldestInvoiceAgeDays > 0 ? copy.treasury.days(r.oldestInvoiceAgeDays) : '—'}
        </span>
      ),
    },
  ];

  const receivableColumns = useMemo(() => agingColumns('customer'), [currency, copy]);
  const payableColumns = useMemo(() => agingColumns('supplier'), [currency, copy]);

  const showOpeningNotice = summary.cashInBox < 0 || !hasOpening;

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={t('treasury.title')}
        badge={
          <span
            className={`inline-flex items-center rounded-md px-3 py-1 text-base font-bold tabular-nums ltr-isolate ${
              summary.cashInBox < 0
                ? 'bg-danger-bg text-danger-text'
                : 'bg-surface-muted text-text-heading'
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
        primaryAction={
          canWrite ? (
            <Button
              variant="primary"
              size="md"
              icon={<ArrowDownLeft className="size-4" />}
              onClick={() => setVoucherDrawer({ open: true, preset: { direction: 'IN' } })}
            >
              {t('treasury.receiveVoucher')}
            </Button>
          ) : undefined
        }
        secondaryActions={
          canWrite
            ? [
                {
                  id: 'pay-voucher',
                  label: t('treasury.payVoucher'),
                  onClick: () => setVoucherDrawer({ open: true, preset: { direction: 'OUT' } }),
                },
              ]
            : undefined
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
          searchPlaceholder={copy.treasury.searchLedger}
          toolbarExtra={
            <select
              aria-label={copy.treasury.movementTypeAria}
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value as typeof typeFilter)}
              className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading"
            >
              <option value="all">{copy.treasury.allMovements}</option>
              {(
                [
                  'opening_balance',
                  'sale_cash',
                  'purchase_cash',
                  'voucher_in',
                  'voucher_out',
                  'return_refund',
                  'expense',
                  'manual_entry',
                ] as TreasuryLedgerType[]
              ).map(key => (
                <option key={key} value={key}>
                  {copy.treasury.ledgerType(key)}
                </option>
              ))}
            </select>
          }
          emptyMessage={copy.treasury.emptyLedger}
          rowActions={row =>
            row.voucher ? (
              <RowActionsMenu
                actions={[
                  {
                    label: copy.treasury.printVoucher,
                    icon: <Printer />,
                    onSelect: () =>
                      printCustomReportPdf(
                        buildPaymentVoucherPdfConfig(row.voucher!, defaultPrintProfile as any)
                      ),
                  },
                  {
                    label: copy.treasury.exportPdf,
                    icon: <Download />,
                    onSelect: () =>
                      void exportReportPdf(
                        buildPaymentVoucherPdfConfig(row.voucher!, defaultPrintProfile as any),
                        `${row.voucher!.voucherNumber}.pdf`
                      ),
                  },
                  {
                    label: copy.treasury.voidVoucher,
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
          searchPlaceholder={copy.treasury.searchCustomer}
          emptyMessage={copy.treasury.emptyReceivables}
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
          searchPlaceholder={copy.treasury.searchSupplier}
          emptyMessage={copy.treasury.emptyPayables}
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
        title={copy.treasury.voidTitle}
        description={
          voidTarget ? copy.treasury.voidDesc(voidTarget.voucherNumber) : ''
        }
        confirmText={copy.treasury.voidConfirm}
        tone="danger"
        isLoading={voiding}
        onConfirm={() => void handleConfirmVoid()}
        onClose={() => setVoidTarget(null)}
      />
    </PageContainer>
  );
};
