import { apiFetch } from '../../services/api';
import { InvoiceNotes, InvoiceNotesField } from './InvoiceNotes';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Printer,
  FileText,
  Calendar,
  Building,
  User,
  Package,
  Layers,
  Tag,
  Percent,
  CheckCircle2,
  DollarSign,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Download,
  Receipt,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatEGP, formatDateArabic } from '../../utils/inventory';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../../types/inventory';
import { exportInvoicePdf, printInvoicePdf, PrintableInvoice, PrintProfileName } from '../../utils/pdfExport';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { getInvoicePaymentSnapshot } from '../../utils/accounting';
import { brandConfig } from '../../config/brand';
import { useLocale } from '../../context/LocaleContext';
import { invoiceHeaderCopy, invoiceViewCopy } from '../../i18n/invoiceViewCopy';

export type { PrintableInvoice };

interface InvoiceViewModalProps {
  invoice: PrintableInvoice | null;
  onClose: () => void;
  onDelete?: (invoice: PrintableInvoice) => void;
  storeName?: string;
}

export const InvoiceViewModal: React.FC<InvoiceViewModalProps> = ({
  invoice,
  onClose,
  onDelete,
  storeName,
}) => {
  const { locale, dir, t } = useLocale();
  const c = useMemo(() => invoiceViewCopy(locale), [locale]);
  const resolvedStoreName = storeName ?? c.defaultStoreName;
  const { showToast, paymentVouchers, refreshData, updateDocumentNotes, appSettings } = useInventory();
  const [printProfile, setPrintProfile] = useState<PrintProfileName>(
    () => (appSettings?.defaultPrintProfile as PrintProfileName) || 'A4'
  );
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const { currentUser } = useAuth();
  const [notesDraft,setNotesDraft]=useState('');
  const [savedNotes,setSavedNotes]=useState<string|undefined>(undefined);
  const [legacyPaid,setLegacyPaid]=useState('');
  const [isSavingNotes,setIsSavingNotes]=useState(false);
  useEffect(()=>{setNotesDraft(invoice?.data.notes || '');setSavedNotes(invoice?.data.notes);},[invoice?.data.id,invoice?.data.notes]);

  if (!invoice) return null;

  const headerBase = invoiceHeaderCopy(locale, invoice.type, invoice.data);
  const headerInfo = {
    ...headerBase,
    badgeColor:
      invoice.type === 'purchase'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : invoice.type === 'stock_out'
          ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
          : invoice.type === 'supplier_return'
            ? 'bg-rose-100 text-rose-800 border-rose-200'
            : 'bg-amber-100 text-amber-800 border-amber-200',
    icon:
      invoice.type === 'purchase' ? (
        <ArrowDownLeft className="w-5 h-5 text-emerald-600" />
      ) : invoice.type === 'stock_out' ? (
        <ArrowUpRight className="w-5 h-5 text-indigo-600" />
      ) : (
        <RotateCcw
          className={`w-5 h-5 ${invoice.type === 'supplier_return' ? 'text-rose-600' : 'text-amber-600'}`}
        />
      ),
  };
  const dateLocale = locale === 'en' ? 'en-GB-u-nu-latn' : 'ar-EG-u-nu-latn';
  const financialInvoice = invoice.type === 'purchase' || invoice.type === 'stock_out' ? invoice.data : null;
  const paymentSnapshot = financialInvoice ? getInvoicePaymentSnapshot(financialInvoice) : null;
  const linkedVouchers = financialInvoice
    ? paymentVouchers.filter(voucher =>
        voucher.allocations.some(allocation => allocation.invoiceId === financialInvoice.id)
      )
    : [];

  const handleExportPdf = async () => {
    if (!invoice || isExportingPdf) return;
    setIsExportingPdf(true);
    const docTitle = `${c.docFilePrefix}_${headerInfo.number}_${headerInfo.partyName || c.docFallback}`;
    try {
      await exportInvoicePdf({...invoice,data:{...invoice.data,notes:savedNotes}} as PrintableInvoice, {
        fileName: docTitle,
        profile: printProfile,
        storeName: resolvedStoreName,
      });
      showToast(c.exportSuccess);
    } catch (err) {
      console.error('Invoice PDF export failed:', err);
      showToast(c.exportFailed, 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    printInvoicePdf({...invoice,data:{...invoice.data,notes:savedNotes}} as PrintableInvoice, {
      profile: printProfile,
      storeName: resolvedStoreName,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      dir={dir}
    >
      <div className="relative bg-white rounded-3xl shadow-2xl max-w-4xl w-full my-auto overflow-hidden border border-slate-200 printable-area">
        {/* Chrome Action Bar (Hidden in Print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">{c.printExportTitle}</h2>
              <p className="text-xs text-slate-300 font-mono" dir="ltr">{headerInfo.number}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
            {/* Format Selector */}
            <div className="flex items-center gap-1 p-1 bg-white/10 rounded-xl text-xs font-bold text-white">
              <button
                type="button"
                onClick={() => setPrintProfile('A4')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  printProfile === 'A4' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                }`}
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPrintProfile('STANDARD_WIDE')}
                 className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                   printProfile === 'STANDARD_WIDE' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                 }`}
               >
                 {c.profileWide}
              </button>
              <button
                type="button"
                 onClick={() => setPrintProfile('THERMAL_80')}
                 className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                   printProfile === 'THERMAL_80' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                }`}
              >
                {c.profileThermal}
              </button>
            </div>

            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
              title={c.exportPdfTitle}
            >
              <Download className={`w-4 h-4 ${isExportingPdf ? 'animate-bounce' : ''}`} />
              <span>{isExportingPdf ? c.exporting : c.exportPdf}</span>
            </button>

            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
              title={c.printTitle}
            >
              <Printer className="w-4 h-4" />
              <span>{c.print}</span>
            </button>

            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(invoice);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-600/90 hover:bg-rose-600 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
                title={c.deleteTitle}
              >
                <Trash2 className="w-4 h-4" />
                <span>{c.deleteCancel}</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all cursor-pointer"
              title={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Content Area */}
        {printProfile === 'THERMAL_80' ? (
          /* 80mm Thermal Slip Layout */
          <div className="p-6 bg-slate-50 flex justify-center">
            <div className="w-full max-w-[340px] bg-white border border-dashed border-slate-300 p-5 rounded-xl font-mono text-xs space-y-3 text-slate-900 leading-relaxed shadow-xs">
              <div className="text-center pb-3 border-b border-dashed border-slate-300 space-y-1">
                <img
                  src={brandConfig.logoSrc || '/assets/hesabi-logo.svg'}
                  alt="Hesabi"
                  className="w-10 h-10 mx-auto object-contain mb-1"
                />
                <h3 className="font-bold text-sm font-sans">{resolvedStoreName}</h3>
                <div className="font-bold text-indigo-700 pt-1">{headerInfo.badge}</div>
                <div className="text-slate-800 font-bold">{headerInfo.number}</div>
                <div className="text-[10px] text-slate-500">{new Date(headerInfo.date).toLocaleString(dateLocale)}</div>
                <div className="text-[11px] font-sans pt-1">
                  <strong>{headerInfo.partyLabel}:</strong> {headerInfo.partyName}
                </div>
              </div>

              {/* Items in thermal slip */}
              <div className="py-2 border-b border-dashed border-slate-300 divide-y divide-dashed divide-slate-200">
                {invoice.type === 'purchase' && invoice.data.items.map((it, i) => (
                  <div key={i} className="py-1.5 flex justify-between gap-2">
                    <div>
                      <span className="font-bold font-sans block">{it.productName}</span>
                      <span className="text-[10px] text-slate-500">
                        {it.quantityMode === 'cartons' && it.cartons > 0
                          ? `${it.cartons} ${c.carton} × ${it.piecesPerCarton || 1} = ${it.quantity ?? it.pieces} ${c.pieceShort}`
                          : `${it.quantity ?? it.pieces} ${c.pieceShort}`}
                        {' × '}
                        {(it.netUnitPrice || it.unitCost || 0).toFixed(2)} {c.currencyShort}
                      </span>
                    </div>
                    <span className="font-bold">{(it.subtotalNet || (it.pieces * (it.unitCost || 0))).toFixed(2)}</span>
                  </div>
                ))}

                {invoice.type === 'stock_out' && invoice.data.items.map((it, i) => (
                  <div key={i} className="py-1.5 flex justify-between">
                    <div>
                      <span className="font-bold font-sans block">{it.productName}</span>
                      <span className="text-[10px] text-slate-500">{it.pieces} {c.pieceShort} × {it.netUnitPrice?.toFixed(2)} {c.currencyShort}</span>
                    </div>
                    <span className="font-bold">{it.lineNetTotal?.toFixed(2)}</span>
                  </div>
                ))}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="py-2 text-center font-sans">
                    <span className="font-bold block">{invoice.data.productName}</span>
                    <span className="text-xs text-slate-600">{c.returnedQty}: {invoice.data.quantity} {c.piece}</span>
                  </div>
                )}
              </div>

              {/* Totals in thermal */}
              <div className="py-2 border-b border-dashed border-slate-300 space-y-1 text-xs">
                {invoice.type === 'purchase' && (
                  <>
                    <div className="flex justify-between">
                      <span className="font-sans">{c.thermalGrossBefore}</span>
                      <span>{invoice.data.totalGross?.toFixed(2)} {c.currencyShort}</span>
                    </div>
                    {invoice.data.totalDiscounts > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">{c.thermalTotalDiscount}</span>
                        <span>-{invoice.data.totalDiscounts?.toFixed(2)} {c.currencyShort}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                      <span className="font-sans">{c.thermalFinalNet}</span>
                      <span>{invoice.data.netTotal?.toFixed(2)} {c.currencyFull}</span>
                    </div>
                  </>
                )}

                {invoice.type === 'stock_out' && (
                  <>
                    <div className="flex justify-between">
                      <span className="font-sans">{c.thermalStockTotal}</span>
                      <span>{invoice.data.subtotal?.toFixed(2)} {c.currencyShort}</span>
                    </div>
                    {invoice.data.totalDiscount > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">{c.stockDiscounts}</span>
                        <span>-{invoice.data.totalDiscount?.toFixed(2)} {c.currencyShort}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                      <span className="font-sans">{c.stockDue}</span>
                      <span>{invoice.data.finalTotal?.toFixed(2)} {c.currencyFull}</span>
                    </div>
                  </>
                )}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="flex justify-between font-bold text-sm">
                    <span className="font-sans">{c.returnValue}</span>
                    <span>{invoice.data.totalRefundAmount?.toFixed(2)} {c.currencyFull}</span>
                  </div>
                )}
              </div>

              <div className="pt-2 text-center text-[10px] text-slate-500 space-y-0.5 font-sans">
                <p>{c.thermalThanks}</p>
                <p className="font-mono text-[9px] text-slate-400" dir="ltr">Hesabi · 2026</p>
              </div>
            </div>
          </div>
        ) : (
          /* Official legal-landscape printable invoice preview */
          <div className="p-6 sm:p-8 bg-white text-slate-900 space-y-6">
            {/* Top Organization Header */}
            <div className="border-b-2 border-slate-800 pb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <img
                  src={brandConfig.logoSrc || '/assets/hesabi-logo.svg'}
                  alt="Hesabi"
                  className="w-14 h-14 rounded-2xl object-contain border border-slate-200 p-1 bg-slate-50 shadow-2xs"
                />
                <div>
                  <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                    {resolvedStoreName}
                  </h1>
                  <p className="text-xs text-slate-600 font-medium mt-0.5">
                    {c.orgSubtitle}
                  </p>
                </div>
              </div>

              <div className="text-left font-mono" dir="ltr">
                <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold border mb-1.5 ${headerInfo.badgeColor}`} dir="rtl">
                  {headerInfo.badge}
                </span>
                <div className="text-sm font-black text-slate-800 tracking-wider">{headerInfo.number}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {new Date(headerInfo.date).toLocaleDateString(dateLocale, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            </div>

            {/* Document Parties & Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
              <div>
                <span className="block text-[11px] font-bold text-slate-500 mb-1">{headerInfo.partyLabel}</span>
                <span className="text-sm font-black text-slate-900">{headerInfo.partyName}</span>
              </div>

              {headerInfo.secondaryLabel && (
                <div>
                  <span className="block text-[11px] font-bold text-slate-500 mb-1">{headerInfo.secondaryLabel}</span>
                  <span className="text-sm font-bold text-slate-800">{headerInfo.secondaryValue}</span>
                </div>
              )}

              <div>
                <span className="block text-[11px] font-bold text-slate-500 mb-1">{c.paymentStatusLabel}</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  {headerInfo.status}
                </span>
              </div>
            </div>

            {/* Line Items Table */}
            {invoice.type === 'purchase' && (
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3 w-10">{c.colSeq}</th>
                      <th className="p-3">{c.colItem}</th>
                      <th className="p-3 text-center">{c.colQty}</th>
                      <th className="p-3 text-center">{c.colUnitPrice}</th>
                      <th className="p-3 text-center">{c.colDiscount}</th>
                      <th className="p-3 text-end">{c.colLineTotal}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.data.items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-slate-50/50">
                        <td className="p-3 text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-900">{it.productName}</div>
                          {(it.productCode || it.batchNumber) && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {it.productCode ? `${c.codeLabel} ${it.productCode}` : ''}
                              {it.batchNumber ? ` · ${c.batchLabel} ${it.batchNumber}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          {it.quantityMode === 'cartons' && it.cartons > 0 ? (
                            <>
                              <span className="font-semibold text-slate-900">
                                {it.cartons} {c.carton} × {it.piecesPerCarton || 1}
                              </span>
                              <span className="block text-[11px] text-slate-500">
                                {it.quantity ?? it.pieces} {c.piece}
                              </span>
                            </>
                          ) : (
                            <span className="font-semibold text-slate-900">
                              {it.quantity ?? it.pieces} {c.piece}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center tabular-nums">
                          {formatEGP(it.netUnitPrice || it.originalUnitPrice || it.unitCost)}
                          {it.quantityMode === 'cartons' && it.cartonPrice ? (
                            <span className="block text-[11px] text-slate-500">
                              {c.cartonPrice} {formatEGP(it.cartonPrice)}
                            </span>
                          ) : null}
                        </td>
                        <td className="p-3 text-center tabular-nums">
                          {it.discountAmount > 0 ? (
                            <span className="text-rose-600">-{formatEGP(it.discountAmount)}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-3 text-end font-semibold tabular-nums text-slate-900">
                          {formatEGP(it.subtotalNet)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {invoice.type === 'stock_out' && (
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">{c.colSeq}</th>
                      <th className="p-3">{c.stockOutColItem}</th>
                      <th className="p-3 text-center">{c.stockOutColBatch}</th>
                      <th className="p-3 text-center">{c.stockOutColQty}</th>
                      <th className="p-3 text-center">{c.stockOutColSellPrice}</th>
                      <th className="p-3 text-center">{c.stockOutColDiscount}</th>
                      <th className="p-3 text-center">{c.stockOutColNetSell}</th>
                      <th className="p-3 text-left">{c.stockOutColNetTotal}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.data.items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-slate-50/50">
                        <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{it.productName}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            SKU: {it.productCode} {it.barcode ? `| ${c.barcodeLabel}: ${it.barcode}` : ''}
                          </div>
                        </td>
                        <td className="p-3 text-center font-mono text-slate-600">
                          {it.batchNumber || '—'}
                        </td>
                        <td className="p-3 text-center">
                          <span className="font-bold text-slate-900">{it.pieces} {c.piece}</span>
                          {it.cartons > 0 && <span className="block text-[10px] text-slate-500">({it.cartons} {c.carton})</span>}
                        </td>
                        <td className="p-3 text-center font-bold text-slate-700">
                          {formatEGP(it.originalUnitPrice)}
                        </td>
                        <td className="p-3 text-center">
                          {it.discountAmount > 0 ? (
                            <div>
                              <span className="font-bold text-rose-600">-{formatEGP(it.discountAmount)}</span>
                              <span className="block text-[10px] text-slate-500">({it.discountPercentage}%)</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-slate-900">
                          {formatEGP(it.netUnitPrice)}
                        </td>
                        <td className="p-3 text-left font-mono font-black text-slate-900">
                          {formatEGP(it.lineNetTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {financialInvoice && paymentSnapshot && (
              <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="text-xs font-black text-slate-800">{c.financialSection}</h3>
                </div>
                <div className="grid grid-cols-2 gap-2 p-4 text-xs sm:grid-cols-5">
                  <div><span className="block text-[10px] text-slate-500">{c.originalNet}</span><strong className="font-mono">{formatEGP(paymentSnapshot.originalNetTotal)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">{c.returns}</span><strong className="font-mono text-rose-600">-{formatEGP(paymentSnapshot.returnedAmount)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">{c.netAfterReturn}</span><strong className="font-mono">{formatEGP(paymentSnapshot.adjustedNetTotal)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">{c.paidUpdated}</span><strong className="font-mono text-emerald-700">{paymentSnapshot.paymentDataIncomplete?c.unavailable:formatEGP(paymentSnapshot.amountPaid)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">{c.remaining}</span><strong className={`font-mono ${paymentSnapshot.remainingAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{paymentSnapshot.paymentDataIncomplete?c.unavailable:formatEGP(Math.abs(paymentSnapshot.remainingAmount))}</strong></div>
                </div>
                {linkedVouchers.length > 0 ? (
                  <div className="overflow-x-auto border-t border-slate-200">
                    <table className="w-full min-w-[620px] text-right text-[11px]">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="p-2.5">{c.voucherColNumber}</th>
                          <th className="p-2.5">{c.voucherColDate}</th>
                          <th className="p-2.5">{c.voucherColDirection}</th>
                          <th className="p-2.5">{c.voucherColAllocated}</th>
                          <th className="p-2.5">{c.voucherColBalance}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {linkedVouchers.map(voucher => {
                          const allocation = voucher.allocations.find(item => item.invoiceId === financialInvoice.id);
                          return (
                            <tr key={voucher.id}>
                              <td className="p-2.5 font-mono font-bold text-indigo-700">
                                {voucher.voucherNumber}
                                {voucher.status === 'void' ? c.voucherVoided : ''}
                              </td>
                              <td className="p-2.5 text-slate-500">
                                {new Date(voucher.date).toLocaleString(dateLocale)}
                              </td>
                              <td
                                className={`p-2.5 font-bold ${voucher.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                              >
                                {voucher.direction}
                              </td>
                              <td className="p-2.5 font-mono">{formatEGP(allocation?.amount || 0)}</td>
                              <td className="p-2.5 font-mono">{formatEGP(allocation?.balanceAfter || 0)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="border-t border-slate-200 p-3 text-center text-[11px] text-slate-500">{c.noLinkedVouchers}</p>
                )}
              </section>
            )}

            {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="block font-bold text-slate-500">{c.returnedItem}</span>
                    <span className="text-sm font-bold text-slate-900">{invoice.data.productName}</span>
                  </div>
                  <div>
                    <span className="block font-bold text-slate-500">{c.returnedQty}:</span>
                    <span className="text-sm font-bold text-slate-900 font-mono">{invoice.data.quantity} {c.piece}</span>
                  </div>
                </div>
                <div>
                  <span className="block font-bold text-slate-500">{c.returnReason}</span>
                  <span className="text-slate-600">{invoice.data.reason}</span>
                </div>
              </div>
            )}

            {(invoice.type === 'purchase' || invoice.type === 'stock_out') &&
              getInvoicePaymentSnapshot(invoice.data).paymentDataIncomplete && (
                <div className="rounded-xl bg-amber-50 p-3 space-y-2">
                  <p>{c.legacyPayNotice}</p>
                  {currentUser?.role === 'admin' && (
                    <>
                      <label>
                        {c.legacyPaidLabel}
                        <input
                          aria-label={c.legacyPaidAria}
                          type="number"
                          min="0"
                          step="0.01"
                          value={legacyPaid}
                          onChange={event => setLegacyPaid(event.target.value)}
                          className="border rounded p-2"
                        />
                      </label>
                      <button
                        disabled={legacyPaid === ''}
                        onClick={async () => {
                          const response = await apiFetch(
                            `/api/inventory/legacy-payment/${invoice.type}/${invoice.data.id}`,
                            {
                              method: 'PUT',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                paidAmount: Number(legacyPaid),
                                paymentMethod: 'cash',
                              }),
                            }
                          );
                          const result = await response.json();
                          if (response.ok) {
                            await refreshData();
                            showToast(c.legacySavedToast);
                          } else showToast(result.error, 'error');
                        }}
                      >
                        {c.saveLegacyPaid}
                      </button>
                    </>
                  )}
                </div>
              )}
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
              <InvoiceNotes notes={savedNotes} />
              {currentUser?.role === 'admin' && (
                <>
                  <InvoiceNotesField value={notesDraft} onChange={setNotesDraft} />
                  <button
                    type="button"
                    disabled={isSavingNotes}
                    onClick={async () => {
                      setIsSavingNotes(true);
                      try {
                        const result = await updateDocumentNotes(
                          invoice.type,
                          invoice.data.id,
                          notesDraft
                        );
                        if (result.success) {
                          setSavedNotes(notesDraft.trim() || undefined);
                          showToast(c.notesSaved);
                        } else showToast(result.error || c.notesSaveFailed, 'error');
                      } catch {
                        showToast(c.notesSaveFailed, 'error');
                      } finally {
                        setIsSavingNotes(false);
                      }
                    }}
                    className="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-xs text-white disabled:opacity-50"
                  >
                    {isSavingNotes ? c.savingNotes : c.saveNotes}
                  </button>
                </>
              )}
            </div>

            {/* Financial Totals Summary Card */}
            <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-6 pt-3">
              {/* Signatures for Egyptian wholesale documentation */}
              <div className="grid grid-cols-2 gap-8 text-center text-xs text-slate-500 w-full sm:w-auto">
                <div className="border-t border-slate-300 pt-2 min-w-[130px]">
                  <span className="font-bold text-slate-700">{c.sigWarehouse}</span>
                  <div className="h-8"></div>
                </div>
                <div className="border-t border-slate-300 pt-2 min-w-[130px]">
                  <span className="font-bold text-slate-700">{c.sigReceiver}</span>
                  <div className="h-8"></div>
                </div>
              </div>

              {/* Totals Box */}
              <div className="bg-slate-100 rounded-2xl p-4 sm:p-5 w-full sm:w-80 space-y-2 border border-slate-200 text-xs">
                {invoice.type === 'purchase' && (
                  <>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>{c.purchaseGross}</span>
                      <span className="font-bold tabular-nums">{formatEGP(invoice.data.totalGross)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600">
                      <span>{c.purchaseDiscounts}</span>
                      <span className="font-bold tabular-nums">-{formatEGP(invoice.data.totalDiscounts)}</span>
                    </div>
                    <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-base font-black text-slate-900">
                      <span>{c.purchaseNet}</span>
                      <span className="text-emerald-700 tabular-nums">{formatEGP(invoice.data.netTotal)}</span>
                    </div>
                  </>
                )}

                {invoice.type === 'stock_out' && (
                  <>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>{c.thermalGrossBefore}</span>
                      <span className="font-bold tabular-nums">{formatEGP(invoice.data.subtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600">
                      <span>{c.stockDiscounts}</span>
                      <span className="font-bold tabular-nums">-{formatEGP(invoice.data.totalDiscount)}</span>
                    </div>
                    {invoice.data.additionalCharges !== undefined && invoice.data.additionalCharges > 0 && (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{c.additionalCharges}</span>
                        <span className="font-bold tabular-nums">+{formatEGP(invoice.data.additionalCharges)}</span>
                      </div>
                    )}
                    <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-base font-black text-slate-900">
                      <span>{c.invoiceTotalDue}</span>
                      <span className="text-indigo-700 tabular-nums">{formatEGP(invoice.data.finalTotal)}</span>
                    </div>
                  </>
                )}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="flex items-center justify-between text-base font-black text-slate-900">
                    <span>{c.voucherTotal}</span>
                    <span className="text-indigo-700 tabular-nums">
                      {formatEGP(invoice.data.totalRefundAmount || 0)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Official Footer Note */}
            <div className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">
              {c.footerGenerated}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
