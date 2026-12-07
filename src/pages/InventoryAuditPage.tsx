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
      setLastScannedFeedback(`تم مطابقة «${target.productName}» وزيادة العد الفعلي إلى ${target.countedQuantity + 1}`);
      setTimeout(() => setLastScannedFeedback(null), 4000);
    } else {
      setLastScannedFeedback(`الرمز «${scannedCode}» غير مطابق لأي صنف في المحضر الحالي`);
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
    const title =
      auditTitle.trim() ||
      `محضر جرد ${
        periodType === 'daily'
          ? 'يومي'
          : periodType === 'weekly'
          ? 'أسبوعي'
          : periodType === 'monthly'
          ? 'شهري'
          : 'فترة مخصصة'
      } — ${auditDate}`;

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
    const periodLabel =
      aud.periodType === 'daily'
        ? 'جرد يومي'
        : aud.periodType === 'weekly'
        ? 'جرد أسبوعي'
        : aud.periodType === 'monthly'
        ? 'جرد شهري'
        : 'فترة مخصصة';

    const config: ReportPdfConfig = {
      title: aud.periodType === 'daily' ? 'تقرير الجرد والمطابقة اليومي' : 'محضر جرد ومطابقة أرصدة المستودع',
      subtitle: `محضر رسمي برقم: ${aud.auditNumber} — ${aud.title || 'دورة المطابقة الدورية'}`,
      badge: aud.status === 'confirmed' ? 'محضر معتمد ومطبق دفترياً' : 'مسودة جرد قيد المراجعة',
      documentNumber: aud.auditNumber,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: 'رقم المحضر', value: aud.auditNumber },
        { label: 'تاريخ وساعة الجرد', value: formatDateArabic(aud.auditDate) },
        { label: 'دورة الجرد', value: periodLabel },
        { label: 'القائم بالجرد الفعلي', value: aud.conductedBy || 'فريق التدقيق الميداني' },
        { label: 'حالة الاعتماد', value: aud.status === 'confirmed' ? 'معتمد رسمياً ومسجل' : 'مسودة قيد التدقيق' },
        { label: 'معتمد المحضر', value: aud.confirmedBy ? `${aud.confirmedBy} (${formatDateArabic(aud.confirmedAt || '')})` : 'المدير العام' },
      ],
      summaryCards: [
        { label: 'الأصناف المجرودة', value: `${aud.items?.length || 0} صنف`, hint: 'إجمالي بنود الجرد' },
        { label: 'عجز المخزون (-)', value: `${aud.totalShortagePieces} قطعة`, hint: formatEGP(aud.totalShortageValuation) },
        { label: 'فائض المخزون (+)', value: `+${aud.totalSurplusPieces} قطعة`, hint: formatEGP(aud.totalSurplusValuation) },
        { label: 'صافي الفارق المالي', value: formatEGP(aud.netValuationDifference), hint: `صافي القطع: ${aud.netPiecesDifference}` },
        { label: 'مبيعات يوم الجرد', value: formatEGP(stockOutInvoices.filter(invoice => invoice.date?.slice(0, 10) === aud.auditDate.slice(0, 10)).reduce((sum, invoice) => sum + invoice.finalTotal, 0)), hint: 'حركات اليوم المرفقة' },
        { label: 'استلام يوم الجرد', value: formatEGP(purchaseInvoices.filter(invoice => invoice.date?.slice(0, 10) === aud.auditDate.slice(0, 10)).reduce((sum, invoice) => sum + invoice.netTotal, 0)), hint: 'إجمالي فواتير الوارد' },
        { label: 'سداد IN / OUT اليوم', value: formatEGP(paymentVouchers.filter(voucher => voucher.date?.slice(0, 10) === aud.auditDate.slice(0, 10)).reduce((sum, voucher) => sum + voucher.amount, 0)), hint: `${paymentVouchers.filter(voucher => voucher.date?.slice(0, 10) === aud.auditDate.slice(0, 10)).length} حركة` },
        { label: 'مرتجعات يوم الجرد', value: formatEGP(returns.filter(item => item.timestamp?.slice(0, 10) === aud.auditDate.slice(0, 10)).reduce((sum, item) => sum + (item.totalRefundAmount || 0), 0)), hint: 'سليمة وتالفة' },
      ],
      columns: [
        { header: 'م', key: 'idx', align: 'center', width: '5%' },
        { header: 'كود SKU والصنف', key: 'item', align: 'right', width: '22%' },
        { header: 'الباركود', key: 'barcode', align: 'center', width: '12%' },
        { header: 'عبوة الكرتونة', key: 'pack', align: 'center', width: '9%' },
        { header: 'الرصيد الدفتري', key: 'expected', align: 'center', width: '14%' },
        { header: 'الرصيد الفعلي', key: 'counted', align: 'center', width: '14%' },
        { header: 'الفارق', key: 'diff', align: 'center', width: '8%' },
        { header: 'قيمة الفرق', key: 'variance', align: 'center', width: '10%' },
        { header: 'الحالة', key: 'status', align: 'center', width: '11%' },
      ],
      rows: (aud.items || []).map((item, i) => ({
        idx: String(i + 1),
        item: `${item.productName} (${item.productCode})`,
        barcode: item.barcode || '-',
        pack: `${item.piecesPerCarton || 1} قطعة`,
        expected: `${Math.floor(item.expectedQuantity / Math.max(1, item.piecesPerCarton || 1))} ك + ${item.expectedQuantity % Math.max(1, item.piecesPerCarton || 1)} ق (${item.expectedQuantity} قطعة)`,
        counted: `${item.countedCartons ?? Math.floor(item.countedQuantity / Math.max(1, item.piecesPerCarton || 1))} ك + ${item.countedLoosePieces ?? item.countedQuantity % Math.max(1, item.piecesPerCarton || 1)} ق (${item.countedQuantity} قطعة)`,
        diff: item.difference === 0 ? '0' : item.difference > 0 ? `+${item.difference}` : `${item.difference}`,
        variance: formatEGP(item.valuationDifference),
        status: item.status === 'matched' ? 'متطابق' : item.status === 'surplus' ? `فائض (+${formatEGP(item.valuationDifference)})` : `عجز (${formatEGP(item.valuationDifference)})`,
        auditStatus: item.status,
      })),
      rowStyle: row => row.auditStatus === 'shortage'
        ? 'background:var(--color-danger-bg);color:var(--color-danger-text);'
        : row.auditStatus === 'surplus'
          ? 'background:var(--color-info-bg);'
          : '',
      signatures: [
        { role: 'أمين المخزن الفعلي', name: aud.conductedBy || 'أمين المستودع' },
        { role: 'عضو لجنة التدقيق والجرد', name: 'المراجع الداخلي' },
        { role: 'المشرف العام والمدير التنفيذي', name: 'المدير العام' },
      ],
      footerNote: 'تم إصدار محضر الجرد آلياً عبر نظام Hesabi لإدارة المخازن والمبيعات · 2026',
    };

    try {
      await exportReportPdf(config, `محضر_جرد_${aud.auditNumber}.pdf`);
      showToast('تم تصدير محضر الجرد كملف PDF بنجاح');
    } catch (err) {
      console.error('Audit PDF export failed:', err);
      showToast('تعذر تصدير ملف PDF، جاري فتح الطباعة', 'info');
      printCustomReportPdf(config);
    } finally {
      setIsExportingAuditPdf(false);
    }
  };

  // Print Field Count Sheet (Blank/Draft for physical warehouse counting)
  const handlePrintFieldCountSheetPdf = () => {
    printCustomReportPdf({
      title: 'استمارة جرد مستودع ميداني (نموذج العد والحصر)',
      subtitle: `كشف حصر أصناف المخزن الميداني — ${auditTitle || 'دورة جرد دورية'} (${formatDateArabic(auditDate)})`,
      badge: 'استمارة عد وتدقيق ميداني',
      profile: 'AUTO_WIDE',
      metadata: [
        { label: 'تاريخ الجرد الميداني', value: formatDateArabic(auditDate) },
        { label: 'دورة الجرد', value: periodType === 'daily' ? 'يومي' : periodType === 'weekly' ? 'أسبوعي' : 'شهري' },
        { label: 'المستودع', value: 'فرع الهرم الرئيسي — سلع استهلاكية وغذائية' },
        { label: 'أمين المخزن', value: currentUser?.fullName || currentUser?.username || 'أمين المستودع' },
      ],
      summaryCards: [
        { label: 'إجمالي الأصناف للحصر', value: `${draftItems.length} صنف`, hint: 'أصناف مسجلة بالدليل' },
        { label: 'الرصيد الدفتري المسجل', value: `${draftMetrics.totalExpected.toLocaleString('ar-EG-u-nu-latn')} قطعة`, hint: 'الرصيد في قاعدة البيانات' },
      ],
      columns: [
        { header: 'م', key: 'idx', align: 'center', width: '6%' },
        { header: 'كود SKU واسم الصنف', key: 'name', align: 'right', width: '38%' },
        { header: 'الباركود الدولي', key: 'barcode', align: 'center', width: '18%' },
        { header: 'الرصيد الدفتري', key: 'expected', align: 'center', width: '12%' },
        { header: 'العد الفعلي (ك/ق)', key: 'actual', align: 'center', width: '14%' },
        { header: 'ملاحظات وتالف', key: 'notes', align: 'center', width: '12%' },
      ],
      rows: draftItems.map((item, idx) => ({
        idx: String(idx + 1),
        name: `${item.productName} [${item.productCode}]`,
        barcode: item.barcode || '-',
        expected: `${Math.floor(item.expectedQuantity / Math.max(1, item.piecesPerCarton))} ك + ${item.expectedQuantity % Math.max(1, item.piecesPerCarton)} ق`,
        actual: item.countedQuantity !== item.expectedQuantity ? `${item.countedCartons} ك + ${item.countedLoosePieces} ق` : 'ك: ____ / ق: ____',
        notes: item.notes || '_______',
      })),
      signatures: [
        { role: 'مسؤول الحصر والعد الفعلي', name: '__________________' },
        { role: 'مراقب الجرد', name: '__________________' },
        { role: 'اعتماد الإدارة', name: '__________________' },
      ],
      footerNote: 'استمارة جرد رسمي معتمدة عبر نظام Hesabi · 2026',
    });
  };

  return (
    <PageContainer className="pb-28 md:pb-16">
      <PageHeader
        title="الجرد الفعلي ومطابقة الأرصدة"
        tabs={[
          ...(currentUser?.role === 'admin' ? [{ id: 'new_audit', label: 'بدء جرد جديد' }] : []),
          { id: 'history', label: 'سجل المحاضر', count: inventoryAudits.length },
        ]}
        activeTab={activeTab}
        onTabChange={next => {
          if (next === 'new_audit') {
            const today = new Date().toISOString().slice(0, 10);
            setPeriodType('daily');
            setAuditDate(today);
            setStartDate(today);
            setEndDate(today);
            setAuditTitle(`جرد يومي — ${today}`);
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
              حفظ محضر الجرد
            </Button>
          ) : undefined
        }
        secondaryActions={
          activeTab === 'new_audit'
            ? [
                {
                  id: 'barcode',
                  label: 'مسح باركود',
                  onClick: () => setIsScannerOpen(true),
                },
                {
                  id: 'pdf-sheet',
                  label: 'كشف الحصر PDF',
                  onClick: handlePrintFieldCountSheetPdf,
                },
                {
                  id: 'reset',
                  label: 'إعادة تعيين الأرصدة',
                  onClick: resetDraftFromProducts,
                },
              ]
            : [
                {
                  id: 'refresh',
                  label: 'تحديث',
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
              label="الأصناف المجرودة"
              value={draftMetrics.totalProducts.toLocaleString('en-US')}
              hint={`${draftMetrics.totalCounted} قطعة معدودة`}
            />
            <StatCard
              label="مطابق"
              value={draftMetrics.matchedCount.toLocaleString('en-US')}
              tone="success"
            />
            <StatCard
              label="عجز"
              value={draftMetrics.shortageCount.toLocaleString('en-US')}
              tone={draftMetrics.shortageCount > 0 ? 'danger' : 'default'}
              hint={`${draftMetrics.totalShortagePieces} قطعة`}
            />
            <StatCard
              label="صافي الفارق المالي"
              value={formatEGP(draftMetrics.netValuation)}
              tone={draftMetrics.netValuation < 0 ? 'danger' : 'default'}
              hint={`فائض ${draftMetrics.surplusCount} صنف`}
            />
          </div>

          {/* Audit Parameters */}
          <div className="rounded-lg border border-border-default bg-surface-card p-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm font-semibold text-text-body">نوع دورة الجرد</label>
                <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border-default bg-surface-muted p-1 sm:grid-cols-4">
                  {(
                    [
                      ['daily', 'يومي'],
                      ['weekly', 'أسبوعي'],
                      ['monthly', 'شهري'],
                      ['custom', 'مخصص'],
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
                  <label className="mb-1.5 block text-sm font-semibold text-text-body">تاريخ الجرد</label>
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
                    <label className="mb-1.5 block text-sm font-semibold text-text-body">من تاريخ</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-text-body">إلى تاريخ</label>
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
                <label className="mb-1.5 block text-sm font-semibold text-text-body">عنوان المحضر</label>
                <input
                  type="text"
                  value={auditTitle}
                  onChange={e => setAuditTitle(e.target.value)}
                  placeholder={`جرد — ${auditDate}`}
                  className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-text-body">ملاحظات الجرد</label>
              <input
                type="text"
                value={auditNotes}
                onChange={e => setAuditNotes(e.target.value)}
                placeholder="ملاحظات اختيارية..."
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
                placeholder="ابحث باسم الصنف، الكود، أو الباركود..."
                className="h-11 w-full rounded-md border border-border-input bg-surface-card ps-10 pe-4 text-base text-text-heading focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `الكل (${draftItems.length})`],
                  ['discrepancies', `الفروقات (${draftMetrics.surplusCount + draftMetrics.shortageCount})`],
                  ['shortage', `عجز (${draftMetrics.shortageCount})`],
                  ['surplus', `فائض (${draftMetrics.surplusCount})`],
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
                    <th className="px-4 py-3.5 text-start">الصنف</th>
                    <th className="px-4 py-3.5 text-end">الرصيد الدفتري</th>
                    <th className="px-4 py-3.5 text-center">العد الفعلي (ك / ق)</th>
                    <th className="px-4 py-3.5 text-end">الفارق</th>
                    <th className="px-4 py-3.5 text-start">الحالة</th>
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
                            aria-label="كراتين"
                            placeholder="ك"
                            value={item.hasCount ? item.countedCartons : ''}
                            onChange={e => handleDualCountChange(item.productId, Number(e.target.value), item.countedLoosePieces)}
                            className="h-10 w-16 rounded-md border border-border-input bg-surface-card text-center text-base font-semibold tabular-nums focus:border-brand-600 focus:outline-none"
                          />
                          <input
                            type="number"
                            min="0"
                            aria-label="قطع"
                            placeholder="ق"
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
                          <StatusDot tone="neutral" label="لم يُعدّ" />
                        ) : item.status === 'matched' ? (
                          <StatusDot tone="success" label="مطابق" />
                        ) : item.status === 'surplus' ? (
                          <StatusDot tone="warning" label={`فائض (+${item.difference})`} />
                        ) : (
                          <StatusDot tone="danger" label={`عجز (${item.difference})`} />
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
                      <StatusDot tone="neutral" label="لم يُعدّ" />
                    ) : item.status === 'matched' ? (
                      <StatusDot tone="success" label="مطابق" />
                    ) : item.status === 'surplus' ? (
                      <StatusDot tone="warning" label={`فائض (+${item.difference})`} />
                    ) : (
                      <StatusDot tone="danger" label={`عجز (${item.difference})`} />
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex flex-col justify-center">
                      <span className="text-xs text-text-muted">الدفتري</span>
                      <span className="text-base font-bold tabular-nums text-text-heading">{item.expectedQuantity}</span>
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-text-muted">كراتين</span>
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
                      <span className="mb-1 block text-xs text-text-muted">قطع</span>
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
                  { id: 'all', label: 'الكل' },
                  { id: 'daily', label: 'يومي' },
                  { id: 'weekly', label: 'أسبوعي' },
                  { id: 'monthly', label: 'شهري' },
                  { id: 'custom', label: 'مخصص' },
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
              header: 'رقم المحضر',
              width: 135,
              stickyStart: true,
              accessorFn: a => a.auditNumber,
              cell: a => <span className="font-semibold text-text-heading ltr-isolate">{a.auditNumber}</span>,
            },
            {
              id: 'title',
              header: 'العنوان',
              width: 200,
              accessorFn: a => a.title,
            },
            {
              id: 'date',
              header: 'التاريخ',
              width: 115,
              accessorFn: a => a.auditDate,
              cell: a => <span className="text-text-muted">{formatDateArabic(a.auditDate)}</span>,
            },
            {
              id: 'items',
              header: 'الأصناف',
              width: 85,
              numeric: true,
              defaultHidden: true,
              accessorFn: a => a.items?.length || 0,
              footerAggregate: 'sum',
            },
            {
              id: 'shortage',
              header: 'العجز (قطعة)',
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
              header: 'الفائض (قطعة)',
              width: 105,
              numeric: true,
              defaultHidden: true,
              accessorFn: a => a.totalSurplusPieces || 0,
              footerAggregate: 'sum',
            },
            {
              id: 'valuation',
              header: 'صافي الفارق · ج.م',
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
              header: 'الحالة',
              width: 115,
              accessorFn: a => (a.status === 'confirmed' ? 'معتمد' : 'مسودة'),
              cell: a =>
                a.status === 'confirmed' ? (
                  <StatusDot tone="success" label="معتمد" />
                ) : (
                  <StatusDot tone="warning" label="مسودة" />
                ),
            },
          ] as Array<DataGridColumn<(typeof inventoryAudits)[number]>>}
          getRowId={a => a.id}
          onRowClick={a => setViewAudit(a)}
          summaryText={`${inventoryAudits.length} محضر جرد`}
          rowActions={aud => (
            <RowActionsMenu
              actions={[
                { label: 'عرض التفاصيل', icon: <Eye />, onSelect: () => setViewAudit(aud) },
                { label: 'تصدير PDF', icon: <Download />, onSelect: () => handleExportAuditPdf(aud) },
                { label: 'تصدير Excel', icon: <Download />, onSelect: () => exportAuditToExcel(aud) },
                { label: 'اعتماد وتطبيق', icon: <CheckCircle2 />, onSelect: () => setConfirmAuditTarget(aud), hidden: !(aud.status !== 'confirmed' && currentUser?.role === 'admin') },
                { label: 'حذف المسودة', icon: <Trash2 />, onSelect: () => setDeleteAuditId(aud.id), danger: true, hidden: !(aud.status !== 'confirmed' && currentUser?.role === 'admin') },
              ]}
            />
          )}
          emptyAction={
            currentUser?.role === 'admin' ? (
              <Button variant="primary" size="md" onClick={() => setActiveTab('new_audit')}>
                إنشاء أول محضر جرد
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
                    label={viewAudit.status === 'confirmed' ? 'معتمد' : 'مسودة'}
                  />
                </div>
                <p className="mt-1 text-sm text-text-muted">
                  {viewAudit.auditNumber} · {formatDateArabic(viewAudit.auditDate)}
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
                    <th className="px-4 py-3 text-start">الصنف</th>
                    <th className="px-4 py-3 text-end">الدفتري</th>
                    <th className="px-4 py-3 text-end">الفعلي</th>
                    <th className="px-4 py-3 text-end">الفارق</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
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
                          label={item.status === 'matched' ? 'مطابق' : item.status === 'surplus' ? 'فائض' : 'عجز'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border-default p-4">
              <Button variant="ghost" size="md" onClick={() => setViewAudit(null)}>
                إغلاق
              </Button>
              {viewAudit.status === 'draft' && currentUser?.role === 'admin' && (
                <Button variant="primary" size="md" onClick={() => setConfirmAuditTarget(viewAudit)}>
                  اعتماد وتطبيق النتائج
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
        title="تأكيد اعتماد محضر الجرد"
        description={
          confirmAuditTarget
            ? `سيتم اعتماد المحضر ${confirmAuditTarget.auditNumber} وتحديث أرصدة المخزون الفعلية.`
            : ''
        }
        confirmText="اعتماد الآن"
        tone="brand"
        isLoading={isSubmitting}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteAuditId)}
        onClose={() => setDeleteAuditId(null)}
        onConfirm={() => deleteAuditId ? handleDeleteAudit(deleteAuditId) : undefined}
        title="حذف مسودة الجرد"
        description="سيتم حذف مسودة محضر الجرد. لا يمكن التراجع عن هذا الإجراء."
        confirmText="حذف المسودة"
        isLoading={isDeletingAudit}
      />
    </PageContainer>
  );
};
