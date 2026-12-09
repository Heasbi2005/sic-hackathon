/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import {
  FileSpreadsheet,
  FileText,
  Plus,
  Eye,
  ArrowDownLeft,
  Truck,
  RotateCcw,
  ClipboardCheck,
} from 'lucide-react';
import { formatDateArabic, formatEGP } from '../utils/inventory';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../types/inventory';
import { Button } from '../components/ui/Button';
import { DataGrid, DataGridColumn } from '../components/ui/DataGrid';
import { StatusDot } from '../components/ui/StatusDot';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';
import { getDocumentLabel } from '../domain/documentRegistry';
import { useLocale } from '../context/LocaleContext';
import { movementsPageCopy } from '../i18n/inventoryPagesCopy';

// Unified Movement Record Representation
interface UnifiedMovementRecord {
  id: string;
  movementNumber: string;
  type: 'in' | 'out' | 'return_customer' | 'return_supplier' | 'adjustment';
  date: string;
  timestamp: number;
  companyName: string;
  partyName: string;
  itemsSummary: string;
  itemsCount: number;
  totalPieces: number;
  netTotal: number;
  statusLabel: string;
  statusVariant: 'success' | 'warning' | 'error' | 'brand' | 'neutral';
  rawInvoice?: PurchaseInvoice | StockOutInvoice | InventoryReturn;
}

/**
 * Secondary "status" of a movement (distinct from its type):
 * payment state for invoices, stock disposition for returns, "reconciled" for adjustments.
 */
function getRecordStatus(
  rec: UnifiedMovementRecord,
  m: ReturnType<typeof movementsPageCopy>
): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' } {
  const raw = rec.rawInvoice as { paymentStatus?: string; disposition?: string } | undefined;
  if (rec.type === 'in' || rec.type === 'out') {
    if (raw?.paymentStatus === 'credit') return { label: m.paymentCredit, tone: 'warning' };
    if (raw?.paymentStatus === 'partial') return { label: m.paymentPartial, tone: 'warning' };
    return { label: m.paymentPaid, tone: 'success' };
  }
  if (rec.type === 'return_customer' || rec.type === 'return_supplier') {
    if (raw?.disposition === 'damaged') return { label: m.dispositionDamaged, tone: 'danger' };
    if (raw?.disposition === 'quarantine') return { label: m.dispositionQuarantine, tone: 'warning' };
    return { label: m.dispositionSellable, tone: 'success' };
  }
  return { label: m.adjustmentDone, tone: 'neutral' };
}

