/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  X,
  Printer,
  Download,
  FileText,
  Calendar,
  Layers,
  CheckCircle2,
  Building,
} from 'lucide-react';
import {
  exportReportPdf,
  printCustomReportPdf,
  ReportPdfConfig,
} from '../../utils/pdfExport';

interface UniversalReportPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ReportPdfConfig | null;
}

export const UniversalReportPrintModal: React.FC<UniversalReportPrintModalProps> = ({
  isOpen,
  onClose,
  config,
}) => {
  if (!isOpen || !config) return null;

  const dataRows = config.data || config.rows || [];
  const dateStr = config.date || new Date().toLocaleDateString('ar-EG-u-nu-latn', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const [isExporting, setIsExporting] = useState(false);

  const handleExportPdf = async () => {
    const filename = `${config.title}_${dateStr.replace(/\s+/g, '_')}.pdf`;
    setIsExporting(true);
    try {
      await exportReportPdf(config, filename);
    } catch (err) {
      console.error('Report PDF export failed:', err);
      printCustomReportPdf(config);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    printCustomReportPdf(config);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      dir="rtl"
    >
      <div className="relative bg-white rounded-3xl shadow-2xl max-w-5xl w-full my-auto overflow-hidden border border-slate-200 printable-area">
        {/* Top Control Bar (Hidden on Print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">{config.title}</h2>
              <p className="text-xs text-slate-300 font-mono" dir="ltr">{config.documentNumber || dateStr}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
            <button
              onClick={handleExportPdf}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
              title="تصدير وحفظ كملف PDF"
            >
              <Download className={`w-4 h-4 ${isExporting ? 'animate-bounce' : ''}`} />
              <span>{isExporting ? 'جاري التصدير...' : 'تصدير PDF عريض'}</span>
            </button>

            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
              title="طباعة ورقية"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Official Sheet */}
        <div className="p-6 sm:p-8 bg-white text-slate-900 space-y-6">
          {/* Header */}
          <div className="border-b-2 border-slate-900 pb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src="/assets/aistudio/vhublogoBG_7454c07d.png"
                alt="AI Village"
                className="w-14 h-14 rounded-2xl object-contain border border-slate-200 p-1 bg-slate-50"
              />
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                  منظومة V-Inventory لإدارة المخازن
                </h1>
                <p className="text-xs text-slate-600 font-semibold mt-0.5">
                  {config.subtitle || 'تقرير رسمي معتمد لحركة البضائع والتقييم المخزني'}
                </p>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 font-medium">
                  <span>إشراف م/ وائل بهنسي</span>
                  <span>•</span>
                  <span>تطوير شركة AI Village</span>
                </div>
              </div>
            </div>

            <div className="text-left font-mono" dir="ltr">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold border border-indigo-200 bg-indigo-50 text-indigo-700 mb-1.5" dir="rtl">
                {config.title}
              </span>
              <div className="text-sm font-black text-slate-800">{config.documentNumber || 'REPORT'}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{dateStr}</div>
            </div>
          </div>

          {/* Metadata Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
            <div>
              <span className="block text-[11px] font-bold text-slate-500 mb-0.5">بيان التقرير:</span>
              <span className="text-sm font-black text-slate-900">{config.title}</span>
            </div>
            <div>
              <span className="block text-[11px] font-bold text-slate-500 mb-0.5">تاريخ الاستخراج:</span>
              <span className="text-sm font-bold text-slate-800 font-mono">{dateStr}</span>
            </div>
            <div>
              <span className="block text-[11px] font-bold text-slate-500 mb-0.5">إجمالي البنود:</span>
              <span className="text-sm font-bold text-indigo-700 font-mono">{dataRows.length} بند</span>
            </div>
          </div>

          {/* Summary Strip (if present) */}
          {config.summaryStats && config.summaryStats.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {config.summaryStats.map((s, idx) => (
                <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                  <span className="block text-[11px] font-bold text-slate-500 mb-0.5">{s.label}</span>
                  <span className="font-mono font-black text-base text-slate-900">{s.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Data Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-xs text-right border-collapse">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3 w-8 text-center">#</th>
                  {config.columns.map((col, idx) => (
                    <th
                      key={idx}
                      style={{ width: col.width }}
                      className={`p-3 ${col.align === 'center' ? 'text-center' : col.align === 'left' ? 'text-left' : 'text-right'}`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dataRows.map((row, i) => (
                  <tr key={i} className="hover:bg-slate-50/50">
                    <td className="p-3 text-center font-mono text-slate-400">{i + 1}</td>
                    {config.columns.map((col, cIdx) => {
                      const val = col.formatValue ? col.formatValue(row[col.key], row) : (row[col.key] ?? '—');
                      const isNumeric = typeof val === 'number' || /^[0-9.,+-]+$/.test(String(val).trim());
                      return (
                        <td
                          key={cIdx}
                          className={`p-3 ${col.align === 'center' ? 'text-center' : col.align === 'left' ? 'text-left' : 'text-right'} ${
                            isNumeric ? 'font-mono' : ''
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Notes */}
          {config.notes && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <span className="font-bold text-slate-700">ملاحظات: </span>
              {config.notes}
            </div>
          )}

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-8 pt-6 border-t border-slate-200 text-center text-xs text-slate-600 page-break-avoid">
            <div>
              <span className="block font-bold">المسؤول عن إعداد التقرير:</span>
              <div className="mt-8 border-b border-dashed border-slate-300 w-44 mx-auto" />
            </div>
            <div>
              <span className="block font-bold">اعتماد أمين المستودع (م/ وائل بهنسي):</span>
              <div className="mt-8 border-b border-dashed border-slate-300 w-44 mx-auto" />
            </div>
          </div>

          {/* Footer Note */}
          <div className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">
            تم استخراج هذا التقرير آلياً عبر منصة V-Inventory للمخازن · شركة AI Village 2026
          </div>
        </div>
      </div>
    </div>
  );
};
