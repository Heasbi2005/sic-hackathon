/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { salesCopy } from '../i18n/salesPagesCopy';
import { useRouter } from '../router/Router';
import { normalizeRole } from '../config/navigation';
import { formatDateArabic, formatEGP } from '../utils/inventory';
import { exportInvoicesToExcel } from '../utils/exportUtils';
import {
  exportInvoicePdf,
  exportReportPdf,
  printCustomReportPdf,
  printInvoicePdf,
  ReportPdfConfig,
} from '../utils/pdfExport';
import { getInvoicePaymentSnapshot } from '../utils/accounting';
import { getDocumentLabel } from '../domain/documentRegistry';
import { UnifiedInvoiceSummary } from '../types/inventory';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { EntityDrawer } from '../components/patterns/EntityDrawer';
import {
  Button,
  DataGrid,
  DataGridColumn,
  PageContainer,
  PageHeader,
  StatusDot,
} from '../components/ui';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';

interface InvoicesPageProps {
  onNavigate?: (tab: string) => void;
  presetType?: 'stock_out' | 'purchase';
}

type PaymentFilter = 'all' | 'paid' | 'credit' | 'partial' | 'outstanding';

export const InvoicesPage: React.FC<InvoicesPageProps> = ({ onNavigate, presetType }) => {
  const { locale, t } = useLocale();
  const c = useMemo(() => salesCopy(locale), [locale]);
  const { currentUser } = useAuth();
  const { search, navigate } = useRouter();
  const go = onNavigate ?? navigate;

  const {
    unifiedInvoices,
    storeName,
    refreshData,
    isLoading,
    deletePurchaseInvoice,
    deleteStockOutInvoice,
    showToast,
  } = useInventory();

  const userRole = normalizeRole(currentUser?.role);
  const isAdmin = userRole === 'admin';
  const canWrite = userRole === 'admin' || userRole === 'staff';
  const salesInvoiceLabel = getDocumentLabel('sales_invoice', locale);
  const purchaseInvoiceLabel = getDocumentLabel('purchase_invoice', locale);

  const [searchTerm, setSearchTerm] = useState(
    () => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('q') || ''
  );
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>(() => {
    const s = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get(
      'status'
    );
    return s === 'paid' || s === 'credit' || s === 'partial' || s === 'outstanding' ? s : 'all';
  });
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [missingCostOnly, setMissingCostOnly] = useState(
    () => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('filter') === 'missing_cost'
  );

  const [drawerInvoice, setDrawerInvoice] = useState<UnifiedInvoiceSummary | null>(null);
  const [viewInvoice, setViewInvoice] = useState<PrintableInvoice | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<UnifiedInvoiceSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExportingLedgerPdf, setIsExportingLedgerPdf] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(search);
    const q = p.get('q');
    if (q !== null) setSearchTerm(q);
    const s = p.get('status');
    if (s === 'paid' || s === 'credit' || s === 'partial' || s === 'outstanding') {
      setPaymentFilter(s);
    }
    setMissingCostOnly(p.get('filter') === 'missing_cost');
  }, [search]);

  const baseInvoices = useMemo(() => {
    return unifiedInvoices.filter(inv => {
      if (inv.type === 'payment') return false;
      if (presetType && inv.type !== presetType) return false;
      return true;
    });
  }, [unifiedInvoices, presetType]);

  const counts = useMemo(() => {
    let paid = 0;
    let credit = 0;
    let partial = 0;
    for (const inv of baseInvoices) {
      if (inv.isVoid) continue;
      if (inv.paymentStatus === 'paid' || inv.paymentStatus === 'overpaid') paid++;
      else if (inv.paymentStatus === 'credit') credit++;
      else if (inv.paymentStatus === 'partial') partial++;
    }
    return {
      all: baseInvoices.length,
      paid,
      credit,
      partial,
      outstanding: credit + partial,
    };
  }, [baseInvoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const now = new Date();
    return baseInvoices.filter(inv => {
      if (paymentFilter === 'outstanding') {
        if (inv.isVoid || (inv.paymentStatus !== 'credit' && inv.paymentStatus !== 'partial')) {
          return false;
        }
      } else if (paymentFilter !== 'all' && (inv.isVoid || inv.paymentStatus !== paymentFilter)) {
        return false;
      }
      if (missingCostOnly) {
        if (inv.type !== 'stock_out') return false;
        const raw = inv.rawInvoice as { items?: Array<{ unitCostAtSale?: number }> };
        if (!raw.items?.some(it => it.unitCostAtSale === undefined)) return false;
      }

      if (q) {
        const hit =
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q) ||
          (inv.partyPhone && inv.partyPhone.includes(q)) ||
          (inv.notes && inv.notes.toLowerCase().includes(q));
        if (!hit) return false;
      }

      if (dateFilterMode !== 'all' && inv.date) {
        const invDate = new Date(inv.date);
        if (dateFilterMode === 'today') {
          if (
            invDate.getDate() !== now.getDate() ||
            invDate.getMonth() !== now.getMonth() ||
            invDate.getFullYear() !== now.getFullYear()
          ) {
            return false;
          }
        } else if (dateFilterMode === 'week') {
          const cutoff = new Date();
          cutoff.setDate(now.getDate() - 7);
          if (invDate < cutoff) return false;
        } else if (dateFilterMode === 'month') {
          const cutoff = new Date();
          cutoff.setDate(now.getDate() - 30);
          if (invDate < cutoff) return false;
        }
      }

      return true;
    });
  }, [baseInvoices, paymentFilter, searchTerm, dateFilterMode]);

  const totalNetSum = useMemo(
    () =>
      filteredInvoices
        .filter(i => i.status === 'confirmed')
        .reduce((sum, i) => sum + (i.finalTotal || 0), 0),
    [filteredInvoices]
  );

  const handleConfirmDeleteInvoice = async () => {
    if (!invoiceToDelete) return;
    setIsDeleting(true);
    if (invoiceToDelete.type === 'purchase') {
      await deletePurchaseInvoice(invoiceToDelete.id);
    } else {
      await deleteStockOutInvoice(invoiceToDelete.id);
    }
    setIsDeleting(false);
    setInvoiceToDelete(null);
  };

  const handleExportPdfLedger = async () => {
    if (filteredInvoices.length === 0) {
      showToast(c.noInvoicesExport, 'error');
      return;
    }
    setIsExportingLedgerPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const config: ReportPdfConfig = {
      title: presetType === 'purchase' ? c.ledgerPurchase : c.ledgerSales,
      documentNumber: `INV-${exportDate}`,
      profile: 'AUTO_WIDE',
      summaryStats: [
        { label: c.statCount, value: filteredInvoices.length },
        { label: c.statNet, value: formatEGP(totalNetSum) },
      ],
      columns: [
        { header: c.colInvoiceNumber, key: 'invoiceNumber', align: 'center' },
        {
          header: c.colDate,
          key: 'date',
          align: 'center',
          formatValue: (d: string) => (d ? d.slice(0, 10) : '-'),
        },
        { header: c.party, key: 'partyName' },
        { header: c.colItems, key: 'itemsCount', align: 'center' },
        { header: c.colPieces, key: 'totalPieces', align: 'center' },
        { header: c.statNet, key: 'finalTotal', align: 'left', formatValue: (v: number) => formatEGP(v) },
      ],
      data: filteredInvoices,
    };
    try {
      await exportReportPdf(config, `${c.pdfFilePrefix}_${exportDate}.pdf`);
      showToast(c.pdfExportSuccess);
    } catch {
      printCustomReportPdf(config);
    } finally {
      setIsExportingLedgerPdf(false);
    }
  };

  const columns = useMemo<Array<DataGridColumn<UnifiedInvoiceSummary>>>(
    () => [
      {
        id: 'number',
        header: c.colInvoiceNumber,
        width: 140,
        stickyStart: true,
        accessorFn: inv => inv.invoiceNumber,
        cell: inv => (
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-text-heading ltr-isolate">{inv.invoiceNumber}</span>
            {inv.isVoid && <StatusDot tone="danger" label={c.voided} />}
          </div>
        ),
      },
      {
        id: 'date',
        header: c.colDate,
        width: 115,
        accessorFn: inv => inv.date || '',
        cell: inv => (
          <span className="text-text-muted">
            {inv.date ? formatDateArabic(inv.date, locale) : '—'}
          </span>
        ),
      },
      {
        id: 'party',
        header: presetType === 'purchase' ? c.colSupplier : c.colCustomer,
        width: 180,
        accessorFn: inv => inv.partyName,
        cell: inv => (
          <span className="truncate font-medium text-text-heading">{inv.partyName}</span>
        ),
      },
      {
        id: 'itemsCount',
        header: c.colItems,
        width: 85,
        numeric: true,
        defaultHidden: true,
        accessorFn: inv => inv.itemsCount || 0,
        footerAggregate: 'sum',
      },
      {
        id: 'pieces',
        header: c.colPieces,
        width: 90,
        numeric: true,
        defaultHidden: true,
        accessorFn: inv => inv.totalPieces || 0,
        footerAggregate: 'sum',
      },
      {
        id: 'beforeDiscount',
        header: c.colBeforeDiscount,
        width: 125,
        numeric: true,
        defaultHidden: true,
        accessorFn: inv => inv.grossSubtotal || 0,
        footerAggregate: 'sum',
        cell: inv =>
          (inv.grossSubtotal || 0).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
      },
      {
        id: 'discount',
        header: c.colDiscount,
        width: 110,
        numeric: true,
        defaultHidden: true,
        accessorFn: inv => inv.totalDiscount || 0,
        footerAggregate: 'sum',
        cell: inv =>
          inv.totalDiscount > 0
            ? inv.totalDiscount.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            : '0.00',
      },
      {
        id: 'net',
        header: c.colNet,
        width: 125,
        numeric: true,
        accessorFn: inv => inv.finalTotal || 0,
        footerAggregate: 'sum',
        cell: inv => (
          <span className="font-semibold text-text-heading">
            {(inv.finalTotal || 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        ),
      },
      {
        id: 'paid',
        header: c.colPaid,
        width: 120,
        numeric: true,
        defaultHidden: true,
        accessorFn: inv =>
          inv.type === 'payment' ? inv.finalTotal : getInvoicePaymentSnapshot(inv.rawInvoice as any).amountPaid,
        footerAggregate: 'sum',
        cell: inv => {
          const snap = getInvoicePaymentSnapshot(inv.rawInvoice as any);
          return snap.amountPaid.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
        },
      },
      {
        id: 'remaining',
        header: c.colRemaining,
        width: 120,
        numeric: true,
        accessorFn: inv =>
          inv.type === 'payment'
            ? 0
            : Math.max(0, getInvoicePaymentSnapshot(inv.rawInvoice as any).remainingAmount),
        footerAggregate: 'sum',
        cell: inv => {
          const rem = Math.max(0, getInvoicePaymentSnapshot(inv.rawInvoice as any).remainingAmount);
          return (
            <span className={rem > 0 ? 'font-semibold text-warning-text' : 'text-text-muted'}>
              {rem.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          );
        },
      },
      {
        id: 'status',
        header: c.colStatus,
        width: 110,
        accessorFn: inv =>
          inv.isVoid
            ? c.statusVoid
            : inv.paymentStatus === 'paid'
              ? c.statusPaid
              : inv.paymentStatus === 'credit'
                ? c.statusCredit
                : c.statusPartial,
        cell: inv => {
          if (inv.isVoid) return <StatusDot tone="danger" label={c.voided} />;
          if (inv.paymentStatus === 'paid' || inv.paymentStatus === 'overpaid') {
            return <StatusDot tone="success" label={c.statusPaid} />;
          }
          if (inv.paymentStatus === 'credit') {
            return <StatusDot tone="danger" label={c.statusCredit} />;
          }
          return <StatusDot tone="warning" label={c.statusPartial} />;
        },
      },
    ],
    [presetType, c]
  );

  const tabs: Array<{ id: PaymentFilter; label: string; count: number }> = [
    { id: 'all', label: c.tabAll, count: counts.all },
    { id: 'paid', label: c.statusPaid, count: counts.paid },
    { id: 'credit', label: c.statusCredit, count: counts.credit },
    { id: 'partial', label: c.statusPartial, count: counts.partial },
    { id: 'outstanding', label: c.tabOutstanding, count: counts.outstanding },
  ];

  const drawerLines: Array<Record<string, any>> = drawerInvoice
    ? ((drawerInvoice.rawInvoice as any)?.items as Array<Record<string, any>>) || []
    : [];
  const drawerSnap = drawerInvoice
    ? getInvoicePaymentSnapshot(drawerInvoice.rawInvoice as any)
    : null;

  return (
    <PageContainer>
      <PageHeader
        title={
          presetType === 'stock_out'
            ? t('nav.salesInvoices')
            : presetType === 'purchase'
              ? t('nav.purchaseInvoices')
              : t('nav.invoices')
        }
        primaryAction={
          canWrite ? (
            <Button
              size="md"
              variant="primary"
              icon={<Plus className="size-4" />}
              onClick={() => go(presetType === 'purchase' ? '/purchases/new' : '/sales/new')}
            >
              {presetType === 'purchase' ? c.receiveGoods : t('dash.quickSell')}
            </Button>
          ) : undefined
        }
        secondaryActions={[
          ...(presetType !== 'purchase'
            ? [
                {
                  id: 'returns',
                  label: t('nav.returns'),
                  icon: <RotateCcw className="size-4" />,
                  onClick: () => go('/sales/returns'),
                },
              ]
            : []),
          {
            id: 'excel',
            label: 'Excel',
            icon: <FileSpreadsheet className="size-4 text-success-text" />,
            onClick: () => exportInvoicesToExcel(filteredInvoices),
          },
          {
            id: 'pdf',
            label: 'PDF',
            icon: <Download className="size-4" />,
            onClick: () => void handleExportPdfLedger(),
            loading: isExportingLedgerPdf,
          },
          {
            id: 'refresh',
            label: t('dash.refresh'),
            icon: <RefreshCw className={`size-4 ${isLoading ? 'animate-spin' : ''}`} />,
            onClick: () => void refreshData(),
          },
        ]}
      />

      <DataGrid
        gridId={presetType === 'purchase' ? 'purchase-invoices' : 'sales-invoices'}
        rows={filteredInvoices}
        columns={columns}
        getRowId={inv => inv.id}
        loading={isLoading}
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={c.searchInvoicesPlaceholder}
        onRowClick={inv => setDrawerInvoice(inv)}
        summaryText={c.summaryInvoices(
          filteredInvoices.length.toLocaleString('en-US'),
          totalNetSum.toLocaleString('en-US', { maximumFractionDigits: 2 })
        )}
        toolbarTabs={
          <>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPaymentFilter(tab.id)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
                  paymentFilter === tab.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-xs tabular-nums opacity-80 ltr-isolate">{tab.count}</span>
              </button>
            ))}
          </>
        }
        toolbarExtra={
          <select
            value={dateFilterMode}
            onChange={e => setDateFilterMode(e.target.value as any)}
            aria-label={c.periodAria}
            className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading focus:border-brand-600 focus:outline-none"
          >
            <option value="all">{c.periodAll}</option>
            <option value="today">{c.periodToday}</option>
            <option value="week">{c.periodWeek}</option>
            <option value="month">{c.periodMonth}</option>
          </select>
        }
        rowActions={inv => (
          <RowActionsMenu
            actions={[
              {
                label: c.viewDetails,
                icon: <Eye />,
                onSelect: () => setDrawerInvoice(inv),
              },
              {
                label: c.printPreview,
                icon: <Printer />,
                onSelect: () =>
                  setViewInvoice({
                    type: inv.type === 'purchase' ? 'purchase' : 'stock_out',
                    data: inv.rawInvoice as any,
                  }),
              },
              {
                label: c.exportPdf,
                icon: <Download />,
                onSelect: () =>
                  void exportInvoicePdf(
                    {
                      type: inv.type === 'purchase' ? 'purchase' : 'stock_out',
                      data: inv.rawInvoice as any,
                    },
                    { fileName: `${c.invoicePdfPrefix}_${inv.invoiceNumber}` }
                  ),
              },
              {
                label: c.reverseInvoice,
                icon: <Trash2 />,
                onSelect: () => setInvoiceToDelete(inv),
                danger: true,
                hidden: !(isAdmin && inv.status === 'confirmed'),
              },
            ]}
          />
        )}
      />

      {/* End-side Invoice Detail Drawer */}
      <EntityDrawer
        open={Boolean(drawerInvoice)}
        onClose={() => setDrawerInvoice(null)}
        size="lg"
        title={drawerInvoice ? `${drawerInvoice.invoiceNumber} — ${drawerInvoice.partyName}` : ''}
        subtitle={
          drawerInvoice
            ? c.drawerSubtitle(
                drawerInvoice.date ? formatDateArabic(drawerInvoice.date, locale) : '',
                drawerInvoice.itemsCount,
                drawerInvoice.totalPieces
              )
            : undefined
        }
        footer={
          drawerInvoice && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {drawerSnap && drawerSnap.remainingAmount > 0 && canWrite && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Wallet className="size-3.5" />}
                    onClick={() => {
                      setDrawerInvoice(null);
                      go('/finance/treasury#voucher');
                    }}
                  >
                    {c.recordPayment}
                  </Button>
                )}
                {drawerInvoice.type === 'stock_out' && canWrite && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<RotateCcw className="size-3.5" />}
                    onClick={() => {
                      setDrawerInvoice(null);
                      go('/sales/returns');
                    }}
                  >
                    {c.recordReturn}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Printer className="size-3.5" />}
                  onClick={() =>
                    printInvoicePdf({
                      type: drawerInvoice.type === 'purchase' ? 'purchase' : 'stock_out',
                      data: drawerInvoice.rawInvoice as any,
                    })
                  }
                >
                  {c.print}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Eye className="size-3.5" />}
                  onClick={() => {
                    const target = drawerInvoice;
                    setDrawerInvoice(null);
                    setViewInvoice({
                      type: target.type === 'purchase' ? 'purchase' : 'stock_out',
                      data: target.rawInvoice as any,
                    });
                  }}
                >
                  {c.viewDocument}
                </Button>
              </div>
            </div>
          )
        }
      >
        {drawerInvoice && drawerSnap && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border-default bg-surface-muted/50 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-text-muted">{c.drawerBeforeDiscount}</span>
                <strong className="tabular-nums text-text-heading">
                  {formatEGP(drawerInvoice.grossSubtotal)}
                </strong>
              </div>
              <div>
                <span className="block text-text-muted">{c.drawerNet}</span>
                <strong className="tabular-nums text-text-heading">
                  {formatEGP(drawerInvoice.finalTotal)}
                </strong>
              </div>
              <div>
                <span className="block text-text-muted">{c.drawerPaid}</span>
                <strong className="tabular-nums text-success-text">
                  {formatEGP(drawerSnap.amountPaid)}
                </strong>
              </div>
              <div>
                <span className="block text-text-muted">{c.drawerRemaining}</span>
                <strong className="tabular-nums text-warning-text">
                  {formatEGP(Math.max(0, drawerSnap.remainingAmount))}
                </strong>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border-default">
              <table className="data-grid">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{c.colItem}</th>
                    <th className="num">{c.colQty}</th>
                    <th className="num">{c.colUnitPriceEgp}</th>
                    <th className="num">{c.colNet}</th>
                  </tr>
                </thead>
                <tbody>
                  {drawerLines.map((line, i) => {
                    const qty = Number(line.pieces ?? line.quantity ?? 0);
                    const price = Number(
                      line.originalUnitPrice ?? line.unitPrice ?? line.unitCost ?? 0
                    );
                    const net = Number(line.lineNetTotal ?? line.subtotalNet ?? qty * price);
                    return (
                      <tr key={line.id || i}>
                        <td className="text-text-muted">{i + 1}</td>
                        <td className="font-medium text-text-heading">{line.productName}</td>
                        <td className="num">{qty.toLocaleString('en-US')}</td>
                        <td className="num">
                          {price.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="num font-semibold text-text-heading">
                          {net.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </EntityDrawer>

      {viewInvoice && (
        <InvoiceViewModal
          invoice={viewInvoice}
          onClose={() => setViewInvoice(null)}
          onDelete={
            isAdmin && (viewInvoice.data as any).status === 'confirmed'
              ? item => {
                  const match = unifiedInvoices.find(u => u.id === item.data.id);
                  setViewInvoice(null);
                  if (match) setInvoiceToDelete(match);
                }
              : undefined
          }
          storeName={storeName}
        />
      )}

      {invoiceToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(invoiceToDelete)}
          onClose={() => setInvoiceToDelete(null)}
          onConfirm={handleConfirmDeleteInvoice}
          isLoading={isDeleting}
          confirmText={c.confirmReverse}
          loadingText={c.reversing}
          description={c.reverseDescription}
          title={c.confirmReverseTitle(
            invoiceToDelete.type === 'purchase' ? purchaseInvoiceLabel : salesInvoiceLabel
          )}
          entityName={c.entityInvoice(invoiceToDelete.invoiceNumber, invoiceToDelete.partyName)}
        />
      )}
    </PageContainer>
  );
};