export const MovementsPage: React.FC = () => {
  const {
    movements,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    companies,
    products,
    storeName,
    showToast,
  } = useInventory();
  const { locale } = useLocale();
  const m = useMemo(() => movementsPageCopy(locale), [locale]);
  const { navigate } = useRouter();

  const formatMovementDate = useCallback(
    (dateStr: string) =>
      locale === 'en'
        ? new Date(`${dateStr}T12:00:00`).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })
        : formatDateArabic(dateStr),
    [locale]
  );

  // Filters State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCompany, setSelectedCompany] = useState('all');
  const [selectedType, setSelectedType] = useState<'all' | 'in' | 'out' | 'return'>('all');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [viewingInvoice, setViewingInvoice] = useState<PrintableInvoice | null>(null);

  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setIsAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Product Company Resolver Map
  const productCompanyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const comp = p.brand || p.supplierName || m.generalBrand;
      map.set(p.id, comp);
      map.set(p.name.trim().toLowerCase(), comp);
      map.set(p.code.trim().toLowerCase(), comp);
    }
    return map;
  }, [products, m.generalBrand]);

  // Aggregate Unified Movement Records
  const allRecords = useMemo(() => {
    const records: UnifiedMovementRecord[] = [];

    // 1. Purchase Invoices (استلام)
    for (const pi of purchaseInvoices) {
      const items = pi.items || [];
      const itemsSummary =
        items.map(it => it.productName).filter(Boolean).join(locale === 'en' ? ', ' : '، ') || m.mixedItems;
      const totalPieces = pi.totalPieces || items.reduce((sum, it) => sum + (it.pieces || it.quantity || 0), 0);

      records.push({
        id: `pur-${pi.id}`,
        movementNumber: pi.invoiceNumber || `IW-REC-${pi.id.slice(0, 8)}`,
        type: 'in',
        date: pi.date || pi.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        timestamp: new Date(pi.createdAt || pi.date).getTime() || Date.now(),
        companyName: pi.supplierName || m.defaultSupplier,
        partyName: pi.delegateName || pi.supplierName || m.defaultSupplierParty,
        itemsSummary,
        itemsCount: items.length,
        totalPieces,
        netTotal: pi.netTotal || 0,
        statusLabel: m.typeIn,
        statusVariant: 'success',
        rawInvoice: pi,
      });
    }

    // 2. Stock Out Invoices (صرف)
    for (const so of stockOutInvoices) {
      const items = so.items || [];
      const itemsSummary =
        items.map(it => it.productName).filter(Boolean).join(locale === 'en' ? ', ' : '، ') || m.dispensedItems;
      const totalPieces = so.totalPieces || items.reduce((sum, it) => sum + (it.pieces || it.quantity || 0), 0);

      const detectedCompanies = new Set<string>();
      for (const it of items) {
        const comp = productCompanyMap.get(it.productId) || productCompanyMap.get(it.productName.trim().toLowerCase());
        if (comp && comp !== m.generalBrand) detectedCompanies.add(comp);
      }
      const companyLabel = detectedCompanies.size === 1
        ? Array.from(detectedCompanies)[0]
        : detectedCompanies.size > 1
        ? m.multiCompany(detectedCompanies.size)
        : m.generalCompany;

      records.push({
        id: `out-${so.id}`,
        movementNumber: so.invoiceNumber || `IW-OUT-${so.id.slice(0, 8)}`,
        type: 'out',
        date: so.date || so.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        timestamp: new Date(so.createdAt || so.date).getTime() || Date.now(),
        companyName: companyLabel,
        partyName: so.customerName || m.customerParty,
        itemsSummary,
        itemsCount: items.length,
        totalPieces,
        netTotal: so.finalTotal ?? so.netTotal ?? 0,
        statusLabel: m.typeOut,
        statusVariant: 'brand',
        rawInvoice: so,
      });
    }

    // 3. Returns (مرتجعات)
    for (const ret of returns) {
      const isCust = ret.direction === 'customer';
      const comp = productCompanyMap.get(ret.productId) || m.generalBrand;

      records.push({
        id: `ret-${ret.id}`,
        movementNumber: ret.originalReference ? `RET-${ret.originalReference}` : `IW-RET-${ret.id.slice(0, 8)}`,
        type: isCust ? 'return_customer' : 'return_supplier',
        date: ret.timestamp ? ret.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10),
        timestamp: new Date(ret.timestamp).getTime() || Date.now(),
        companyName: comp,
        partyName: ret.party || (isCust ? m.customerShort : m.supplierShort),
        itemsSummary: ret.productName,
        itemsCount: 1,
        totalPieces: ret.quantity,
        netTotal: ret.totalRefundAmount || 0,
        statusLabel: isCust ? m.typeCustReturn : m.typeSupReturn,
        statusVariant: 'warning',
        rawInvoice: ret,
      });
    }

    // 4. Inventory Adjustments (تسويات جرد)
    const adjustments = movements.filter(m => m.type === 'adjustment');
    for (const adj of adjustments) {
      const comp = productCompanyMap.get(adj.productId) || m.generalBrand;
      records.push({
        id: `adj-${adj.id}`,
        movementNumber: adj.reference || `IW-ADJ-${adj.id.slice(0, 8)}`,
        type: 'adjustment',
        date: adj.timestamp ? adj.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10),
        timestamp: new Date(adj.timestamp).getTime() || Date.now(),
        companyName: comp,
        partyName: adj.party || m.warehouseAdjustment,
        itemsSummary: adj.productName,
        itemsCount: 1,
        totalPieces: Math.abs(adj.quantity),
        netTotal: Math.abs(adj.quantity) * (adj.unitCost || 0),
        statusLabel: m.typeAdjustment,
        statusVariant: 'neutral',
      });
    }

    // Sort newest first
    return records.sort((a, b) => b.timestamp - a.timestamp);
  }, [purchaseInvoices, stockOutInvoices, returns, movements, productCompanyMap, locale, m]);

  // Filtered Records
  const filteredRecords = useMemo(() => {
    return allRecords.filter(rec => {
      // 1. Search filter
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchNumber = rec.movementNumber.toLowerCase().includes(term);
        const matchCompany = rec.companyName.toLowerCase().includes(term);
        const matchParty = rec.partyName.toLowerCase().includes(term);
        const matchItems = rec.itemsSummary.toLowerCase().includes(term);
        if (!matchNumber && !matchCompany && !matchParty && !matchItems) return false;
      }

      // 2. Company filter
      if (selectedCompany !== 'all') {
        if (!rec.companyName.toLowerCase().includes(selectedCompany.toLowerCase())) return false;
      }

      // 3. Movement Type filter
      if (selectedType !== 'all') {
        if (selectedType === 'in' && rec.type !== 'in') return false;
        if (selectedType === 'out' && rec.type !== 'out') return false;
        if (selectedType === 'return' && !rec.type.startsWith('return')) return false;
      }

      // 4. Date Range filter
      if (dateRange.start && rec.date < dateRange.start) return false;
      if (dateRange.end && rec.date > dateRange.end) return false;

      return true;
    });
  }, [allRecords, searchTerm, selectedCompany, selectedType, dateRange]);

  // Summary Metrics
  const summaryStats = useMemo(() => {
    let totalPieces = 0;
    let totalAmount = 0;
    let inCount = 0;
    let outCount = 0;
    let retCount = 0;

    for (const r of filteredRecords) {
      totalPieces += r.totalPieces;
      totalAmount += r.netTotal;
      if (r.type === 'in') inCount++;
      else if (r.type === 'out') outCount++;
      else if (r.type.startsWith('return')) retCount++;
    }

    const totalOps = inCount + outCount + retCount || 1;
    const inPct = Math.round((inCount / totalOps) * 100);
    const outPct = Math.round((outCount / totalOps) * 100);
    const retPct = Math.max(0, 100 - inPct - outPct);

    return {
      invoicesCount: filteredRecords.length,
      totalPieces,
      totalAmount,
      inCount,
      outCount,
      retCount,
      inPct,
      outPct,
      retPct,
    };
  }, [filteredRecords]);

  // Open Invoice in Viewer Modal
  const handleViewInvoice = (rec: UnifiedMovementRecord) => {
    if (!rec.rawInvoice) return;
    if (rec.type === 'in') {
      setViewingInvoice({ type: 'purchase', data: rec.rawInvoice as PurchaseInvoice });
    } else if (rec.type === 'out') {
      setViewingInvoice({ type: 'stock_out', data: rec.rawInvoice as StockOutInvoice });
    } else if (rec.type === 'return_customer') {
      setViewingInvoice({ type: 'customer_return', data: rec.rawInvoice as InventoryReturn });
    } else if (rec.type === 'return_supplier') {
      setViewingInvoice({ type: 'supplier_return', data: rec.rawInvoice as InventoryReturn });
    }
  };

  // Export to Excel / CSV
  const handleExportExcel = () => {
    const headers = m.excelHeaders;

    const rows = filteredRecords.map(r => [
      `"${r.movementNumber}"`,
      `"${r.statusLabel}"`,
      `"${r.companyName}"`,
      `"${r.partyName.replace(/"/g, '""')}"`,
      `"${r.itemsSummary.replace(/"/g, '""')}"`,
      r.totalPieces,
      r.netTotal.toFixed(2),
      `"${r.date}"`,
      `"${r.statusLabel}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', m.excelFilename(new Date().toISOString().slice(0, 10)));
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(m.excelExported, 'success');
  };

  // Export to PDF
  const handleExportPDF = async () => {
    if (filteredRecords.length === 0) {
      showToast(m.pdfNoRows, 'error');
      return;
    }
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const piecesLocale = locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn';
    const config: ReportPdfConfig = {
      title: m.pdfTitle,
      subtitle: m.pdfSubtitle,
      badge: m.pdfBadge,
      documentNumber: `MOV-${exportDate}`,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: m.pdfMetaReportDate, value: m.formatReportDate(new Date()) },
        { label: m.pdfMetaManager, value: m.pdfMetaManagerValue },
        {
          label: m.pdfMetaCompany,
          value: selectedCompany === 'all' ? m.allCompanies : selectedCompany,
        },
        {
          label: m.pdfMetaType,
          value:
            selectedType === 'all'
              ? m.pdfTypeAll
              : selectedType === 'in'
              ? m.pdfTypeIn
              : selectedType === 'out'
              ? m.pdfTypeOut
              : m.pdfTypeReturn,
        },
        { label: m.pdfMetaInvoiceCount, value: `${filteredRecords.length}` },
      ],
      summaryCards: [
        { label: m.pdfCardShown, value: `${summaryStats.invoicesCount}`, hint: m.pdfCardShownHint },
        {
          label: m.pdfCardPieces,
          value: `${summaryStats.totalPieces.toLocaleString(piecesLocale)} ${locale === 'en' ? 'p' : 'ق'}`,
          hint: m.pdfCardPiecesHint,
        },
        { label: m.pdfCardAmount, value: formatEGP(summaryStats.totalAmount), hint: m.pdfCardAmountHint },
      ],
      columns: [
        { header: m.pdfColInv, key: 'inv', align: 'center', width: '16%' },
        { header: m.pdfColType, key: 'type', align: 'center', width: '10%' },
        { header: m.pdfColComp, key: 'comp', align: 'right', width: '18%' },
        { header: m.pdfColItems, key: 'items', align: 'right', width: '22%' },
        { header: m.pdfColPieces, key: 'pieces', align: 'center', width: '10%' },
        { header: m.pdfColTotal, key: 'total', align: 'left', width: '12%' },
        { header: m.pdfColDate, key: 'date', align: 'center', width: '12%' },
      ],
      rows: filteredRecords.map(r => ({
        inv: r.movementNumber,
        type: r.statusLabel,
        comp: r.companyName,
        items: r.itemsSummary,
        pieces: `${r.totalPieces.toLocaleString(piecesLocale)} ${m.pdfPiecesUnit}`,
        total: formatEGP(r.netTotal),
        date: formatMovementDate(r.date),
      })),
      signatures: [
        { role: m.pdfSigWarehouse, name: m.pdfSigWarehouseName },
        { role: m.pdfSigFinance, name: m.pdfSigFinanceName },
        { role: m.pdfSigSupervisor, name: m.pdfSigSupervisorName },
      ],
      footerNote: m.pdfFooter,
    };

    try {
      await exportReportPdf(config, m.pdfFilename(exportDate));
      showToast(m.pdfExported, 'success');
    } catch {
      printCustomReportPdf(config);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const movementColumns = useMemo<Array<DataGridColumn<UnifiedMovementRecord>>>(
    () => [
      {
        id: 'number',
        header: m.colNumber,
        width: 140,
        stickyStart: true,
        accessorFn: r => r.movementNumber,
        cell: r => <span className="font-semibold text-text-heading ltr-isolate">{r.movementNumber}</span>,
      },
      {
        id: 'type',
        header: m.colType,
        width: 115,
        accessorFn: r => r.statusLabel,
      },
      {
        id: 'company',
        header: m.colCompany,
        width: 170,
        accessorFn: r => r.companyName,
      },
      {
        id: 'items',
        header: m.colItems,
        width: 220,
        defaultHidden: true,
        accessorFn: r => r.itemsSummary,
        cell: r => <span className="truncate text-text-muted">{r.itemsSummary}</span>,
      },
      {
        id: 'pieces',
        header: m.colQuantity,
        width: 100,
        numeric: true,
        defaultHidden: true,
        accessorFn: r => r.totalPieces,
        footerAggregate: 'sum',
      },
      {
        id: 'total',
        header: m.colValue,
        width: 125,
        numeric: true,
        accessorFn: r => r.netTotal,
        footerAggregate: 'sum',
        cell: r => r.netTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      },
      {
        id: 'date',
        header: m.colDate,
        width: 115,
        accessorFn: r => r.date,
        cell: r => <span className="text-text-muted">{formatMovementDate(r.date)}</span>,
      },
      {
        id: 'status',
        header: m.colStatus,
        width: 110,
        accessorFn: r => getRecordStatus(r, m).label,
        cell: r => {
          const s = getRecordStatus(r, m);
          return <StatusDot tone={s.tone} label={s.label} />;
        },
      },
    ],
    [m, formatMovementDate]
  );

  return (
    <PageContainer>
      <PageHeader
        title={getDocumentLabel('stock_ledger', locale)}
        secondaryActions={[
          {
            id: 'excel',
            label: 'Excel',
            icon: <FileSpreadsheet className="size-4 text-success-text" />,
            onClick: handleExportExcel,
          },
          {
            id: 'pdf',
            label: 'PDF',
            icon: <FileText className="size-4" />,
            onClick: handleExportPDF,
            loading: isExportingPdf,
          },
        ]}
        primaryAction={
          <div className="relative" ref={addMenuRef}>
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsAddMenuOpen(prev => !prev)}
              aria-haspopup="menu"
              aria-expanded={isAddMenuOpen}
              icon={<Plus className="size-4" aria-hidden="true" />}
            >
              {m.addMovement}
            </Button>

            {isAddMenuOpen && (
              <div
                role="menu"
                className="absolute end-0 z-50 mt-2 w-56 rounded-lg border border-border-default bg-surface-card p-1.5 text-start shadow-md"
              >
                {[
                  { to: '/purchases/new', label: m.menuReceive, icon: <ArrowDownLeft className="size-4 text-success-text" /> },
                  { to: '/sales/new', label: m.menuSale, icon: <Truck className="size-4 text-text-muted" /> },
                  { to: '/sales/returns', label: m.menuSalesReturns, icon: <RotateCcw className="size-4 text-warning-text" /> },
                  { to: '/inventory/stocktake', label: m.menuStocktake, icon: <ClipboardCheck className="size-4 text-text-muted" /> },
                ].map(item => (
                  <button
                    key={item.to}
                    role="menuitem"
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      navigate(item.to);
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-[15px] text-text-heading transition-colors duration-150 hover:bg-surface-muted"
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      />

      <DataGrid
        gridId="inventory-movements"
        rows={filteredRecords}
        columns={movementColumns}
        getRowId={r => r.id}
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={m.searchPlaceholder}
        onRowClick={rec => rec.rawInvoice && handleViewInvoice(rec)}
        summaryText={m.summary(
          filteredRecords.length.toLocaleString('en-US'),
          summaryStats.totalPieces.toLocaleString('en-US'),
          summaryStats.totalAmount.toLocaleString('en-US', { maximumFractionDigits: 0 })
        )}
        toolbarTabs={
          <>
            {(
              [
                ['all', m.tabAll, allRecords.length],
                ['in', m.tabIn, allRecords.filter(r => r.type === 'in').length],
                ['out', m.tabOut, allRecords.filter(r => r.type === 'out').length],
                ['return', m.tabReturn, allRecords.filter(r => r.type.startsWith('return')).length],
              ] as const
            ).map(([val, label, count]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSelectedType(val)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
                  selectedType === val
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{label}</span>
                <span className="text-xs tabular-nums opacity-80 ltr-isolate">{count}</span>
              </button>
            ))}
          </>
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCompany}
              onChange={e => setSelectedCompany(e.target.value)}
              aria-label={m.companyAria}
              className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading focus:border-brand-600 focus:outline-none"
            >
              <option value="all">{m.allCompanies}</option>
              {companies.map(c => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label={m.dateFromAria}
              value={dateRange.start}
              onChange={e => setDateRange(prev => ({ ...prev, start: e.target.value }))}
              className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
            />
            <input
              type="date"
              aria-label={m.dateToAria}
              value={dateRange.end}
              onChange={e => setDateRange(prev => ({ ...prev, end: e.target.value }))}
              className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
            />
          </div>
        }
        rowActions={rec => (
          <RowActionsMenu
            actions={[
              {
                label: m.viewDocument,
                icon: <Eye />,
                onSelect: () => handleViewInvoice(rec),
                hidden: !rec.rawInvoice,
              },
            ]}
          />
        )}
      />

      {viewingInvoice && (
        <InvoiceViewModal
          invoice={viewingInvoice}
          onClose={() => setViewingInvoice(null)}
          storeName={storeName}
        />
      )}
    </PageContainer>
  );
};
