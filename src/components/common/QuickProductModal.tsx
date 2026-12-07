/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import {
  PackagePlus,
  X,
  AlertCircle,
  Building2,
  Tag,
  Boxes,
  Barcode,
  Layers,
  Sparkles,
  Check,
  RefreshCw,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { Product } from '../../types/inventory';
import { roundMoney } from '../../utils/financialEngine';

export interface QuickProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProductCreated: (product: Product) => void;
  initialName?: string;
  initialBarcode?: string;
  defaultBrand?: string;
  defaultPurchasePrice?: number;
  defaultSalePrice?: number;
  defaultPackSize?: number;
  invoiceType?: 'purchase' | 'sales';
}

const FMCG_CATEGORIES = [
  'بسكويت وكيك',
  'مقرمشات وشيبسي',
  'شوكولاتة وحلويات',
  'مشروبات وعصائر',
  'ألبان وجبن',
  'زيوت وسمن',
  'شاي وبن ومشروبات ساخنة',
  'بقوليات ومعلبات',
  'منظفات وعناية منزلية',
  'أخرى',
];

export const QuickProductModal: React.FC<QuickProductModalProps> = ({
  isOpen,
  onClose,
  onProductCreated,
  initialName = '',
  initialBarcode = '',
  defaultBrand = '',
  defaultPurchasePrice = 0,
  defaultSalePrice = 0,
  defaultPackSize = 1,
  invoiceType = 'purchase',
}) => {
  const { companies, addProduct, showToast } = useInventory();
  const formId = useId();

  // Form State
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState(defaultBrand);
  const [category, setCategory] = useState(FMCG_CATEGORIES[0]);
  const [unit, setUnit] = useState('قطعة');
  const [piecesPerCarton, setPiecesPerCarton] = useState(Math.max(1, Math.floor(defaultPackSize || 1)));
  const [costPrice, setCostPrice] = useState(defaultPurchasePrice || 0);
  const [purchaseCartonPrice, setPurchaseCartonPrice] = useState(
    roundMoney((defaultPurchasePrice || 0) * Math.max(1, Math.floor(defaultPackSize || 1)))
  );
  const [salePrice, setSalePrice] = useState(defaultSalePrice || 0);
  const [saleCartonPrice, setSaleCartonPrice] = useState(
    roundMoney((defaultSalePrice || 0) * Math.max(1, Math.floor(defaultPackSize || 1)))
  );
  const [minStockLimit, setMinStockLimit] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Auto-generate code
  const generateNewSKU = () => {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `PRD-${randomSuffix}`;
  };

  // Sync initial props when opened
  useEffect(() => {
    if (isOpen) {
      setName(initialName || '');
      setCode(generateNewSKU());
      setBarcode(initialBarcode || '');
      setBrand(defaultBrand || companies[0]?.name || 'عام');
      setCategory(FMCG_CATEGORIES[0]);
      setUnit('قطعة');
      const pack = defaultPackSize && defaultPackSize > 0 ? Math.max(1, Math.floor(defaultPackSize)) : 1;
      setPiecesPerCarton(pack);
      const buyP = defaultPurchasePrice || 0;
      setCostPrice(buyP);
      setPurchaseCartonPrice(roundMoney(buyP * pack));
      const sellP = defaultSalePrice || 0;
      setSalePrice(sellP);
      setSaleCartonPrice(roundMoney(sellP * pack));
      setMinStockLimit(0);
      setError('');
      setIsSubmitting(false);
    }
  }, [isOpen, initialName, initialBarcode, defaultBrand, defaultPurchasePrice, defaultSalePrice, defaultPackSize, companies]);

  // Handle Piece Purchase Price change -> update Carton Purchase Price
  const handleCostPriceChange = (val: number) => {
    const safe = Math.max(0, val);
    setCostPrice(safe);
    setPurchaseCartonPrice(roundMoney(safe * piecesPerCarton));
  };

  // Handle Carton Purchase Price change -> update Piece Purchase Price
  const handlePurchaseCartonPriceChange = (val: number) => {
    const safe = Math.max(0, val);
    setPurchaseCartonPrice(safe);
    if (piecesPerCarton > 0) {
      setCostPrice(roundMoney(safe / piecesPerCarton));
    }
  };

  // Handle Piece Sale Price change -> update Carton Sale Price
  const handleSalePriceChange = (val: number) => {
    const safe = Math.max(0, val);
    setSalePrice(safe);
    setSaleCartonPrice(roundMoney(safe * piecesPerCarton));
  };

  // Handle Carton Sale Price change -> update Piece Sale Price
  const handleSaleCartonPriceChange = (val: number) => {
    const safe = Math.max(0, val);
    setSaleCartonPrice(safe);
    if (piecesPerCarton > 0) {
      setSalePrice(roundMoney(safe / piecesPerCarton));
    }
  };

  // Handle Pack Size change -> update Carton Prices
  const handlePackSizeChange = (val: number) => {
    const pack = Math.max(1, Math.floor(val || 1));
    setPiecesPerCarton(pack);
    setPurchaseCartonPrice(roundMoney(costPrice * pack));
    setSaleCartonPrice(roundMoney(salePrice * pack));
  };

  // Keyboard close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('اسم الصنف مطلوب');
      return;
    }

    const trimmedCode = code.trim().toUpperCase();
    if (!trimmedCode) {
      setError('كود الصنف (SKU) مطلوب');
      return;
    }

    if (costPrice < 0 || salePrice < 0) {
      setError('الأسعار لا يمكن أن تكون سالبة');
      return;
    }

    const packSize = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
    if (!Number.isSafeInteger(packSize) || packSize < 1) {
      setError('عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1');
      return;
    }
    if (invoiceType === 'sales' && salePrice <= 0) {
      setError('أدخل سعر بيع المستهلك قبل إنشاء الصنف وبيعه');
      return;
    }

    setIsSubmitting(true);

    try {
      const payload: Partial<Product> = {
        name: trimmedName,
        code: trimmedCode,
        barcode: barcode.trim(),
        brand: brand.trim() || 'عام',
        category,
        unit: unit.trim() || 'قطعة',
        inventoryBaseUnit: 'قطعة',
        purchaseUnit: packSize > 1 ? 'كرتونة' : 'قطعة',
        sellingUnit: 'قطعة',
        piecesPerCarton: packSize,
        quantity: 0, // initially 0, invoice posting will increment or decrement
        damagedQuantity: 0,
        costPrice,
        purchaseCartonPrice,
        salePrice,
        saleCartonPrice,
        minStockLimit,
        location: 'المخزن الرئيسي',
      };

      const result = await addProduct(payload);

      if (!result.success || !result.product) {
        setError(result.error || 'فشل تسجيل الصنف في قاعدة البيانات');
        setIsSubmitting(false);
        return;
      }

      showToast(`تم إنشاء الصنف «${result.product.name}» واختياره بنجاح!`, 'success');
      onProductCreated(result.product);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء حفظ الصنف');
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${formId}-title`}
    >
      <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-surface-sidebar text-text-on-dark flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-lg bg-brand-600 flex items-center justify-center text-text-on-brand">
              <PackagePlus className="size-5" />
            </div>
            <div className="text-start">
              <h2 id={`${formId}-title`} className="text-base font-bold text-text-on-dark">
                إنشاء بطاقة صنف جديد في قاعدة البيانات
              </h2>
              <p className="text-xs text-text-on-dark-muted">
                سيتم حفظ الصنف بشكل دائم وإدراجه فوراً في سطر الفاتورة النشط
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-text-on-dark-muted hover:text-text-on-dark hover:bg-surface-sidebar-hover rounded-md transition cursor-pointer"
            aria-label="إغلاق النافذة"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Row 1: Product Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              اسم الصنف التجاري <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="مثال: شيبسي كرانشي جبنة متبلة 75 جم"
              className="w-full h-11 px-3.5 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition"
            />
          </div>

          {/* Row 2: SKU & Barcode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">
                  كود الصنف (SKU) <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setCode(generateNewSKU())}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>توليد كود تلقائي</span>
                </button>
              </div>
              <input
                type="text"
                required
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                placeholder="PRD-1001"
                className="w-full h-11 px-3.5 font-mono text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                الباركود الدولي (اختياري)
              </label>
              <div className="relative">
                <Barcode className="size-4 text-text-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={barcode}
                  onChange={e => setBarcode(e.target.value)}
                  placeholder="مثال: 6223001234567"
                  className="w-full h-11 ps-10 pe-3.5 ltr-isolate text-start text-xs font-medium text-text-heading border border-border-input rounded-md focus:border-brand-600 focus:ring-3 focus:ring-brand-600/15 focus:outline-hidden transition"
                />
              </div>
            </div>
          </div>

          {/* Row 3: Brand & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-text-body mb-1">
                الشركة / العلامة التجارية
              </label>
              <div className="relative">
                <Building2 className="size-4 text-text-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  list="companies-datalist"
                  value={brand}
                  onChange={e => setBrand(e.target.value)}
                  placeholder="اختر أو اكتب اسم الشركة"
                  className="w-full h-11 ps-10 pe-3.5 text-xs font-bold text-text-heading border border-border-input rounded-md focus:border-brand-600 focus:ring-3 focus:ring-brand-600/15 focus:outline-hidden transition"
                />
                <datalist id="companies-datalist">
                  {companies.map(c => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                التصنيف
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full h-11 px-3 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition bg-white"
              >
                {FMCG_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 4: Packaging & Pack Size (Carton vs Piece) */}
          <div className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-100">
            <h3 className="text-xs font-extrabold text-indigo-950 mb-3 flex items-center gap-2">
              <Boxes className="w-4 h-4 text-indigo-600" />
              <span>معامل التحويل ووحدات التعبئة (الكرتونة والقطعة)</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  الوحدة الأساسية في المخزن
                </label>
                <input
                  type="text"
                  value={unit}
                  onChange={e => setUnit(e.target.value)}
                  placeholder="قطعة"
                  className="w-full h-10 px-3 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  عدد القطع بالكرتونة (U_pack) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={piecesPerCarton}
                  onChange={e => handlePackSizeChange(Number(e.target.value))}
                  className="w-full h-10 px-3 text-xs font-extrabold text-indigo-700 border border-indigo-200 rounded-xl bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  حد إعادة الطلب (قطعة)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={minStockLimit}
                  onChange={e => setMinStockLimit(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-10 px-3 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Row 5: Pricing Engine (Purchase & Sale, Piece & Carton) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Purchase Pricing Box */}
            <div className="p-4 bg-emerald-50/50 rounded-2xl border border-emerald-100 space-y-3">
              <span className="text-xs font-extrabold text-emerald-950 block">
                أسعار الشراء (التكلفة)
              </span>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  سعر شراء القطعة (ج.م)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={costPrice || ''}
                  onChange={e => handleCostPriceChange(Number(e.target.value))}
                  placeholder="0.00"
                  className="w-full h-10 px-3 text-xs font-extrabold text-emerald-800 border border-emerald-200 rounded-xl bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  سعر شراء الكرتونة ({piecesPerCarton} قطعة)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={purchaseCartonPrice || ''}
                  onChange={e => handlePurchaseCartonPriceChange(Number(e.target.value))}
                  placeholder="0.00"
                  className="w-full h-10 px-3 text-xs font-bold text-slate-700 border border-emerald-100 rounded-xl bg-white focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            {/* Sale Pricing Box */}
            <div className="p-4 bg-indigo-50/50 rounded-2xl border border-indigo-100 space-y-3">
              <span className="text-xs font-extrabold text-indigo-950 block">
                أسعار البيع المستهدفة
              </span>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  سعر بيع القطعة (ج.م)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={salePrice || ''}
                  onChange={e => handleSalePriceChange(Number(e.target.value))}
                  placeholder="0.00"
                  className="w-full h-10 px-3 text-xs font-extrabold text-indigo-800 border border-indigo-200 rounded-xl bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  سعر بيع الكرتونة ({piecesPerCarton} قطعة)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={saleCartonPrice || ''}
                  onChange={e => handleSaleCartonPriceChange(Number(e.target.value))}
                  placeholder="0.00"
                  className="w-full h-10 px-3 text-xs font-bold text-slate-700 border border-indigo-100 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-5 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition cursor-pointer"
            >
              إلغاء
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-2 px-6 py-2.5 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>جاري الحفظ في قاعدة البيانات...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>حفظ الصنف وإدراجه في الفاتورة</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
