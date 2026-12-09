/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { InvoiceViewModal } from '../components/invoices/InvoiceViewModal';
import { InvoiceNotesField } from '../components/invoices/InvoiceNotes';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { InvoiceOptionItem, SearchableInvoiceSelect } from '../components/common/SearchableInvoiceSelect';
import { Button, DataGrid, DataGridColumn, PageContainer, PageHeader, StatusDot } from '../components/ui';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { salesCopy } from '../i18n/salesPagesCopy';
import type { InventoryReturn, PurchaseInvoice, PurchaseInvoiceItem } from '../types/inventory';
import {
  calculateDiscountLockedCustomerReturn,
  calculateDiscountLockedSupplierReturn,
} from '../utils/financialEngine';
import { calculateInvoiceReturnEligibility } from '../utils/invoice';

export const SmartReturnsPage: React.FC = () => {
  const { locale, t } = useLocale();
  const c = useMemo(() => salesCopy(locale), [locale]);
  const {
    products,
    stockOutInvoices,
    purchaseInvoices,
    returns,
    recordCustomerReturn,
    recordSupplierReturn,
    showToast,
    refreshData,
  } = useInventory();

  // Mode: 'customer' (مبيعات) | 'supplier' (مشتريات)
  const [returnDirection, setReturnDirection] = useState<'customer' | 'supplier'>('customer');

  // Customer Return Form State
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [customerReturnQty, setCustomerReturnQty] = useState<number>(0);
  const [customerReturnCartons, setCustomerReturnCartons] = useState<number>(0);
  const [customerReturnLoosePieces, setCustomerReturnLoosePieces] = useState<number>(0);
  const [customerDisposition, setCustomerDisposition] = useState<'GOOD_RESTOCK' | 'DAMAGED_LOSS'>('GOOD_RESTOCK');
  const [customerReturnReason, setCustomerReturnReason] = useState(() => salesCopy(locale).defaultCustomerReason);
  const [customerPartyName, setCustomerPartyName] = useState(() => salesCopy(locale).defaultCashCustomerShort);
  const [editingCustomerParty, setEditingCustomerParty] = useState(false);
  const [customerSettlementMode, setCustomerSettlementMode] = useState<'credit' | 'cash'>('credit');
  const [customerNotes, setCustomerNotes] = useState('');

  // Supplier Return Form State
  const [selectedSupplierInvoiceId, setSelectedSupplierInvoiceId] = useState('');
  const [supplierProductId, setSupplierProductId] = useState('');
  const [supplierReturnQty, setSupplierReturnQty] = useState<number>(0);
  const [supplierReturnCartons, setSupplierReturnCartons] = useState<number>(0);
  const [supplierReturnLoosePieces, setSupplierReturnLoosePieces] = useState<number>(0);
  const [supplierPartyName, setSupplierPartyName] = useState('');
  const [editingSupplierParty, setEditingSupplierParty] = useState(false);
  const [supplierReturnReason, setSupplierReturnReason] = useState(() => salesCopy(locale).defaultSupplierReason);
  const [fromDamagedQuarantine, setFromDamagedQuarantine] = useState(false);
  const [supplierSettlementMode, setSupplierSettlementMode] = useState<'credit' | 'cash'>('credit');
  const [supplierNotes, setSupplierNotes] = useState('');

  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [viewReturn, setViewReturn] = useState<InventoryReturn | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    void refreshData();
  }, []);

  const selectedCustomerInvoice = useMemo(
    () =>
      stockOutInvoices.find(
        invoice => invoice.id === selectedInvoiceId || invoice.invoiceNumber === selectedInvoiceId
      ),
    [stockOutInvoices, selectedInvoiceId]
  );

  const selectedSupplierInvoice = useMemo(
    () =>
      purchaseInvoices.find(
        invoice =>
          invoice.id === selectedSupplierInvoiceId ||
          invoice.invoiceNumber === selectedSupplierInvoiceId
      ),
    [purchaseInvoices, selectedSupplierInvoiceId]
  );

  useEffect(() => {
    if (selectedCustomerInvoice) {
      const eligibility = calculateInvoiceReturnEligibility(selectedCustomerInvoice);
      if (eligibility.isFullyReturned || eligibility.totalRemainingPieces <= 0) {
        setSelectedInvoiceId('');
        setSelectedProductId('');
        setCustomerReturnQty(0);
      }
    }
  }, [selectedCustomerInvoice]);

  useEffect(() => {
    if (selectedSupplierInvoice) {
      const eligibility = calculateInvoiceReturnEligibility(selectedSupplierInvoice);
      if (eligibility.isFullyReturned || eligibility.totalRemainingPieces <= 0) {
        setSelectedSupplierInvoiceId('');
        setSupplierProductId('');
        setSupplierReturnQty(0);
      }
    }
  }, [selectedSupplierInvoice]);

  const customerProducts = useMemo(() => {
    if (!selectedCustomerInvoice) return products;
    const eligibleItemProductIds = new Set(
      selectedCustomerInvoice.items
        .filter(item => Math.max(0, item.pieces - (item.returnedQuantity || 0)) > 0)
        .map(item => item.productId)
    );
    return products.filter(product => eligibleItemProductIds.has(product.id));
  }, [products, selectedCustomerInvoice]);

  const supplierProducts = useMemo(() => {
    if (!selectedSupplierInvoice) return products;
    const eligibleItemProductIds = new Set(
      selectedSupplierInvoice.items
        .filter(item => Math.max(0, item.pieces - (item.returnedQuantity || 0)) > 0)
        .map(item => item.productId)
    );
    return products.filter(product => eligibleItemProductIds.has(product.id));
  }, [products, selectedSupplierInvoice]);

  useEffect(() => {
    if (selectedCustomerInvoice && selectedProductId) {
      const currentItem = selectedCustomerInvoice.items.find(
        it => it.productId === selectedProductId
      );
      const remaining = currentItem
        ? Math.max(0, currentItem.pieces - (currentItem.returnedQuantity || 0))
        : 0;
      if (remaining <= 0) {
        const next = selectedCustomerInvoice.items.find(
          it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
        );
        setSelectedProductId(next ? next.productId : '');
        setCustomerReturnQty(0);
      }
    }
  }, [selectedCustomerInvoice, selectedProductId]);

  useEffect(() => {
    if (selectedSupplierInvoice && supplierProductId) {
      const currentItem = selectedSupplierInvoice.items.find(
        it => it.productId === supplierProductId
      );
      const remaining = currentItem
        ? Math.max(0, currentItem.pieces - (currentItem.returnedQuantity || 0))
        : 0;
      if (remaining <= 0) {
        const next = selectedSupplierInvoice.items.find(
          it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
        );
        setSupplierProductId(next ? next.productId : '');
        setSupplierReturnQty(0);
      }
    }
  }, [selectedSupplierInvoice, supplierProductId]);

  const allCustomerInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return stockOutInvoices.map(inv => {
      const eligibility = calculateInvoiceReturnEligibility(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.customerName,
        date: inv.date,
        finalTotal: (inv as any).finalTotal ?? inv.netTotal,
        netTotal: inv.netTotal,
        totalPieces: eligibility.totalOriginalPieces,
        remainingPieces: eligibility.totalRemainingPieces,
        returnedAmount: inv.returnedAmount || 0,
        returnStatus: eligibility.returnStatus,
        isFullyReturned: eligibility.isFullyReturned,
        items: inv.items?.map(it => ({
          barcode: it.barcode,
          productName: it.productName,
          productId: it.productId,
          pieces: it.pieces,
          returnedQuantity: it.returnedQuantity || 0,
          remainingPieces: Math.max(0, it.pieces - (it.returnedQuantity || 0)),
        })),
      };
    });
  }, [stockOutInvoices]);

  const customerInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return allCustomerInvoiceOptions.filter(
      inv => !inv.isFullyReturned && (inv.remainingPieces ?? 1) > 0
    );
  }, [allCustomerInvoiceOptions]);

  const allSupplierInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return purchaseInvoices.map(inv => {
      const eligibility = calculateInvoiceReturnEligibility(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.supplierName,
        date: inv.date,
        finalTotal: (inv as any).finalTotal ?? inv.netTotal,
        netTotal: inv.netTotal,
        totalPieces: eligibility.totalOriginalPieces,
        remainingPieces: eligibility.totalRemainingPieces,
        returnedAmount: inv.returnedAmount || 0,
        returnStatus: eligibility.returnStatus,
        isFullyReturned: eligibility.isFullyReturned,
        items: inv.items?.map(it => ({
          barcode: it.barcode,
          productName: it.productName,
          productId: it.productId,
          pieces: it.pieces,
          returnedQuantity: it.returnedQuantity || 0,
          remainingPieces: Math.max(0, it.pieces - (it.returnedQuantity || 0)),
        })),
      };
    });
  }, [purchaseInvoices]);

  const supplierInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return allSupplierInvoiceOptions.filter(
      inv => !inv.isFullyReturned && (inv.remainingPieces ?? 1) > 0
    );
  }, [allSupplierInvoiceOptions]);

  // Customer historical discount-locked snapshot
  const customerHistoricalSnapshot = useMemo(() => {
    if (!selectedProductId) return null;

    const prod = products.find(p => p.id === selectedProductId);
    if (!prod) return null;

    let baseSell = prod.salePrice || prod.wholesalePrice || 0;
    let netSell = prod.salePrice || prod.wholesalePrice || 0;
    let discountPercent = 0;
    let costAtSale = prod.costPrice || 0;
    let maxReturnable = Math.max(1, customerReturnQty);
    let invoiceNum = '';
    let invoiceDiscountPerPiece = 0;
    let originalItemId = '';

    if (selectedInvoiceId) {
      const inv = stockOutInvoices.find(
        i => i.id === selectedInvoiceId || i.invoiceNumber === selectedInvoiceId
      );
      if (inv) {
        invoiceNum = inv.invoiceNumber;
        const item = inv.items.find(it => it.productId === selectedProductId);
        if (item) {
          baseSell = item.originalUnitPrice;
          netSell = item.netUnitPrice;
          discountPercent = item.discountPercentage || 0;
          invoiceDiscountPerPiece =
            item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
          costAtSale = item.unitCostAtSale ?? prod.costPrice ?? costAtSale;
          originalItemId = item.id;
          const alreadyRet = item.returnedQuantity || 0;
          maxReturnable = Math.max(0, item.pieces - alreadyRet);
        }
      }
    } else {
      const latest = [...stockOutInvoices]
        .filter(inv => inv.items.some(item => item.productId === selectedProductId))
        .filter(
          inv =>
            !customerPartyName.trim() ||
            inv.customerName.trim().toLowerCase() === customerPartyName.trim().toLowerCase()
        )
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const item = latest?.items.find(line => line.productId === selectedProductId);
      if (item) {
        invoiceNum = latest!.invoiceNumber;
        baseSell = item.originalUnitPrice;
        netSell = item.netUnitPrice;
        discountPercent = item.discountPercentage || 0;
        invoiceDiscountPerPiece =
          item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
        costAtSale = item.unitCostAtSale ?? prod.costPrice ?? costAtSale;
      }
    }

    const calc = calculateDiscountLockedCustomerReturn({
      returnedPieces: customerReturnQty,
      originalBaseUnitPrice: baseSell,
      originalNetUnitPrice: netSell,
      originalUnitCostAtSale: costAtSale,
      originalSoldPieces: maxReturnable,
      alreadyReturnedPieces: 0,
      disposition: customerDisposition,
    });

    return {
      product: prod,
      baseSell,
      netSell,
      discountPercent,
      costAtSale,
      maxReturnable,
      invoiceNum,
      invoiceDiscountPerPiece,
      effectiveDiscountPercent: baseSell > 0 ? ((baseSell - netSell) / baseSell) * 100 : 0,
      originalItemId,
      ...calc,
    };
  }, [
    selectedProductId,
    selectedInvoiceId,
    customerReturnQty,
    customerDisposition,
    customerPartyName,
    products,
    stockOutInvoices,
  ]);

  // Supplier historical discount-locked snapshot
  const supplierHistoricalSnapshot = useMemo(() => {
    if (!supplierProductId) return null;

    const prod = products.find(p => p.id === supplierProductId);
    if (!prod) return null;

    let baseBuy = prod.costPrice || 0;
    let netCost = prod.costPrice || 0;
    let discountPercent = 0;
    let maxReturnable = fromDamagedQuarantine ? prod.damagedQuantity || 0 : prod.quantity;
    let invoiceNum = '';
    let invoiceDiscountPerPiece = 0;
    let originalItemId = '';

    if (selectedSupplierInvoiceId) {
      const inv = purchaseInvoices.find(
        (i: PurchaseInvoice) =>
          i.id === selectedSupplierInvoiceId || i.invoiceNumber === selectedSupplierInvoiceId
      );
      if (inv) {
        invoiceNum = inv.invoiceNumber;
        const item = inv.items.find((it: PurchaseInvoiceItem) => it.productId === supplierProductId);
        if (item) {
          baseBuy = item.originalUnitPrice || item.unitCost;
          netCost = item.netUnitPrice;
          discountPercent = item.discountPercentage || 0;
          invoiceDiscountPerPiece =
            item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
          originalItemId = item.id;
          const alreadyRet = item.returnedQuantity || 0;
          maxReturnable = Math.max(0, item.pieces - alreadyRet);
        }
      }
    } else {
      const supplierName = supplierPartyName.trim().toLowerCase();
      const latest = [...purchaseInvoices]
        .filter(inv => inv.items.some(item => item.productId === supplierProductId))
        .filter(
          inv => !supplierName || inv.supplierName.trim().toLowerCase() === supplierName
        )
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const item = latest?.items.find(line => line.productId === supplierProductId);
      if (item) {
        invoiceNum = latest!.invoiceNumber;
        baseBuy = item.originalUnitPrice || item.unitCost;
        netCost = item.netUnitPrice;
        discountPercent = item.discountPercentage || 0;
        invoiceDiscountPerPiece =
          item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
      }
    }

    const calc = calculateDiscountLockedSupplierReturn({
      returnedPieces: supplierReturnQty,
      originalBaseUnitPrice: baseBuy,
      originalNetUnitCost: netCost,
      originalSupplierDiscountPercent: discountPercent,
      fromDamagedQuarantine,
    });

    return {
      product: prod,
      baseBuy,
      netCost,
      discountPercent,
      maxReturnable,
      invoiceNum,
      invoiceDiscountPerPiece,
      effectiveDiscountPercent: baseBuy > 0 ? ((baseBuy - netCost) / baseBuy) * 100 : 0,
      originalItemId,
      ...calc,
    };
  }, [
    supplierProductId,
    selectedSupplierInvoiceId,
    supplierReturnQty,
    fromDamagedQuarantine,
    supplierPartyName,
    products,
    purchaseInvoices,
  ]);

  const handleSubmitCustomerReturn = async () => {
    if (!selectedProductId || customerReturnQty <= 0) {
      showToast(c.pickProductError, 'error');
      return;
    }

    if (
      customerHistoricalSnapshot &&
      customerReturnQty > customerHistoricalSnapshot.maxReturnable &&
      selectedInvoiceId
    ) {
      showToast(
        c.returnQtyExceeds(customerReturnQty, customerHistoricalSnapshot.maxReturnable),
        'error'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await recordCustomerReturn({
        productId: selectedProductId,
        quantity: customerReturnQty,
        party: customerPartyName.trim() || c.defaultCashCustomerShort,
        reason: customerReturnReason.trim(),
        notes: customerNotes.trim() || undefined,
        disposition: customerDisposition === 'GOOD_RESTOCK' ? 'resaleable' : 'damaged',
        originalInvoiceId: selectedInvoiceId || undefined,
        originalItemId: customerHistoricalSnapshot?.originalItemId || undefined,
        piecesPerCarton: customerHistoricalSnapshot?.product.piecesPerCarton || 1,
        cartons: customerReturnCartons,
        loosePieces: customerReturnLoosePieces,
        settlementMode: customerSettlementMode,
      });

      if (res.success) {
        showToast(c.customerReturnSuccess, 'success');
        setCustomerNotes('');
        await refreshData();

        if (res.isFullyReturned || !selectedInvoiceId) {
          setSelectedInvoiceId('');
          setSelectedProductId('');
          setCustomerReturnQty(0);
          setCustomerReturnCartons(0);
          setCustomerReturnLoosePieces(0);
        } else {
          const updatedInv = res.invoice;
          const currentLine = updatedInv?.items?.find(
            (it: any) => it.productId === selectedProductId
          );
          const remainingLinePieces = currentLine
            ? Math.max(0, currentLine.pieces - (currentLine.returnedQuantity || 0))
            : 0;
          if (remainingLinePieces > 0) {
            setCustomerReturnQty(0);
            setCustomerReturnCartons(0);
            setCustomerReturnLoosePieces(0);
          } else {
            const nextLine = updatedInv?.items?.find(
              (it: any) => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
            );
            if (nextLine) {
              setSelectedProductId(nextLine.productId);
              setCustomerReturnQty(0);
              setCustomerReturnCartons(0);
              setCustomerReturnLoosePieces(0);
            } else {
              setSelectedInvoiceId('');
              setSelectedProductId('');
              setCustomerReturnQty(0);
              setCustomerReturnCartons(0);
              setCustomerReturnLoosePieces(0);
            }
          }
        }
      } else {
        showToast(res.error || c.returnFailed, 'error');
      }
    } catch (err: any) {
      showToast(err.message || c.genericError, 'error');
      } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitSupplierReturn = async () => {
    if (!supplierProductId || supplierReturnQty <= 0) {
      showToast(c.supplierQtyError, 'error');
      return;
    }
    if (
      supplierHistoricalSnapshot &&
      supplierReturnQty > supplierHistoricalSnapshot.maxReturnable
    ) {
      showToast(
        c.supplierReturnQtyExceeds(supplierReturnQty, supplierHistoricalSnapshot.maxReturnable),
        'error'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const prod = products.find(p => p.id === supplierProductId);
      const supplierName =
        supplierPartyName.trim() || prod?.supplierName || prod?.brand || c.defaultSupplier;

      const res = await recordSupplierReturn({
        productId: supplierProductId,
        quantity: supplierReturnQty,
        supplierName,
        reason: supplierReturnReason.trim(),
        notes: supplierNotes.trim() || undefined,
        originalInvoiceId: selectedSupplierInvoiceId || undefined,
        originalItemId: supplierHistoricalSnapshot?.originalItemId || undefined,
        piecesPerCarton: supplierHistoricalSnapshot?.product.piecesPerCarton || 1,
        cartons: supplierReturnCartons,
        loosePieces: supplierReturnLoosePieces,
        fromDamagedQuarantine,
        settlementMode: supplierSettlementMode,
      });

      if (res.success) {
        showToast(c.supplierReturnSuccess, 'success');
        setSupplierNotes('');
        await refreshData();

        if (res.isFullyReturned || !selectedSupplierInvoiceId) {
          setSelectedSupplierInvoiceId('');
          setSupplierProductId('');
          setSupplierReturnQty(0);
          setSupplierReturnCartons(0);
          setSupplierReturnLoosePieces(0);
        } else {
          const updatedInv = res.invoice;
          const currentLine = updatedInv?.items?.find(
            (it: any) => it.productId === supplierProductId
          );
          const remainingLinePieces = currentLine
            ? Math.max(0, currentLine.pieces - (currentLine.returnedQuantity || 0))
            : 0;
          if (remainingLinePieces > 0) {
            setSupplierReturnQty(0);
            setSupplierReturnCartons(0);
            setSupplierReturnLoosePieces(0);
          } else {
            const nextLine = updatedInv?.items?.find(
              (it: any) => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
            );
            if (nextLine) {
              setSupplierProductId(nextLine.productId);
              setSupplierReturnQty(0);
              setSupplierReturnCartons(0);
              setSupplierReturnLoosePieces(0);
            } else {
              setSelectedSupplierInvoiceId('');
              setSupplierProductId('');
              setSupplierReturnQty(0);
              setSupplierReturnCartons(0);
              setSupplierReturnLoosePieces(0);
            }
          }
        }
      } else {
        showToast(res.error || c.supplierReturnFailed, 'error');
      }
    } catch (err: any) {
      showToast(err.message || c.genericError, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelForm = () => {
    if (returnDirection === 'customer') {
      setSelectedInvoiceId('');
      setSelectedProductId('');
      setCustomerReturnQty(0);
      setCustomerReturnCartons(0);
      setCustomerReturnLoosePieces(0);
      setCustomerDisposition('GOOD_RESTOCK');
      setCustomerPartyName(c.defaultCashCustomerShort);
      setEditingCustomerParty(false);
      setCustomerSettlementMode('credit');
      setCustomerReturnReason(c.defaultCustomerReason);
      setCustomerNotes('');
    } else {
      setSelectedSupplierInvoiceId('');
      setSupplierProductId('');
      setSupplierReturnQty(0);
      setSupplierReturnCartons(0);
      setSupplierReturnLoosePieces(0);
      setFromDamagedQuarantine(false);
      setSupplierPartyName('');
      setEditingSupplierParty(false);
      setSupplierSettlementMode('credit');
      setSupplierReturnReason(c.defaultSupplierReason);
      setSupplierNotes('');
    }
    setShowOptionalDetails(false);
  };

  const isSales = returnDirection === 'customer';
  const packSize = isSales
    ? Math.max(1, customerHistoricalSnapshot?.product.piecesPerCarton || 1)
    : Math.max(1, supplierHistoricalSnapshot?.product.piecesPerCarton || 1);

  const activeSnapshot = isSales ? customerHistoricalSnapshot : supplierHistoricalSnapshot;
  const currentQty = isSales ? customerReturnQty : supplierReturnQty;
  const currentInvoiceId = isSales ? selectedInvoiceId : selectedSupplierInvoiceId;
  const currentProductId = isSales ? selectedProductId : supplierProductId;

  const isPrimaryDisabled = isSales
    ? isSubmitting ||
      !selectedProductId ||
      customerReturnQty <= 0 ||
      Boolean(
        selectedInvoiceId &&
          customerHistoricalSnapshot &&
          customerHistoricalSnapshot.maxReturnable <= 0
      )
    : isSubmitting ||
      !supplierProductId ||
      supplierReturnQty <= 0 ||
      Boolean(
        selectedSupplierInvoiceId &&
          supplierHistoricalSnapshot &&
          supplierHistoricalSnapshot.maxReturnable <= 0
      );

  const partyDisplayName = isSales
    ? customerPartyName.trim() || c.defaultCashCustomerShort
    : supplierPartyName.trim() || c.defaultSupplier;

  return (
    <PageContainer className="min-h-[calc(100dvh-8.5rem)] gap-6 pb-8">
      <PageHeader
        title={t('nav.returns')}
        actions={
          <div
            role="radiogroup"
            aria-label={c.returnTypeAria}
            className="inline-flex rounded-lg border border-border-default bg-surface-muted p-1"
          >
            {(
              [
                ['customer', c.modeSales],
                ['supplier', c.modePurchases],
              ] as const
            ).map(([dirKey, label]) => {
              const active = returnDirection === dirKey;
              return (
                <button
                  key={dirKey}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setReturnDirection(dirKey)}
                  className={`min-h-10 cursor-pointer rounded-md px-5 text-base font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-navy font-semibold text-text-on-dark'
                      : 'text-text-body hover:text-text-heading'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        }
      />

      {/* Single-column 720px form + conditional compact end summary */}
      <div className="flex flex-col items-start gap-6 lg:flex-row">
        <div className="w-full max-w-[720px] space-y-6 rounded-xl border border-border-default bg-surface-card p-6">
          {/* a. الفاتورة الأصلية (اختياري) */}
          <div className="space-y-2">
            <label className="flex items-baseline gap-2 text-base font-medium text-text-heading">
              <span>{c.originalInvoice}</span>
              <span className="text-sm font-normal text-text-muted">{c.optional}</span>
            </label>
            {isSales ? (
              <SearchableInvoiceSelect
                invoices={customerInvoiceOptions}
                allInvoices={allCustomerInvoiceOptions}
                selectedInvoiceId={selectedInvoiceId}
                direction="customer"
                placeholder={c.searchCustomerInvoice}
                emptyLabel={c.returnWithoutInvoice}
                onSelectInvoice={invId => {
                  setSelectedInvoiceId(invId);
                  setEditingCustomerParty(false);
                  const inv = stockOutInvoices.find(i => i.id === invId);
                  if (inv) {
                    const firstEligible =
                      inv.items.find(
                        it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
                      ) || inv.items[0];
                    if (firstEligible) {
                      setSelectedProductId(firstEligible.productId);
                    }
                    setCustomerPartyName(inv.customerName);
                    setCustomerReturnCartons(0);
                    setCustomerReturnLoosePieces(0);
                    setCustomerReturnQty(0);
                  } else {
                    setSelectedProductId('');
                  }
                }}
              />
            ) : (
              <SearchableInvoiceSelect
                invoices={supplierInvoiceOptions}
                allInvoices={allSupplierInvoiceOptions}
                selectedInvoiceId={selectedSupplierInvoiceId}
                direction="supplier"
                placeholder={c.searchSupplierInvoice}
                emptyLabel={c.freeItemPick}
                onSelectInvoice={invId => {
                  setSelectedSupplierInvoiceId(invId);
                  setEditingSupplierParty(false);
                  const inv = purchaseInvoices.find((i: PurchaseInvoice) => i.id === invId);
                  if (inv) {
                    const firstEligible =
                      inv.items.find(
                        (it: PurchaseInvoiceItem) =>
                          Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0
                      ) || inv.items[0];
                    if (firstEligible) {
                      setSupplierProductId(firstEligible.productId);
                    }
                    setSupplierPartyName(inv.supplierName);
                    setSupplierReturnCartons(0);
                    setSupplierReturnLoosePieces(0);
                    setSupplierReturnQty(0);
                  } else {
                    setSupplierProductId('');
                  }
                }}
              />
            )}
          </div>

          {/* b. الصنف * */}
          <div className="space-y-2">
            <label className="block text-base font-medium text-text-heading">{c.itemRequired}</label>
            {isSales ? (
              <SearchableProductSelect
                includeArchived
                products={customerProducts}
                selectedProductId={selectedProductId}
                onSelectProduct={p => {
                  setSelectedProductId(p.id);
                  setCustomerReturnCartons(0);
                  setCustomerReturnLoosePieces(0);
                  setCustomerReturnQty(0);
                }}
                placeholder={c.searchProduct}
                showStockInfo={true}
                showPriceInfo={true}
              />
            ) : (
              <SearchableProductSelect
                includeArchived
                products={supplierProducts}
                selectedProductId={supplierProductId}
                onSelectProduct={p => {
                  setSupplierProductId(p.id);
                  if (p.brand || p.supplierName) {
                    setSupplierPartyName(p.brand || p.supplierName || '');
                  }
                  setSupplierReturnCartons(0);
                  setSupplierReturnLoosePieces(0);
                  setSupplierReturnQty(0);
                }}
                placeholder={c.searchProduct}
                showStockInfo={true}
                showPriceInfo={true}
              />
            )}
          </div>

          {/* c. الكمية */}
          <div className="space-y-2">
            <span className="block text-base font-medium text-text-heading">{c.quantity}</span>
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid flex-1 min-w-[220px] grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="block text-sm text-text-muted">{c.cartons}</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={
                      isSales ? customerReturnCartons || '' : supplierReturnCartons || ''
                    }
                    placeholder="0"
                    onChange={e => {
                      const cartons = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      if (isSales) {
                        setCustomerReturnCartons(cartons);
                        setCustomerReturnQty(cartons * packSize + customerReturnLoosePieces);
                      } else {
                        setSupplierReturnCartons(cartons);
                        setSupplierReturnQty(cartons * packSize + supplierReturnLoosePieces);
                      }
                    }}
                    className="h-12 w-full rounded-xl border border-border-input bg-surface-card px-3 text-center text-base font-medium text-text-heading tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-sm text-text-muted">{c.pieces}</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={
                      isSales ? customerReturnLoosePieces || '' : supplierReturnLoosePieces || ''
                    }
                    placeholder="0"
                    onChange={e => {
                      const loose = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      if (isSales) {
                        setCustomerReturnLoosePieces(loose);
                        setCustomerReturnQty(customerReturnCartons * packSize + loose);
                      } else {
                        setSupplierReturnLoosePieces(loose);
                        setSupplierReturnQty(supplierReturnCartons * packSize + loose);
                      }
                    }}
                    className="h-12 w-full rounded-xl border border-border-input bg-surface-card px-3 text-center text-base font-medium text-text-heading tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                  />
                </label>
              </div>

              <div className="space-y-0.5 text-sm text-text-muted tabular-nums">
                <div>{c.totalPieces(currentQty)}</div>
                <div>{c.cartonEquals(packSize)}</div>
              </div>
            </div>
          </div>

          {/* d. العميل / المورد */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3 text-base text-text-body">
              <span>
                {isSales ? c.customerLabel : c.supplierLabel}{' '}
                <strong className="font-semibold text-text-heading">{partyDisplayName}</strong>
              </span>
              {!currentInvoiceId && (
                <button
                  type="button"
                  onClick={() =>
                    isSales
                      ? setEditingCustomerParty(prev => !prev)
                      : setEditingSupplierParty(prev => !prev)
                  }
                  className="cursor-pointer text-sm font-medium text-text-muted underline transition-colors duration-150 hover:text-text-heading"
                >
                  {(isSales ? editingCustomerParty : editingSupplierParty) ? c.done : c.change}
                </button>
              )}
            </div>

            {!currentInvoiceId && (isSales ? editingCustomerParty : editingSupplierParty) && (
              <input
                type="text"
                aria-label={isSales ? c.customerNameLabel : c.supplierNameLabel}
                value={isSales ? customerPartyName : supplierPartyName}
                onChange={e =>
                  isSales
                    ? setCustomerPartyName(e.target.value)
                    : setSupplierPartyName(e.target.value)
                }
                placeholder={isSales ? c.customerNameLabel : c.supplierNameLabel}
                className="h-12 w-full rounded-xl border border-border-input bg-surface-card px-3.5 text-base text-text-heading focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
              />
            )}
          </div>

          {/* e. حالة البضاعة */}
          <div className="space-y-2">
            <span className="block text-base font-medium text-text-heading">{c.goodsCondition}</span>
            <div
              role="radiogroup"
              aria-label={c.goodsConditionAria}
              className="grid grid-cols-2 rounded-xl border border-border-default bg-surface-muted p-1"
            >
              {(
                [
                  ['good', c.good],
                  ['damaged', c.damaged],
                ] as const
              ).map(([optKey, label]) => {
                const active = isSales
                  ? (optKey === 'good' && customerDisposition === 'GOOD_RESTOCK') ||
                    (optKey === 'damaged' && customerDisposition === 'DAMAGED_LOSS')
                  : (optKey === 'good' && !fromDamagedQuarantine) ||
                    (optKey === 'damaged' && fromDamagedQuarantine);
                return (
                  <button
                    key={optKey}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() =>
                      isSales
                        ? setCustomerDisposition(
                            optKey === 'good' ? 'GOOD_RESTOCK' : 'DAMAGED_LOSS'
                          )
                        : setFromDamagedQuarantine(optKey === 'damaged')
                    }
                    className={`min-h-11 cursor-pointer rounded-lg px-3 text-base font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-navy font-semibold text-text-on-dark'
                        : 'text-text-body hover:text-text-heading'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-text-muted">
              {isSales
                ? customerDisposition === 'GOOD_RESTOCK'
                  ? c.customerGoodHint
                  : c.customerDamagedHint
                : fromDamagedQuarantine
                  ? c.supplierDamagedHint
                  : c.supplierGoodHint}
            </p>
          </div>

          {/* f. تسوية الرصيد */}
          <div className="space-y-2">
            <span className="block text-base font-medium text-text-heading">{c.settlement}</span>
            <div
              role="radiogroup"
              aria-label={c.settlementAria}
              className="grid grid-cols-2 rounded-xl border border-border-default bg-surface-muted p-1"
            >
              {(isSales
                ? ([
                    ['credit', c.customerCredit],
                    ['cash', c.customerCash],
                  ] as const)
                : ([
                    ['credit', c.supplierCredit],
                    ['cash', c.supplierCash],
                  ] as const)
              ).map(([mode, label]) => {
                const active = isSales
                  ? customerSettlementMode === mode
                  : supplierSettlementMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() =>
                      isSales
                        ? setCustomerSettlementMode(mode)
                        : setSupplierSettlementMode(mode)
                    }
                    className={`min-h-11 cursor-pointer rounded-lg px-3 text-base font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-navy font-semibold text-text-on-dark'
                        : 'text-text-body hover:text-text-heading'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-text-muted">
              {isSales
                ? customerSettlementMode === 'credit'
                  ? c.customerCreditHint
                  : c.customerCashHint
                : supplierSettlementMode === 'credit'
                  ? c.supplierCreditHint
                  : c.supplierCashHint}
            </p>
          </div>

          {/* Collapsed Reason / Notes */}
          <div>
            <button
              type="button"
              onClick={() => setShowOptionalDetails(prev => !prev)}
              className="cursor-pointer text-sm text-text-muted transition-colors duration-150 hover:text-text-heading"
            >
              {showOptionalDetails ? c.hideReasonNotes : c.addReasonNote}
            </button>

            {showOptionalDetails && (
              <div className="mt-3 space-y-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-text-body">
                    {c.returnReason}
                  </label>
                  <input
                    type="text"
                    placeholder={c.returnReasonPlaceholder}
                    value={isSales ? customerReturnReason : supplierReturnReason}
                    onChange={e =>
                      isSales
                        ? setCustomerReturnReason(e.target.value)
                        : setSupplierReturnReason(e.target.value)
                    }
                    className="h-12 w-full rounded-xl border border-border-input bg-surface-card px-3.5 text-base text-text-heading focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                  />
                </div>
                <InvoiceNotesField
                  value={isSales ? customerNotes : supplierNotes}
                  onChange={val => (isSales ? setCustomerNotes(val) : setSupplierNotes(val))}
                />
              </div>
            )}
          </div>

          {currentInvoiceId && currentProductId && activeSnapshot?.maxReturnable === 0 && (
            <p className="rounded-lg border border-danger/30 bg-danger-bg p-3 text-center text-sm font-medium text-danger-text">
              {c.fullyReturnedWarning}
            </p>
          )}
        </div>

        {/* Historical Snapshot Card: hidden until invoice or item is selected */}
        {activeSnapshot && (
          <aside className="w-full shrink-0 rounded-xl border border-border-default bg-surface-card p-6 lg:sticky lg:top-6 lg:w-80">
            <h3 className="border-b border-border-default pb-3 text-base font-semibold text-text-heading">
              {isSales ? c.priceSummary : c.costSummary}
            </h3>

            <div className="mt-4 space-y-3 text-base">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">{c.colItem}</span>
                <span className="truncate font-semibold text-text-heading">
                  {activeSnapshot.product.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">
                  {isSales ? c.baseSellPrice : c.baseBuyPrice}
                </span>
                <span className="tabular-nums text-text-heading">
                  {(isSales
                    ? customerHistoricalSnapshot!.baseSell
                    : supplierHistoricalSnapshot!.baseBuy
                  ).toFixed(2)}{' '}
                  {c.currencyShort}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">
                  {isSales ? c.historicalDiscount : c.supplierDiscountExcluded}
                </span>
                <span className="tabular-nums text-success-text">
                  {(isSales
                    ? customerHistoricalSnapshot!.effectiveDiscountPercent
                    : supplierHistoricalSnapshot!.discountPercent
                  ).toFixed(1)}
                  %
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-border-default pt-3">
                <span className="font-semibold text-text-heading">
                  {isSales ? c.netSellUnit : c.netCostUnit}
                </span>
                <span className="font-semibold tabular-nums text-text-heading">
                  {(isSales
                    ? customerHistoricalSnapshot!.lockedNetUnitPrice
                    : supplierHistoricalSnapshot!.lockedNetUnitCost
                  ).toFixed(2)}{' '}
                  {c.currencyShort}
                </span>
              </div>
              {currentInvoiceId && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-muted">{c.maxReturn}</span>
                  <span className="font-semibold tabular-nums">
                    {activeSnapshot.maxReturnable} {c.pieceUnit}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-border-default pt-4">
              <span className="block text-sm text-text-muted">
                {isSales ? c.customerRefund : c.supplierCreditAmount}
              </span>
              <span className="mt-1 block text-[32px] font-semibold leading-tight text-text-heading tabular-nums ltr-isolate">
                {(isSales
                  ? customerHistoricalSnapshot!.totalRefundAmount
                  : supplierHistoricalSnapshot!.totalSupplierCredit
                ).toLocaleString('en-US')}{' '}
                {c.currencyShort}
              </span>
            </div>
          </aside>
        )}
      </div>

      {/* Returns History Table */}
      <section className="space-y-3 pt-2">
        <h3 className="text-lg font-semibold text-text-heading">{c.returnsHistory}</h3>
        <DataGrid
          gridId="sales-returns"
          rows={returns}
          columns={
            [
              {
                id: 'id',
                header: c.returnId,
                width: 145,
                stickyStart: true,
                accessorFn: r => r.id,
                cell: r => (
                  <span className="font-semibold text-text-heading ltr-isolate">{r.id}</span>
                ),
              },
              {
                id: 'direction',
                header: c.returnType,
                width: 140,
                accessorFn: r => (r.direction === 'customer' ? c.customerReturn : c.supplierReturn),
                cell: r =>
                  r.direction === 'customer' ? (
                    <StatusDot tone="success" label={c.customerReturn} />
                  ) : (
                    <StatusDot tone="neutral" label={c.supplierReturn} />
                  ),
              },
              {
                id: 'party',
                header: c.party,
                width: 165,
                accessorFn: r => r.party,
              },
              {
                id: 'productName',
                header: c.colItem,
                width: 200,
                accessorFn: r => r.productName,
              },
              {
                id: 'quantity',
                header: c.colQty,
                width: 90,
                numeric: true,
                defaultHidden: true,
                accessorFn: r => r.quantity,
                footerAggregate: 'sum',
              },
              {
                id: 'rate',
                header: c.unitPriceCol,
                width: 120,
                numeric: true,
                defaultHidden: true,
                accessorFn: r => r.netRefundUnitRate || 0,
                cell: r => (r.netRefundUnitRate || 0).toFixed(2),
              },
              {
                id: 'total',
                header: c.totalCol,
                width: 120,
                numeric: true,
                accessorFn: r => r.totalRefundAmount || 0,
                footerAggregate: 'sum',
                cell: r =>
                  (r.totalRefundAmount || 0).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }),
              },
              {
                id: 'disposition',
                header: c.colStatus,
                width: 95,
                accessorFn: r => (r.disposition === 'damaged' ? c.conditionBad : c.conditionOk),
                cell: r =>
                  r.disposition === 'damaged' ? (
                    <StatusDot tone="danger" label={c.conditionBad} />
                  ) : (
                    <StatusDot tone="success" label={c.conditionOk} />
                  ),
              },
            ] as Array<DataGridColumn<(typeof returns)[number]>>
          }
          getRowId={r => r.id}
          onRowClick={r => setViewReturn(r)}
          summaryText={c.returnsSummary(returns.length.toLocaleString('en-US'))}
        />
      </section>

      {/* Sticky Bottom Actions Bar */}
      <footer className="sticky bottom-16 z-30 mt-auto flex items-center justify-end gap-3 rounded-xl border border-border-default bg-surface-card p-6 shadow-top md:bottom-2">
        <Button type="button" variant="ghost" size="md" onClick={handleCancelForm}>
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={isSales ? handleSubmitCustomerReturn : handleSubmitSupplierReturn}
          isLoading={isSubmitting}
          disabled={isPrimaryDisabled}
        >
          {isSales ? c.confirmCustomerReturn : c.confirmSupplierReturn}
        </Button>
      </footer>

      {viewReturn && (
        <InvoiceViewModal
          invoice={{
            type: viewReturn.direction === 'customer' ? 'customer_return' : 'supplier_return',
            data: viewReturn,
          }}
          onClose={() => setViewReturn(null)}
        />
      )}
    </PageContainer>
  );
};
