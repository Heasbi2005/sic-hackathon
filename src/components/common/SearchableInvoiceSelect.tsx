/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, Receipt, Check, AlertCircle } from 'lucide-react';
import { InvoiceReturnStatus } from '../../types/inventory';

export interface InvoiceOptionItem {
  id: string;
  invoiceNumber: string;
  partyName: string;
  date?: string;
  finalTotal?: number;
  netTotal?: number;
  totalPieces?: number;
  remainingPieces?: number;
  returnedAmount?: number;
  returnStatus?: InvoiceReturnStatus;
  isFullyReturned?: boolean;
  items?: Array<{
    barcode?: string;
    productName?: string;
    productId?: string;
    pieces?: number;
    returnedQuantity?: number;
    remainingPieces?: number;
  }>;
}

interface SearchableInvoiceSelectProps {
  invoices: InvoiceOptionItem[];
  allInvoices?: InvoiceOptionItem[];
  selectedInvoiceId?: string;
  onSelectInvoice: (invoiceId: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  direction?: 'customer' | 'supplier';
  disabled?: boolean;
  className?: string;
}

export const SearchableInvoiceSelect: React.FC<SearchableInvoiceSelectProps> = ({
  invoices,
  allInvoices,
  selectedInvoiceId,
  onSelectInvoice,
  placeholder = 'ابحث برقم الفاتورة، اسم العميل / المورد، أو باركود الصنف...',
  emptyLabel = '— إرجاع حر بدون تحديد فاتورة (تطبيق الخصم التاريخي الأخير) —',
  direction = 'customer',
  disabled = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Safety filter: ensure ONLY return-eligible invoices can be selected
  const eligibleInvoices = useMemo(() => {
    return (invoices ?? []).filter(inv => !inv.isFullyReturned && (inv.remainingPieces === undefined || inv.remainingPieces > 0));
  }, [invoices]);

  // Selected invoice lookup
  const selectedInvoice = useMemo(() => {
    if (!selectedInvoiceId) return null;
    return (allInvoices ?? invoices ?? []).find(inv => inv.id === selectedInvoiceId || inv.invoiceNumber === selectedInvoiceId) || null;
  }, [allInvoices, invoices, selectedInvoiceId]);

  // Filtered invoices matching search query
  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return (eligibleInvoices ?? []).slice(0, 50);

    return (eligibleInvoices ?? []).filter(inv => {
      const matchNum = inv.invoiceNumber.toLowerCase().includes(q);
      const matchParty = inv.partyName ? inv.partyName.toLowerCase().includes(q) : false;
      const matchItems = inv.items?.some(it =>
        (it.barcode && it.barcode.toLowerCase().includes(q)) ||
        (it.productName && it.productName.toLowerCase().includes(q))
      );
      return matchNum || matchParty || matchItems;
    }).slice(0, 50);
  }, [eligibleInvoices, searchQuery]);

