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
  Calendar,
  Layers,
  Barcode,
  Plus,
  Building2,
  X,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';

export const ProductEditPage: React.FC = () => {
  const { products, updateProduct, setProductArchived, suppliers, showToast, companies, addCompany } = useInventory();
  const { navigate, params } = useRouter();

  const product = products.find(p => p.id === params.productId);

  // Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [piecesPerCarton, setPiecesPerCarton] = useState('24');
  const [minStockLimit, setMinStockLimit] = useState('48');
  const [costPrice, setCostPrice] = useState('0');
  const [defaultDiscountPercent, setDefaultDiscountPercent] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [saleCartonPrice, setSaleCartonPrice] = useState('0');
  const [location, setLocation] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [additionalBarcodes, setAdditionalBarcodes] = useState<string[]>([]);
  const [newAddBarInput, setNewAddBarInput] = useState('');

  // Delete modal state
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  // New Company Modal state
  const [isAddCompanyOpen, setIsAddCompanyOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyCategory, setNewCompanyCategory] = useState('بسكويت وكيك');
  const [isAddingCompany, setIsAddingCompany] = useState(false);

  const handleConfirmDelete = async () => {
    if (!product) return;
    setIsDeletingProduct(true);
    const res = await setProductArchived(product.id, !product.isArchived);
    setIsDeletingProduct(false);
    setIsDeleteModalOpen(false);
    if (res.success) {
      navigate('/inventory/items');
    }
  };

  useEffect(() => {
    if (product) {
      setName(product.name);
      setCode(product.code);
      setBarcode(product.barcode || '');
      setAdditionalBarcodes(product.additionalBarcodes || []);
      setBrand(product.brand || '');
      setCategory(product.category);
      setUnit(product.unit);
      setPiecesPerCarton((product.piecesPerCarton || 24).toString());
      setMinStockLimit(product.minStockLimit.toString());
      setCostPrice(product.costPrice.toString());
      setDefaultDiscountPercent((product.defaultDiscountPercent || 0).toString());
      setSalePrice(product.salePrice.toString());
      setWholesalePrice((product.wholesalePrice || product.salePrice).toString());
      setSaleCartonPrice((product.saleCartonPrice || (product.wholesalePrice || product.salePrice) * Math.max(1, product.piecesPerCarton || 1)).toString());
      setLocation(product.location);
      setSupplierName(product.supplierName || '');
      setExpiryDate(product.expiryDate || '');
      setBatchNumber(product.batchNumber || '');
      setDescription(product.description || '');
    }
  }, [product]);

  if (!product) {
    return (
      <div className="max-w-2xl mx-auto my-12 text-center p-8 bg-white rounded-2xl border border-slate-200">
        <Boxes className="w-12 h-12 text-slate-400 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-800">الصنف غير موجود أو تم حذفه</h2>
        <button
          onClick={() => navigate('/inventory/items')}
          className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-xl font-semibold text-sm hover:bg-indigo-700"
        >
          الرجوع للمخزون
        </button>
      </div>
    );
  }

  const handleBarcodeScanned = (scannedCode: string) => {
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

    showToast(`تم مسح الباركود بنجاح: ${cleanPrimary}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!name.trim()) {
      setErrorMessage('من فضلك اكتب اسم الصنف');
      return;
    }

    if (!code.trim()) {
      setErrorMessage('من فضلك اكتب كود الصنف SKU');
      return;
    }

    const minLimit = Number(minStockLimit);
    const cost = Number(costPrice);
    const sale = Number(salePrice);
    const wholesale = Number(wholesalePrice) || sale;
    const piecesInBox = Number(piecesPerCarton);

    if (cost < 0 || sale < 0) {
      setErrorMessage('الأسعار لا يمكن أن تكون بالسالب');
      return;
    }
    if (!Number.isSafeInteger(piecesInBox) || piecesInBox < 1) {
      setErrorMessage('عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1');
      return;
    }

    setIsSubmitting(true);

    const res = await updateProduct(product.id, {
      name: name.trim(),
      code: code.trim(),
      barcode: barcode.trim() || undefined,
      additionalBarcodes: additionalBarcodes.filter(Boolean),
      brand: brand.trim() || undefined,
      category: category.trim(),
      unit: unit.trim(),
      piecesPerCarton: piecesInBox,
      minStockLimit: minLimit >= 0 ? minLimit : 0,
      costPrice: cost,
      purchaseCartonPrice: cost * piecesInBox,
      defaultDiscountPercent: Math.max(0, Number(defaultDiscountPercent) || 0),
      salePrice: sale,
      saleCartonPrice: Math.max(0, Number(saleCartonPrice) || 0),
      wholesalePrice: wholesale,
      location: location.trim() || 'مخزن الجملة الرئيسي',
      supplierName: supplierName.trim(),
      supplierId: suppliers.find(s=>s.name===supplierName.trim())?.id || '',
      expiryDate: expiryDate || undefined,
      batchNumber: batchNumber.trim() || undefined,
      description: description.trim() || undefined,
    });

    setIsSubmitting(false);

    if (res.success) {
      showToast(`تم تحديث بيانات الصنف «${name}» بنجاح`);
      navigate(`/products/${product.id}`);
    } else {
      setErrorMessage(res.error || 'حصل خطأ أثناء حفظ التعديلات');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <button
              onClick={() => navigate(`/products/${product.id}`)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              الرجوع لتفاصيل الصنف
            </button>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-semibold text-indigo-600">تعديل بيانات الصنف</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            تعديل بيانات «{product.name}»
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            تحديث معلومات الصنف والأسعار وباركود السوبرماركت والعبوات
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] sm:min-h-0 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-xl text-xs font-semibold transition-colors w-full sm:w-auto cursor-pointer"
        >
          <Camera className="w-4 h-4" />
          <span>مسح باركود جديد</span>
        </button>
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="font-medium">{errorMessage}</div>
        </div>
      )}

      {/* Form Card */}
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-6">
        {/* Section 1: Basic Information */}
        <div>
          <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            1. المعلومات الأساسية والباركود
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                اسم الصنف بالكامل <span className="text-rose-600 font-extrabold">* (إجباري)</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                كود الصنف الداخلي (SKU) <span className="text-rose-600 font-extrabold">* (إجباري)</span>
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={e => setCode(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                الباركود التجاري (EAN/UPC) <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={barcode}
                  onChange={e => setBarcode(e.target.value)}
                  className="w-full pe-10 ps-3.5 py-2 text-sm bg-surface-muted border border-border-default rounded-xl focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-focus-ring font-mono"
                />
                <Barcode className="w-4 h-4 text-text-subtle absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  الماركة / الشركة المنتجة <span className="text-slate-400 font-normal">(اختياري)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsAddCompanyOpen(prev => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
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
                value={brand}
                onChange={e => setBrand(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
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

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                التصنيف الغذائي <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="بسكويت وكيك">بسكويت وكيك</option>
                <option value="شوكولاتة وحلويات">شوكولاتة وحلويات</option>
                <option value="سناكس وشيبسي">سناكس وشيبسي</option>
                <option value="مشروبات غازية">مشروبات غازية</option>
                <option value="مشروبات ساخنة وقهوة">مشروبات ساخنة وقهوة</option>
                <option value="عصائر ومياه">عصائر ومياه</option>
                <option value="معلبات وبقوليات">معلبات وبقوليات</option>
                <option value="صلصات وزيوت">صلصات وزيوت</option>
                <option value="ألبان وأجبان">ألبان وأجبان</option>
              </select>
            </div>
          </div>
        </div>

        {/* Section 2: Packaging & Storage */}
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            2. وحدات القياس والتعبئة
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                وحدة الصرف والتخزين <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <select
                value={unit}
                onChange={e => setUnit(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="قطعة">قطعة</option>
                <option value="باكو">باكو</option>
                <option value="كيس">كيس</option>
                <option value="علبة">علبة</option>
                <option value="زجاجة">زجاجة</option>
                <option value="كانز">كانز</option>
                <option value="برطمان">برطمان</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                عدد القطع في الكرتونة <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="number"
                min="1"
                value={piecesPerCarton}
                onChange={e => setPiecesPerCarton(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                حد الأمان (إعادة الطلب) <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="number"
                min="0"
                value={minStockLimit}
                onChange={e => setMinStockLimit(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Pricing */}
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            3. الأسعار والربحية
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                سعر تكلفة الشراء (ج.م) <span className="text-rose-600 font-extrabold">* (إجباري)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                required
                value={costPrice}
                onChange={e => setCostPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-emerald-800 mb-1.5">
                نسبة خصم الصنف (%) <span className="text-emerald-600 font-bold">(خصم المورد)</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  value={defaultDiscountPercent}
                  onChange={e => setDefaultDiscountPercent(e.target.value)}
                  className="w-full pe-8 ps-3.5 py-2 text-sm bg-success-bg/50 border border-success/40 rounded-xl focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-success font-extrabold text-success-text"
                />
                <span className="absolute end-3 top-2 text-xs font-bold text-success-text pointer-events-none">%</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                سعر البيع جملة للسوبرماركت (ج.م) <span className="text-rose-600 font-extrabold">* (إجباري)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                required
                value={wholesalePrice}
                onChange={e => {
                  setWholesalePrice(e.target.value);
                  setSaleCartonPrice(((Number(e.target.value) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2));
                }}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold text-indigo-700"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                سعر بيع المستهلك القطاعي (ج.م) <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={salePrice}
                onChange={e => setSalePrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">سعر شراء الكرتونة (محسوب تلقائياً)</label>
              <input readOnly value={((Number(costPrice) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2)} className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 font-mono text-sm font-bold text-slate-700" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-indigo-700">سعر بيع الكرتونة (قابل للتعديل للجملة)</label>
              <input type="number" min="0" step="any" value={saleCartonPrice} onChange={event => setSaleCartonPrice(event.target.value)} className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2 font-mono text-sm font-bold text-indigo-700" />
              <span className="mt-1 block text-[10px] text-slate-500">سعر القطعة داخل الكرتونة: {((Number(saleCartonPrice) || 0) / Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2)} ج</span>
            </div>
          </div>

          <div className="mt-3 p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
            <span className="text-emerald-900 font-bold">
              صافي التكلفة الحقيقية للقطعة بعد الخصم:{' '}
              <span className="font-mono text-emerald-700 font-black">
                {(Math.max(0, (Number(costPrice) || 0) * (1 - (Number(defaultDiscountPercent) || 0) / 100))).toFixed(2)} ج.م
              </span>
            </span>
            <span className="text-slate-600">
              هامش الربح المتوقع:{' '}
              <span className="font-mono text-indigo-700 font-bold">
                {((Number(wholesalePrice) || 0) - (Math.max(0, (Number(costPrice) || 0) * (1 - (Number(defaultDiscountPercent) || 0) / 100)))).toFixed(2)} ج.م
              </span>
            </span>
          </div>
        </div>

        {/* Section 4: Supplier, Batch & Expiry */}
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-500" />
            4. المورد والصلاحية ومكان التخزين
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                المورد المعتمد <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <select
                value={supplierName}
                onChange={e => setSupplierName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">بدون مورد محدد</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                مكان التخزين <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="text"
                value={location}
                onChange={e => setLocation(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                رقم التشغيلة (Batch/Lot) <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="text"
                value={batchNumber}
                onChange={e => setBatchNumber(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                تاريخ انتهاء الصلاحية <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={e => setExpiryDate(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              وصف الصنف وملاحظات إضافية <span className="text-slate-400 font-normal">(اختياري)</span>
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between pt-4 border-t border-slate-100 gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`/products/${product.id}`)}
              className="px-5 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer text-center"
            >
              إلغاء والعودة
            </button>
            <button
              type="button"
              onClick={() => setIsDeleteModalOpen(true)}
              disabled={isSubmitting || isDeletingProduct}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
              title={product.isArchived ? 'إعادة تفعيل هذا الصنف' : 'إيقاف هذا الصنف مع الاحتفاظ بتاريخه'}
            >
              {product.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
              <span>{product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || isDeletingProduct}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] sm:min-h-0 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-50 text-white font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            {isSubmitting ? (
              <span>جاري الحفظ...</span>
            ) : (
              <>
                <Save className="w-5 h-5" />
                <span>حفظ التعديلات</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Barcode Scanner Modal */}
      <BarcodeScanner
          unknownAction="callback"
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleBarcodeScanned}
        title="مسح باركود الصنف"
        subtitle="وجّه الكاميرا نحو باركود الصنف لتحديثه"
      />

      {/* Confirm Delete Product Modal */}
      <ConfirmDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        title={product.isArchived ? 'إعادة تفعيل الصنف' : 'تأكيد إيقاف الصنف'}
        itemName={`${product.name} (${product.code})`}
        itemTypeLabel="الصنف"
        description={product.isArchived
          ? `هل تريد إعادة تفعيل الصنف «${product.name}» ليظهر في العمليات الجديدة؟`
          : `سيتم إيقاف الصنف «${product.name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`}
        warningMessage={product.isArchived ? undefined : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.'}
        confirmText={product.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
        loadingText={product.isArchived ? 'جارٍ التفعيل...' : 'جارٍ الإيقاف...'}
        isLoading={isDeletingProduct}
      />
    </div>
  );
};
