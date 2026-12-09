import { useScannerWorkflow } from '../utils/useScannerWorkflow';
import { parseBarcode } from '../utils/barcodeParser';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { DataGrid, DataGridColumn } from '../components/ui/DataGrid';
import { StatusDot } from '../components/ui/StatusDot';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';
import { StatCard } from '../components/ui/StatCard';
import { Button } from '../components/ui/Button';
import {
  ClipboardCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  Search,
  Filter,
  Download,
  Printer,
  Barcode,
  Save,
  Trash2,
  Eye,
  Plus,
  RefreshCw,
  Clock,
  Layers,
  HelpCircle,
  FileCheck,
  ShieldAlert,
  ChevronRight,
  X,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { formatEGP, formatDateArabic } from '../utils/inventory';
import { exportAuditToExcel, triggerPrint } from '../utils/exportUtils';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import {
  AuditPeriodType,
  InventoryAuditRecord,
  InventoryAuditItem,
} from '../types/inventory';
import { useLocale } from '../context/LocaleContext';
import { stocktakeCopy } from '../i18n/stocktakeCopy';

interface AuditItemDraft {
  productId: string;
  productCode: string;
  productName: string;
  barcode: string;
  unit: string;
  piecesPerCarton: number;
  costPrice: number;
  salePrice: number;
  expectedQuantity: number;
  countedQuantity: number;
  hasCount?: boolean;
  countedCartons: number;
  countedLoosePieces: number;
  difference: number;
  valuationDifference: number;
  notes: string;
  status: 'matched' | 'surplus' | 'shortage';
}

export const InventoryAuditPage: React.FC = () => {
  const { locale, t } = useLocale();
  const c = stocktakeCopy(locale);
  const { currentUser } = useAuth();
  const {
    products,
    purchaseInvoices,
    stockOutInvoices,
    paymentVouchers,
    returns,
    inventoryAudits,
    createInventoryAudit,
    confirmInventoryAudit,
    deleteInventoryAudit,
    fetchInventoryAudits,
    refreshData,
    isLoading,
    showToast,
  } = useInventory();

  // Mode: 'new_audit' (إجراء جرد جديد) | 'history' (سجل محاضر الجرد السابقة)
  const [activeTab, setActiveTab] = useState<'new_audit' | 'history'>(currentUser?.role === 'admin' ? 'new_audit' : 'history');
  const [isExportingAuditPdf, setIsExportingAuditPdf] = useState(false);

  // Form setup for new audit
  const [periodType, setPeriodType] = useState<AuditPeriodType>('daily');
  const [auditDate, setAuditDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [auditTitle, setAuditTitle] = useState<string>('');
  const [auditNotes, setAuditNotes] = useState<string>('');

  // Items table in draft
  const [draftItems, setDraftItems] = useState<AuditItemDraft[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [discrepancyFilter, setDiscrepancyFilter] = useState<'all' | 'discrepancies' | 'matched' | 'shortage' | 'surplus'>('all');
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<'all' | 'daily' | 'weekly' | 'monthly' | 'custom'>('all');

  // Barcode scanner modal
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [lastScannedFeedback, setLastScannedFeedback] = useState<string | null>(null);

  // View historical audit modal
  const [viewAudit, setViewAudit] = useState<InventoryAuditRecord | null>(null);

  // Confirmation dialog modal for applying audit adjustments
  const [confirmAuditTarget, setConfirmAuditTarget] = useState<InventoryAuditRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deleteAuditId, setDeleteAuditId] = useState<string | null>(null);
  const [isDeletingAudit, setIsDeletingAudit] = useState(false);

  // Initialize draft items from current product list
  useEffect(() => {
    if (products.length > 0 && draftItems.length === 0 && !new URLSearchParams(window.location.search).has('createdProductId') && !new URLSearchParams(window.location.search).has('resume')) {
      resetDraftFromProducts();
    }
  }, [products]);

  const resetDraftFromProducts = () => {
    const items: AuditItemDraft[] = products.map((p) => {
      const exp = p.quantity || 0;
      return {
        productId: p.id,
        productCode: p.code,
        productName: p.name,
        barcode: p.barcode || '',
        unit: p.unit || 'قطعة',
        piecesPerCarton: Math.max(1, p.piecesPerCarton || 1),
        costPrice: p.costPrice || 0,
        salePrice: p.salePrice || 0,
        expectedQuantity: exp,
        countedQuantity: 0,
        countedCartons: 0,
        countedLoosePieces: 0,
        difference: 0,
        valuationDifference: 0,
        notes: '',
        status: 'matched',
      };
    });
    setDraftItems(items);
  };

  // Update item counted quantity
  const handleCountChange = (productId: string, newCount: number) => {
    const safeCount = Math.max(0, Math.floor(newCount));
    setDraftItems((prev) =>
      prev.map((it) => {
        if (it.productId !== productId) return it;
        const diff = safeCount - it.expectedQuantity;
        const valDiff = Math.round(diff * it.costPrice * 100) / 100;
        const status = diff === 0 ? 'matched' : diff > 0 ? 'surplus' : 'shortage';
        return {
          ...it,
          hasCount: true,
          countedQuantity: safeCount,
          countedCartons: Math.floor(safeCount / Math.max(1, it.piecesPerCarton)),
          countedLoosePieces: safeCount % Math.max(1, it.piecesPerCarton),
          difference: diff,
          valuationDifference: valDiff,
          status,
        };
      })
    );
  };

  const handleDualCountChange = (productId: string, cartons: number, loosePieces: number) => {
    setDraftItems(prev => prev.map(item => {
      if (item.productId !== productId) return item;
      const pack = Math.max(1, item.piecesPerCarton);
      const safeCartons = Math.max(0, Math.floor(cartons || 0));
      const safeLoose = Math.max(0, Math.floor(loosePieces || 0));
      const countedQuantity = safeCartons * pack + safeLoose;
      const difference = countedQuantity - item.expectedQuantity;
      return {
        ...item,
        hasCount: true,
        countedCartons: safeCartons,
        countedLoosePieces: safeLoose,
        countedQuantity,
        difference,
        valuationDifference: Math.round(difference * item.costPrice * 100) / 100,
        status: difference === 0 ? 'matched' : difference > 0 ? 'surplus' : 'shortage',
      };
    }));
  };

  // Update item note
  const handleItemNoteChange = (productId: string, notes: string) => {
    setDraftItems((prev) =>
      prev.map((it) => (it.productId === productId ? { ...it, notes } : it))
    );
  };

  // Handle scanned barcode
  const handleBarcodeScanned = (scannedCode: string) => {
    if (!scannedCode) return;
    const clean = parseBarcode(scannedCode).primaryCode.trim().toLowerCase();

    const target = draftItems.find(
      (it) =>
        it.barcode.toLowerCase() === clean ||
        it.productCode.toLowerCase() === clean ||
        products.find(p => p.id === it.productId)?.additionalBarcodes?.some(b => b.toLowerCase().trim() === clean)
    );

    if (target) {
      handleCountChange(target.productId, target.countedQuantity + 1);
      setLastScannedFeedback(c.scanMatched(target.productName, target.countedQuantity + 1));
      setTimeout(() => setLastScannedFeedback(null), 4000);
    } else {
      setLastScannedFeedback(c.scanUnknown(scannedCode));
      setTimeout(() => setLastScannedFeedback(null), 4000);
    }
  };

  useScannerWorkflow({draftItems,periodType,auditDate,startDate,endDate,auditTitle,auditNotes},draft=>{setDraftItems(draft.draftItems);setPeriodType(draft.periodType);setAuditDate(draft.auditDate);setStartDate(draft.startDate);setEndDate(draft.endDate);setAuditTitle(draft.auditTitle);setAuditNotes(draft.auditNotes);},products,product=>{
    setDraftItems(prev=>prev.some(item=>item.productId===product.id)?prev:[...prev,{productId:product.id,productCode:product.code,productName:product.name,barcode:product.barcode,unit:product.unit,costPrice:product.costPrice,salePrice:product.salePrice,piecesPerCarton:Math.max(1,product.piecesPerCarton || 1),expectedQuantity:product.quantity,countedQuantity:0,countedCartons:0,countedLoosePieces:0,difference:0,valuationDifference:0,notes:'',status:'matched'}]);
  });

  // Filtered draft items
  const filteredDraftItems = useMemo(() => {
    return draftItems.filter((it) => {
      // Discrepancy filter
      if (discrepancyFilter === 'discrepancies' && it.difference === 0) return false;
      if (discrepancyFilter === 'matched' && it.difference !== 0) return false;
      if (discrepancyFilter === 'shortage' && it.difference >= 0) return false;
      if (discrepancyFilter === 'surplus' && it.difference <= 0) return false;

      // Text query
      if (searchFilter.trim()) {
        const query = searchFilter.toLowerCase().trim();
        return (
          it.productName.toLowerCase().includes(query) ||
          it.productCode.toLowerCase().includes(query) ||
          it.barcode.toLowerCase().includes(query) ||
          products.find(p => p.id === it.productId)?.additionalBarcodes?.some(b => b.toLowerCase().includes(query))
        );
      }
      return true;
    });
  }, [draftItems, discrepancyFilter, searchFilter]);

  // Real-time draft metrics
  const draftMetrics = useMemo(() => {
    let matchedCount = 0;
    let surplusCount = 0;
    let shortageCount = 0;
    let totalExpected = 0;
    let totalCounted = 0;
    let totalSurplusPieces = 0;
    let totalShortagePieces = 0;
    let totalSurplusValuation = 0;
    let totalShortageValuation = 0;

    for (const it of draftItems) {
      totalExpected += it.expectedQuantity;
      totalCounted += it.countedQuantity;

      if (it.difference === 0) {
        matchedCount++;
      } else if (it.difference > 0) {
        surplusCount++;
        totalSurplusPieces += it.difference;
        totalSurplusValuation += it.valuationDifference;
      } else {
        shortageCount++;
        totalShortagePieces += Math.abs(it.difference);
        totalShortageValuation += Math.abs(it.valuationDifference);
      }
    }

    const netPieces = totalCounted - totalExpected;
    const netValuation = Math.round((totalSurplusValuation - totalShortageValuation) * 100) / 100;

    return {
      totalProducts: draftItems.length,
      matchedCount,
      surplusCount,
      shortageCount,
      totalExpected,
      totalCounted,
      totalSurplusPieces,
      totalShortagePieces,
      netPieces,
      totalSurplusValuation: Math.round(totalSurplusValuation * 100) / 100,
      totalShortageValuation: Math.round(totalShortageValuation * 100) / 100,
      netValuation,
    };
  }, [draftItems]);

  // Save draft audit (does NOT alter stock)
  const handleSaveDraft = async () => {
    setIsSubmitting(true);
    const title = auditTitle.trim() || c.draftTitle(periodType, auditDate);

    const res = await createInventoryAudit({
      periodType,
      startDate: periodType === 'custom' ? startDate : auditDate,
      endDate: periodType === 'custom' ? endDate : auditDate,
      title,
      notes: auditNotes,
      items: draftItems.filter(d => d.hasCount).map((d) => ({
        productId: d.productId,
        countedQuantity: d.countedQuantity,
        notes: d.notes,
      })),
    });

    setIsSubmitting(false);
    if (res.success && res.audit) {
      setActiveTab('history');
      setViewAudit(res.audit);
    }
  };

  // Confirm audit (Applies stock adjustments)
  const handleConfirmAudit = async () => {
    if (!confirmAuditTarget) return;
    setIsSubmitting(true);
    const res = await confirmInventoryAudit(confirmAuditTarget.id);
    setIsSubmitting(false);
    setConfirmAuditTarget(null);
    if (res.success) {
      if (viewAudit && viewAudit.id === confirmAuditTarget.id && res.audit) {
        setViewAudit(res.audit);
      }
    }
  };

  // Delete draft audit
  const handleDeleteAudit = async (id: string) => {
    if (isDeletingAudit) return;
    setIsDeletingAudit(true);
    try {
      const res = await deleteInventoryAudit(id);
      if (res.success) {
        setDeleteAuditId(null);
        if (viewAudit?.id === id) setViewAudit(null);
      }
    } finally {
      setIsDeletingAudit(false);
    }
  };

  // Export audit record using the adaptive wide profile.
  const handleExportAuditPdf = async (aud: InventoryAuditRecord) => {
    setIsExportingAuditPdf(true);
    const periodLabel = c.periodLabel(aud.periodType);
    const pdf = c.pdf;

    const config: ReportPdfConfig = {
      title: aud.periodType === 'daily' ? pdf.auditTitleDaily : pdf.auditTitleOther,
      subtitle: pdf.subtitle(aud.auditNumber, aud.title || ''),
      badge: aud.status === 'confirmed' ? pdf.badgeConfirmed : pdf.badgeDraft,
      documentNumber: aud.auditNumber,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: pdf.metaNumber, value: aud.auditNumber },
        { label: pdf.metaDate, value: formatDateArabic(aud.auditDate, locale) },
        { label: pdf.metaCycle, value: periodLabel },
        { label: pdf.metaConducted, value: aud.conductedBy || pdf.defaultConducted },
        {
          label: pdf.metaApproval,
          value: aud.status === 'confirmed' ? pdf.approved : pdf.draftReview,
        },
        {
          label: pdf.metaApprover,
          value: aud.confirmedBy
            ? `${aud.confirmedBy} (${formatDateArabic(aud.confirmedAt || '', locale)})`
            : pdf.defaultApprover,
        },
      ],
      summaryCards: [
        {
          label: pdf.cardItems,
          value: `${aud.items?.length || 0} ${pdf.itemUnit}`,
          hint: pdf.cardItemsHint,
        },
        {
          label: pdf.cardShortage,
          value: `${aud.totalShortagePieces} ${c.unitPiece}`,
          hint: formatEGP(aud.totalShortageValuation),
        },
        {
          label: pdf.cardSurplus,
          value: `+${aud.totalSurplusPieces} ${c.unitPiece}`,
          hint: formatEGP(aud.totalSurplusValuation),
        },
        {
          label: pdf.cardNet,
          value: formatEGP(aud.netValuationDifference),
          hint: pdf.netPiecesHint(aud.netPiecesDifference),
        },
        {
          label: pdf.cardSales,
          value: formatEGP(
            stockOutInvoices
              .filter(invoice => invoice.date?.slice(0, 10) === aud.auditDate.slice(0, 10))
              .reduce((sum, invoice) => sum + invoice.finalTotal, 0)
          ),
          hint: pdf.cardSalesHint,
        },
        {
          label: pdf.cardPurchases,
          value: formatEGP(
            purchaseInvoices
              .filter(invoice => invoice.date?.slice(0, 10) === aud.auditDate.slice(0, 10))
              .reduce((sum, invoice) => sum + invoice.netTotal, 0)
          ),
          hint: pdf.cardPurchasesHint,
        },
        {
          label: pdf.cardPayments,
          value: formatEGP(
            paymentVouchers
              .filter(voucher => voucher.date?.slice(0, 10) === aud.auditDate.slice(0, 10))
              .reduce((sum, voucher) => sum + voucher.amount, 0)
          ),
          hint: pdf.movementsHint(
            paymentVouchers.filter(
              voucher => voucher.date?.slice(0, 10) === aud.auditDate.slice(0, 10)
            ).length
          ),
        },
        {
          label: pdf.cardReturns,
          value: formatEGP(
            returns
              .filter(item => item.timestamp?.slice(0, 10) === aud.auditDate.slice(0, 10))
              .reduce((sum, item) => sum + (item.totalRefundAmount || 0), 0)
          ),
          hint: pdf.cardReturnsHint,
        },
      ],
      columns: [
        { header: pdf.colIdx, key: 'idx', align: 'center', width: '5%' },
        { header: pdf.colItem, key: 'item', align: 'right', width: '22%' },
        { header: pdf.colBarcode, key: 'barcode', align: 'center', width: '12%' },
        { header: pdf.colPack, key: 'pack', align: 'center', width: '9%' },
        { header: pdf.colExpected, key: 'expected', align: 'center', width: '14%' },
        { header: pdf.colCounted, key: 'counted', align: 'center', width: '14%' },
        { header: pdf.colDiff, key: 'diff', align: 'center', width: '8%' },
        { header: pdf.colValue, key: 'variance', align: 'center', width: '10%' },
        { header: pdf.colStatus, key: 'status', align: 'center', width: '11%' },
      ],
      rows: (aud.items || []).map((item, i) => {
        const pack = Math.max(1, item.piecesPerCarton || 1);
        const expCartons = Math.floor(item.expectedQuantity / pack);
        const expLoose = item.expectedQuantity % pack;
        const cntCartons =
          item.countedCartons ?? Math.floor(item.countedQuantity / pack);
        const cntLoose =
          item.countedLoosePieces ?? item.countedQuantity % pack;
        return {
          idx: String(i + 1),
          item: `${item.productName} (${item.productCode})`,
          barcode: item.barcode || '-',
          pack: pdf.packPieces(item.piecesPerCarton || 1),
          expected: pdf.balanceFmt(expCartons, expLoose, item.expectedQuantity),
          counted: pdf.balanceFmt(cntCartons, cntLoose, item.countedQuantity),
          diff: item.difference === 0 ? '0' : item.difference > 0 ? `+${item.difference}` : `${item.difference}`,
          variance: formatEGP(item.valuationDifference),
          status:
            item.status === 'matched'
              ? pdf.rowMatched
              : item.status === 'surplus'
                ? pdf.rowSurplus(formatEGP(item.valuationDifference))
                : pdf.rowShortage(formatEGP(item.valuationDifference)),
          auditStatus: item.status,
        };
      }),
      rowStyle: row =>
        row.auditStatus === 'shortage'
          ? 'background:var(--color-danger-bg);color:var(--color-danger-text);'
          : row.auditStatus === 'surplus'
            ? 'background:var(--color-info-bg);'
            : '',
      signatures: [
        { role: pdf.signStorekeeper, name: aud.conductedBy || pdf.signStorekeeperName },
        { role: pdf.signAuditor, name: pdf.signAuditorName },
        { role: pdf.signExec, name: pdf.signExecName },
      ],
      footerNote: pdf.footer,
    };

    try {
      await exportReportPdf(config, `${pdf.filePrefix}_${aud.auditNumber}.pdf`);
      showToast(c.toastPdfOk);
    } catch (err) {
      console.error('Audit PDF export failed:', err);
      showToast(c.toastPdfFail, 'info');
      printCustomReportPdf(config);
    } finally {
      setIsExportingAuditPdf(false);
    }
  };

  // Print Field Count Sheet (Blank/Draft for physical warehouse counting)
  const handlePrintFieldCountSheetPdf = () => {
    const fp = c.pdf;
    printCustomReportPdf({
      title: fp.fieldTitle,
      subtitle: fp.fieldSubtitle(auditTitle, formatDateArabic(auditDate, locale)),
      badge: fp.fieldBadge,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: fp.fieldDate, value: formatDateArabic(auditDate, locale) },
        {
          label: fp.fieldCycle,
          value:
            periodType === 'daily'
              ? c.periodDaily
              : periodType === 'weekly'
                ? c.periodWeekly
                : c.periodMonthly,
        },
        { label: fp.fieldWarehouse, value: fp.defaultWarehouse },
        {
          label: fp.fieldKeeper,
          value: currentUser?.fullName || currentUser?.username || fp.defaultKeeper,
        },
      ],
      summaryCards: [
        {
          label: fp.fieldTotalItems,
          value: `${draftItems.length} ${fp.itemUnit}`,
          hint: fp.fieldTotalHint,
        },
        {
          label: fp.fieldBookTotal,
          value: `${draftMetrics.totalExpected.toLocaleString('ar-EG-u-nu-latn')} ${c.unitPiece}`,
          hint: fp.fieldBookHint,
        },
      ],
      columns: [
        { header: fp.colIdx, key: 'idx', align: 'center', width: '6%' },
        { header: fp.fieldColName, key: 'name', align: 'right', width: '38%' },
        { header: fp.fieldColBarcode, key: 'barcode', align: 'center', width: '18%' },
        { header: fp.fieldColBook, key: 'expected', align: 'center', width: '12%' },
        { header: fp.fieldColActual, key: 'actual', align: 'center', width: '14%' },
        { header: fp.fieldColNotes, key: 'notes', align: 'center', width: '12%' },
      ],
      rows: draftItems.map((item, idx) => {
        const pack = Math.max(1, item.piecesPerCarton);
        return {
          idx: String(idx + 1),
          name: `${item.productName} [${item.productCode}]`,
          barcode: item.barcode || '-',
          expected: `${Math.floor(item.expectedQuantity / pack)} ${c.cartonAbbr} + ${item.expectedQuantity % pack} ${c.pieceAbbr}`,
          actual:
            item.countedQuantity !== item.expectedQuantity
              ? `${item.countedCartons} ${c.cartonAbbr} + ${item.countedLoosePieces} ${c.pieceAbbr}`
              : fp.fieldBlank,
          notes: item.notes || '_______',
        };
      }),
      signatures: [
        { role: fp.fieldSignCount, name: '__________________' },
        { role: fp.fieldSignObserver, name: '__________________' },
        { role: fp.fieldSignMgmt, name: '__________________' },
      ],
      footerNote: fp.fieldFooter,
    });
  };

  return (
    <PageContainer className="pb-28 md:pb-16">
      <PageHeader
        title={c.pageTitle}
        tabs={[
          ...(currentUser?.role === 'admin' ? [{ id: 'new_audit', label: c.tabNew }] : []),
          { id: 'history', label: c.tabHistory, count: inventoryAudits.length },
        ]}
        activeTab={activeTab}
        onTabChange={next => {
          if (next === 'new_audit') {
            const today = new Date().toISOString().slice(0, 10);
            setPeriodType('daily');
            setAuditDate(today);
            setStartDate(today);
            setEndDate(today);
            setAuditTitle(c.dailyTitlePreset(today));
            resetDraftFromProducts();
            setActiveTab('new_audit');
          } else {
            setActiveTab('history');
            fetchInventoryAudits();
          }
        }}
        primaryAction={
          activeTab === 'new_audit' && currentUser?.role === 'admin' ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={isSubmitting || !draftItems.some(item => item.hasCount)}
              isLoading={isSubmitting}
              onClick={handleSaveDraft}
              icon={<Save className="size-4" />}
            >
              {c.saveDraft}
            </Button>
          ) : undefined
        }
        secondaryActions={
          activeTab === 'new_audit'
            ? [
                {
                  id: 'barcode',
                  label: c.scanBarcode,
                  onClick: () => setIsScannerOpen(true),
                },
                {
                  id: 'pdf-sheet',
                  label: c.printSheet,
                  onClick: handlePrintFieldCountSheetPdf,
                },
                {
                  id: 'reset',
                  label: c.resetBalances,
                  onClick: resetDraftFromProducts,
                },
              ]
            : [
                {
                  id: 'refresh',
                  label: t('dash.refresh'),
                  onClick: () => fetchInventoryAudits(),
                },
              ]
        }
      />

      {activeTab === 'new_audit' && currentUser?.role === 'admin' && (
        <div className="space-y-6">
          {/* Maximum 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={c.kpiProducts}
              value={draftMetrics.totalProducts.toLocaleString('en-US')}
              hint={c.kpiCountedPieces(draftMetrics.totalCounted)}
            />
            <StatCard
              label={c.kpiMatched}
              value={draftMetrics.matchedCount.toLocaleString('en-US')}
              tone="success"
            />
            <StatCard
              label={c.kpiShortage}
              value={draftMetrics.shortageCount.toLocaleString('en-US')}
              tone={draftMetrics.shortageCount > 0 ? 'danger' : 'default'}
              hint={c.kpiPieces(draftMetrics.totalShortagePieces)}
            />
            <StatCard
              label={c.kpiNetValue}
              value={formatEGP(draftMetrics.netValuation)}
              tone={draftMetrics.netValuation < 0 ? 'danger' : 'default'}
              hint={c.kpiSurplusItems(draftMetrics.surplusCount)}
            />
          </div>

          {/* Audit Parameters */}
          <div className="rounded-lg border border-border-default bg-surface-card p-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelPeriod}</label>
                <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border-default bg-surface-muted p-1 sm:grid-cols-4">
                  {(
                    [
                      ['daily', c.periodDaily],
                      ['weekly', c.periodWeekly],
                      ['monthly', c.periodMonthly],
                      ['custom', c.periodCustom],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPeriodType(val)}
                      className={`min-h-10 cursor-pointer rounded px-2 text-sm font-semibold transition-colors duration-150 ${
                        periodType === val
                          ? 'bg-surface-card text-text-heading shadow-xs'
                          : 'text-text-muted hover:text-text-heading'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {periodType !== 'custom' ? (
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelAuditDate}</label>
                  <input
                    type="date"
                    value={auditDate}
                    onChange={e => setAuditDate(e.target.value)}
                    className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelFrom}</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelTo}</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={e => setEndDate(e.target.value)}
                      className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelTitle}</label>
                <input
                  type="text"
                  value={auditTitle}
                  onChange={e => setAuditTitle(e.target.value)}
                  placeholder={c.titlePlaceholder(auditDate)}
                  className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.labelNotes}</label>
              <input
                type="text"
                value={auditNotes}
                onChange={e => setAuditNotes(e.target.value)}
                placeholder={c.notesPlaceholder}
                className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading"
              />
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-border-default bg-surface-card p-4 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                placeholder={c.searchPlaceholder}
                className="h-11 w-full rounded-md border border-border-input bg-surface-card ps-10 pe-4 text-base text-text-heading focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', c.filterAll(draftItems.length)],
                  ['discrepancies', c.filterDiscrepancies(draftMetrics.surplusCount + draftMetrics.shortageCount)],
                  ['shortage', c.filterShortage(draftMetrics.shortageCount)],
                  ['surplus', c.filterSurplus(draftMetrics.surplusCount)],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDiscrepancyFilter(key)}
                  className={`min-h-11 cursor-pointer rounded-md px-3 text-sm font-semibold transition-colors duration-150 ${
                    discrepancyFilter === key
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {lastScannedFeedback && (
            <div className="flex items-center justify-between rounded-lg border border-success/30 bg-success-bg p-3 text-sm font-semibold text-success-text">
              <span>{lastScannedFeedback}</span>
              <button type="button" onClick={() => setLastScannedFeedback(null)} className="cursor-pointer p-1">
                <X className="size-4" />
              </button>
            </div>
          )}

          {/* Audit Table (5 columns, 56px+ rows, 15px cells) */}
          <div className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-start text-[15px]">
                <thead className="border-b border-border-default bg-surface-muted text-sm font-semibold text-text-muted">
                  <tr>
                    <th className="px-4 py-3.5 text-start">{c.thProduct}</th>
                    <th className="px-4 py-3.5 text-end">{c.thBook}</th>
                    <th className="px-4 py-3.5 text-center">{c.thCount}</th>
                    <th className="px-4 py-3.5 text-end">{c.thVariance}</th>
                    <th className="px-4 py-3.5 text-start">{c.thStatus}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {filteredDraftItems.map(item => (
                    <tr key={item.productId} className="h-14 transition-colors duration-150 hover:bg-surface-muted/60">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-text-heading">{item.productName}</div>
                        <div className="text-xs text-text-muted ltr-isolate">{item.productCode}</div>
                      </td>
                      <td className="px-4 py-3 text-end tabular-nums font-medium text-text-heading">
                        {item.expectedQuantity}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="inline-flex items-center gap-2">
                          <input
                            type="number"
                            min="0"
                            aria-label={c.ariaCartons}
                            placeholder={c.phCarton}
                            value={item.hasCount ? item.countedCartons : ''}
                            onChange={e => handleDualCountChange(item.productId, Number(e.target.value), item.countedLoosePieces)}
                            className="h-10 w-16 rounded-md border border-border-input bg-surface-card text-center text-base font-semibold tabular-nums focus:border-brand-600 focus:outline-none"
                          />
                          <input
                            type="number"
                            min="0"
                            aria-label={c.ariaPieces}
                            placeholder={c.phPiece}
                            value={item.hasCount ? item.countedLoosePieces : ''}
                            onChange={e => handleDualCountChange(item.productId, item.countedCartons, Number(e.target.value))}
                            className="h-10 w-16 rounded-md border border-border-input bg-surface-card text-center text-base font-semibold tabular-nums focus:border-brand-600 focus:outline-none"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums">
                        {item.difference === 0 ? (
                          <span className="text-text-muted">0</span>
                        ) : item.difference > 0 ? (
                          <span className="text-success-text">+{item.difference}</span>
                        ) : (
                          <span className="text-danger-text">{item.difference}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!item.hasCount ? (
                          <StatusDot tone="neutral" label={c.notCounted} />
                        ) : item.status === 'matched' ? (
                          <StatusDot tone="success" label={c.statusMatched} />
                        ) : item.status === 'surplus' ? (
                          <StatusDot tone="warning" label={c.statusSurplus(item.difference)} />
                        ) : (
                          <StatusDot tone="danger" label={c.statusShortage(item.difference)} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch-Friendly Audit Cards */}
            <div className="divide-y divide-border-default md:hidden">
              {filteredDraftItems.map(item => (
                <div key={item.productId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-base text-text-heading">{item.productName}</div>
                      <div className="text-xs text-text-muted ltr-isolate">{item.productCode}</div>
                    </div>
                    {!item.hasCount ? (
                      <StatusDot tone="neutral" label={c.notCounted} />
                    ) : item.status === 'matched' ? (
                      <StatusDot tone="success" label={c.statusMatched} />
                    ) : item.status === 'surplus' ? (
                      <StatusDot tone="warning" label={c.statusSurplus(item.difference)} />
                    ) : (
                      <StatusDot tone="danger" label={c.statusShortage(item.difference)} />
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex flex-col justify-center">
                      <span className="text-xs text-text-muted">{c.mobileBook}</span>
                      <span className="text-base font-bold tabular-nums text-text-heading">{item.expectedQuantity}</span>
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-text-muted">{c.mobileCartons}</span>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={item.hasCount ? item.countedCartons : ''}
                        onChange={event => handleDualCountChange(item.productId, Number(event.target.value), item.countedLoosePieces)}
                        className="h-11 w-full rounded-md border border-border-input bg-surface-card text-center text-base font-semibold text-text-heading tabular-nums"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-text-muted">{c.mobilePieces}</span>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={item.hasCount ? item.countedLoosePieces : ''}
                        onChange={event => handleDualCountChange(item.productId, item.countedCartons, Number(event.target.value))}
                        className="h-11 w-full rounded-md border border-border-input bg-surface-card text-center text-base font-semibold text-text-heading tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'history' && (
        <DataGrid
          gridId="stocktake-history"
          rows={inventoryAudits.filter(
            aud => historyPeriodFilter === 'all' || aud.periodType === historyPeriodFilter
          )}
          toolbarTabs={
            <>
              {(
                [
                  { id: 'all', label: c.historyAll },
                  { id: 'daily', label: c.periodDaily },
                  { id: 'weekly', label: c.periodWeekly },
                  { id: 'monthly', label: c.periodMonthly },
                  { id: 'custom', label: c.periodCustom },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryPeriodFilter(tab.id as any)}
                  className={`min-h-11 cursor-pointer rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
                    historyPeriodFilter === tab.id
                      ? 'bg-brand-50 text-brand-700 font-semibold'
                      : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </>
          }
          columns={[
            {
              id: 'auditNumber',
              header: c.colNumber,
              width: 135,
              stickyStart: true,
              accessorFn: a => a.auditNumber,
              cell: a => <span className="font-semibold text-text-heading ltr-isolate">{a.auditNumber}</span>,
            },
            {
              id: 'title',
              header: c.colTitle,
              width: 200,
              accessorFn: a => a.title,
            },
            {
              id: 'date',
              header: c.colDate,
              width: 115,
              accessorFn: a => a.auditDate,
              cell: a => <span className="text-text-muted">{formatDateArabic(a.auditDate, locale)}</span>,
            },
            {
              id: 'items',
              header: c.colItems,
              width: 85,
              numeric: true,
              defaultHidden: true,
              accessorFn: a => a.items?.length || 0,
              footerAggregate: 'sum',
            },
            {
              id: 'shortage',
              header: c.colShortage,
              width: 105,
              numeric: true,
              accessorFn: a => a.totalShortagePieces || 0,
              footerAggregate: 'sum',
              cell: a =>
                a.totalShortagePieces > 0 ? (
                  <span className="font-semibold text-danger-text">-{a.totalShortagePieces}</span>
                ) : (
                  '0'
                ),
            },
            {
              id: 'surplus',
              header: c.colSurplus,
              width: 105,
              numeric: true,
              defaultHidden: true,
              accessorFn: a => a.totalSurplusPieces || 0,
              footerAggregate: 'sum',
            },
            {
              id: 'valuation',
              header: c.colNet,
              width: 135,
              numeric: true,
              accessorFn: a => a.netValuationDifference,
              footerAggregate: 'sum',
              cell: a => (
                <span className={a.netValuationDifference >= 0 ? 'text-success-text font-semibold' : 'text-danger-text font-semibold'}>
                  {a.netValuationDifference.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              ),
            },
            {
              id: 'status',
              header: c.colStatus,
              width: 115,
              accessorFn: a => (a.status === 'confirmed' ? c.statusConfirmed : c.statusDraft),
              cell: a =>
                a.status === 'confirmed' ? (
                  <StatusDot tone="success" label={c.statusConfirmed} />
                ) : (
                  <StatusDot tone="warning" label={c.statusDraft} />
                ),
            },
          ] as Array<DataGridColumn<(typeof inventoryAudits)[number]>>}
          getRowId={a => a.id}
          onRowClick={a => setViewAudit(a)}
          summaryText={c.summaryRecords(inventoryAudits.length)}
          rowActions={aud => (
            <RowActionsMenu
              actions={[
                { label: c.actionView, icon: <Eye />, onSelect: () => setViewAudit(aud) },
                { label: c.actionPdf, icon: <Download />, onSelect: () => handleExportAuditPdf(aud) },
                { label: c.actionExcel, icon: <Download />, onSelect: () => exportAuditToExcel(aud) },
                { label: c.actionConfirm, icon: <CheckCircle2 />, onSelect: () => setConfirmAuditTarget(aud), hidden: !(aud.status !== 'confirmed' && currentUser?.role === 'admin') },
                { label: c.actionDelete, icon: <Trash2 />, onSelect: () => setDeleteAuditId(aud.id), danger: true, hidden: !(aud.status !== 'confirmed' && currentUser?.role === 'admin') },
              ]}
            />
          )}
          emptyAction={
            currentUser?.role === 'admin' ? (
              <Button variant="primary" size="md" onClick={() => setActiveTab('new_audit')}>
                {c.emptyCreate}
              </Button>
            ) : undefined
          }
        />
      )}

      <BarcodeScanner
        isOpen={isScannerOpen}
        onScanSuccess={handleBarcodeScanned}
        onClose={() => setIsScannerOpen(false)}
      />

      {viewAudit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/45 p-4" dir="rtl">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border-default bg-surface-card shadow-lg">
            <div className="flex items-center justify-between border-b border-border-default bg-surface-card p-6">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-bold text-text-heading">{viewAudit.title}</h2>
                  <StatusDot
                    tone={viewAudit.status === 'confirmed' ? 'success' : 'warning'}
                    label={viewAudit.status === 'confirmed' ? c.statusConfirmed : c.statusDraft}
                  />
                </div>
                <p className="mt-1 text-sm text-text-muted">
                  {viewAudit.auditNumber} · {formatDateArabic(viewAudit.auditDate, locale)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="md" onClick={() => handleExportAuditPdf(viewAudit)} disabled={isExportingAuditPdf}>
                  PDF
                </Button>
                <Button variant="ghost" size="md" onClick={() => exportAuditToExcel(viewAudit)}>
                  Excel
                </Button>
                <button
                  type="button"
                  onClick={() => setViewAudit(null)}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <table className="w-full text-start text-[15px]">
                <thead className="border-b border-border-default bg-surface-muted text-sm font-semibold text-text-muted">
                  <tr>
                    <th className="px-4 py-3 text-start">{c.modalThProduct}</th>
                    <th className="px-4 py-3 text-end">{c.modalThBook}</th>
                    <th className="px-4 py-3 text-end">{c.modalThActual}</th>
                    <th className="px-4 py-3 text-end">{c.modalThVariance}</th>
                    <th className="px-4 py-3 text-start">{c.thStatus}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {viewAudit.items.map(item => (
                    <tr key={item.productId} className="h-14">
                      <td className="px-4 py-3 font-semibold text-text-heading">{item.productName}</td>
                      <td className="px-4 py-3 text-end tabular-nums">{item.expectedQuantity}</td>
                      <td className="px-4 py-3 text-end tabular-nums font-semibold">{item.countedQuantity}</td>
                      <td className="px-4 py-3 text-end tabular-nums font-semibold">
                        {item.difference > 0 ? `+${item.difference}` : item.difference}
                      </td>
                      <td className="px-4 py-3">
                        <StatusDot
                          tone={item.status === 'matched' ? 'success' : item.status === 'surplus' ? 'warning' : 'danger'}
                          label={
                            item.status === 'matched'
                              ? c.statusMatched
                              : item.status === 'surplus'
                                ? c.modalSurplus
                                : c.modalShortage
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border-default p-4">
              <Button variant="ghost" size="md" onClick={() => setViewAudit(null)}>
                {t('common.close')}
              </Button>
              {viewAudit.status === 'draft' && currentUser?.role === 'admin' && (
                <Button variant="primary" size="md" onClick={() => setConfirmAuditTarget(viewAudit)}>
                  {c.modalConfirmApply}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmAuditTarget)}
        onClose={() => setConfirmAuditTarget(null)}
        onConfirm={handleConfirmAudit}
        title={c.confirmApplyTitle}
        description={
          confirmAuditTarget ? c.confirmApplyDesc(confirmAuditTarget.auditNumber) : ''
        }
        confirmText={c.confirmApplyBtn}
        tone="brand"
        isLoading={isSubmitting}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteAuditId)}
        onClose={() => setDeleteAuditId(null)}
        onConfirm={() => deleteAuditId ? handleDeleteAudit(deleteAuditId) : undefined}
        title={c.deleteTitle}
        description={c.deleteDesc}
        confirmText={c.deleteBtn}
        isLoading={isDeletingAudit}
      />
    </PageContainer>
  );
};