  // Informational detection: if search matches a fully returned invoice
  const fullyReturnedMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !allInvoices) return [];
    return allInvoices.filter(inv => {
      const isFull = inv.isFullyReturned || inv.remainingPieces === 0 || inv.returnStatus === 'fully_returned';
      if (!isFull) return false;
      const matchNum = inv.invoiceNumber.toLowerCase().includes(q);
      const matchParty = inv.partyName ? inv.partyName.toLowerCase().includes(q) : false;
      return matchNum || matchParty;
    }).slice(0, 3);
  }, [allInvoices, searchQuery]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => Math.min(prev + 1, filteredInvoices.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex === 0) {
        onSelectInvoice('');
        setIsOpen(false);
        setSearchQuery('');
      } else if (filteredInvoices[activeIndex - 1]) {
        onSelectInvoice(filteredInvoices[activeIndex - 1].id);
        setIsOpen(false);
        setSearchQuery('');
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectInvoice('');
    setSearchQuery('');
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`} dir="rtl">
      {/* Selected State: Fixed 48px (h-12) closed card */}
      {selectedInvoice && !isOpen ? (
        <div
          onClick={() => {
            if (!disabled) {
              setIsOpen(true);
              setTimeout(() => inputRef.current?.focus(), 50);
            }
          }}
          className={`flex items-center justify-between w-full h-12 px-3.5 bg-slate-50/60 hover:bg-white border border-slate-200 hover:border-indigo-400 rounded-xl transition-all cursor-pointer shadow-xs ${
            disabled ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1 truncate">
            <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
              <Receipt className="w-3.5 h-3.5 text-indigo-600" />
            </div>
            <div className="min-w-0 flex-1 truncate text-right">
              <div className="flex items-center gap-2 truncate">
                <span className="font-extrabold text-xs text-slate-900 truncate">
                  فاتورة رقم #{selectedInvoice.invoiceNumber}
                </span>
                <span className="text-slate-400">•</span>
                <span className="text-xs text-slate-600 truncate font-medium">
                  {selectedInvoice.partyName}
                </span>
                {selectedInvoice.remainingPieces !== undefined && (
                  <span className="hidden sm:inline-block text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                    متبقي: {selectedInvoice.remainingPieces} قطعة
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ms-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 tabular-nums whitespace-nowrap">
              صافي: {(selectedInvoice.finalTotal ?? selectedInvoice.netTotal ?? 0).toLocaleString('en-US')} ج
              {selectedInvoice.date && (
                <>
                  <span className="text-indigo-300">•</span>
                  <span>{selectedInvoice.date.slice(0, 10)}</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
              title="إلغاء ربط الفاتورة والرجوع للإرجاع الحر"
              aria-label="إلغاء ربط الفاتورة"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        /* Active Search & Combobox Input: Fixed 48px (h-12) */
        <div className="relative">
          <div className="relative flex items-center">
            {/* Search Icon at Start (right in RTL) */}
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none flex items-center">
              <Search className="w-4 h-4 text-indigo-500" />
            </div>

            <input
              ref={inputRef}
              type="text"
              disabled={disabled}
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                if (!isOpen) setIsOpen(true);
              }}
              onFocus={() => setIsOpen(true)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              className="w-full h-12 pr-10 pl-10 text-xs font-medium text-slate-900 placeholder:text-slate-400 border border-slate-200 bg-slate-50/60 rounded-xl focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all duration-200 shadow-2xs"
              role="combobox"
              aria-expanded={isOpen}
              aria-autocomplete="list"
            />

            {/* Clear button at End (left in RTL) */}
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-md cursor-pointer"
                aria-label="مسح نص البحث"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Floating Dropdown: Absolute, z-50, mt-2, max-h-72, overscroll-contain, white background with deep shadow */}
          {isOpen && (
            <div
              ref={listRef}
              className="absolute z-50 mt-2 w-full max-h-72 overflow-y-auto overscroll-contain bg-white rounded-xl border border-slate-200 shadow-2xl ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-100"
            >
              {/* Option 0: Free Return (No Invoice linked) */}
              <div
                onClick={() => {
                  onSelectInvoice('');
                  setIsOpen(false);
                  setSearchQuery('');
                }}
                className={`flex items-center justify-between p-3 border-b border-slate-100 cursor-pointer transition-colors ${
                  !selectedInvoiceId ? 'bg-indigo-50/60 text-indigo-900 font-bold' : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span className="text-xs truncate">{emptyLabel}</span>
                </div>
                {!selectedInvoiceId && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
              </div>

              {/* Informational Message for Searched Fully-Returned Invoices */}
              {fullyReturnedMatches.map(inv => (
                <div
                  key={`fully-returned-${inv.id}`}
                  className="p-3 bg-amber-50/80 border-b border-amber-200/80 text-xs text-amber-900 flex items-start gap-2.5 cursor-not-allowed select-none"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-amber-950">
                        فاتورة رقم #{inv.invoiceNumber}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-200/80 text-amber-900">
                        تم الإرجاع بالكامل
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-0.5 font-medium">
                      هذه الفاتورة تم إرجاع جميع أصنافها بالكامل مسبقاً (غير قابلة للإرجاع مجدداً).
                    </p>
                  </div>
                </div>
              ))}

              {/* Invoices List */}
              {filteredInvoices.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  {searchQuery ? 'لا توجد فواتير مؤهلة للإرجاع مطابقة لبحثك' : 'لا توجد فواتير مؤهلة للإرجاع حالياً'}
                </div>
              ) : (
                filteredInvoices.map((inv, idx) => {
                  const isSelected = selectedInvoiceId === inv.id || selectedInvoiceId === inv.invoiceNumber;
                  const netAmount = (inv.finalTotal ?? inv.netTotal ?? 0);
                  const isPartial = inv.returnStatus === 'partially_returned' || ((inv.returnedAmount || 0) > 0);

                  return (
                    <div
                      key={inv.id}
                      onClick={() => {
                        onSelectInvoice(inv.id);
                        setIsOpen(false);
                        setSearchQuery('');
                      }}
                      className={`flex items-center justify-between p-3 border-b border-slate-100 last:border-0 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-indigo-50/90 text-indigo-900'
                          : idx + 1 === activeIndex
                          ? 'bg-slate-50'
                          : 'hover:bg-indigo-50/50'
                      }`}
                    >
                      {/* Right side: Invoice number (bold) + customer / company name + remaining returnable pieces */}
                      <div className="min-w-0 flex-1 truncate pe-3 text-right">
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-extrabold text-xs text-slate-900 truncate">
                            فاتورة رقم #{inv.invoiceNumber}
                          </span>
                          {/* Status Badge */}
                          {isPartial ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              مرتجع جزئياً
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              غير مرتجعة
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5 font-medium flex items-center gap-1.5">
                          <span>{inv.partyName || (direction === 'customer' ? 'عميل نقدي' : 'المورد الرئيسي')}</span>
                          {inv.remainingPieces !== undefined && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="font-bold text-indigo-700">
                                المتبقي للإرجاع: {inv.remainingPieces} قطعة
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Left side: Badge showing net amount and date */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 whitespace-nowrap tabular-nums">
                          صافي: {netAmount.toLocaleString('en-US')} ج
                          {inv.date && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span>{inv.date.slice(0, 10)}</span>
                            </>
                          )}
                        </span>
                        {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
