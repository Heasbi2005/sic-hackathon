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
import { useLocale } from '../context/LocaleContext';
import { productNewCategoryOptions, productPagesCopy } from '../i18n/productPagesCopy';

export const ProductNewPage: React.FC = () => {
  const { locale, t } = useLocale();
  const c = productPagesCopy(locale);
  const categoryOptions = productNewCategoryOptions(locale);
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
      showToast(c.new.toastBarcodeExists(result.product.name), 'info');
    } else {
      setExistingProductPrompt(null);
      showToast(c.new.toastBarcodeParsed(cleanPrimary));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!name.trim()) {
      setErrorMessage(c.new.errName);
      return;
    }
    if (!code.trim()) {
      setErrorMessage(c.new.errSku);
      return;
    }

    if (barcode.trim()) { const duplicate=await lookupBarcode(barcode.trim());if(duplicate.found){setErrorMessage(c.new.errDuplicateBarcode);return;} }
    if(quantityInputType==='cartons' && Math.floor(Number(cartonsCount)||0)>0 && (!Number.isSafeInteger(Number(piecesPerCarton)) || Number(piecesPerCarton)<=0)){setErrorMessage(c.new.errPackForCartons);return;}
    const selectedSupplier = suppliers.find(s => s.id === supplierId);
    // Pack size is optional in the form. A product that is not sold in
    // cartons still needs a safe 1:1 pack size, otherwise the server rejects
    // the product (and the creation flow appears "broken").
    const packSize = piecesPerCarton.trim()
      ? Math.floor(Number(piecesPerCarton))
      : 1;
    if (!Number.isSafeInteger(packSize) || packSize < 1) {
      setErrorMessage(c.new.errPackSize);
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
      setErrorMessage(res.error || c.new.errSave);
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
          <span>{t('nav.items')}</span>
        </button>
      </div>

      <PageHeader
        title={c.new.title}
        primaryAction={
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setIsScannerOpen(true)}
            icon={<Camera className="size-4" />}
          >
            {c.new.scanBarcode}
          </Button>
        }
      />

      {existingProductPrompt && (
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-warning/40 bg-warning-bg p-4 text-warning-text sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertCircle className="size-5 shrink-0 mt-0.5" />
            <p className="text-base font-medium">
              {c.new.barcodeExists(existingProductPrompt.name, existingProductPrompt.code)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate(`/inventory/items/${existingProductPrompt.id}`)}
            >
              {c.new.viewProduct}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate('/purchases/new')}
            >
              {c.new.receiveShipment}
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
              label={c.new.labelName}
              type="text"
              required
              aria-label={c.new.labelName}
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <Input
              label={c.new.labelSku}
              type="text"
              required
              aria-label={c.new.labelSku}
              value={code}
              onChange={e => setCode(e.target.value)}
            />
            <Input
              label={c.new.labelBarcode}
              type="text"
              aria-label={c.new.ariaBarcode}
              value={barcode}
              onChange={e => setBarcode(e.target.value)}
              dir="ltr"
            />
            <Select
              label={c.new.labelCategory}
              aria-label={c.new.ariaCategory}
              value={category}
              onChange={e => setCategory(e.target.value)}
            >
              <option value="">{c.new.chooseCategory}</option>
              {categoryOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          {/* Pricing & Opening Quantity */}
          <div className="grid grid-cols-1 gap-4 border-t border-border-default pt-6 sm:grid-cols-3">
            <Input
              label={c.new.labelCost}
              type="number"
              min="0"
              step="any"
              required
              aria-label={c.new.ariaCost}
              value={costPrice}
              onChange={e => setCostPrice(e.target.value)}
            />
            <Input
              label={c.new.labelWholesale}
              type="number"
              min="0"
              step="any"
              required
              aria-label={c.new.labelWholesale}
              value={wholesalePrice}
              onChange={e => {
                setWholesalePrice(e.target.value);
                setSaleCartonPrice(((Number(e.target.value) || 0) * Math.max(1, Number(piecesPerCarton) || 1)).toFixed(2));
              }}
            />
            <Input
              label={c.new.labelSale}
              type="number"
              min="0"
              step="any"
              aria-label={c.new.labelSale}
              value={salePrice}
              onChange={e => setSalePrice(e.target.value)}
            />
            <Input
              label={c.new.labelPiecesPerCarton}
              type="number"
              min="1"
              aria-label={c.new.labelPiecesPerCarton}
              value={piecesPerCarton}
              onChange={e => handlePiecesPerCartonChange(e.target.value)}
            />
            <Input
              label={c.new.labelOpeningCartons}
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
              label={c.new.balancePieces(unit)}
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
              {showMoreFields ? c.new.hideMore : c.new.showMore}
            </Button>

            {showMoreFields && (
              <div className="mt-4 space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-sm font-semibold text-text-body">{c.new.labelBrand}</label>
                      <button
                        type="button"
                        onClick={() => setIsAddCompanyOpen(prev => !prev)}
                        className="cursor-pointer text-xs font-semibold text-brand-600 hover:underline"
                      >
                        {c.new.newCompany}
                      </button>
                    </div>
                    <QuickAddCompanyCard
                      isOpen={isAddCompanyOpen}
                      onClose={() => setIsAddCompanyOpen(false)}
                      onSuccess={company => setBrand(company.name)}
                      title={c.new.addCompanyTitle}
                    />
                    <Select aria-label={c.new.ariaBrand} value={brand} onChange={e => setBrand(e.target.value)}>
                      <option value="">{c.new.noBrand}</option>
                      {companies.map(co => (
                        <option key={co.id} value={co.name}>
                          {co.name} {co.code ? `(${co.code})` : ''}
                        </option>
                      ))}
                      <option value="أخرى">{c.brandOther}</option>
                    </Select>
                  </div>

                  <Select label={c.new.labelUnit} value={unit} onChange={e => setUnit(e.target.value)}>
                    {c.unitOptionsNew.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>

                  <Input
                    label={c.new.labelReorder}
                    type="number"
                    min="0"
                    value={minStockLimit}
                    onChange={e => setMinStockLimit(e.target.value)}
                  />

                  <Input
                    label={c.new.labelSupplierDiscount}
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={defaultDiscountPercent}
                    onChange={e => setDefaultDiscountPercent(e.target.value)}
                  />

                  <Input
                    label={c.new.labelCartonSale}
                    type="number"
                    min="0"
                    step="any"
                    value={saleCartonPrice}
                    onChange={e => setSaleCartonPrice(e.target.value)}
                  />

                  <Select label={c.new.labelSupplier} value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                    <option value="">{c.new.noSupplier}</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.city})
                      </option>
                    ))}
                  </Select>

                  <Input
                    label={c.new.labelExpiry}
                    type="date"
                    aria-label={c.new.labelExpiry}
                    value={expiryDate}
                    onChange={e => setExpiryDate(e.target.value)}
                  />
                  <Input
                    label={c.new.labelBatch}
                    type="text"
                    aria-label={c.new.labelBatch}
                    value={batchNumber}
                    onChange={e => setBatchNumber(e.target.value)}
                  />
                  <Input
                    label={c.new.labelLocation}
                    type="text"
                    value={location}
                    onChange={e => setLocation(e.target.value)}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-text-body">{c.new.additionalBarcodes}</label>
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
                      placeholder={c.new.additionalPlaceholder}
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
                      {c.new.add}
                    </Button>
                  </div>
                </div>

                <Input
                  label={c.new.labelNotes}
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse items-stretch justify-end gap-3 border-t border-border-default pt-6 sm:flex-row sm:items-center">
            <Button type="button" variant="ghost" size="md" onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" size="md" isLoading={isSubmitting} icon={<Save className="size-4" />}>
              {isSubmitting ? c.new.saving : c.new.saveProduct}
            </Button>
          </div>
        </form>
      </div>

      <BarcodeScanner
        unknownAction="callback"
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={handleBarcodeScanned}
        title={c.new.scannerTitle}
        subtitle={c.new.scannerSubtitle}
      />
    </PageContainer>
  );
};
