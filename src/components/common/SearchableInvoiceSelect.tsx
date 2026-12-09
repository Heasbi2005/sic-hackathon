/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, Receipt, Check, AlertCircle } from 'lucide-react';
import { InvoiceReturnStatus } from '../../types/inventory';
import { useLocale } from '../../context/LocaleContext';
import { searchableInvoiceSelectCopy } from '../../i18n/inventoryPagesCopy';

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
  placeholder: placeholderProp,
  emptyLabel: emptyLabelProp,
  direction = 'customer',
  disabled = false,
  className = '',
}) => {
  const { locale } = useLocale();
  const i = useMemo(() => searchableInvoiceSelectCopy(locale), [locale]);
  const placeholder = placeholderProp ?? i.defaultPlaceholder;
  const emptyLabel = emptyLabelProp ?? i.defaultEmptyLabel;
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
          className={`flex h-12 w-full cursor-pointer items-center justify-between rounded-xl border border-border-input bg-surface-card px-3.5 text-base transition-colors duration-150 hover:border-border-strong ${
            disabled ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1 truncate">
            <Receipt className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <div className="min-w-0 flex-1 truncate text-start">
              <div className="flex items-center gap-2 truncate">
                <span className="font-semibold text-sm text-text-heading truncate">
                  {i.invoiceNumber(selectedInvoice.invoiceNumber)}
                </span>
                <span className="text-text-muted">•</span>
                <span className="text-sm text-text-body truncate font-medium">
                  {selectedInvoice.partyName}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ms-2">
            <span className="text-xs font-medium text-text-muted tabular-nums whitespace-nowrap">
              {(selectedInvoice.finalTotal ?? selectedInvoice.netTotal ?? 0).toLocaleString('en-US')}{' '}
              {locale === 'en' ? 'EGP' : 'ج.م'}
            </span>

            <button
              type="button"
              onClick={handleClear}
              className="flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
              title={i.unlinkTitle}
              aria-label={i.unlinkAria}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      ) : (
        /* Active Search & Combobox Input: Fixed 48px (h-12) */
        <div className="relative">
          <div className="relative flex items-center">
            <div className="pointer-events-none absolute inset-y-0 start-3.5 flex items-center text-text-muted">
              <Search className="size-4 text-text-muted" />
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
              className="h-12 w-full rounded-xl border border-border-input bg-surface-card ps-10 pe-10 text-start text-base font-medium text-text-heading placeholder:text-text-subtle transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-hidden"
              role="combobox"
              aria-expanded={isOpen}
              aria-autocomplete="list"
            />

            {/* Clear button at End */}
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 end-3.5 flex items-center p-1 text-text-muted hover:text-text-heading rounded-md cursor-pointer"
                aria-label={i.clearSearchAria}
              >
                <X className="size-3.5" />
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
                        {i.invoiceNumber(inv.invoiceNumber)}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-200/80 text-amber-900">
                        {i.fullyReturnedBadge}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-0.5 font-medium">{i.fullyReturnedBody}</p>
                  </div>
                </div>
              ))}

              {/* Invoices List */}
              {filteredInvoices.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  {searchQuery ? i.noEligibleSearch : i.noEligible}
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
                      <div className="min-w-0 flex-1 truncate pe-3 text-start">
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-extrabold text-xs text-slate-900 truncate">
                            {i.invoiceNumber(inv.invoiceNumber)}
                          </span>
                          {/* Status Badge */}
                          {isPartial ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              {i.partialReturn}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              {i.notReturned}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5 font-medium flex items-center gap-1.5">
                          <span>{inv.partyName || (direction === 'customer' ? i.cashCustomer : i.mainSupplier)}</span>
                          {inv.remainingPieces !== undefined && (
                            <>
                              <span className="text-slate-300">•</span>
                              <span className="font-bold text-indigo-700">
                                {i.remainingReturnable(inv.remainingPieces)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Left side: Badge showing net amount and date */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 whitespace-nowrap tabular-nums">
                          {i.netLabel} {netAmount.toLocaleString('en-US')} {locale === 'en' ? 'EGP' : 'ج'}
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
