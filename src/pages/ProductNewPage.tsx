/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { safeReturnPath } from '../utils/barcodeWorkflow';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { parseBarcode } from '../utils/barcodeParser';
import { Button, Input, PageContainer, PageHeader, Select } from '../components/ui';
import {
  Camera,
  Save,
  ArrowRight,
  AlertCircle,
  Plus,
  X,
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
  const [showMoreFields, setShowMoreFields] = useState(false);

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
    <PageContainer className="max-w-4xl mx-auto">
      <div className="flex items-center gap-2 text-sm text-text-muted">
        <button
          type="button"
          onClick={cancel}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 font-medium text-text-muted transition-colors duration-150 hover:text-text-heading"
        >
          <ArrowRight className="size-4 rtl-flip" />
          <span>الأصناف</span>
        </button>
      </div>

      <PageHeader
        title="إضافة صنف جديد"
        primaryAction={
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setIsScannerOpen(true)}
            icon={<Camera className="size-4" />}
          >
            مسح باركود
          </Button>
        }
      />

      {existingProductPrompt && (
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-warning/40 bg-warning-bg p-4 text-warning-text sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="size-5 shrink-0 mt-0.5" />
            <p className="text-base font-medium">
              الباركود مسجل بالفعل للصنف «{existingProductPrompt.name}» ({existingProductPrompt.code})
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate(`/inventory/items/${existingProductPrompt.id}`)}
            >
              عرض الصنف
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/purchases/new')}
            >
              استلام شحنة
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-border-default bg-surface-card p-6">
        {errorMessage && (
          <div className="mb-6 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg p-4 text-base font-medium text-danger-text">
            <AlertCircle className="size-5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Essential Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="اسم الصنف"
              type="text"
              required
              aria-label="اسم الصنف"
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <Input
              label="كود الصنف (SKU)"
              type="text"
              required
              aria-label="كود الصنف"
              value={code}
              onChange={e => setCode(e.target.value)}
            />
            <Input
              label="الباركود (EAN / UPC)"
              type="text"
              aria-label="الباركود الدولي"
              value={barcode}
              onChange={e => setBarcode(e.target.value)}
              dir="ltr"
            />
            <Select
              label="التصنيف"
              aria-label="القسم"
              value={category}
              onChange={e => setCategory(e.target.value)}
            >
              <option value="">اختر التصنيف</option>
              <option value="بسكويت وكيك">بسكويت وكيك</option>
              <option value="مقرمشات وشيبسي">مقرمشات وشيبسي</option>
              <option value="شوكولاتة وحلويات">شوكولاتة وحلويات</option>
              <option value="مشروبات وغازيات">مشروبات وغازيات</option>
              <option value="قهوة ومشروبات ساخنة">قهوة ومشروبات ساخنة</option>
              <option value="مياه وعصائر">مياه وعصائر</option>
              <option value="معلبات ومواد غذائية">معلبات ومواد غذائية</option>
            </Select>
          </div>

          {/* Pricing & Opening Quantity */}
          <div className="grid grid-cols-1 gap-4 border-t border-border-default pt-6 sm:grid-cols-3">
            <Input
              label="سعر الشراء (التكلفة)"
              type="number"
              min="0"
              step="any"
              required
              aria-label="سعر الشراء"
              value={costPrice}
              onChange={e => setCostPrice(e.target.value)}
            />
            <Input
              label="سعر الجملة"
              type="number"
              min="0"
              step="any"
              required
              aria-label="سعر الجملة"
              value={wholesalePrice}
              onChange={e => {
                setWholesalePrice(e.target.value);
                setSaleCartonPrice(((Number(e.target.value) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2));
              }}
            />
            <Input
              label="سعر البيع"
              type="number"
              min="0"
              step="any"
              aria-label="سعر البيع"
              value={salePrice}
              onChange={e => setSalePrice(e.target.value)}
            />
            <Input
              label="عدد القطع بالكرتونة"
              type="number"
              min="1"
              aria-label="عدد القطع بالكرتونة"
              value={piecesPerCarton}
              onChange={e => handlePiecesPerCartonChange(e.target.value)}
            />
            <Input
              label="الكمية الافتتاحية (كراتين)"
              type="number"
              min="0"
              step="any"
              value={cartonsCount}
              onChange={e => {
                setQuantityInputType('cartons');
                handleCartonsChange(e.target.value);
              }}
            />
            <Input
              label={`الرصيد بالقطع (${unit})`}
              type="number"
              min="0"
              value={piecesCount}
              onChange={e => {
                setQuantityInputType('pieces');
                handlePiecesChange(e.target.value);
              }}
            />
          </div>

          {/* Progressive Disclosure: More */}
          <div className="border-t border-border-default pt-4">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => setShowMoreFields(prev => !prev)}
            >
              {showMoreFields ? 'إخفاء الحقول الإضافية' : 'المزيد من التفاصيل'}
            </Button>

            {showMoreFields && (
              <div className="mt-4 space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-sm font-semibold text-text-body">الماركة / الشركة</label>
                      <button
                        type="button"
                        onClick={() => setIsAddCompanyOpen(prev => !prev)}
                        className="cursor-pointer text-xs font-semibold text-brand-600 hover:underline"
                      >
                        + شركة جديدة
                      </button>
                    </div>
                    <QuickAddCompanyCard
                      isOpen={isAddCompanyOpen}
                      onClose={() => setIsAddCompanyOpen(false)}
                      onSuccess={company => setBrand(company.name)}
                      title="إضافة شركة جديدة"
                    />
                    <Select aria-label="الشركة / الماركة" value={brand} onChange={e => setBrand(e.target.value)}>
                      <option value="">بدون ماركة</option>
                      {companies.map(c => (
                        <option key={c.id} value={c.name}>
                          {c.name} {c.code ? `(${c.code})` : ''}
                        </option>
                      ))}
                      <option value="أخرى">أخرى</option>
                    </Select>
                  </div>

                  <Select label="الوحدة" value={unit} onChange={e => setUnit(e.target.value)}>
                    <option value="قطعة">قطعة</option>
                    <option value="باكت">باكت</option>
                    <option value="كيس">كيس</option>
                    <option value="علبة">علبة</option>
                    <option value="كانز">كانز</option>
                    <option value="زجاجة">زجاجة</option>
                  </Select>

                  <Input
                    label="حد إعادة الطلب"
                    type="number"
                    min="0"
                    value={minStockLimit}
                    onChange={e => setMinStockLimit(e.target.value)}
                  />

                  <Input
                    label="نسبة خصم المورد (%)"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={defaultDiscountPercent}
                    onChange={e => setDefaultDiscountPercent(e.target.value)}
                  />

                  <Input
                    label="سعر بيع الكرتونة"
                    type="number"
                    min="0"
                    step="any"
                    value={saleCartonPrice}
                    onChange={e => setSaleCartonPrice(e.target.value)}
                  />

                  <Select label="المورد الأساسي" value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                    <option value="">بدون مورد</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.city})
                      </option>
                    ))}
                  </Select>

                  <Input
                    label="تاريخ الصلاحية"
                    type="date"
                    aria-label="تاريخ الصلاحية"
                    value={expiryDate}
                    onChange={e => setExpiryDate(e.target.value)}
                  />
                  <Input
                    label="رقم التشغيلة"
                    type="text"
                    aria-label="رقم التشغيلة"
                    value={batchNumber}
                    onChange={e => setBatchNumber(e.target.value)}
                  />
                  <Input
                    label="مكان التخزين"
                    type="text"
                    value={location}
                    onChange={e => setLocation(e.target.value)}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-text-body">باركودات إضافية</label>
                  {additionalBarcodes.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {additionalBarcodes.map((ab, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 rounded-md bg-surface-muted px-2.5 py-1 text-sm text-text-heading ltr-isolate"
                        >
                          <span>{ab}</span>
                          <button
                            type="button"
                            onClick={() => setAdditionalBarcodes(prev => prev.filter((_, i) => i !== idx))}
                            className="cursor-pointer text-text-muted hover:text-danger-text"
                          >
                            <X className="size-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex max-w-sm items-center gap-2">
                    <Input
                      type="text"
                      value={newAddBarInput}
                      onChange={e => setNewAddBarInput(e.target.value)}
                      placeholder="كود إضافي..."
                      dir="ltr"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="md"
                      icon={<Plus className="size-4" />}
                      onClick={() => {
                        if (newAddBarInput.trim() && !additionalBarcodes.includes(newAddBarInput.trim())) {
                          setAdditionalBarcodes(prev => [...prev, newAddBarInput.trim()]);
                          setNewAddBarInput('');
                        }
                      }}
                    >
                      إضافة
                    </Button>
                  </div>
                </div>

                <Input
                  label="وصف وملاحظات"
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse items-stretch justify-end gap-3 border-t border-border-default pt-6 sm:flex-row sm:items-center">
            <Button type="button" variant="ghost" size="md" onClick={cancel}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="md" isLoading={isSubmitting} icon={<Save className="size-4" />}>
              {isSubmitting ? 'جاري الحفظ...' : 'حفظ الصنف'}
            </Button>
          </div>
        </form>
      </div>

      <BarcodeScanner
        unknownAction="callback"
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleBarcodeScanned}
        title="مسح باركود الصنف الجديد"
        subtitle="امسح الباركود المطبوع على المنتج (EAN-13 أو UPC)"
      />
    </PageContainer>
  );
};
