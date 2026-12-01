/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import {
  Printer,
  FileSpreadsheet,
  Download,
  X,
  FileText,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  ShieldAlert,
  Calendar,
  CheckCircle2,
} from 'lucide-react';
import { Product, StockMovement } from '../../types/inventory';
import { formatEGP, formatDateArabic, getMovementLabel, exportToCSV } from '../../utils/inventory';
import { exportElementPdf, printElementPdf } from '../../utils/pdfExport';

export type ReportType = 'movements' | 'inventory' | 'reorder' | 'valuation';

interface VisualReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportType: ReportType;
  products: Product[];
  movements: StockMovement[];
  stats: any;
  categoryValuations: any[];
  reorderList: any[];
  damagedProducts: Product[];
}

export const VisualReportModal: React.FC<VisualReportModalProps> = ({
  isOpen,
  onClose,
  reportType,
  products,
  movements,
  stats,
  categoryValuations,
  reorderList,
  damagedProducts,
}) => {
  const printAreaRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const currentDate = new Date().toLocaleDateString('ar-EG-u-nu-latn', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Export specific Excel/CSV
  const handleExportCSV = () => {
    const timeStamp = new Date().toISOString().slice(0, 10);
    if (reportType === 'movements') {
      const headers = [
        'التاريخ والوقت',
        'نوع الحركة',
        'كود الصنف (SKU)',
        'اسم الصنف',
        'الباركود',
        'الكمية بالقطعة',
        'الرصيد السابق',
        'الرصيد بعد الحركة',
        'رقم الإذن / المرجع',
        'الطرف المتعامل (الماركت/المورد)',
        'تكلفة الوحدة (ج.م)',
        'رقم التشغيلة',
        'القائم بالعملية',
        'ملاحظات',
      ];
      const rows = movements.map(m => {
        const label = getMovementLabel(m.type);
        return [
          formatDateArabic(m.timestamp),
          label.title,
          m.productCode,
          m.productName,
          m.barcode || '—',
          `${label.sign}${m.quantity}`,
          m.previousStock,
          m.newStock,
          m.reference || '—',
          m.party || '—',
          m.unitCost || 0,
          m.batchNumber || '—',
          m.performedBy || '—',
          m.notes || '—',
        ];
      });
      exportToCSV(headers, rows, `تقرير_حركة_المخزون_${timeStamp}`);
    } else if (reportType === 'inventory') {
      const headers = [
        'كود SKU',
        'الباركود الدولي',
        'اسم الصنف',
        'الماركة',
        'التصنيف الغذائي',
        'وحدة القياس',
        'سعة الكرتونة',
        'الرصيد المتاح (قطعة)',
        'الرصيد بالكرتونة',
        'رصيد التوالف',
        'حد الأمان',
        'سعر التكلفة (ج.م)',
        'سعر الجملة (ج.م)',
        'إجمالي التقييم (ج.م)',
        'موقع التخزين',
        'تاريخ الصلاحية',
        'المورد المعتمد',
      ];
      const rows = products.map(p => [
        p.code,
        p.barcode || '—',
        p.name,
        p.brand || '—',
        p.category || '—',
        p.unit || 'قطعة',
        p.piecesPerCarton || 1,
        p.quantity,
        Math.floor(p.quantity / (p.piecesPerCarton || 1)),
        p.damagedQuantity || 0,
        p.minStockLimit,
        p.costPrice,
        p.wholesalePrice || p.salePrice,
        p.quantity * (p.wholesalePrice || p.salePrice),
        p.location || '—',
        p.expiryDate || '—',
        p.supplierName || '—',
      ]);
      exportToCSV(headers, rows, `تقرير_أصناف_المخزون_الحالي_${timeStamp}`);
    } else if (reportType === 'reorder') {
      const headers = [
        'اسم الصنف',
        'كود SKU',
        'الماركة',
        'الرصيد الحالي',
        'حد الأمان',
        'القطع المقترحة',
        'الكراتين المقترحة',
        'التكلفة التقديرية (ج.م)',
        'المورد المعتمد',
      ];
      const rows = reorderList.map(item => [
        item.name,
        item.code,
        item.brand || '—',
        item.quantity,
        item.minStockLimit,
        item.deficitPieces,
        item.suggestedCartons,
        item.estimatedCost,
        item.supplierName || '—',
      ]);
      exportToCSV(headers, rows, `تقرير_نواقص_المخزون_وأوامر_الشراء_${timeStamp}`);
    } else {
      const headers = [
        'التصنيف الغذائي',
        'عدد الأصناف',
        'إجمالي القطع',
        'قيمة التكلفة (ج.م)',
        'قيمة الجملة (ج.م)',
        'نسبة المشاركة من المخزون',
      ];
      const rows = categoryValuations.map(c => [
        c.category,
        c.count,
        c.totalQty,
        c.totalCost,
        c.totalWholesale,
        `${c.percentage}%`,
      ]);
      exportToCSV(headers, rows, `تقرير_تقييم_رأس_مال_المخزون_${timeStamp}`);
    }
  };

  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    if (!printAreaRef.current) return;
    setIsExportingPdf(true);
    const reportTitleMap: Record<ReportType, string> = {
      movements: 'تقرير_سجل_حركة_البضائع',
      inventory: 'تقرير_جرد_المخزون_العام',
      reorder: 'تقرير_نواقص_المخزون_وأوامر_الشراء',
      valuation: 'تقرير_تقييم_رأس_مال_المخزون',
    };
    const fileName = `${reportTitleMap[reportType]}_${new Date().toISOString().slice(0, 10)}.pdf`;
    try {
      await exportElementPdf(printAreaRef.current, {
        fileName,
        profile: 'AUTO_WIDE',
      });
    } catch (err) {
      console.error('Visual report PDF export failed:', err);
      handlePrint();
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    const reportTitleMap: Record<ReportType, string> = {
      movements: 'تقرير_سجل_حركة_البضائع',
      inventory: 'تقرير_جرد_المخزون_العام',
      reorder: 'تقرير_نواقص_المخزون_وأوامر_الشراء',
      valuation: 'تقرير_تقييم_رأس_مال_المخزون'
    };
    if (!printAreaRef.current) return;
    printElementPdf(printAreaRef.current, {
      profile: 'AUTO_WIDE',
      documentTitle: `${reportTitleMap[reportType]}_${new Date().toISOString().slice(0, 10)}`,
    });
  };

  // Download standalone visual HTML report
  const handleDownloadHTML = () => {
    if (!printAreaRef.current) return;
    const reportHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>تقرير V-Inventory - ${reportType}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #fff; color: #1e293b; padding: 24px; direction: rtl; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 12px; text-align: right; }
    th { background-color: #f1f5f9; color: #0f172a; font-weight: bold; }
    tr:nth-child(even) { background-color: #f8fafc; }
    .header { border-bottom: 2px solid #4f46e5; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
    .title { font-size: 22px; font-weight: bold; color: #0f172a; margin: 0; }
    .subtitle { color: #64748b; font-size: 13px; margin-top: 4px; }
    .kpi-container { display: flex; gap: 12px; margin: 16px 0; }
    .kpi-card { flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #f8fafc; }
    .kpi-title { font-size: 11px; color: #64748b; margin-bottom: 4px; }
    .kpi-value { font-size: 20px; font-weight: bold; color: #0f172a; }
    .footer { margin-top: 36px; border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  ${printAreaRef.current.innerHTML}
</body>
</html>`;

    const blob = new Blob([reportHtml], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `تقرير_مصور_${reportType}_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getReportTitle = () => {
    switch (reportType) {
      case 'movements':
        return 'تقرير سجل حركة الأصناف والتوريد والصرف';
      case 'inventory':
        return 'تقرير الجرد الشامل للأصناف ورصيد المخزن';
      case 'reorder':
        return 'تقرير نواقص المخزون وميزانية إعادة الطلب';
      case 'valuation':
        return 'تقرير التقييم المالي وتوزيع رأس المال المخزني';
    }
  };

  const getReportSubtitle = () => {
    switch (reportType) {
      case 'movements':
        return `${movements.length} حركة مسجلة بالمخزن`;
      case 'inventory':
        return `${products.length} صنف مسجل بالأرصدة والأسعار`;
      case 'reorder':
        return `${reorderList.length} صنف بحاجة للشراء والتموين`;
      case 'valuation':
        return 'تقييم رأس المال والتصنيفات الغذائية';
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6" dir="rtl">
      {/* Modal Dialog */}
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Modal Controls Bar (Hidden in Print) */}
        <div className="no-print p-4 sm:px-6 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-lg">
                معاينة وتصدير التقرير
              </h3>
              <p className="text-sm text-slate-600 font-medium">
                تصدير إكسيل أو طباعة PDF مصور
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* CSV / Excel Button */}
            <button
              onClick={handleExportCSV}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
              title="تصدير ملف إكسيل / CSV متوافق مع الحروف العربية"
            >
              <FileSpreadsheet className="w-5 h-5 stroke-[2.2]" />
              <span>تصدير إكسيل</span>
            </button>

            {/* Direct Export to PDF Button */}
            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
              title="تصدير وتحميل التقرير كملف PDF"
            >
              <Download className={`w-5 h-5 stroke-[2.2] ${isExportingPdf ? 'animate-bounce' : ''}`} />
              <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>

            {/* Print Button */}
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
              title="طباعة التقرير على الطابعة"
            >
              <Printer className="w-5 h-5 stroke-[2.2]" />
              <span>طباعة</span>
            </button>

            {/* Download Visual HTML Button */}
            <button
              onClick={handleDownloadHTML}
              className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-bold text-sm rounded-xl shadow-2xs transition-all cursor-pointer active:scale-95"
              title="تحميل كصفحة ويب مصورة مستقلة للفتح بدون إنترنت"
            >
              <Download className="w-5 h-5 stroke-[2.2]" />
              <span>ملف مصور HTML</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer mr-1"
              aria-label="إغلاق المعاينة"
            >
              <X className="w-6 h-6 stroke-[2.2]" />
            </button>
          </div>
        </div>

        {/* Scrollable Printable Document Container */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-slate-100/60">
          <div
            ref={printAreaRef}
            className="printable-area max-w-4xl mx-auto bg-white p-6 sm:p-10 rounded-2xl shadow-sm border border-slate-200 text-slate-900"
          >
            {/* Document Header with Logo & Management Attribution */}
            <div className="border-b-2 border-indigo-600 pb-5 mb-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src="/assets/aistudio/vhublogoBG_7454c07d.png"
                    alt="AI Village"
                    className="w-14 h-14 rounded-2xl object-contain bg-white border border-slate-200 p-1 shadow-2xs shrink-0"
                  />
                  <div>
                    <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                      نظام V-Inventory لإدارة المخازن والتوزيع
                    </h1>
                    <p className="text-xs text-slate-500 font-semibold mt-0.5">
                      منظومة السلع الغذائية والاستهلاكية (FMCG)
                    </p>
                    <div className="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold">
                      <span>إدارة المهندس وائل بهنسي</span>
                    </div>
                  </div>
                </div>

                <div className="text-left font-mono text-xs text-slate-500 shrink-0">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-right">
                    <p className="font-bold text-slate-800 text-[11px] mb-1">بيانات الوثيقة الرسمية:</p>
                    <p className="text-[10px] text-slate-600">التاريخ: {currentDate}</p>
                    <p className="text-[10px] text-slate-600">رقم الكود: REP-{Date.now().toString().slice(-6)}</p>
                    <p className="text-[10px] text-slate-600">النوع: {reportType.toUpperCase()}</p>
                  </div>
                </div>
              </div>

              {/* Title Banner */}
              <div className="mt-5 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-indigo-900">
                    {getReportTitle()}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {getReportSubtitle()}
                  </p>
                </div>
                <span className="self-start sm:self-center px-3 py-1 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full text-xs font-bold">
                  وثيقة إلكترونية معتمدة
                </span>
              </div>
            </div>

            {/* Visual KPI Summary Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 page-break-avoid">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-[11px] font-semibold text-slate-500 block">إجمالي الأصناف</span>
                <span className="text-lg font-black text-slate-900 font-mono mt-0.5 block">{products.length} صنف</span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-[11px] font-semibold text-slate-500 block">إجمالي الرصيد الفعلي</span>
                <span className="text-lg font-black text-indigo-700 font-mono mt-0.5 block">{stats.totalQuantity?.toLocaleString('ar-EG-u-nu-latn')} قطعة</span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-[11px] font-semibold text-slate-500 block">تقييم المخزون (سعر الشراء)</span>
                <span className="text-lg font-black text-slate-900 font-mono mt-0.5 block">{formatEGP(stats.totalValuation || 0)}</span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-[11px] font-semibold text-slate-500 block">أصناف تحت حد الأمان</span>
                <span className="text-lg font-black text-rose-600 font-mono mt-0.5 block">{stats.lowStockCount || 0} صنف</span>
              </div>
            </div>

            {/* Table Content based on Report Type */}
            {reportType === 'movements' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between font-bold text-xs text-slate-700 pb-1">
                  <span>سجل العمليات وحركات المخازن الموثقة:</span>
                  <span className="text-slate-400">عدد الحركات: {movements.length}</span>
                </div>
                <table className="w-full text-right text-[11px] border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">التاريخ</th>
                      <th className="py-2.5 px-3 font-bold">نوع العملية</th>
                      <th className="py-2.5 px-3 font-bold">اسم الصنف وكوده</th>
                      <th className="py-2.5 px-3 font-bold">الكمية</th>
                      <th className="py-2.5 px-3 font-bold">الرصيد بعد الحركة</th>
                      <th className="py-2.5 px-3 font-bold">الطرف / العميل</th>
                      <th className="py-2.5 px-3 font-bold">المرجع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {movements.slice(0, 50).map((m, idx) => {
                      const label = getMovementLabel(m.type);
                      return (
                        <tr key={m.id || idx} className="hover:bg-slate-50 page-break-avoid">
                          <td className="py-2 px-3 font-mono text-[10px] text-slate-500">
                            {formatDateArabic(m.timestamp)}
                          </td>
                          <td className="py-2 px-3">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${label.badgeClass}`}>
                              {label.title}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <p className="font-bold text-slate-900 leading-tight">{m.productName}</p>
                            <span className="font-mono text-[10px] text-slate-400">{m.productCode}</span>
                          </td>
                          <td className="py-2 px-3 font-mono font-bold text-slate-900">
                            {label.sign}{m.quantity}
                          </td>
                          <td className="py-2 px-3 font-mono font-bold text-indigo-700">
                            {m.newStock}
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            {m.party || '—'}
                          </td>
                          <td className="py-2 px-3 font-mono text-[10px] text-slate-500">
                            {m.reference || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {movements.length > 50 && (
                  <p className="text-[10px] text-slate-400 text-center italic">
                    ملاحظة: تم عرض أول 50 حركة في المعاينة المصورة. يمكنك تحميل التقرير الكامل كملف إكسيل Excel لجميع الحركات ({movements.length}).
                  </p>
                )}
              </div>
            )}

            {reportType === 'inventory' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between font-bold text-xs text-slate-700 pb-1">
                  <span>جدول أرصدة السلع والمخزون الحالي:</span>
                  <span className="text-slate-400">إجمالي: {products.length} صنف</span>
                </div>
                <table className="w-full text-right text-[11px] border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">اسم الصنف</th>
                      <th className="py-2.5 px-3 font-bold">الباركود الدولي</th>
                      <th className="py-2.5 px-3 font-bold">الماركة / الفئة</th>
                      <th className="py-2.5 px-3 font-bold">الرصيد المتاح</th>
                      <th className="py-2.5 px-3 font-bold">حد الأمان</th>
                      <th className="py-2.5 px-3 font-bold">سعر الشراء</th>
                      <th className="py-2.5 px-3 font-bold">سعر الجملة</th>
                      <th className="py-2.5 px-3 font-bold">إجمالي التقييم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {products.map((p, idx) => (
                      <tr key={p.id || idx} className="hover:bg-slate-50 page-break-avoid">
                        <td className="py-2 px-3">
                          <p className="font-bold text-slate-900 leading-tight">{p.name}</p>
                          <span className="font-mono text-[10px] text-slate-400">{p.code}</span>
                        </td>
                        <td className="py-2 px-3 font-mono text-[10px] text-slate-500">
                          {p.barcode || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          <span className="font-semibold">{p.brand || '—'}</span>
                          <span className="text-[10px] text-slate-400 block">{p.category}</span>
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          {p.quantity} {p.unit}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600">
                          {p.minStockLimit}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600">
                          {formatEGP(p.costPrice)}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          {formatEGP(p.wholesalePrice || p.salePrice)}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-emerald-700">
                          {formatEGP(p.quantity * (p.wholesalePrice || p.salePrice))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'reorder' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between font-bold text-xs text-slate-700 pb-1">
                  <span>الأصناف التي تتطلب إعادة طلب وتوريد عاجل:</span>
                  <span className="text-amber-800 font-bold">
                    إجمالي ميزانية الشراء المقترحة: {formatEGP(reorderList.reduce((acc, r) => acc + r.estimatedCost, 0))}
                  </span>
                </div>
                <table className="w-full text-right text-[11px] border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">اسم الصنف</th>
                      <th className="py-2.5 px-3 font-bold">الرصيد المتبقي</th>
                      <th className="py-2.5 px-3 font-bold">حد الأمان</th>
                      <th className="py-2.5 px-3 font-bold">الطلب المقترح</th>
                      <th className="py-2.5 px-3 font-bold">التكلفة التقديرية</th>
                      <th className="py-2.5 px-3 font-bold">المورد المعتمد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {reorderList.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50 page-break-avoid">
                        <td className="py-2 px-3 font-bold text-slate-900">
                          {item.name}
                          <span className="font-mono text-[10px] text-slate-400 block font-normal">{item.code}</span>
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-rose-600">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          {item.minStockLimit}
                        </td>
                        <td className="py-2 px-3 font-bold text-amber-700">
                          +{item.suggestedCartons} كرتونة ({item.deficitPieces} قطعة)
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          {formatEGP(item.estimatedCost)}
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {item.supplierName || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {reportType === 'valuation' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between font-bold text-xs text-slate-700 pb-1">
                  <span>جدول توزيع رأس المال حسب التصنيف الغذائي:</span>
                </div>
                <table className="w-full text-right text-[11px] border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">التصنيف</th>
                      <th className="py-2.5 px-3 font-bold">عدد الأصناف</th>
                      <th className="py-2.5 px-3 font-bold">إجمالي القطع</th>
                      <th className="py-2.5 px-3 font-bold">قيمة التكلفة</th>
                      <th className="py-2.5 px-3 font-bold">قيمة الجملة</th>
                      <th className="py-2.5 px-3 font-bold">نسبة المشاركة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {categoryValuations.map((c, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 page-break-avoid">
                        <td className="py-2 px-3 font-bold text-slate-900">{c.category}</td>
                        <td className="py-2 px-3 font-mono">{c.count} صنف</td>
                        <td className="py-2 px-3 font-mono font-bold text-indigo-700">{c.totalQty.toLocaleString('ar-EG-u-nu-latn')}</td>
                        <td className="py-2 px-3 font-mono">{formatEGP(c.totalCost)}</td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">{formatEGP(c.totalWholesale)}</td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-700">{c.percentage}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Official Audit & Signatures Footer */}
            <div className="mt-10 pt-6 border-t-2 border-slate-200 page-break-avoid">
              <div className="grid grid-cols-3 gap-6 text-center text-xs">
                <div className="p-3 border border-dashed border-slate-300 rounded-xl">
                  <p className="font-bold text-slate-800">أمين المخزن</p>
                  <div className="h-12 flex items-center justify-center text-slate-300 font-mono text-[10px]">
                    (توقيع وختم الاستلام)
                  </div>
                  <p className="text-[10px] text-slate-400">التاريخ: .....................</p>
                </div>
                <div className="p-3 border border-dashed border-slate-300 rounded-xl">
                  <p className="font-bold text-slate-800">مسؤول مراقبة المخزون</p>
                  <div className="h-12 flex items-center justify-center text-slate-300 font-mono text-[10px]">
                    (توقيع المراجعة)
                  </div>
                  <p className="text-[10px] text-slate-400">التاريخ: .....................</p>
                </div>
                <div className="p-3 border border-dashed border-slate-300 rounded-xl">
                  <p className="font-bold text-slate-800">اعتماد الإدارة العامة</p>
                  <div className="h-12 flex items-center justify-center text-indigo-600 font-bold text-[11px]">
                    م/ وائل بهنسي
                  </div>
                  <p className="text-[10px] text-slate-400">إدارة V-Inventory</p>
                </div>
              </div>

              {/* Attribution and Disclaimer */}
              <div className="mt-6 flex flex-col sm:flex-row items-center justify-between text-[10px] text-slate-400 gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5">
                  <img
                    src="/assets/aistudio/vhublogoBG_7454c07d.png"
                    alt="AI Village"
                    className="w-3.5 h-3.5 rounded-full object-contain"
                  />
                  <span>نظام V-Inventory • تطوير شركة AI Village © 2026</span>
                </div>
                <p>وثيقة رقمية مستخرجة آلياً صالحة للأرشفة والمراجعة الرسمية</p>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};
