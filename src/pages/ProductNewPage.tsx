import { safeReturnPath } from '../utils/barcodeWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { parseBarcode } from '../utils/barcodeParser';
import {
  Boxes,
  Camera,
  Save,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Layers,
  Sparkles,
  Barcode,
  Plus,
  Building2,
  X,
  Trash2,
} from 'lucide-react';

export const ProductNewPage: React.FC = () => {
  const { addProduct, suppliers, lookupBarcode, showToast, companies, addCompany } = useInventory();
  const { navigate } = useRouter();
  const returnTo=safeReturnPath(new URLSearchParams(window.location.search).get('returnTo'));
  const cancel=()=>navigate(`${returnTo}${returnTo.includes('?')?'&':'?'}resume=1`);

  // Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState(`SKU-${Math.floor(1000 + Math.random() * 9000)}`);
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [piecesPerCarton, setPiecesPerCarton] = useState('');
  const [quantityInputType, setQuantityInputType] = useState<'pieces' | 'cartons'>('cartons');
  const [cartonsCount, setCartonsCount] = useState('0');
  const [piecesCount, setPiecesCount] = useState('0');

  // New Company Modal state
  const [isAddCompanyOpen, setIsAddCompanyOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyCategory, setNewCompanyCategory] = useState('');
  const [isAddingCompany, setIsAddingCompany] = useState(false);
  const [minStockLimit, setMinStockLimit] = useState('0');
  const [costPrice, setCostPrice] = useState('');
  const [defaultDiscountPercent, setDefaultDiscountPercent] = useState('0');
  const [salePrice, setSalePrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [saleCartonPrice, setSaleCartonPrice] = useState('');
  const [location, setLocation] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [additionalBarcodes, setAdditionalBarcodes] = useState<string[]>([]);
  const [newAddBarInput, setNewAddBarInput] = useState('');

  // Scanner modal state
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [existingProductPrompt, setExistingProductPrompt] = useState<any | null>(null);

  // Auto-fill from URL query parameters (e.g. from Scanner)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlBar = urlParams.get('barcode');
      const urlBatch = urlParams.get('batchNumber');
      const urlExp = urlParams.get('expiryDate');

      if (urlBar) {
        setBarcode(urlBar);
        lookupBarcode(urlBar).then(res => {
          if (res.found && res.product) {
            setExistingProductPrompt(res.product);
          }
        });
      }
      if (urlBatch) setBatchNumber(urlBatch);
      if (urlExp) setExpiryDate(urlExp);
    }
  }, []);

  // Handle carton <-> piece conversion
  const handleCartonsChange = (val: string) => {
    // Cartons are whole units: never let a decimal carton leak a fractional
    // piece count into inventory (the server rejects fractional stock).
    const c = Math.max(0, Math.floor(Number(val) || 0));
    setCartonsCount(val === '' ? '' : String(c));
    const p = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
    setPiecesCount((c * p).toString());
  };

  const handlePiecesChange = (val: string) => {
    setPiecesCount(val);
    const p = Math.max(1, Math.floor(Number(piecesPerCarton) || 1));
    const totalP = Math.max(0, Math.floor(Number(val) || 0));
    setCartonsCount((totalP / p).toFixed(1));
  };

  const handlePiecesPerCartonChange = (val: string) => {
    setPiecesPerCarton(val);
    const p = Math.max(1, Math.floor(Number(val) || 1));
    if (quantityInputType === 'cartons') {
      const c = Math.max(0, Math.floor(Number(cartonsCount) || 0));
      setPiecesCount((c * p).toString());
    } else {
      const totalP = Math.max(0, Math.floor(Number(piecesCount) || 0));
      setCartonsCount((totalP / p).toFixed(1));
    }
    setSaleCartonPrice(((Number(wholesalePrice) || 0) * p).toFixed(2));
  };

  // Barcode scanned handler with GS1 parsing
  const handleBarcodeScanned = async (scannedCode: string) => {
    setIsScannerOpen(false);
    const parsed = parseBarcode(scannedCode);
    const cleanPrimary = parsed.primaryCode || scannedCode;
    setBarcode(cleanPrimary);

    if (parsed.gs1Data?.batchNumber) {
      setBatchNumber(parsed.gs1Data.batchNumber);
    }
    if (parsed.gs1Data?.expirationDate) {
      setExpiryDate(parsed.gs1Data.expirationDate);
    }

    // Check if product already exists
    const result = await lookupBarcode(scannedCode);
    if (result.found && result.product) {
      setExistingProductPrompt(result.product);
      showToast(`تنبيه: هذا الباركود مسجل مسبقاً للصنف «${result.product.name}»`, 'info');
    } else {
      setExistingProductPrompt(null);
      showToast(`تم استخراج بيانات الباركود بنجاح: ${cleanPrimary}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!name.trim()) {
      setErrorMessage('من فضلك اكتب اسم الصنف أولاً');
      return;
    }
    if (!code.trim()) {
      setErrorMessage('من فضلك حدد كود الصنف الداخلي SKU');
      return;
    }

    if (barcode.trim()) { const duplicate=await lookupBarcode(barcode.trim());if(duplicate.found){setErrorMessage('الباركود مسجل مسبقاً؛ اختر الصنف الموجود');return;} }
    if(quantityInputType==='cartons' && Math.floor(Number(cartonsCount)||0)>0 && (!Number.isSafeInteger(Number(piecesPerCarton)) || Number(piecesPerCarton)<=0)){setErrorMessage('أدخل عدد القطع الفعلي بالكرتونة');return;}
    const selectedSupplier = suppliers.find(s => s.id === supplierId);
    // Pack size is optional in the form. A product that is not sold in
    // cartons still needs a safe 1:1 pack size, otherwise the server rejects
    // the product (and the creation flow appears "broken").
    const packSize = piecesPerCarton.trim()
      ? Math.floor(Number(piecesPerCarton))
      : 1;
    if (!Number.isSafeInteger(packSize) || packSize < 1) {
      setErrorMessage('عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1');
      return;
    }
    const finalQuantity = Math.max(0, Math.floor(Number(piecesCount) || 0));
    const wholesaleValue = Math.max(0, Number(wholesalePrice) || 0);
    const saleValue = Math.max(0, Number(salePrice) || 0) || wholesaleValue;

    setIsSubmitting(true);
    const res = await addProduct({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      barcode: barcode.trim(),
      additionalBarcodes: additionalBarcodes.filter(Boolean),
      brand: brand.trim(),
      category: category.trim(),
      unit: unit.trim(),
      piecesPerCarton: packSize,
      quantity: finalQuantity,
      minStockLimit: Math.max(0, Number(minStockLimit) || 0),
      costPrice: Math.max(0, Number(costPrice) || 0),
      purchaseCartonPrice: Math.max(0, Number(costPrice) || 0) * packSize,
      defaultDiscountPercent: Math.max(0, Number(defaultDiscountPercent) || 0),
      salePrice: saleValue,
      saleCartonPrice: Math.max(0, Number(saleCartonPrice) || 0) || saleValue * packSize,
      wholesalePrice: wholesaleValue,
      location: location.trim(),
      supplierId: supplierId || undefined,
      supplierName: selectedSupplier?.name,
      expiryDate: expiryDate || undefined,
      batchNumber: batchNumber.trim() || undefined,
      description: description.trim(),
    });
    setIsSubmitting(false);

    if (res.success) {
      const target=new URL(returnTo,window.location.origin);
      if(res.product)target.searchParams.set('createdProductId',res.product.id);
      navigate(target.pathname+target.search);
    } else {
      setErrorMessage(res.error || 'حصل خطأ في حفظ بيانات الصنف');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Top Breadcrumb & Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3">
          <button
            onClick={cancel}
            className="p-2.5 text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors shrink-0"
            title="رجوع للأصناف"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              ضيف صنف جديد للمستودع
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              تسجيل منتج استهلاكي / غذائي (FMCG) جديد وتوثيق رصيده الافتتاحي
            </p>
          </div>
        </div>

        {/* Prominent Barcode Scanner Button (Requirement 6) */}
        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 text-xs sm:text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-xl shadow-md shadow-indigo-600/20 transition-all cursor-pointer w-full sm:w-auto"
        >
          <Camera className="w-4 h-4" />
          <span>امسح باركود الصنف</span>
        </button>
      </div>

      {/* Existing Product Notification if barcode exists */}
      {existingProductPrompt && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-extrabold">
                تنبيه: الباركود ده مسجل بالفعل لصنف موجود!
              </p>
              <p className="text-xs mt-0.5">
                الصنف: <strong>{existingProductPrompt.name}</strong> (الكود: {existingProductPrompt.code} - الرصيد الحالي: {existingProductPrompt.quantity} {existingProductPrompt.unit})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => navigate(`/inventory/items/${existingProductPrompt.id}`)}
              className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-bold hover:bg-amber-700 transition-colors"
            >
              عرض الصنف المسجل
            </button>
            <button
              onClick={() => navigate('/purchases/new')}
              className="px-3 py-1.5 bg-white text-amber-900 border border-amber-300 rounded-lg text-xs font-bold hover:bg-amber-100 transition-colors"
            >
              استلام وتوريد شحنة
            </button>
          </div>
        </div>
      )}

      {/* Form Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-8 shadow-xs">
        {errorMessage && (
          <div className="mb-6 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Section 1: Basic Identifiers */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 mb-4 flex items-center gap-2">
              <Boxes className="w-4 h-4 text-indigo-600" />
              <span>البيانات الأساسية للصنف التجاري</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم الصنف التجاري <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  aria-label="اسم الصنف" value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="مثال: هوهوز كيك شوكولاتة مغلف، شيبسي عائلي جبنة..."
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    الماركة أو الشركة المنتجة <span className="text-slate-400 font-normal">(اختياري)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddCompanyOpen(prev => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ إضافة شركة جديدة</span>
                  </button>
                </div>

                <QuickAddCompanyCard
                  isOpen={isAddCompanyOpen}
                  onClose={() => setIsAddCompanyOpen(false)}
                  onSuccess={(company) => {
                    setBrand(company.name);
                  }}
                  title="إضافة شركة أو ماركة غذائية جديدة"
                />
                <select
                  aria-label="الشركة / الماركة" value={brand}
                  onChange={e => setBrand(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">بدون ماركة محددة</option>
                  {companies.map(c => (
                    <option key={c.id} value={c.name}>
                      {c.name} {c.code ? `(${c.code})` : ''}
                    </option>
                  ))}
                  <option value="أخرى">ماركة أخرى</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الباركود الدولي (EAN / UPC) <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    aria-label="الباركود الدولي" value={barcode}
                    onChange={e => setBarcode(e.target.value)}
                    placeholder="مثال: 6221001010111"
                    className="w-full pe-3 ps-9 py-2.5 text-xs sm:text-sm font-mono bg-surface-muted border border-border-default rounded-xl focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-focus-ring"
                    dir="ltr"
                  />
                  <Barcode className="w-4 h-4 text-text-subtle absolute start-3 top-1/2 -translate-y-1/2" />
                </div>

                {/* Additional barcodes tags */}
                <div className="mt-2 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 block">باركودات إضافية (كرتونة/باكت):</span>
                  {additionalBarcodes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {additionalBarcodes.map((ab, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          <span>{ab}</span>
                          <button
                            type="button"
                            onClick={() => setAdditionalBarcodes(prev => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={newAddBarInput}
                      onChange={e => setNewAddBarInput(e.target.value)}
                      placeholder="كود إضافي للكرتونة..."
                      className="flex-1 px-2.5 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newAddBarInput.trim() && !additionalBarcodes.includes(newAddBarInput.trim())) {
                          setAdditionalBarcodes(prev => [...prev, newAddBarInput.trim()]);
                          setNewAddBarInput('');
                        }
                      }}
                      className="px-2.5 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold transition-colors"
                    >
                      + إضافة
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  كود الصنف الداخلي (SKU) <span className="text-rose-600 font-extrabold">* (إجباري)</span>
                </label>
                <input
                  type="text"
                  required
                  aria-label="كود الصنف" value={code}
                  onChange={e => setCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  التصنيف <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <select
                  aria-label="القسم" value={category}
                  onChange={e => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">اختر التصنيف</option>
                  <option value="بسكويت وكيك">بسكويت وكيك</option>
                  <option value="مقرمشات وشيبسي">مقرمشات وشيبسي</option>
                  <option value="شوكولاتة وحلويات">شوكولاتة وحلويات</option>
                  <option value="مشروبات وغازيات">مشروبات وغازيات</option>
                  <option value="قهوة ومشروبات ساخنة">قهوة ومشروبات ساخنة</option>
                  <option value="مياه وعصائر">مياه وعصائر</option>
                  <option value="معلبات ومواد غذائية">معلبات ومواد غذائية</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Packaging & Initial Inventory */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 mb-4 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              <span>التعبئة والكميات والكرتونة</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  وحدة الجرد الأساسية <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <select
                  value={unit}
                  onChange={e => setUnit(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="قطعة">قطعة (Piece)</option>
                  <option value="باكت">باكت (Pack)</option>
                  <option value="كيس">كيس (Bag)</option>
                  <option value="علبة">علبة (Box)</option>
                  <option value="كانز">كانز (Can)</option>
                  <option value="زجاجة">زجاجة (Bottle)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عدد القطع في الكرتونة <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="number"
                  min="1"
                  aria-label="عدد القطع بالكرتونة" value={piecesPerCarton}
                  onChange={e => handlePiecesPerCartonChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  مثلاً: كرتونة الهوهوز 24 قطعة
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  حد إعادة الطلب الآمن (بالقطع) <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={minStockLimit}
                  onChange={e => setMinStockLimit(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {/* Packaging Converter Box */}
            <div className="mt-4 p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-indigo-900">
                  تسجيل الكمية الافتتاحية للصنف: <span className="text-rose-600 font-extrabold">* (إجباري)</span>
                </span>
                <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-indigo-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setQuantityInputType('cartons')}
                    className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                      quantityInputType === 'cartons'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    إدخال بالكرتونة
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuantityInputType('pieces')}
                    className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                      quantityInputType === 'pieces'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    إدخال بالقطع
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                    عدد الكراتين
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={cartonsCount}
                    onChange={e => handleCartonsChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-indigo-200 rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                    إجمالي الرصيد بالقطع ({unit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={piecesCount}
                    onChange={e => handlePiecesChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-indigo-200 rounded-xl font-extrabold text-indigo-700"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Pricing & Discounts */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 mb-4 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>الأسعار والخصومات والتكلفة الصافية (ج.م)</span>
              </div>
              <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                صافي تكلفة القطعة بعد الخصم: {(Math.max(0, (Number(costPrice) || 0) * (1 - (Number(defaultDiscountPercent) || 0) / 100))).toFixed(2)} ج.م
              </span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  سعر الشراء الأساسي (التكلفة) <span className="text-rose-600 font-extrabold">* (إجباري)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  aria-label="سعر الشراء" value={costPrice}
                  onChange={e => setCostPrice(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-emerald-800 mb-1">
                  نسبة الخصم على الصنف (%) <span className="text-emerald-600 font-bold">(خصم المورد)</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    placeholder="0"
                    value={defaultDiscountPercent}
                    onChange={e => setDefaultDiscountPercent(e.target.value)}
                    className="w-full pe-8 ps-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-success-text bg-success-bg/50 border border-success/40 rounded-xl focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-success"
                  />
                  <span className="absolute end-3 top-2.5 text-xs font-bold text-success-text pointer-events-none">%</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  سعر بيع الجملة للسوبرماركت <span className="text-rose-600 font-extrabold">* (إجباري)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  aria-label="سعر الجملة" value={wholesalePrice}
                  onChange={e => {
                    setWholesalePrice(e.target.value);
                    setSaleCartonPrice(((Number(e.target.value) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2));
                  }}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-bold text-indigo-700 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  سعر بيع المستهلك (التجزئة المقترح) <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  aria-label="سعر البيع" value={salePrice}
                  onChange={e => setSalePrice(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">سعر شراء الكرتونة (محسوب تلقائياً)</label>
                <input readOnly value={((Number(costPrice) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2)} className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 font-mono text-sm font-bold text-slate-700" />
                <span className="mt-1 block text-[10px] text-slate-500">تكلفة القطعة × عدد القطع داخل الكرتونة</span>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-indigo-700">سعر بيع الكرتونة (قابل لسعر جملة خاص)</label>
                <input type="number" min="0" step="any" value={saleCartonPrice} onChange={event => setSaleCartonPrice(event.target.value)} className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 font-mono text-sm font-bold text-indigo-700" />
                <span className="mt-1 block text-[10px] text-slate-500">قيمة القطعة داخل الكرتونة: {((Number(saleCartonPrice) || 0) / Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2)} ج</span>
              </div>
            </div>

            {/* Financial Summary Card for the item */}
            <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
              <span className="text-slate-600">
                قيمة الخصم المكتسب من المورد للقطعة:{' '}
                <strong className="text-emerald-700 font-mono">
                  {((Number(costPrice) || 0) * ((Number(defaultDiscountPercent) || 0) / 100)).toFixed(2)} ج.م
                </strong>
              </span>
              <span className="text-slate-600">
                هامش الربح المتوقع للقطعة:{' '}
                <strong className="text-indigo-700 font-mono">
                  {((Number(wholesalePrice) || 0) - (Math.max(0, (Number(costPrice) || 0) * (1 - (Number(defaultDiscountPercent) || 0) / 100)))).toFixed(2)} ج.م
                </strong>
              </span>
            </div>
          </div>

          {/* Section 4: Expiry, Batch & Warehouse */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 mb-4 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              <span>الصلاحية، الدفعة، وموقع التخزين</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  تاريخ الصلاحية <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="date"
                  aria-label="تاريخ الصلاحية" value={expiryDate}
                  onChange={e => setExpiryDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رقم التشغيلة / الدفعة (Lot/Batch) <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="text"
                  aria-label="رقم التشغيلة" value={batchNumber}
                  onChange={e => setBatchNumber(e.target.value)}
                  placeholder="مثلاً: LOT-882"
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  مكان التخزين بالمستودع <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={e => setLocation(e.target.value)}
                  placeholder="ممر أ - رف 1"
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                المورد الأساسي <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <select
                value={supplierId}
                onChange={e => setSupplierId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">بدون مورد محدد</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-6 border-t border-slate-100">
            <button
              type="button"
              onClick={cancel}
              className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] sm:min-h-0 text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer text-center"
            >
              إلغاء ورجوع
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] sm:min-h-0 text-xs sm:text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:bg-indigo-400 rounded-xl shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isSubmitting ? 'جاري الحفظ...' : 'تسجيل الصنف في المخزن'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Barcode Scanner Modal */}
      <BarcodeScanner
          unknownAction="callback"
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleBarcodeScanned}
        title="مسح باركود الصنف الجديد"
        subtitle="امسح الباركود المطبوع على المنتج (EAN-13 أو UPC)"
      />
    </div>
  );
};
