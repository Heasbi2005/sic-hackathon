/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Check, Package, Sparkles, Plus, Loader2, AlertCircle } from 'lucide-react';
import { Product } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import { useLocale } from '../../context/LocaleContext';
import { searchableProductSelectCopy } from '../../i18n/inventoryPagesCopy';
import { QuickProductModal } from './QuickProductModal';

export interface SearchableProductSelectProps {
  products?: Product[];
  selectedProductId?: string;
  customProductName?: string;
  onSelectProduct: (product: Product) => void;
  onCustomProductName?: (customName: string) => void;
  allowCustomName?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
  showStockInfo?: boolean;
  showPriceInfo?: boolean;
  filterCompany?: string;
  invoiceType?: 'purchase' | 'sales';
  includeArchived?: boolean;
  quickCreateOnEnter?: boolean;
  quickCreateBrand?: string;
}

export const SearchableProductSelect: React.FC<SearchableProductSelectProps> = ({
  products: initialProducts,
  selectedProductId,
  customProductName,
  onSelectProduct,
  onCustomProductName,
  allowCustomName = true,
  placeholder: placeholderProp,
  disabled = false,
  className = '',
  autoFocus = false,
  showStockInfo = true,
  showPriceInfo = true,
  filterCompany,
  invoiceType = 'purchase',
  includeArchived = false,
  quickCreateOnEnter = false,
  quickCreateBrand,
}) => {
  const { locale } = useLocale();
  const s = useMemo(() => searchableProductSelectCopy(locale), [locale]);
  const placeholder = placeholderProp ?? s.defaultPlaceholder;
  const { products: contextProducts, searchProducts, addProduct } = useInventory();
  const allProducts: Product[] = Array.isArray(initialProducts)
    ? initialProducts
    : Array.isArray(contextProducts)
    ? contextProducts
    : [];

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveResults, setLiveResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isQuickCreating, setIsQuickCreating] = useState(false);
  const [quickCreateError, setQuickCreateError] = useState('');
  const [dropdownCoords, setDropdownCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  // Quick Product Modal state
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchTimeoutRef = useRef<number | null>(null);

  const focusNextInput = () => {
    setTimeout(() => {
      const root =
        containerRef.current?.closest('tr') ||
        containerRef.current?.closest('[data-mobile-card]') ||
        containerRef.current?.closest('form') ||
        containerRef.current?.parentElement;
      if (!root) return;
      const candidate = root.querySelector<HTMLInputElement>(
        'input[type="number"]:not([disabled]), input:not([role="combobox"]):not([type="hidden"]):not([disabled])'
      );
      if (candidate) {
        candidate.focus();
        try {
          candidate.select?.();
        } catch {}
      }
    }, 60);
  };

  useEffect(() => {
    if (!isOpen) {
      setDropdownCoords(null);
      return;
    }
    const updatePosition = () => {
      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const width = Math.min(Math.max(rect.width, 280), viewportWidth - 16);
        let left = rect.right - width;
        if (left + width > viewportWidth - 8) {
          left = viewportWidth - 8 - width;
        }
        if (left < 8) {
          left = 8;
        }
        setDropdownCoords({
          top: rect.bottom + 4,
          left,
          width,
        });
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  // Find currently selected product
  const selectedProduct = useMemo(() => {
    if (!selectedProductId) return null;
    return (allProducts ?? []).find(p => p?.id === selectedProductId) || null;
  }, [allProducts, selectedProductId]);

  // Fallback local filtering for immediate display while typing
  const localFilteredProducts = useMemo(() => {
    let pool = includeArchived
      ? (allProducts ?? [])
      : (allProducts ?? []).filter(product => !product?.isArchived);
    if (filterCompany) {
      pool = pool.filter(
        p => p.brand === filterCompany || p.supplierName === filterCompany || p.supplierId === filterCompany
      );
    }

    if (!searchQuery.trim()) {
      return pool.slice(0, 40);
    }

    const q = searchQuery.trim().toLowerCase();
    const normQ = q
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');

    return pool.filter(p => {
      const name = (p.name || '').toLowerCase();
      const normName = name
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي');
      const code = (p.code || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      const cat = (p.category || '').toLowerCase();

      return (
        normName.includes(normQ) ||
        code.includes(q) ||
        barcode.includes(q) ||
        brand.includes(q) ||
        cat.includes(q) ||
        (Array.isArray(p.additionalBarcodes) && p.additionalBarcodes.some((b: string) => String(b).toLowerCase().includes(q)))
      );
    }).slice(0, 40);
  }, [allProducts, searchQuery, filterCompany]);

  // Live Backend Database Search with debounce
  useEffect(() => {
    if (!isOpen) return;

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
    }

    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setLiveResults(localFilteredProducts);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = window.setTimeout(async () => {
      try {
        if (typeof searchProducts === 'function') {
          const results = await searchProducts(trimmed, {
            companyId: filterCompany,
            limit: 40,
          });
          if (Array.isArray(results) && results.length > 0) {
            setLiveResults(results);
          } else {
            setLiveResults(localFilteredProducts);
          }
        } else {
          setLiveResults(localFilteredProducts);
        }
      } catch (err) {
        setLiveResults(localFilteredProducts);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => {
      if (searchTimeoutRef.current) {
        window.clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchQuery, isOpen, filterCompany, searchProducts, localFilteredProducts]);

  const displayProducts = searchQuery.trim() ? (liveResults.length > 0 ? liveResults : localFilteredProducts) : localFilteredProducts;

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sync active index
  useEffect(() => {
    setActiveIndex(0);
  }, [searchQuery, isOpen]);

  // Handle item selection
  const handleSelect = (product: Product) => {
    const safeProduct: Product = {
      ...product,
      batches: Array.isArray(product.batches) ? product.batches : [],
    };
    onSelectProduct(safeProduct);
    setSearchQuery('');
    setIsOpen(false);
    focusNextInput();
  };

  // Open quick create modal
  const handleOpenCreateModal = () => {
    setIsQuickProductModalOpen(true);
    setIsOpen(false);
  };

  const handleQuickCreate = async () => {
    const productName = searchQuery.trim();
    if (!productName || isQuickCreating) return;
    setQuickCreateError('');
    setIsQuickCreating(true);
    try {
      const result = await addProduct({
        name: productName,
        code: `PRD-${Math.floor(1000 + Math.random() * 9000)}`,
        brand: quickCreateBrand?.trim() || filterCompany?.trim() || s.brandGeneral,
        category: s.categoryOther,
        unit: s.unitPiece,
        inventoryBaseUnit: s.unitPiece,
        purchaseUnit: s.unitPiece,
        sellingUnit: s.unitPiece,
        piecesPerCarton: 1,
        quantity: 0,
        damagedQuantity: 0,
        costPrice: 0,
        salePrice: 0,
        minStockLimit: 0,
        batches: [],
      });
      if (!result.success || !result.product) {
        setQuickCreateError(result.error || s.saveItemFailed);
        return;
      }
      const safeProduct: Product = {
        ...result.product,
        batches: Array.isArray(result.product.batches) ? result.product.batches : [],
      };
      onSelectProduct(safeProduct);
      setSearchQuery('');
      setIsOpen(false);
      focusNextInput();
    } catch {
      setQuickCreateError(s.saveItemError);
    } finally {
      setIsQuickCreating(false);
    }
  };

  const handleCreateAction = () => {
    if (quickCreateOnEnter) {
      void handleQuickCreate();
      return;
    }
    handleOpenCreateModal();
  };

  // On product created from modal
  const handleProductCreated = (newProduct: Product) => {
    const safeProduct: Product = {
      ...newProduct,
      batches: Array.isArray(newProduct.batches) ? newProduct.batches : [],
    };
    onSelectProduct(safeProduct);
    setSearchQuery('');
    setIsOpen(false);
    focusNextInput();
  };

  // Clear current selection
  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onCustomProductName) onCustomProductName('');
    setSearchQuery('');
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Total navigable items
  const canShowCreate = Boolean(allowCustomName);
  const showCreateOption = canShowCreate && Boolean(searchQuery.trim());
  const totalNavItems = displayProducts.length > 0
    ? displayProducts.length + (showCreateOption ? 1 : 0)
    : (showCreateOption ? 1 : 0);
  const createIndex = displayProducts.length > 0 ? displayProducts.length : 0;

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else {
        setActiveIndex(prev => Math.min(prev + 1, Math.max(0, totalNavItems - 1)));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (displayProducts.length === 0 && showCreateOption) {
        handleCreateAction();
      } else if (activeIndex === createIndex && showCreateOption) {
        handleCreateAction();
      } else if (displayProducts[activeIndex]) {
        handleSelect(displayProducts[activeIndex]);
      } else if (showCreateOption) {
        handleCreateAction();
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const hasSelection = Boolean(selectedProduct || customProductName);

  return (
    <>
      <div ref={containerRef} className={`relative w-full min-w-0 max-w-full box-border text-right ${className}`} dir="rtl">
        {/* Closed State with selected item: Uniform 48px (h-12) height */}
        {hasSelection && !isOpen ? (
          <div
            onClick={() => {
              if (!disabled) {
                setIsOpen(true);
                setTimeout(() => inputRef.current?.focus(), 50);
              }
            }}
            className={`group flex h-12 w-full max-w-full min-w-0 box-border cursor-pointer items-center justify-between overflow-hidden rounded-xl border border-border-input bg-surface-card px-3.5 text-base transition-colors duration-150 hover:border-border-strong ${
              disabled ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1 truncate">
              <Package className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
              <div className="min-w-0 flex-1 truncate text-start">
                <span
                  className="block truncate text-sm font-semibold text-text-heading"
                  title={selectedProduct ? selectedProduct.name : customProductName}
                >
                  {selectedProduct ? selectedProduct.name : customProductName}
                </span>
                {selectedProduct ? (
                  <div className="flex items-center gap-2 text-xs text-text-muted truncate tabular-nums">
                    {selectedProduct.brand && (
                      <span className="truncate font-medium">{selectedProduct.brand}</span>
                    )}
                    {showStockInfo && (
                      <span className="whitespace-nowrap">
                        {s.available(selectedProduct.quantity)}
                      </span>
                    )}
                    {showPriceInfo && (
                      <span className="font-medium whitespace-nowrap">
                        {invoiceType === 'purchase'
                          ? s.purchasePrice((selectedProduct.costPrice || 0).toFixed(2))
                          : s.salePrice(
                              (selectedProduct.salePrice || selectedProduct.wholesalePrice || 0).toFixed(2)
                            )}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs font-medium text-warning-text">
                    {s.customItem}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0 ms-2">
              <button
                type="button"
                onClick={handleClear}
                className="flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
                title={s.clearItemTitle}
                aria-label={s.clearItemAria}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        ) : (
          /* Active Search Bar Input */
          <div className="relative w-full min-w-0 max-w-full box-border overflow-hidden">
            <div className="relative flex w-full min-w-0 max-w-full items-center box-border">
              {/* Search Icon at Start (right in RTL) */}
              <div className="pointer-events-none absolute inset-y-0 start-3.5 flex items-center text-text-muted">
                {isSearching ? (
                  <Loader2 className="size-4 text-text-muted animate-spin" />
                ) : (
                  <Search className="size-4 text-text-muted" />
                )}
              </div>

              <input
                ref={inputRef}
                type="text"
                autoFocus={autoFocus}
                disabled={disabled}
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  if (!isOpen) setIsOpen(true);
                }}
                onFocus={() => setIsOpen(true)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                className="box-border h-12 w-full min-w-0 max-w-full rounded-xl border border-border-input bg-surface-card ps-10 pe-10 text-start text-base font-medium text-text-heading placeholder:text-text-subtle transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-hidden"
                role="combobox"
                aria-expanded={isOpen}
                aria-autocomplete="list"
              />

              {/* Clear button at End (left in RTL) */}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute inset-y-0 end-3.5 flex items-center p-1 text-text-muted hover:text-text-heading rounded-md cursor-pointer"
                  aria-label={s.clearSearchAria}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Floating Portalled Dropdown */}
            {isOpen && dropdownCoords && typeof document !== 'undefined' && createPortal(
              <div
                ref={dropdownRef}
                style={{
                  position: 'fixed',
                  top: dropdownCoords.top,
                  left: dropdownCoords.left,
                  width: dropdownCoords.width,
                  maxWidth: 'calc(100vw - 16px)',
                  zIndex: 9999,
                }}
                className="max-h-80 overflow-y-auto overscroll-contain bg-white rounded-2xl border border-slate-200 shadow-2xl ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-100"
                dir="rtl"
              >
                {displayProducts.length > 0 ? (
                  <>
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 sticky top-0 z-10">
                      <span className="font-bold">
                        {isSearching ? (
                          <span className="flex items-center gap-1 text-indigo-600">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>{s.searching}</span>
                          </span>
                        ) : (
                          <span>{s.resultsCount(displayProducts.length)}</span>
                        )}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100 text-right">
                      {displayProducts.map((p, idx) => {
                        const isSelected = p.id === selectedProductId;
                        const isActive = idx === activeIndex;

                        const unitPrice =
                          invoiceType === 'purchase' ? p.costPrice || 0 : p.salePrice || p.wholesalePrice || 0;
                        const cartonPrice =
                          invoiceType === 'purchase'
                            ? p.purchaseCartonPrice || (p.costPrice || 0) * (p.piecesPerCarton || 1)
                            : p.saleCartonPrice || (p.salePrice || p.wholesalePrice || 0) * (p.piecesPerCarton || 1);

                        return (
                          <div
                            key={p.id}
                            onClick={() => handleSelect(p)}
                            onMouseEnter={() => setActiveIndex(idx)}
                            className={`p-3 cursor-pointer transition-colors ${
                              isActive
                                ? 'bg-indigo-50/80 text-indigo-950'
                                : isSelected
                                ? 'bg-slate-50 font-bold'
                                : 'hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            {/* Row 1: Product Name & Brand */}
                            <div className="flex min-w-0 items-center justify-between gap-2 text-right">
                              <span
                                className="min-w-0 flex-1 truncate text-xs font-black text-slate-900 sm:text-sm"
                                title={p.name}
                              >
                                {p.name}
                              </span>
                              <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 box-border">
                                {p.brand && (
                                  <span className="max-w-full truncate box-border rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                    {p.brand}
                                  </span>
                                )}
                                {isSelected && (
                                  <Check className="h-4 w-4 shrink-0 text-indigo-600" />
                                )}
                              </div>
                            </div>

                            {/* Row 2: SKU, Barcode, Stock & Pricing Badges */}
                            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex min-w-0 max-w-full flex-1 items-center gap-2 font-mono text-slate-500 truncate">
                                {p.code && (
                                  <span className="font-semibold text-slate-700">
                                    {s.codeLabel} {p.code}
                                  </span>
                                )}
                                {p.barcode && (
                                  <span>
                                    • {s.barcodeLabel} {p.barcode}
                                  </span>
                                )}
                                {p.piecesPerCarton && p.piecesPerCarton > 1 && (
                                  <span className="text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded font-sans font-bold">
                                    {s.piecesPerCarton(p.piecesPerCarton)}
                                  </span>
                                )}
                              </div>

                              <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 box-border">
                                {showStockInfo && (
                                  <span
                                    className={`inline-flex max-w-full box-border items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums whitespace-nowrap ${
                                      p.quantity > (p.minStockLimit || 10)
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : p.quantity > 0
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {p.quantity > 0 ? s.inStock(p.quantity) : s.outOfStock}
                                  </span>
                                )}

                                {showPriceInfo && (
                                  <span className="inline-flex max-w-full box-border items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-800 tabular-nums whitespace-nowrap">
                                    {invoiceType === 'purchase' ? (
                                      <>
                                        <span className="text-emerald-700">
                                          {s.purchasePrice(unitPrice.toFixed(2))}
                                        </span>
                                        {p.piecesPerCarton && p.piecesPerCarton > 1 && (
                                          <span className="text-slate-500 ms-1">
                                            {s.cartonAbbrev(cartonPrice.toFixed(2))}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <span className="text-indigo-700">
                                          {s.salePrice(unitPrice.toFixed(2))}
                                        </span>
                                        {p.piecesPerCarton && p.piecesPerCarton > 1 && (
                                          <span className="text-slate-500 ms-1">
                                            {s.cartonAbbrev(cartonPrice.toFixed(2))}
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {showCreateOption && (
                        <div className="p-2 bg-indigo-50/60 border-t border-indigo-100">
                          <button
                            type="button"
                            onClick={handleCreateAction}
                            disabled={isQuickCreating}
                            onMouseEnter={() => setActiveIndex(createIndex)}
                            className={`w-full max-w-full min-w-0 box-border overflow-hidden h-11 px-3.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              activeIndex === createIndex
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white hover:bg-indigo-50 text-indigo-900 border border-indigo-200'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2 truncate">
                              {isQuickCreating ? (
                                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                              ) : (
                                <Plus className="w-4 h-4 shrink-0" />
                              )}
                              <span className="truncate">
                                {s.addNewItem(searchQuery.trim())}
                              </span>
                            </div>
                            <kbd className={`px-2 py-0.5 text-[10px] font-mono rounded-md shadow-2xs shrink-0 ${
                              activeIndex === createIndex ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              Enter ↵
                            </kbd>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                ) : showCreateOption ? (
                  /* 0 Results: Compact Single 44px (h-11) row */
                  <div className="p-2">
                    <button
                      type="button"
                      onClick={handleCreateAction}
                      disabled={isQuickCreating}
                      className="w-full max-w-full min-w-0 box-border overflow-hidden h-11 px-3.5 bg-indigo-50/90 hover:bg-indigo-100 text-indigo-900 border border-indigo-200/90 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer text-xs font-bold shadow-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2 truncate">
                        {isQuickCreating ? (
                          <Loader2 className="w-4 h-4 shrink-0 text-indigo-600 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4 shrink-0 text-indigo-600" />
                        )}
                        <span className="truncate">
                          {isQuickCreating ? s.savingItem : s.addNewItem(searchQuery.trim())}
                        </span>
                      </div>
                      <kbd className="px-2 py-0.5 text-[10px] font-mono bg-white text-indigo-600 border border-indigo-200 rounded-md shadow-2xs shrink-0">
                        Enter ↵
                      </kbd>
                    </button>
                    {quickCreateError && (
                      <p role="alert" className="mt-1.5 px-3 py-1.5 bg-rose-50 border border-rose-200 rounded-lg text-[11px] font-bold text-rose-700">
                        {quickCreateError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400">
                    {s.noMatches}
                  </div>
                )}
              </div>,
              document.body
            )}
          </div>
        )}
      </div>

      {/* Quick Product Creation Modal */}
      {!quickCreateOnEnter && (
        <QuickProductModal
          isOpen={isQuickProductModalOpen}
          onClose={() => setIsQuickProductModalOpen(false)}
          onProductCreated={handleProductCreated}
          initialName={searchQuery.trim()}
          defaultBrand={filterCompany}
          invoiceType={invoiceType}
        />
      )}
    </>
  );
};
