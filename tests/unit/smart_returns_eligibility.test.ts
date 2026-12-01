/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryRepository } from '../../server/storage';
import { calculateInvoiceReturnEligibility } from '../../src/utils/invoice';

describe('Smart Returns: Automatic Removal of Fully Returned Invoices & Line-Level Eligibility', () => {
  beforeEach(() => {
    InventoryRepository.resetToInitialData();
  });

  // ==========================================================================
  // SCENARIO 1: FULL RETURN HIDES INVOICE & PREVENTS DUPLICATE RETURNS
  // ==========================================================================
  test('Full return: invoice disappears from eligible search and duplicate returns are rejected', () => {
    // 1. Create product and dispatch sales invoice with 60 pieces
    const product = InventoryRepository.createProduct(
      { name: 'شاي العروسة 250 جم', code: 'SKU-TEA-60', quantity: 100, costPrice: 20, salePrice: 25 },
      'admin'
    ).product!;

    const createRes = InventoryRepository.createStockOutInvoice({
      invoiceNumber: 'INV-OUT-FULL-RET',
      customerName: 'سوبر ماركت النور',
      items: [
        {
          productId: product.id,
          pieces: 60,
          originalUnitPrice: 25,
          unitPrice: 25,
        },
      ],
      performedBy: 'الكاشير',
    });
    assert.equal(createRes.success, true);
    const invoice = createRes.invoice!;

    // 2. Before return, invoice must appear in eligible list
    let eligibleList = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-FULL-RET');
    assert.equal(eligibleList.length, 1);
    assert.equal(eligibleList[0].id, invoice.id);
    assert.equal(eligibleList[0].isFullyReturned, false);
    assert.equal(eligibleList[0].remainingReturnablePieces, 60);

    // 3. Process a full return of 60 pieces
    const returnRes = InventoryRepository.recordCustomerReturn({
      productId: product.id,
      quantity: 60,
      originalInvoiceId: invoice.id,
      party: 'سوبر ماركت النور',
      reason: 'إرجاع كامل الفاتورة',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(returnRes.success, true);
    assert.equal(returnRes.isFullyReturned, true);
    assert.equal(returnRes.returnStatus, 'fully_returned');
    assert.equal(returnRes.remainingReturnablePieces, 0);

    // 4. Invoice must automatically disappear from eligible search results
    eligibleList = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-FULL-RET');
    assert.equal(eligibleList.length, 0);

    // Also verify checkInvoiceReturnEligibility returns not eligible
    const checkRes = InventoryRepository.checkInvoiceReturnEligibility(invoice.id, 'customer');
    assert.equal(checkRes.isEligible, false);
    assert.equal(checkRes.isFullyReturned, true);
    assert.equal(checkRes.remainingPieces, 0);

    // 5. Backend must reject any duplicate return attempt
    const dupRes = InventoryRepository.recordCustomerReturn({
      productId: product.id,
      quantity: 1,
      originalInvoiceId: invoice.id,
      party: 'سوبر ماركت النور',
      reason: 'محاولة إرجاع مكررة',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(dupRes.success, false);
    assert.match(dupRes.error!, /بالكامل مسبقاً/);
  });

  // ==========================================================================
  // SCENARIO 2: PARTIAL RETURN RETAINS INVOICE WITH ACCURATE REMAINING QUANTITY
  // ==========================================================================
  test('Partial return: invoice remains eligible with updated remaining quantity until fully depleted', () => {
    // 1. Create product and dispatch sales invoice with 50 pieces
    const product = InventoryRepository.createProduct(
      { name: 'بسكويت لوكس سادة', code: 'SKU-BISCUIT-50', quantity: 100, costPrice: 5, salePrice: 8 },
      'admin'
    ).product!;

    const createRes = InventoryRepository.createStockOutInvoice({
      invoiceNumber: 'INV-OUT-PARTIAL-50',
      customerName: 'كشك الأمانة',
      items: [
        {
          productId: product.id,
          pieces: 50,
          originalUnitPrice: 8,
          unitPrice: 8,
        },
      ],
      performedBy: 'الكاشير',
    });
    const invoice = createRes.invoice!;

    // 2. Return 20 pieces (partial return)
    const ret1 = InventoryRepository.recordCustomerReturn({
      productId: product.id,
      quantity: 20,
      originalInvoiceId: invoice.id,
      party: 'كشك الأمانة',
      reason: 'مرتجع جزئي أول',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(ret1.success, true);
    assert.equal(ret1.isFullyReturned, false);
    assert.equal(ret1.returnStatus, 'partially_returned');
    assert.equal(ret1.remainingReturnablePieces, 30);

    // 3. Invoice must STILL be present in search dropdown
    let eligibleList = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-PARTIAL-50');
    assert.equal(eligibleList.length, 1);
    assert.equal(eligibleList[0].remainingReturnablePieces, 30);
    assert.equal(eligibleList[0].returnStatus, 'partially_returned');

    // 4. Attempting to return more than remaining 30 pieces must fail
    const overRet = InventoryRepository.recordCustomerReturn({
      productId: product.id,
      quantity: 35,
      originalInvoiceId: invoice.id,
      party: 'كشك الأمانة',
      reason: 'كمية زائدة عن المتبقي',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(overRet.success, false);
    assert.match(overRet.error!, /تتجاوز الكمية المتبقية القابلة للإرجاع/);

    // 5. Return remaining 30 pieces to fully deplete the invoice
    const ret2 = InventoryRepository.recordCustomerReturn({
      productId: product.id,
      quantity: 30,
      originalInvoiceId: invoice.id,
      party: 'كشك الأمانة',
      reason: 'استكمال إرجاع باقي الفاتورة',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(ret2.success, true);
    assert.equal(ret2.isFullyReturned, true);
    assert.equal(ret2.returnStatus, 'fully_returned');
    assert.equal(ret2.remainingReturnablePieces, 0);

    // 6. Invoice must now be removed from eligible search results
    eligibleList = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-PARTIAL-50');
    assert.equal(eligibleList.length, 0);
  });

  // ==========================================================================
  // SCENARIO 3: MULTI-LINE INVOICE WITH MIXED LINES
  // ==========================================================================
  test('Multi-line invoice: fully returned lines become ineligible while partially returned lines remain available', () => {
    // Original invoice:
    // Product A: 20 pcs
    // Product B: 15 pcs
    // Product C: 25 pcs
    const prodA = InventoryRepository.createProduct({ name: 'صنف أ', code: 'SKU-A', quantity: 50, costPrice: 10, salePrice: 15 }, 'admin').product!;
    const prodB = InventoryRepository.createProduct({ name: 'صنف ب', code: 'SKU-B', quantity: 50, costPrice: 20, salePrice: 30 }, 'admin').product!;
    const prodC = InventoryRepository.createProduct({ name: 'صنف ج', code: 'SKU-C', quantity: 50, costPrice: 30, salePrice: 45 }, 'admin').product!;

    const createRes = InventoryRepository.createStockOutInvoice({
      invoiceNumber: 'INV-OUT-MULTI-LINE',
      customerName: 'هايبر ماركت الباشا',
      items: [
        { productId: prodA.id, pieces: 20, originalUnitPrice: 15, unitPrice: 15 },
        { productId: prodB.id, pieces: 15, originalUnitPrice: 30, unitPrice: 30 },
        { productId: prodC.id, pieces: 25, originalUnitPrice: 45, unitPrice: 45 },
      ],
      performedBy: 'الكاشير',
    });
    const invoice = createRes.invoice!;

    // Return:
    // Product A: 20 (Full)
    // Product B: 5  (Partial - 10 remaining)
    // Product C: 25 (Full)
    const retA = InventoryRepository.recordCustomerReturn({
      productId: prodA.id,
      quantity: 20,
      originalInvoiceId: invoice.id,
      party: 'هايبر ماركت الباشا',
      reason: 'مرتجع صنف أ بالكامل',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retA.success, true);

    const retB = InventoryRepository.recordCustomerReturn({
      productId: prodB.id,
      quantity: 5,
      originalInvoiceId: invoice.id,
      party: 'هايبر ماركت الباشا',
      reason: 'مرتجع صنف ب جزئي',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retB.success, true);

    const retC = InventoryRepository.recordCustomerReturn({
      productId: prodC.id,
      quantity: 25,
      originalInvoiceId: invoice.id,
      party: 'هايبر ماركت الباشا',
      reason: 'مرتجع صنف ج بالكامل',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retC.success, true);

    // Calculate line-level eligibility on refreshed invoice
    const refreshed = InventoryRepository.getStockOutInvoiceById(invoice.id)!;
    const eligibility = calculateInvoiceReturnEligibility(refreshed);

    assert.equal(eligibility.isFullyReturned, false);
    assert.equal(eligibility.isEligibleForReturn, true);
    assert.equal(eligibility.totalOriginalPieces, 60);
    assert.equal(eligibility.totalReturnedPieces, 50);
    assert.equal(eligibility.totalRemainingPieces, 10);

    const lineA = eligibility.items.find(it => it.productId === prodA.id)!;
    assert.equal(lineA.isFullyReturned, true);
    assert.equal(lineA.remainingPieces, 0);

    const lineB = eligibility.items.find(it => it.productId === prodB.id)!;
    assert.equal(lineB.isFullyReturned, false);
    assert.equal(lineB.remainingPieces, 10);

    const lineC = eligibility.items.find(it => it.productId === prodC.id)!;
    assert.equal(lineC.isFullyReturned, true);
    assert.equal(lineC.remainingPieces, 0);

    // Attempting return on depleted Product A or Product C must be rejected
    const retADup = InventoryRepository.recordCustomerReturn({
      productId: prodA.id,
      quantity: 1,
      originalInvoiceId: invoice.id,
      party: 'هايبر ماركت الباشا',
      reason: 'محاولة أخرى لصنف أ',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retADup.success, false);
    assert.match(retADup.error!, /تم إرجاع كامل كمية هذا الصنف/);

    // Return remaining 10 pieces on Product B -> Invoice fully departs from search
    const retBFinal = InventoryRepository.recordCustomerReturn({
      productId: prodB.id,
      quantity: 10,
      originalInvoiceId: invoice.id,
      party: 'هايبر ماركت الباشا',
      reason: 'إرجاع متبقي صنف ب',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retBFinal.success, true);
    assert.equal(retBFinal.isFullyReturned, true);

    const finalSearch = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-MULTI-LINE');
    assert.equal(finalSearch.length, 0);
  });

  // ==========================================================================
  // SCENARIO 4: SUPPLIER RETURN (PURCHASE INVOICE) LIFECYCLE
  // ==========================================================================
  test('Supplier return: purchase invoice eligibility updates accurately and hides when fully returned', () => {
    const prod = InventoryRepository.createProduct(
      { name: 'زيت ذرة كريستال 1 لتر', code: 'SKU-OIL-1L', quantity: 20, costPrice: 70, salePrice: 85 },
      'admin'
    ).product!;

    const createRes = InventoryRepository.createPurchaseInvoice({
      invoiceNumber: 'PINV-CRYSTAL-50',
      supplierName: 'شركة أرما للزيوت',
      items: [
        {
          productId: prod.id,
          pieces: 50,
          originalUnitPrice: 70,
          unitCost: 70,
        },
      ],
      performedBy: 'مسؤول المشتريات',
    });
    assert.equal(createRes.success, true);
    const invoice = createRes.invoice!;

    // 1. Initial search: should appear with 50 remaining pieces
    let eligibleSuppList = InventoryRepository.getEligibleSupplierReturnInvoices('PINV-CRYSTAL-50');
    assert.equal(eligibleSuppList.length, 1);
    assert.equal(eligibleSuppList[0].remainingReturnablePieces, 50);

    // 2. Return 20 pieces to supplier (damaged quarantine)
    const ret1 = InventoryRepository.recordSupplierReturn({
      productId: prod.id,
      quantity: 20,
      supplierName: 'شركة أرما للزيوت',
      originalInvoiceId: invoice.id,
      reason: 'توالف نقل معيبة',
      performedBy: 'مسؤول المشتريات',
    });
    assert.equal(ret1.success, true);
    assert.equal(ret1.isFullyReturned, false);
    assert.equal(ret1.remainingReturnablePieces, 30);

    // 3. Invoice remains in search with 30 remaining
    eligibleSuppList = InventoryRepository.getEligibleSupplierReturnInvoices('PINV-CRYSTAL-50');
    assert.equal(eligibleSuppList.length, 1);
    assert.equal(eligibleSuppList[0].remainingReturnablePieces, 30);

    // 4. Return remaining 30 pieces
    const ret2 = InventoryRepository.recordSupplierReturn({
      productId: prod.id,
      quantity: 30,
      supplierName: 'شركة أرما للزيوت',
      originalInvoiceId: invoice.id,
      reason: 'استرجاع متبقي الفاتورة للشركة',
      performedBy: 'مسؤول المشتريات',
    });
    assert.equal(ret2.success, true);
    assert.equal(ret2.isFullyReturned, true);
    assert.equal(ret2.remainingReturnablePieces, 0);

    // 5. Must disappear from supplier return search
    eligibleSuppList = InventoryRepository.getEligibleSupplierReturnInvoices('PINV-CRYSTAL-50');
    assert.equal(eligibleSuppList.length, 0);

    // 6. Duplicate supplier return rejected
    const dupSupp = InventoryRepository.recordSupplierReturn({
      productId: prod.id,
      quantity: 1,
      supplierName: 'شركة أرما للزيوت',
      originalInvoiceId: invoice.id,
      reason: 'تكرار خاطئ',
      performedBy: 'مسؤول المشتريات',
    });
    assert.equal(dupSupp.success, false);
    assert.match(dupSupp.error!, /بالكامل مسبقاً/);
  });

  // ==========================================================================
  // SCENARIO 5: DELETING A RETURN RESTORES INVOICE ELIGIBILITY
  // ==========================================================================
  test('Deleting a return restores invoice eligibility and returns it to search results', () => {
    const prod = InventoryRepository.createProduct(
      { name: 'تونة صن شاين قطعة واحدة', code: 'SKU-TUNA-SUN', quantity: 50, costPrice: 40, salePrice: 50 },
      'admin'
    ).product!;

    const createRes = InventoryRepository.createStockOutInvoice({
      invoiceNumber: 'INV-OUT-TUNA-RESTORE',
      customerName: 'ماركت الفردوس',
      items: [{ productId: prod.id, pieces: 30, originalUnitPrice: 50, unitPrice: 50 }],
      performedBy: 'الكاشير',
    });
    const invoice = createRes.invoice!;

    // Full return of 30 pieces
    const retRes = InventoryRepository.recordCustomerReturn({
      productId: prod.id,
      quantity: 30,
      originalInvoiceId: invoice.id,
      party: 'ماركت الفردوس',
      reason: 'إرجاع تجريبي للإلغاء',
      disposition: 'resaleable',
      performedBy: 'الكاشير',
    });
    assert.equal(retRes.success, true);
    assert.equal(retRes.isFullyReturned, true);

    // Invoice disappeared from search
    let eligible = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-TUNA-RESTORE');
    assert.equal(eligible.length, 0);

    // Now delete / cancel the return
    const delRes = InventoryRepository.deleteReturn(retRes.returnRecord!.id, 'admin');
    assert.equal(delRes.success, true);

    // Invoice MUST reappear in search results with 30 returnable pieces!
    eligible = InventoryRepository.getEligibleCustomerReturnInvoices('INV-OUT-TUNA-RESTORE');
    assert.equal(eligible.length, 1);
    assert.equal(eligible[0].remainingReturnablePieces, 30);
    assert.equal(eligible[0].isFullyReturned, false);
    assert.equal(eligible[0].returnStatus, 'not_returned');
  });
});
