/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import { productRoute } from '../config/routes';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { parseBarcode } from '../utils/barcodeParser';
import {
  Camera,
  Save,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { Button, Input, PageContainer, PageHeader, Select } from '../components/ui';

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
  const [showMoreFields, setShowMoreFields] = useState(false);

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
      <PageContainer className="max-w-2xl mx-auto my-12">
        <div className="rounded-lg border border-border-default bg-surface-card p-8 text-center space-y-4">
          <h2 className="text-xl font-bold text-text-heading">الصنف غير موجود</h2>
          <Button variant="primary" size="md" onClick={() => navigate('/inventory/items')}>
            الرجوع للمخزون
          </Button>
        </div>
      </PageContainer>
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
      navigate(productRoute(product.id));
    } else {
      setErrorMessage(res.error || 'حصل خطأ أثناء حفظ التعديلات');
    }
  };

  return (
    <PageContainer className="max-w-4xl mx-auto">
      <div className="flex items-center gap-2 text-sm text-text-muted">
        <button
          type="button"
          onClick={() => navigate(productRoute(product.id))}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 font-medium text-text-muted transition-colors duration-150 hover:text-text-heading"
        >
          <ArrowRight className="size-4 rtl-flip" />
          <span>الرجوع لتفاصيل الصنف</span>
        </button>
      </div>

      <PageHeader
        title={`تعديل «${product.name}»`}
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
        secondaryActions={[
          {
            id: 'archive',
            label: product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف',
            onClick: () => setIsDeleteModalOpen(true),
            disabled: isSubmitting || isDeletingProduct,
          },
        ]}
      />

      {errorMessage && (
        <div className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg p-4 text-base font-medium text-danger-text">
          <AlertCircle className="size-5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="rounded-lg border border-border-default bg-surface-card p-6 space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="اسم الصنف"
            type="text"
            required
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <Input
            label="كود الصنف (SKU)"
            type="text"
            required
            value={code}
            onChange={e => setCode(e.target.value)}
          />
          <Input
            label="الباركود (EAN/UPC)"
            type="text"
            value={barcode}
            onChange={e => setBarcode(e.target.value)}
            dir="ltr"
          />
          <Select label="التصنيف" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="بسكويت وكيك">بسكويت وكيك</option>
            <option value="شوكولاتة وحلويات">شوكولاتة وحلويات</option>
            <option value="سناكس وشيبسي">سناكس وشيبسي</option>
            <option value="مشروبات غازية">مشروبات غازية</option>
            <option value="مشروبات ساخنة وقهوة">مشروبات ساخنة وقهوة</option>
            <option value="عصائر ومياه">عصائر ومياه</option>
            <option value="معلبات وبقوليات">معلبات وبقوليات</option>
            <option value="صلصات وزيوت">صلصات وزيوت</option>
            <option value="ألبان وأجبان">ألبان وأجبان</option>
          </Select>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-border-default pt-6 sm:grid-cols-3">
          <Input
            label="سعر التكلفة (ج.م)"
            type="number"
            step="0.1"
            min="0"
            required
            value={costPrice}
            onChange={e => setCostPrice(e.target.value)}
          />
          <Input
            label="سعر الجملة (ج.م)"
            type="number"
            step="0.1"
            min="0"
            required
            value={wholesalePrice}
            onChange={e => {
              setWholesalePrice(e.target.value);
              setSaleCartonPrice(((Number(e.target.value) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2));
            }}
          />
          <Input
            label="سعر المستهلك (ج.م)"
            type="number"
            step="0.1"
            min="0"
            value={salePrice}
            onChange={e => setSalePrice(e.target.value)}
          />
          <Input
            label="القطع في الكرتونة"
            type="number"
            min="1"
            value={piecesPerCarton}
            onChange={e => setPiecesPerCarton(e.target.value)}
          />
          <Input
            label="حد إعادة الطلب"
            type="number"
            min="0"
            value={minStockLimit}
            onChange={e => setMinStockLimit(e.target.value)}
          />
          <Select label="الوحدة" value={unit} onChange={e => setUnit(e.target.value)}>
            <option value="قطعة">قطعة</option>
            <option value="باكو">باكو</option>
            <option value="كيس">كيس</option>
            <option value="علبة">علبة</option>
            <option value="زجاجة">زجاجة</option>
            <option value="كانز">كانز</option>
            <option value="برطمان">برطمان</option>
          </Select>
        </div>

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
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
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
                <Select value={brand} onChange={e => setBrand(e.target.value)}>
                  <option value="">بدون ماركة</option>
                  {companies.map(c => (
                    <option key={c.id} value={c.name}>
                      {c.name} {c.code ? `(${c.code})` : ''}
                    </option>
                  ))}
                  <option value="أخرى">أخرى</option>
                </Select>
              </div>

              <Input
                label="نسبة خصم المورد (%)"
                type="number"
                step="any"
                min="0"
                max="100"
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
              <Select label="المورد المعتمد" value={supplierName} onChange={e => setSupplierName(e.target.value)}>
                <option value="">بدون مورد</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </Select>
              <Input
                label="مكان التخزين"
                type="text"
                value={location}
                onChange={e => setLocation(e.target.value)}
              />
              <Input
                label="رقم التشغيلة"
                type="text"
                value={batchNumber}
                onChange={e => setBatchNumber(e.target.value)}
              />
              <Input
                label="تاريخ الصلاحية"
                type="date"
                value={expiryDate}
                onChange={e => setExpiryDate(e.target.value)}
              />
              <div className="sm:col-span-2">
                <Input
                  label="وصف وملاحظات"
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse items-stretch justify-end gap-3 border-t border-border-default pt-6 sm:flex-row sm:items-center">
          <Button type="button" variant="ghost" size="md" onClick={() => navigate(productRoute(product.id))}>
            إلغاء
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={isSubmitting}
            disabled={isSubmitting || isDeletingProduct}
            icon={<Save className="size-4" />}
          >
            {isSubmitting ? 'جاري الحفظ...' : 'حفظ التعديلات'}
          </Button>
        </div>
      </form>

      <BarcodeScanner
        unknownAction="callback"
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleBarcodeScanned}
        title="مسح باركود الصنف"
        subtitle="وجّه الكاميرا نحو باركود الصنف لتحديثه"
      />

      <ConfirmDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        title={product.isArchived ? 'إعادة تفعيل الصنف' : 'تأكيد إيقاف الصنف'}
        itemName={`${product.name} (${product.code})`}
        itemTypeLabel="الصنف"
        description={
          product.isArchived
            ? `هل تريد إعادة تفعيل الصنف «${product.name}» ليظهر في العمليات الجديدة؟`
            : `سيتم إيقاف الصنف «${product.name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`
        }
        warningMessage={product.isArchived ? undefined : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.'}
        confirmText={product.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
        loadingText={product.isArchived ? 'جارٍ التفعيل...' : 'جارٍ الإيقاف...'}
        isLoading={isDeletingProduct}
      />
    </PageContainer>
  );
};
