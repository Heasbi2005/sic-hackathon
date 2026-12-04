import { useScannerWorkflow } from '../utils/useScannerWorkflow';
import { parseBarcode } from '../utils/barcodeParser';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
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
        { label: 'معتمد المحضر', value: aud.confirmedBy ? `${aud.confirmedBy} (${formatDateArabic(aud.confirmedAt || '')})` : 'م/ وائل بهنسي (المدير العام)' },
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
        { role: 'المشرف العام والمدير التنفيذي', name: 'م/ وائل بهنسي' },
      ],
      footerNote: 'تم إصدار محضر الجرد آلياً عبر نظام V-Inventory لإدارة المخازن والمبيعات · AI Village 2026',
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
        { label: 'أمين المخزن', value: currentUser?.fullName || currentUser?.username || 'م/ وائل بهنسي' },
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
        { role: 'اعتماد م/ وائل بهنسي', name: '__________________' },
      ],
      footerNote: 'استمارة جرد رسمي معتمدة لدى إدارة م/ وائل بهنسي · برمجيات AI Village 2026',
    });
  };

  return (
    <PageContainer className="pb-28 md:pb-16">
      {/* Header Bar */}
      <PageHeader
        title="الجرد الفعلي ومطابقة الأرصدة"
        actions={
          <div className="flex w-full items-center gap-2 text-xs font-semibold md:w-auto">
            <button
              type="button"
              hidden={currentUser?.role !== 'admin'}
              onClick={() => {
                const today = new Date().toISOString().slice(0, 10);
                setPeriodType('daily');
                setAuditDate(today);
                setStartDate(today);
                setEndDate(today);
                setAuditTitle(`جرد يومي — ${today}`);
                resetDraftFromProducts();
                setActiveTab('new_audit');
              }}
              className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors cursor-pointer md:flex-none ${
                activeTab === 'new_audit'
                  ? 'border-info/30 bg-info-bg text-info'
                  : 'border-border-default bg-white text-text-muted hover:bg-surface-muted hover:text-text-heading'
              }`}
            >
              <Plus aria-hidden="true" className="size-4 shrink-0 text-info" />
              <span>بدء جرد يومي</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('history');
                fetchInventoryAudits();
              }}
              className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors cursor-pointer md:flex-none ${
                activeTab === 'history'
                  ? 'border-info/30 bg-info-bg text-info'
                  : 'border-border-default bg-white text-text-muted hover:bg-surface-muted hover:text-text-heading'
              }`}
            >
              <Clock aria-hidden="true" className="size-4 shrink-0" />
              <span>سجل المحاضر ({inventoryAudits.length})</span>
            </button>
          </div>
        }
      />

      {/* Mode 1: New Stocktaking (محضر جرد جديد) */}
      {activeTab === 'new_audit' && currentUser?.role === 'admin' && (
        <div className="space-y-4 sm:space-y-6">
          {/* Audit Parameters Card */}
          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-border-default shadow-xs space-y-4">
            <h2 className="text-sm font-bold text-text-heading flex items-center gap-2 border-b border-border-default pb-3">
              <Calendar className="w-4 h-4 text-info" />
              <span>إعدادات دورة وتاريخ الجرد</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Period Type Buttons */}
              <div className="md:col-span-2 lg:col-span-2">
                <label className="block text-xs font-bold text-text-heading mb-1.5">نوع دورة الجرد</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-surface-muted rounded-xl border border-border-default">
                  <button
                    type="button"
                    onClick={() => setPeriodType('daily')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                      periodType === 'daily'
                        ? 'bg-white text-text-heading shadow-xs border border-border-default'
                        : 'text-text-muted hover:text-text-heading'
                    }`}
                  >
                    جرد يومي
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodType('weekly')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                      periodType === 'weekly'
                        ? 'bg-white text-text-heading shadow-xs border border-border-default'
                        : 'text-text-muted hover:text-text-heading'
                    }`}
                  >
                    جرد أسبوعي
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodType('monthly')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                      periodType === 'monthly'
                        ? 'bg-white text-text-heading shadow-xs border border-border-default'
                        : 'text-text-muted hover:text-text-heading'
                    }`}
                  >
                    جرد شهري
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodType('custom')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                      periodType === 'custom'
                        ? 'bg-white text-text-heading shadow-xs border border-border-default'
                        : 'text-text-muted hover:text-text-heading'
                    }`}
                  >
                    مخصص
                  </button>
                </div>
              </div>

              {/* Audit Date */}
              {periodType !== 'custom' ? (
                <div>
                  <label className="block text-xs font-bold text-text-heading mb-1.5">تاريخ الجرد</label>
                  <input
                    type="date"
                    value={auditDate}
                    onChange={(e) => setAuditDate(e.target.value)}
                    className="w-full text-xs py-2 px-3 rounded-xl border border-border-default focus:border-info focus:outline-hidden bg-surface-muted text-text-heading font-mono font-medium"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-text-heading mb-1.5">من تاريخ</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full text-xs py-2 px-3 rounded-xl border border-border-default bg-surface-muted text-text-heading font-mono font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-text-heading mb-1.5">إلى تاريخ</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full text-xs py-2 px-3 rounded-xl border border-border-default bg-surface-muted text-text-heading font-mono font-medium"
                    />
                  </div>
                </>
              )}

              {/* Title Input */}
              <div className={periodType === 'custom' ? 'col-span-1 md:col-span-2 lg:col-span-1' : 'col-span-1 md:col-span-2'}>
                <label className="block text-xs font-bold text-text-heading mb-1.5">عنوان / وصف المحضر</label>
                <input
                  type="text"
                  value={auditTitle}
                  onChange={(e) => setAuditTitle(e.target.value)}
                  placeholder={`جرد ${
                    periodType === 'daily'
                      ? 'يومي'
                      : periodType === 'weekly'
                      ? 'أسبوعي'
                      : periodType === 'monthly'
                      ? 'شهري'
                      : 'فترة مخصصة'
                  } — ${auditDate}`}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-border-default focus:border-info focus:outline-hidden bg-surface-muted text-text-heading"
                />
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-bold text-text-heading mb-1.5">ملاحظات عامة على الجرد ولجنة الفحص</label>
              <input
                type="text"
                value={auditNotes}
                onChange={(e) => setAuditNotes(e.target.value)}
                placeholder="أدخل أي ملاحظات حول حالة المخزن، فريق العد، أو الظروف الخاصة بالجرد..."
                className="w-full text-xs py-2 px-3 rounded-xl border border-border-default focus:border-info focus:outline-hidden bg-surface-muted text-text-heading"
              />
            </div>
          </div>

          {/* Real-time Draft KPI Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white p-4 rounded-xl border border-border-default shadow-xs">
              <span className="text-xs text-text-muted block">إجمالي الأصناف المجرودة</span>
              <span className="text-xl font-bold text-text-heading font-mono">{draftMetrics.totalProducts} صنف</span>
              <span className="text-[11px] text-text-muted block mt-0.5">{draftMetrics.totalCounted} قطعة معدودة</span>
            </div>

            <div className="bg-surface-card p-4 rounded-xl border border-success/20 shadow-xs">
              <span className="text-xs text-success-text font-bold block">أصناف متطابقة تماماً</span>
              <span className="text-xl font-bold text-success-text font-mono">{draftMetrics.matchedCount} صنف</span>
              <span className="text-[11px] text-success-text/80 block mt-0.5">بدون أي فارق</span>
            </div>

            <div className="bg-surface-card p-4 rounded-xl border border-danger/20 shadow-xs">
              <span className="text-xs text-danger-text font-bold block">أصناف بها عجز (-)</span>
              <span className="text-xl font-bold text-danger-text font-mono">{draftMetrics.shortageCount} صنف</span>
              <span className="text-[11px] text-danger-text/80 block mt-0.5">
                عجز {draftMetrics.totalShortagePieces} قطعة
              </span>
            </div>

            <div className="bg-white p-4 rounded-xl border border-info/20 shadow-xs">
              <span className="text-xs text-info font-bold block">أصناف بها فائض (+)</span>
              <span className="text-xl font-bold text-info font-mono">{draftMetrics.surplusCount} صنف</span>
              <span className="text-[11px] text-info/80 block mt-0.5">
                فائض {draftMetrics.totalSurplusPieces} قطعة
              </span>
            </div>

            <div className="bg-white p-4 rounded-xl border border-border-default shadow-xs col-span-2 lg:col-span-1">
              <span className="text-xs text-text-muted font-bold block">صافي الفارق المالي</span>
              <span className={`text-xl font-bold font-mono ${draftMetrics.netValuation >= 0 ? 'text-success-text' : 'text-danger-text'}`}>
                {draftMetrics.netValuation > 0 ? `+${formatEGP(draftMetrics.netValuation)}` : formatEGP(draftMetrics.netValuation)}
              </span>
              <span className="text-[11px] text-text-muted block mt-0.5">
                صافي القطع: {draftMetrics.netPieces > 0 ? `+${draftMetrics.netPieces}` : draftMetrics.netPieces}
              </span>
            </div>
          </div>

          {/* Discrepancy Notice Rule */}
          <div className="bg-warning-bg/60 border border-warning/30 p-3.5 rounded-xl flex items-start gap-3">
            <HelpCircle className="w-5 h-5 text-warning-text flex-shrink-0 mt-0.5" />
            <div className="text-xs text-text-heading leading-relaxed">
              <strong>قاعدة الأمان المخزني والمحاسبي:</strong> حفظ هذا المحضر يوثقه كـ <span className="underline font-bold">مسودة رسمية</span> بدون تعديل أي رصيد في المخزن. لن تتغير أرصدة الأصناف الفعلية إلا بعد مراجعة الفروقات واعتماد المحضر صراحةً من خلال زر «اعتماد وتطبيق نتائج الجرد».
            </div>
          </div>

          {/* Quick Scanner & Table Filter Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-border-default shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="absolute start-3.5 top-2.5 w-4 h-4 text-text-muted" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="ابحث باسم المنتج، كود الصنف، أو الباركود..."
                className="w-full ps-10 pe-4 py-2 text-xs rounded-xl border border-border-default focus:border-info focus:outline-hidden bg-surface-muted focus:bg-white text-text-heading"
              />
            </div>

            {/* Quick Filter Buttons */}
            <div className="max-w-full overflow-x-auto rounded-xl border border-border-default bg-surface-muted p-1 pb-1.5 [scrollbar-width:thin]">
              <div className="flex min-w-max items-center gap-1 whitespace-nowrap">
              <button
                onClick={() => setDiscrepancyFilter('all')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  discrepancyFilter === 'all' ? 'bg-white text-text-heading shadow-xs border border-border-default' : 'text-text-muted'
                }`}
              >
                الكل ({draftItems.length})
              </button>
              <button
                onClick={() => setDiscrepancyFilter('discrepancies')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  discrepancyFilter === 'discrepancies' ? 'bg-warning text-white shadow-xs' : 'text-text-muted'
                }`}
              >
                الفروقات ({draftMetrics.surplusCount + draftMetrics.shortageCount})
              </button>
              <button
                onClick={() => setDiscrepancyFilter('shortage')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  discrepancyFilter === 'shortage' ? 'bg-danger text-text-on-brand shadow-xs' : 'text-text-muted'
                }`}
              >
                عجز ({draftMetrics.shortageCount})
              </button>
              <button
                onClick={() => setDiscrepancyFilter('surplus')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  discrepancyFilter === 'surplus' ? 'bg-info text-white shadow-xs' : 'text-text-muted'
                }`}
              >
                فائض ({draftMetrics.surplusCount})
              </button>
              </div>
            </div>

            {/* Action buttons */}
            <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 md:flex">
              <button
                type="button"
                onClick={handlePrintFieldCountSheetPdf}
                className="flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-info/20 bg-info-bg px-2 py-2 text-xs font-bold text-info shadow-xs transition-colors hover:bg-info-bg/80 cursor-pointer md:px-3"
                title="طباعة استمارة الجرد الميداني للتعبئة اليدوية بالمخزن"
              >
                <Printer className="w-4 h-4 text-info" />
                <span className="truncate">كشف الحصر PDF</span>
              </button>

              <button
                onClick={() => setIsScannerOpen(true)}
                className="flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-surface-sidebar px-2 py-2 text-xs font-bold text-text-on-dark shadow-xs transition hover:bg-surface-sidebar-hover cursor-pointer md:px-3.5"
              >
                <Barcode className="w-4 h-4 text-success-text" />
                <span className="truncate">مسح باركود</span>
              </button>

              <button
                onClick={resetDraftFromProducts}
                className="flex size-11 items-center justify-center rounded-xl border border-border-default p-2 text-text-muted transition hover:bg-surface-muted hover:text-text-heading cursor-pointer"
                title="إعادة تعيين الأرصدة الفعلية للدفترية"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scanner Feedback Message */}
          {lastScannedFeedback && (
            <div className="p-3 bg-success-bg border border-success/30 text-success-text text-xs rounded-xl flex items-center justify-between animate-fadeIn">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-success-text" />
                <span>{lastScannedFeedback}</span>
              </div>
              <button onClick={() => setLastScannedFeedback(null)} className="text-success-text">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Items Audit Table */}
          <div className="bg-white rounded-2xl border border-border-default shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-border-default p-4">
              <h3 className="font-bold text-text-heading text-sm">جدول مطابقة الأصناف والأرصدة</h3>
              <span className="hidden text-xs text-text-muted sm:block">
                يتم إدخال الكمية الفعلية يدوياً أو بمسح الباركود
              </span>
            </div>

            {/* Desktop Items Audit Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-surface-muted text-text-muted font-bold border-b border-border-default">
                  <tr>
                    <th className="py-3 px-4">الصنف والباركود</th>
                    <th className="py-3 px-4">الوحدة والتكلفة</th>
                    <th className="py-3 px-4 text-center">الرصيد الدفتري (المسجل)</th>
                    <th className="py-3 px-4 text-center">الرصيد الفعلي (العد)</th>
                    <th className="py-3 px-4 text-center">الفارق بالقطع</th>
                    <th className="py-3 px-4">حالة المطابقة</th>
                    <th className="py-3 px-4">فارق القيمة (ج.م)</th>
                    <th className="py-3 px-4">ملاحظات البند</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {filteredDraftItems.map((item) => (
                    <tr
                      key={item.productId}
                      className={`hover:bg-surface-muted/50 transition ${
                        item.difference < 0
                          ? 'bg-danger-bg/30'
                          : item.difference > 0
                          ? 'bg-info-bg/30'
                          : ''
                      }`}
                    >
                      {/* Product Name & SKU */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-text-heading text-xs">{item.productName}</div>
                        <div className="text-[11px] text-text-muted font-mono flex items-center gap-2 mt-0.5">
                          <span>{item.productCode}</span>
                          {item.barcode && (
                            <span className="bg-surface-muted px-1.5 py-0.2 rounded text-[10px] text-text-muted border border-border-default">
                              {item.barcode}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Unit & Cost */}
                      <td className="py-3 px-4">
                        <div className="text-text-heading">{item.piecesPerCarton} قطعة / كرتونة</div>
                        <div className="text-[11px] text-text-muted">{formatEGP(item.costPrice)}</div>
                      </td>

                      {/* Expected System Stock */}
                      <td className="py-3 px-4 text-center">
                        <span className="block font-mono font-bold text-text-heading text-xs bg-surface-muted px-2.5 py-1 rounded-lg border border-border-default">
                          {Math.floor(item.expectedQuantity / item.piecesPerCarton)} ك + {item.expectedQuantity % item.piecesPerCarton} ق
                        </span>
                        <span className="mt-1 block text-[10px] text-text-muted">إجمالي {item.expectedQuantity} قطعة</span>
                      </td>

                      {/* Counted Physical Stock Input */}
                      <td className="py-3 px-4 text-center">
                        <div className="inline-flex items-end gap-1">
                          <label className="text-[9px] text-text-muted">ك
                          <input
                            type="number"
                            min="0"
                            placeholder="0" value={item.hasCount ? item.countedCartons : ''}
                            onChange={(e) => handleDualCountChange(item.productId, Number(e.target.value), item.countedLoosePieces)}
                            className="mt-0.5 block w-14 text-center font-mono font-bold text-sm py-1.5 px-1 border rounded-lg focus:outline-none focus:border-info bg-white border-border-default text-text-heading"
                          />
                          </label>
                          <label className="text-[9px] text-text-muted">ق
                            <input
                              type="number"
                              min="0"
                              placeholder="0" value={item.hasCount ? item.countedLoosePieces : ''}
                              onChange={(e) => handleDualCountChange(item.productId, item.countedCartons, Number(e.target.value))}
                              className="mt-0.5 block w-14 text-center font-mono font-bold text-sm py-1.5 px-1 border rounded-lg focus:outline-none focus:border-info bg-white border-border-default text-text-heading"
                            />
                          </label>
                        </div>
                        <span className="mt-1 block text-[9px] text-info">= {item.countedQuantity} قطعة</span>
                      </td>

                      {/* Difference Pieces */}
                      <td className="py-3 px-4 text-center font-mono font-bold text-sm">
                        {item.difference === 0 ? (
                          <span className="text-text-muted">0</span>
                        ) : item.difference > 0 ? (
                          <span className="text-info">+{item.difference}</span>
                        ) : (
                          <span className="text-danger-text">{item.difference}</span>
                        )}
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-4">
                        {!item.hasCount ? (
                          <span className="text-xs text-slate-500">لم يُعدّ بعد</span>
                        ) : item.status === 'matched' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 rounded-full whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            مطابق
                          </span>
                        ) : item.status === 'surplus' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-amber-800 bg-amber-100 border border-amber-200 rounded-full whitespace-nowrap tabular-nums">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            زيادة جردية (+{item.difference})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-rose-800 bg-rose-100 border border-rose-200 rounded-full whitespace-nowrap tabular-nums">
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            عجز جردي ({item.difference})
                          </span>
                        )}
                      </td>

                      {/* Valuation Difference */}
                      <td className="py-3 px-4 font-mono font-bold tabular-nums whitespace-nowrap">
                        {item.valuationDifference === 0 ? (
                          <span className="text-slate-400">-</span>
                        ) : item.valuationDifference > 0 ? (
                          <span className="text-amber-700">+{formatEGP(item.valuationDifference)}</span>
                        ) : (
                          <span className="text-rose-600">{formatEGP(item.valuationDifference)}</span>
                        )}
                      </td>

                      {/* Notes Input */}
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          value={item.notes}
                          onChange={(e) => handleItemNoteChange(item.productId, e.target.value)}
                          placeholder="ملاحظة..."
                          className="w-full text-[11px] py-1 px-2 border border-border-default rounded-lg focus:outline-none focus:border-info bg-white text-text-heading"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch-Friendly Audit Cards */}
            <div className="md:hidden p-3 space-y-3">
              {filteredDraftItems.map((item) => (
                <div
                  key={item.productId}
                  className={`p-3.5 bg-white rounded-2xl border transition-all shadow-xs space-y-3 ${
                    item.difference < 0
                      ? 'border-danger/40 bg-danger-bg/20'
                      : item.difference > 0
                      ? 'border-info/40 bg-info-bg/20'
                      : 'border-border-default'
                  }`}
                >
                  {/* Card Header: Product, Code, Status */}
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-border-default/60">
                    <div className="min-w-0 flex-1">
                      <div className="break-words font-bold leading-5 text-text-heading text-xs">{item.productName}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted font-mono">
                        <span className="break-all">{item.productCode}</span>
                        {item.barcode && (
                          <span className="max-w-full break-all bg-surface-muted px-1.5 py-0.5 rounded text-[10px] text-text-muted border border-border-default">
                            {item.barcode}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {!item.hasCount ? (
                          <span className="text-xs text-slate-500">لم يُعدّ بعد</span>
                        ) : item.status === 'matched' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-success-text bg-success-bg rounded-full">
                          <CheckCircle2 className="w-3 h-3" />
                          متطابق
                        </span>
                      ) : item.status === 'surplus' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-info bg-info-bg rounded-full">
                          <ArrowUpRight className="w-3 h-3" />
                          فائض (+{item.difference})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-danger-text bg-danger-bg rounded-full">
                          <ArrowDownLeft className="w-3 h-3" />
                          عجز ({item.difference})
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Stock Counts Stepper Section */}
                  <div className="p-2.5 bg-surface-muted rounded-xl border border-border-default space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-text-muted">الرصيد الدفتري (المسجل):</span>
                      <span className="font-mono font-bold text-text-heading bg-white px-2 py-0.5 rounded-lg border border-border-default">
                        {Math.floor(item.expectedQuantity / item.piecesPerCarton)} ك + {item.expectedQuantity % item.piecesPerCarton} ق ({item.expectedQuantity})
                      </span>
                    </div>

                    <div>
                      <span className="block text-[11px] font-bold text-text-heading mb-1">
                        الرصيد الفعلي بعد العد:
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] text-text-muted">عدد الكراتين
                          <input type="number" min="0" placeholder="0" value={item.hasCount ? item.countedCartons : ''} onChange={event => handleDualCountChange(item.productId, Number(event.target.value), item.countedLoosePieces)} className="mt-1 h-11 w-full rounded-xl border border-border-default bg-white text-center font-mono text-base font-bold text-text-heading" />
                        </label>
                        <label className="text-[10px] text-text-muted">القطع الفرط
                          <input type="number" min="0" placeholder="0" value={item.hasCount ? item.countedLoosePieces : ''} onChange={event => handleDualCountChange(item.productId, item.countedCartons, Number(event.target.value))} className="mt-1 h-11 w-full rounded-xl border border-border-default bg-white text-center font-mono text-base font-bold text-text-heading" />
                        </label>
                      </div>
                      <span className="mt-1 block text-center text-[10px] font-bold text-info">الإجمالي الفعلي: {item.countedQuantity} قطعة</span>
                    </div>

                    {/* Live Discrepancy & Valuation Difference */}
                    <div className="pt-1.5 border-t border-border-default flex items-center justify-between text-xs">
                      <span className="text-text-muted">فارق الجرد:</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold">
                          {item.difference === 0 ? (
                            <span className="text-text-muted">0 قطعة</span>
                          ) : item.difference > 0 ? (
                            <span className="text-info">+{item.difference} قطعة</span>
                          ) : (
                            <span className="text-danger-text">{item.difference} قطعة</span>
                          )}
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-mono font-bold">
                          {item.valuationDifference === 0 ? (
                            <span className="text-text-muted">0 ج.م</span>
                          ) : item.valuationDifference > 0 ? (
                            <span className="text-success-text">+{formatEGP(item.valuationDifference)}</span>
                          ) : (
                            <span className="text-danger-text">{formatEGP(item.valuationDifference)}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Notes Field */}
                  <div>
                    <input
                      type="text"
                      value={item.notes}
                      onChange={(e) => handleItemNoteChange(item.productId, e.target.value)}
                      placeholder="ملاحظات البند أو سبب الفارق..."
                      className="w-full text-xs py-2 px-3 border border-border-default rounded-xl focus:outline-none focus:border-info bg-white text-text-heading"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Bottom Form Actions */}
            <div className="p-4 bg-surface-muted border-t border-border-default flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-text-muted">
                إجمالي الأصناف: <strong className="text-text-heading">{draftItems.length}</strong> | فوارق العجز: <strong className="text-danger-text">{draftMetrics.shortageCount}</strong> | فوارق الفائض: <strong className="text-info">{draftMetrics.surplusCount}</strong>
              </div>

              <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:items-center">
                <button
                  type="button"
                  onClick={resetDraftFromProducts}
                  className="min-h-11 w-full rounded-xl border border-border-default bg-white px-4 py-2 text-xs font-bold text-text-heading transition hover:bg-slate-100 sm:w-auto"
                >
                  إعادة تعيين الأرصدة
                </button>

                <button
                  type="button"
                  disabled={isSubmitting || !draftItems.some(item => item.hasCount)}
                  onClick={handleSaveDraft}
                  className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-indigo-600 px-6 text-sm font-bold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-700 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60 cursor-pointer sm:w-auto"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                      <span>جارٍ الحفظ...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 shrink-0" />
                      <span>حفظ محضر الجرد (مسودة)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: Audit History (سجل محاضر الجرد السابقة) */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-border-default shadow-xs overflow-hidden">
            <div className="space-y-3 border-b border-border-default p-3 sm:p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="min-w-0 text-sm font-bold leading-6 text-text-heading">سجل محاضر الجرد الدورية</h3>
                <button
                  type="button"
                  onClick={() => fetchInventoryAudits()}
                  className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-bold text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading"
                  title="تحديث القائمة"
                >
                  <RefreshCw aria-hidden="true" className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
              </div>

              <div className="max-w-full overflow-x-auto whitespace-nowrap pb-1 [scrollbar-width:thin]">
                {/* Period Filter Tabs */}
                <div className="flex min-w-max items-center gap-1 rounded-xl border border-border-default bg-surface-muted p-1 text-xs font-bold">
                  {[
                    { id: 'all', label: 'الكل' },
                    { id: 'daily', label: 'جرد يومي' },
                    { id: 'weekly', label: 'أسبوعي' },
                    { id: 'monthly', label: 'شهري' },
                    { id: 'custom', label: 'مخصص' },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryPeriodFilter(tab.id as any)}
                      aria-pressed={historyPeriodFilter === tab.id}
                      className={`min-h-10 whitespace-nowrap rounded-lg px-3 py-1 transition-all cursor-pointer ${
                        historyPeriodFilter === tab.id
                          ? 'bg-white text-text-heading shadow-xs border border-border-default'
                          : 'text-text-muted hover:text-text-heading'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {inventoryAudits.length === 0 ? (
              <div className="text-center py-16 px-4">
                <div className="w-14 h-14 mx-auto mb-3 bg-surface-muted rounded-2xl flex items-center justify-center text-text-muted border border-border-default">
                  <ClipboardCheck className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-text-heading mb-1">لا توجد محاضر جرد مسجلة حتى الآن</h3>
                <p className="text-xs text-text-muted max-w-md mx-auto mb-4">
                  يمكنك البدء بعمل أول جرد دوري فعلي للمخزن لمطابقة الأرصدة وتوثيق الفروقات.
                </p>
                <button
                  hidden={currentUser?.role !== 'admin'}
                  onClick={() => setActiveTab('new_audit')}
                  className="px-4 py-2 text-xs font-bold text-white bg-info hover:bg-info-text rounded-xl transition-colors shadow-xs"
                >
                  إنشاء أول محضر جرد
                </button>
              </div>
            ) : (
              <>
                {/* Desktop History Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead className="bg-surface-muted text-text-muted font-bold border-b border-border-default">
                      <tr>
                        <th className="py-3 px-4">رقم المحضر</th>
                        <th className="py-3 px-4">عنوان الجرد والدورة</th>
                        <th className="py-3 px-4">تاريخ التنفيذ</th>
                        <th className="py-3 px-4">الأصناف</th>
                        <th className="py-3 px-4 text-center">أصناف العجز</th>
                        <th className="py-3 px-4 text-center">أصناف الفائض</th>
                        <th className="py-3 px-4">صافي الفارق المالي</th>
                        <th className="py-3 px-4">الحالة</th>
                        <th className="py-3 px-4 text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {inventoryAudits
                        .filter(aud => historyPeriodFilter === 'all' || aud.periodType === historyPeriodFilter)
                        .map((aud) => {
                        const isConfirmed = aud.status === 'confirmed';
                        const periodLabel =
                          aud.periodType === 'daily'
                            ? 'جرد يومي'
                            : aud.periodType === 'weekly'
                            ? 'جرد أسبوعي'
                            : aud.periodType === 'monthly'
                            ? 'جرد شهري'
                            : 'فترة مخصصة';

                        return (
                          <tr
                            key={aud.id}
                            className="hover:bg-surface-muted/50 transition cursor-pointer"
                            onClick={() => setViewAudit(aud)}
                          >
                            {/* Audit Number */}
                            <td className="py-3.5 px-4">
                              <span className="font-mono font-bold text-info text-sm">{aud.auditNumber}</span>
                              <div className="text-[11px] text-text-muted">بواسطة: {aud.conductedBy}</div>
                            </td>

                            {/* Title & Period */}
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-text-heading">{aud.title}</div>
                              <span className="inline-block mt-0.5 text-[10px] font-medium bg-surface-muted text-text-muted border border-border-default px-2 py-0.5 rounded">
                                {periodLabel}
                              </span>
                            </td>

                            {/* Date */}
                            <td className="py-3.5 px-4 text-text-muted whitespace-nowrap">
                              {formatDateArabic(aud.auditDate)}
                            </td>

                            {/* Items Count */}
                            <td className="py-3.5 px-4 font-bold text-text-heading">
                              {aud.items?.length || 0} صنف
                            </td>

                            {/* Shortage pieces */}
                            <td className="py-3.5 px-4 text-center">
                              {aud.totalShortagePieces > 0 ? (
                                <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-danger-text bg-danger-bg">
                                  -{aud.totalShortagePieces} قطعة
                                </span>
                              ) : (
                                <span className="text-text-muted">0</span>
                              )}
                            </td>

                            {/* Surplus pieces */}
                            <td className="py-3.5 px-4 text-center">
                              {aud.totalSurplusPieces > 0 ? (
                                <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-info bg-info-bg">
                                  +{aud.totalSurplusPieces} قطعة
                                </span>
                              ) : (
                                <span className="text-text-muted">0</span>
                              )}
                            </td>

                            {/* Net Valuation Difference */}
                            <td className="py-3.5 px-4 font-mono font-bold whitespace-nowrap">
                              <span
                                className={
                                  aud.netValuationDifference >= 0
                                    ? 'text-success-text'
                                    : 'text-danger-text'
                                }
                              >
                                {aud.netValuationDifference > 0
                                  ? `+${formatEGP(aud.netValuationDifference)}`
                                  : formatEGP(aud.netValuationDifference)}
                              </span>
                            </td>

                            {/* Status */}
                            <td className="py-3.5 px-4">
                              {isConfirmed ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold rounded-full bg-success-bg text-success-text">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  معتمد ومطبق
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold rounded-full bg-warning-bg text-warning-text">
                                  <Clock className="w-3.5 h-3.5" />
                                  مسودة للمراجعة
                                </span>
                              )}
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setViewAudit(aud);
                                  }}
                                  className="p-1.5 text-info hover:bg-info-bg rounded-lg transition-colors cursor-pointer"
                                  title="عرض التفاصيل والمطابقة"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleExportAuditPdf(aud);
                                  }}
                                  className="p-1.5 text-info hover:bg-info-bg rounded-lg transition-colors cursor-pointer"
                                  title="تصدير وتحميل محضر الجرد كملف PDF"
                                >
                                  <Download className="w-4 h-4" />
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    exportAuditToExcel(aud);
                                  }}
                                  className="p-1.5 text-success-text hover:bg-success-bg rounded-lg transition-colors cursor-pointer"
                                  title="تصدير إلى Excel"
                                >
                                  <Download className="w-4 h-4" />
                                </button>

                                {!isConfirmed && currentUser?.role === 'admin' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setConfirmAuditTarget(aud);
                                      }}
                                      className="px-2 py-1 text-[11px] font-bold text-white bg-info hover:bg-info-text rounded-lg transition-colors shadow-xs cursor-pointer"
                                      title="اعتماد وتحديث المخزن"
                                    >
                                      اعتماد
                                    </button>

                                    <button
                                      onClick={() => setDeleteAuditId(aud.id)}
                                      className="p-1.5 text-danger-text hover:bg-danger-bg rounded-lg transition-colors"
                                      title="حذف المسودة"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile History Cards */}
                <div className="md:hidden p-3 space-y-3">
                  {inventoryAudits
                    .filter(aud => historyPeriodFilter === 'all' || aud.periodType === historyPeriodFilter)
                    .map((aud) => {
                      const isConfirmed = aud.status === 'confirmed';
                      const periodLabel =
                        aud.periodType === 'daily'
                          ? 'جرد يومي'
                          : aud.periodType === 'weekly'
                          ? 'جرد أسبوعي'
                          : aud.periodType === 'monthly'
                          ? 'جرد شهري'
                          : 'فترة مخصصة';

                      return (
                        <div
                          key={aud.id}
                          className="p-3.5 bg-white rounded-2xl border border-border-default shadow-xs space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-info text-xs">
                              {aud.auditNumber}
                            </span>
                            {isConfirmed ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-success-bg text-success-text">
                                <CheckCircle2 className="w-3 h-3" />
                                معتمد ومطبق
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-warning-bg text-warning-text">
                                <Clock className="w-3 h-3" />
                                مسودة للمراجعة
                              </span>
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="break-words font-bold leading-5 text-text-heading text-xs">{aud.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-muted">
                              <span className="bg-surface-muted px-1.5 py-0.5 rounded border border-border-default">
                                {periodLabel}
                              </span>
                              <span>·</span>
                              <span>{formatDateArabic(aud.auditDate)}</span>
                              <span>·</span>
                              <span className="break-words">بواسطة: {aud.conductedBy}</span>
                            </div>
                          </div>

                          <div className="p-2.5 bg-surface-muted rounded-xl grid grid-cols-3 gap-2 text-center text-xs">
                            <div>
                              <span className="block text-[10px] text-text-muted">الأصناف:</span>
                              <span className="font-bold text-text-heading">{aud.items?.length || 0} صنف</span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-text-muted">العجز:</span>
                              <span className="font-bold font-mono text-danger-text">
                                {aud.totalShortagePieces > 0 ? `-${aud.totalShortagePieces}` : '0'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-text-muted">الفائض:</span>
                              <span className="font-bold font-mono text-info">
                                {aud.totalSurplusPieces > 0 ? `+${aud.totalSurplusPieces}` : '0'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs font-bold pt-1">
                            <span className="text-text-muted">صافي الفارق المالي:</span>
                            <span
                              className={`font-mono text-sm ${
                                aud.netValuationDifference >= 0 ? 'text-success-text' : 'text-danger-text'
                              }`}
                            >
                              {aud.netValuationDifference > 0
                                ? `+${formatEGP(aud.netValuationDifference)}`
                                : formatEGP(aud.netValuationDifference)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1 border-t border-border-default">
                            <button
                              type="button"
                              onClick={() => setViewAudit(aud)}
                              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl bg-info-bg py-2 text-xs font-bold text-info transition-colors hover:bg-info-bg/80 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>التفاصيل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportAuditPdf(aud)}
                              className="flex size-11 items-center justify-center rounded-xl border border-border-default bg-white p-2 text-info transition-colors hover:bg-surface-muted cursor-pointer"
                              title="تصدير PDF"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            {!isConfirmed && currentUser?.role === 'admin' && (
                              <button
                                type="button"
                                onClick={() => setConfirmAuditTarget(aud)}
                                className="min-h-11 rounded-xl bg-info px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-info-text cursor-pointer"
                              >
                                اعتماد
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Barcode Scanner Modal */}
      <BarcodeScanner
        isOpen={isScannerOpen}
        onScanSuccess={handleBarcodeScanned}
        onClose={() => setIsScannerOpen(false)}
      />

      {/* Historical Audit Detail View Modal */}
      {viewAudit && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6" dir="rtl">
          <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-scaleIn">
            {/* Header */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <span className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                  <ClipboardCheck className="w-6 h-6" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-800">{viewAudit.title}</h2>
                    <span className="font-mono text-xs bg-slate-200 text-slate-700 px-2 py-0.5 rounded font-semibold">
                      {viewAudit.auditNumber}
                    </span>
                    {viewAudit.status === 'confirmed' ? (
                      <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-semibold">
                        معتمد ومطبق
                      </span>
                    ) : (
                      <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-semibold">
                        مسودة
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    تاريخ الجرد: {formatDateArabic(viewAudit.auditDate)} | القائم بالجرد: {viewAudit.conductedBy}
                    {viewAudit.confirmedBy && ` | المعتمد: ${viewAudit.confirmedBy} (${formatDateArabic(viewAudit.confirmedAt || '')})`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleExportAuditPdf(viewAudit)}
                  disabled={isExportingAuditPdf}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition shadow-xs cursor-pointer disabled:opacity-50"
                  title="تصدير وتحميل محضر الجرد بصيغة PDF عالية الدقة للطباعة والأرشفة"
                >
                  <Download className={`w-3.5 h-3.5 ${isExportingAuditPdf ? 'animate-bounce' : ''}`} />
                  <span>{isExportingAuditPdf ? 'جاري التصدير...' : 'تصدير PDF عريض'}</span>
                </button>

                <button
                  onClick={() => exportAuditToExcel(viewAudit)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير Excel</span>
                </button>

                <button
                  onClick={() => setViewAudit(null)}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-200 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Discrepancy KPI Summary inside Modal */}
            <div className="p-4 bg-slate-50/50 border-b border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <span className="text-slate-400 block">إجمالي الأصناف المجرودة</span>
                <span className="text-base font-bold text-slate-800">{viewAudit.items?.length || 0} صنف</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-rose-100">
                <span className="text-rose-500 block">إجمالي العجز</span>
                <span className="text-base font-bold text-rose-700">{viewAudit.totalShortagePieces} قطعة</span>
                <span className="text-[10px] text-rose-500 block">{formatEGP(viewAudit.totalShortageValuation)}</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-indigo-100">
                <span className="text-indigo-500 block">إجمالي الفائض</span>
                <span className="text-base font-bold text-indigo-700">+{viewAudit.totalSurplusPieces} قطعة</span>
                <span className="text-[10px] text-indigo-500 block">{formatEGP(viewAudit.totalSurplusValuation)}</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-amber-100">
                <span className="text-amber-700 block">صافي الفارق المالي</span>
                <span className="text-base font-bold text-slate-900">{formatEGP(viewAudit.netValuationDifference)}</span>
                <span className="text-[10px] text-slate-500 block">صافي القطع: {viewAudit.netPiecesDifference}</span>
              </div>
            </div>

            {/* Items Table inside Modal */}
            <div className="p-5 overflow-y-auto flex-1">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-100 text-slate-600 font-semibold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">م</th>
                    <th className="py-2.5 px-3">كود واسم الصنف</th>
                    <th className="py-2.5 px-3">الباركود</th>
                    <th className="py-2.5 px-3 text-center">الرصيد الدفتري</th>
                    <th className="py-2.5 px-3 text-center">الرصيد الفعلي</th>
                    <th className="py-2.5 px-3 text-center">الفارق بالقطع</th>
                    <th className="py-2.5 px-3">الحالة</th>
                    <th className="py-2.5 px-3">فارق القيمة</th>
                    <th className="py-2.5 px-3">الملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewAudit.items.map((item, idx) => (
                    <tr
                      key={item.productId}
                      className={`hover:bg-slate-50 ${
                        item.difference < 0 ? 'bg-rose-50/20' : item.difference > 0 ? 'bg-indigo-50/20' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">
                        {item.productName}
                        <span className="text-[11px] text-slate-400 font-mono block">{item.productCode}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{item.barcode || '-'}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">{item.expectedQuantity}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-emerald-700 bg-emerald-50/50">{item.countedQuantity}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold">
                        {item.difference === 0 ? (
                          <span className="text-slate-400">0</span>
                        ) : item.difference > 0 ? (
                          <span className="text-indigo-600">+{item.difference}</span>
                        ) : (
                          <span className="text-rose-600">{item.difference}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {item.status === 'matched' ? (
                          <span className="text-emerald-700 font-medium">متطابق</span>
                        ) : item.status === 'surplus' ? (
                          <span className="text-indigo-700 font-medium">فائض</span>
                        ) : (
                          <span className="text-rose-700 font-medium">عجز</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        {item.valuationDifference === 0 ? '-' : formatEGP(item.valuationDifference)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">{item.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Footer with confirmation action if draft */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                onClick={() => setViewAudit(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 rounded-xl border border-slate-300 transition"
              >
                إغلاق
              </button>

              {viewAudit.status === 'draft' && currentUser?.role === 'admin' && (
                <button
                  onClick={() => setConfirmAuditTarget(viewAudit)}
                  className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-md transition"
                >
                  <FileCheck className="w-4 h-4" />
                  <span>اعتماد المحضر وتحديث أرصدة المخزن الفعلية</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Warning Modal */}
      {confirmAuditTarget && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-scaleIn">
            <div className="w-12 h-12 bg-amber-100 text-amber-700 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="w-7 h-7" />
            </div>

            <h3 className="text-lg font-bold text-slate-800 text-center mb-2">
              تأكيد اعتماد محضر الجرد وتحديث المخزون
            </h3>

            <p className="text-xs text-slate-600 leading-relaxed text-center mb-4">
              أنت على وشك اعتماد محضر الجرد رقم <strong className="font-mono text-slate-800">{confirmAuditTarget.auditNumber}</strong>.
              <br />
              عند التأكيد، سيتم إنشاء حركات تسوية وتعديل أرصدة الأصناف الفعلية في النظام لتطابق الكميات المعدودة بدقة.
            </p>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5 mb-6">
              <div className="flex justify-between">
                <span className="text-slate-500">الأصناف المتأثرة بالتسوية:</span>
                <span className="font-bold text-slate-800">
                  {confirmAuditTarget.items.filter((i) => i.difference !== 0).length} صنف
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">إجمالي قطع العجز:</span>
                <span className="font-bold text-rose-600">-{confirmAuditTarget.totalShortagePieces} قطعة</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">إجمالي قطع الفائض:</span>
                <span className="font-bold text-indigo-600">+{confirmAuditTarget.totalSurplusPieces} قطعة</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                <span className="text-slate-700">صافي الأثر المالي:</span>
                <span className={confirmAuditTarget.netValuationDifference >= 0 ? 'text-indigo-700' : 'text-rose-700'}>
                  {formatEGP(confirmAuditTarget.netValuationDifference)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmAuditTarget(null)}
                className="flex-1 py-2.5 px-4 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmAudit}
                className="flex-1 py-2.5 px-4 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl shadow transition"
              >
                {isSubmitting ? 'جارٍ الاعتماد...' : 'نعم، اعتماد الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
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
