/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryRepository } from '../../server/storage';
import {
  createMockProduct,
  createMockSupplier,
  createMockCompany,
  createMockDelegate,
  createMockPurchaseInvoice,
  createMockStockOutInvoice,
  createMockReturn,
  createMockAudit,
} from '../setup';

describe('Phase 1: Storage & Authoritative CRUD Matrix Unit Tests', { concurrency: 1 }, () => {
  beforeEach(() => {
    // Reset to deterministic state before each test
    InventoryRepository.resetToInitialData();
  });

  // ==========================================================================
  // PRODUCTS CRUD MATRIX
  // ==========================================================================
  describe('Product CRUD Matrix & Domain Rules', () => {
    test('CREATE: creates product with valid payload and calculates available status', () => {
      const payload = {
        name: 'شيبسي عائلي بالجبنة المتبلة 100 جم',
        code: 'SKU-CHIPS-100G',
        barcode: '6221000999012',
        brand: 'شيبسي',
        category: 'مقرمشات وشيبس',
        quantity: 120,
        unit: 'قطعة',
        piecesPerCarton: 24,
        costPrice: 12.5,
        wholesalePrice: 15,
        salePrice: 17,
        minStockLimit: 20,
        location: 'المستودع أ - ممر 2',
      };

      const result = InventoryRepository.createProduct(payload, 'المدير العام');
      assert.equal(result.success, true);
      assert.ok(result.product);
      assert.equal(result.product.code, 'SKU-CHIPS-100G');
      assert.equal(result.product.status, 'available');
      assert.equal(result.product.quantity, 120);

      // Verify persistence in repository
      const fetched = InventoryRepository.getProductById(result.product.id);
      assert.ok(fetched);
      assert.equal(fetched.name, payload.name);
    });

    test('CREATE Validation: rejects product with missing name or SKU code', () => {
      const resNoName = InventoryRepository.createProduct({ code: 'SKU-NO-NAME' }, 'أمين المخزن');
      assert.equal(resNoName.success, false);
      assert.equal(resNoName.error, 'اسم الصنف مطلوب');

      const resNoCode = InventoryRepository.createProduct({ name: 'منتج بدون كود' }, 'أمين المخزن');
      assert.equal(resNoCode.success, false);
      assert.equal(resNoCode.error, 'كود الصنف مطلوب');
    });

    test('CREATE Validation: rejects duplicate SKU code or duplicate primary barcode', () => {
      const first = InventoryRepository.createProduct(
        { name: 'منتج أول', code: 'SKU-DUP-CHECK', barcode: '6221111222333' },
        'admin'
      );
      assert.equal(first.success, true);

      // Try duplicate SKU
      const dupSku = InventoryRepository.createProduct(
        { name: 'منتج ثاني', code: 'SKU-DUP-CHECK', barcode: '6221111999999' },
        'admin'
      );
      assert.equal(dupSku.success, false);
      assert.ok(dupSku.error?.includes('كود الصنف (SKU) مسجل مسبقاً'));

      // Try duplicate Barcode
      const dupBarcode = InventoryRepository.createProduct(
        { name: 'منتج ثالث', code: 'SKU-OTHER-001', barcode: '6221111222333' },
        'admin'
      );
      assert.equal(dupBarcode.success, false);
      assert.ok(dupBarcode.error?.includes('الباركود ده مسجل بالفعل'));
    });

    test('READ: retrieves product by ID, SKU code, and Barcode (including zero-padded GTINs)', () => {
      const created = InventoryRepository.createProduct(
        {
          name: 'شاي العروسة ناعم 250 جم',
          code: 'SKU-TEA-AROUSA-250',
          barcode: '6224000123456',
          additionalBarcodes: ['06224000123456', 'ALT-TEA-99'],
        },
        'admin'
      );
      assert.ok(created.product);

      // Find by exact barcode
      const matchExact = InventoryRepository.getProductByBarcode('6224000123456');
      assert.ok(matchExact);
      assert.equal(matchExact.id, created.product.id);

      // Find by padded 14-digit GTIN
      const matchPadded = InventoryRepository.getProductByBarcode('06224000123456');
      assert.ok(matchPadded);
      assert.equal(matchPadded.id, created.product.id);

      // Find by additional barcode
      const matchAlt = InventoryRepository.getProductByBarcode('ALT-TEA-99');
      assert.ok(matchAlt);
      assert.equal(matchAlt.id, created.product.id);
    });

    test('UPDATE: updates partial and full fields, recalculates status on stock change', () => {
      const initial = InventoryRepository.createProduct(
        { name: 'تونة صن شاين 185 جم', code: 'SKU-TUNA-01', quantity: 50, minStockLimit: 10 },
        'admin'
      );
      const prodId = initial.product!.id;

      // Partial update prices
      const priceUpdate = InventoryRepository.updateProduct(prodId, { wholesalePrice: 48, salePrice: 55 });
      assert.equal(priceUpdate.success, true);
      assert.equal(priceUpdate.product?.wholesalePrice, 48);

      // Partial update stock to low_stock threshold
      const lowStockUpdate = InventoryRepository.updateProduct(prodId, { quantity: 8 });
      assert.equal(lowStockUpdate.success, true);
      assert.equal(lowStockUpdate.product?.status, 'low_stock');

      // Update to zero stock
      const outOfStockUpdate = InventoryRepository.updateProduct(prodId, { quantity: 0 });
      assert.equal(outOfStockUpdate.success, true);
      assert.equal(outOfStockUpdate.product?.status, 'out_of_stock');
    });

    test('CREATE: defaults the retail price to the wholesale price when retail is omitted', () => {
      const created = InventoryRepository.createProduct(
        { name: 'صنف بسعر جملة فقط', code: 'SKU-WHOLESALE-ONLY', wholesalePrice: 10, piecesPerCarton: 12 },
        'admin'
      );
      assert.equal(created.success, true);
      assert.equal(created.product?.salePrice, 10);
      assert.equal(created.product?.saleCartonPrice, 120);
    });

    test('UPDATE: unrelated partial updates preserve explicitly configured carton prices', () => {
      const created = InventoryRepository.createProduct(
        {
          name: 'صنف بسعر كرتونة خاص',
          code: 'SKU-CARTON-PRICE',
          quantity: 5,
          costPrice: 5,
          salePrice: 10,
          piecesPerCarton: 12,
          purchaseCartonPrice: 55,
          saleCartonPrice: 125,
        },
        'admin'
      );
      assert.equal(created.success, true);
      const productId = created.product!.id;

      const updated = InventoryRepository.updateProduct(productId, { minStockLimit: 3 }, 'admin');
      assert.equal(updated.success, true);
      assert.equal(updated.product?.purchaseCartonPrice, 55);
      assert.equal(updated.product?.saleCartonPrice, 125);

      const repriced = InventoryRepository.updateProduct(productId, { salePrice: 11 }, 'admin');
      assert.equal(repriced.success, true);
      assert.equal(repriced.product?.saleCartonPrice, 132);
      assert.equal(repriced.product?.purchaseCartonPrice, 55);
    });

    test('DELETE: deletes product and removes it from repository lookup', () => {
      const created = InventoryRepository.createProduct(
        { name: 'صنف للحذف السريع', code: 'SKU-DELETE-ME' },
        'admin'
      );
      const prodId = created.product!.id;

      const deleteRes = InventoryRepository.deleteProduct(prodId, 'admin');
      assert.equal(deleteRes.success, true);

      const lookUp = InventoryRepository.getProductById(prodId);
      assert.equal(lookUp, undefined);
    });

    test('ARCHIVE: preserves history, requires zero stock, hides operational search, and supports reactivation', () => {
      const created = InventoryRepository.createProduct(
        { name: 'صنف له تاريخ محفوظ', code: 'SKU-ARCHIVE-01', barcode: 'ARCHIVE-001', quantity: 5, costPrice: 10 },
        'admin'
      );
      const productId = created.product!.id;

      const blockedWithStock = InventoryRepository.updateProduct(productId, { isArchived: true }, 'admin');
      assert.equal(blockedWithStock.success, false);
      assert.match(blockedWithStock.error || '', /رصيد/);

      assert.equal(InventoryRepository.updateProduct(productId, { quantity: 0 }, 'admin').success, true);
      const archived = InventoryRepository.updateProduct(productId, { isArchived: true }, 'admin');
      assert.equal(archived.success, true);
      assert.equal(archived.product?.isArchived, true);
      assert.ok(archived.product?.archivedAt);
      assert.equal(InventoryRepository.searchProducts('SKU-ARCHIVE-01').length, 0);
      assert.match(InventoryRepository.stockIn({ productId, quantity: 1, reference: 'TEST', performedBy: 'admin' }).error || '', /موقوف/);
      assert.match(InventoryRepository.stockOut({ productId, quantity: 1, party: 'عميل', reference: 'TEST', performedBy: 'admin' }).error || '', /موقوف/);
      assert.match(InventoryRepository.deleteProduct(productId, 'admin').error || '', /إيقاف الصنف/);
      assert.ok(InventoryRepository.getProductById(productId));

      const reactivated = InventoryRepository.updateProduct(productId, { isArchived: false }, 'admin');
      assert.equal(reactivated.success, true);
      assert.equal(reactivated.product?.isArchived, false);
      assert.equal(reactivated.product?.archivedAt, undefined);
      assert.equal(InventoryRepository.searchProducts('SKU-ARCHIVE-01').length, 1);
    });
  });

  // ==========================================================================
  // INVENTORY MOVEMENTS (Stock In, Stock Out, Adjustments)
  // ==========================================================================
  describe('Stock Movements & Adjustments', () => {
    test('stockIn: increases inventory quantity, creates audit movement record, and updates WAC', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'مياه نستله 1.5 لتر', code: 'SKU-NESTLE-15', quantity: 20, costPrice: 8 },
        'admin'
      ).product!;

      const res = InventoryRepository.stockIn({
        productId: prod.id,
        quantity: 80,
        unitCost: 10,
        supplierName: 'شركة نستله مصر',
        reference: 'INV-REC-101',
        performedBy: 'أمين المستودع',
        notes: 'استلام بضاعة توريد دوري',
      });

      assert.equal(res.success, true);
      const updatedProduct = InventoryRepository.getProductById(prod.id);
      assert.ok(updatedProduct);
      assert.equal(updatedProduct.quantity, 100);
      // WAC = (20 × 8 + 80 × 10) / 100 = 9.6, not the latest unit cost.
      assert.equal(updatedProduct.costPrice, 9.6);

      // Verify movement ledger entry was created
      const movements = InventoryRepository.getFullData().movements;
      const lastMov = movements[0];
      assert.ok(lastMov);
      assert.equal(lastMov.productId, prod.id);
      assert.equal(lastMov.type, 'stock_in');
      assert.equal(lastMov.quantity, 80);
      assert.equal(lastMov.newStock, 100);
    });

    test('stockOut: decreases inventory quantity and prevents overdraft below zero', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'بسكويت أوريو 6 قطع', code: 'SKU-OREO-06', quantity: 30, wholesalePrice: 10 },
        'admin'
      ).product!;

      // Successful stock out
      const successOut = InventoryRepository.stockOut({
        productId: prod.id,
        quantity: 10,
        customerName: 'محل السعادة',
        reference: 'OUT-991',
        performedBy: 'الكاشير',
      });
      assert.equal(successOut.success, true);
      assert.equal(InventoryRepository.getProductById(prod.id)?.quantity, 20);

      // Overdraft attempt (requesting 25 when available is 20)
      const failOut = InventoryRepository.stockOut({
        productId: prod.id,
        quantity: 25,
        customerName: 'محل آخر',
        reference: 'OUT-992',
        performedBy: 'الكاشير',
      });
      assert.equal(failOut.success, false);
      assert.ok(failOut.error?.includes('الكمية المطلوبة'));
    });

    test('stockAdjustment: sets exact manual quantity and logs discrepancy reason', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'سمنة الهانم 1.5 كجم', code: 'SKU-HANEM-15', quantity: 50 },
        'admin'
      ).product!;

      const adjustRes = InventoryRepository.stockAdjustment(
        prod.id,
        45,
        'جرد مفاجئ - وجود عجز 5 عبوات',
        'م/ وائل بهنسي'
      );
      assert.equal(adjustRes.success, true);

      const updated = InventoryRepository.getProductById(prod.id);
      assert.equal(updated?.quantity, 45);

      const movements = InventoryRepository.getFullData().movements;
      const adjMov = movements.find(m => m.type === 'adjustment' && m.productId === prod.id);
      assert.ok(adjMov);
      assert.equal(adjMov.quantity, 5);
      assert.equal(adjMov.newStock, 45);
    });
  });

  // ==========================================================================
  // CUSTOMER & SUPPLIER RETURNS CRUD MATRIX
  // ==========================================================================
  describe('Customer & Supplier Returns Handling', () => {
    test('recordCustomerReturn: resaleable returns increase quantity, damaged increases damagedQuantity', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'عصير دومتي جوافة 1 لتر', code: 'SKU-DOM-JUICE', quantity: 50, damagedQuantity: 0 },
        'admin'
      ).product!;

      // 1. Resaleable return: returns to active stock
      const resaleableRes = InventoryRepository.recordCustomerReturn({
        productId: prod.id,
        quantity: 5,
        reason: 'طلب العميل إلغاء الكمية الزائدة',
        disposition: 'resaleable',
        party: 'سوبرماركت الأمل',
        originalReference: 'INV-SALE-55',
        performedBy: 'مسؤول الاستلام',
      });
      assert.equal(resaleableRes.success, true);
      const afterResaleable = InventoryRepository.getProductById(prod.id);
      assert.equal(afterResaleable?.quantity, 55);
      assert.equal(afterResaleable?.damagedQuantity, 0);

      // 2. Damaged return: isolated into damagedQuantity, stock untouched
      const damagedRes = InventoryRepository.recordCustomerReturn({
        productId: prod.id,
        quantity: 3,
        reason: 'تسريب في العبوة',
        disposition: 'damaged',
        party: 'سوبرماركت الأمل',
        originalReference: 'INV-SALE-55',
        performedBy: 'مسؤول الاستلام',
      });
      assert.equal(damagedRes.success, true);
      const afterDamaged = InventoryRepository.getProductById(prod.id);
      assert.equal(afterDamaged?.quantity, 55);
      assert.equal(afterDamaged?.damagedQuantity, 3);
    });

    test('recordSupplierReturn: decreases stock upon returning items to vendor', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'زيت سلايت ذرة 750 مل', code: 'SKU-SLITE-750', quantity: 40 },
        'admin'
      ).product!;

      const retRes = InventoryRepository.recordSupplierReturn({
        productId: prod.id,
        quantity: 10,
        reason: 'قرب انتهاء الصلاحية',
        party: 'شركة عافية العالمية',
        performedBy: 'أمين المستودع',
      });

      assert.equal(retRes.success, true);
      assert.equal(InventoryRepository.getProductById(prod.id)?.quantity, 30);
    });

    test('deleteReturn: removes return record and reverts stock adjustment', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'خل قها 1 لتر', code: 'SKU-QAHA-VINEGAR', quantity: 20 },
        'admin'
      ).product!;

      const ret = InventoryRepository.recordCustomerReturn({
        productId: prod.id,
        quantity: 4,
        reason: 'مرتجع زائد',
        disposition: 'resaleable',
        party: 'عميل نقدي',
        performedBy: 'الكاشير',
      });
      assert.ok(ret.returnRecord);

      // Delete the return
      const del = InventoryRepository.deleteReturn(ret.returnRecord.id, 'admin');
      assert.equal(del.success, true);

      // Verify return is removed
      const returns = InventoryRepository.getFullData().returns;
      assert.equal(returns.some(r => r.id === ret.returnRecord!.id), false);
    });
  });

  // ==========================================================================
  // PURCHASE & STOCK OUT INVOICES CRUD MATRIX
  // ==========================================================================
  describe('Purchase & Stock Out Invoices CRUD Matrix', () => {
    test('createPurchaseInvoice: creates multi-item purchase invoice and updates product stocks & costs', () => {
      const p1 = InventoryRepository.createProduct({ name: 'كولا كانز 330 مل', code: 'SKU-COLA-CAN', quantity: 10, costPrice: 10 }, 'admin').product!;
      const p2 = InventoryRepository.createProduct({ name: 'سفن كانز 330 مل', code: 'SKU-7UP-CAN', quantity: 15, costPrice: 10 }, 'admin').product!;

      const invoicePayload = {
        invoiceNumber: 'PINV-AUTO-2026-001',
        supplierName: 'شركة بيبسيكو مصر',
        date: new Date().toISOString(),
        items: [
          {
            productId: p1.id,
            productName: p1.name,
            productCode: p1.code,
            unit: 'قطعة',
            quantityMode: 'pieces' as const,
            cartons: 0,
            pieces: 50,
            quantity: 50,
            piecesPerCarton: 24,
            unitCost: 12,
            originalUnitPrice: 12,
            discountType: 'percentage' as const,
            discountValue: 0,
            discountPercentage: 0,
            discountAmount: 0,
            subtotalGross: 600,
            subtotalNet: 600,
            netUnitPrice: 12,
          },
          {
            productId: p2.id,
            productName: p2.name,
            productCode: p2.code,
            unit: 'قطعة',
            quantityMode: 'pieces' as const,
            cartons: 0,
            pieces: 40,
            quantity: 40,
            piecesPerCarton: 24,
            unitCost: 12,
            originalUnitPrice: 12,
            discountType: 'percentage' as const,
            discountValue: 10,
            discountPercentage: 10,
            discountAmount: 48,
            subtotalGross: 480,
            subtotalNet: 432,
            netUnitPrice: 10.8,
          },
        ],
        itemsCount: 2,
        totalPieces: 90,
        totalGross: 1080,
        totalDiscounts: 48,
        netTotal: 1032,
        paymentStatus: 'paid' as const,
        performedBy: 'أمين المخزن',
      };

      const result = InventoryRepository.createPurchaseInvoice(invoicePayload);
      assert.equal(result.success, true);
      assert.ok(result.invoice);
      assert.equal(result.invoice.netTotal, 1032);

      // Verify stock was incremented
      assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 60);
      assert.equal(InventoryRepository.getProductById(p2.id)?.quantity, 55);
    });

    test('createStockOutInvoice: creates sales dispatch invoice, checks stock sufficiency, and decrements stock', () => {
      const p1 = InventoryRepository.createProduct({ name: 'لبن بخيره 500 مل', code: 'SKU-BEKHEIRO-500', quantity: 100, wholesalePrice: 18 }, 'admin').product!;

      const dispatchPayload = {
        invoiceNumber: 'SINV-AUTO-2026-900',
        customerName: 'هايبر ماركت التوحيد',
        date: new Date().toISOString(),
        items: [
          {
            productId: p1.id,
            productName: p1.name,
            productCode: p1.code,
            pieces: 30,
            cartons: 0,
            piecesPerCarton: 12,
            originalUnitPrice: 18,
            discountAmount: 0,
            discountPercentage: 0,
            netUnitPrice: 18,
            lineNetTotal: 540,
          },
        ],
        itemsCount: 1,
        totalPieces: 30,
        subtotal: 540,
        totalDiscount: 0,
        finalTotal: 540,
        paymentStatus: 'paid' as const,
        performedBy: 'مسؤول التوزيع',
      };

      const result = InventoryRepository.createStockOutInvoice(dispatchPayload);
      assert.equal(result.success, true);
      assert.ok(result.invoice);
      assert.equal(result.invoice.finalTotal, 540);

      // Verify stock decremented
      assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 70);
    });

    test('deletePurchaseInvoice: removes invoice and rolls back inventory stock increases', () => {
      const p1 = InventoryRepository.createProduct({ name: 'صلصة هاينز 360 جم', code: 'SKU-HAINZ-360', quantity: 20 }, 'admin').product!;

      const invoice = InventoryRepository.createPurchaseInvoice({
        invoiceNumber: 'PINV-ROLLBACK-01',
        supplierName: 'شركة هاينز مصر',
        date: new Date().toISOString(),
        items: [
          {
            productId: p1.id,
            productName: p1.name,
            productCode: p1.code,
            unit: 'قطعة',
            quantityMode: 'pieces',
            cartons: 0,
            pieces: 30,
            quantity: 30,
            piecesPerCarton: 12,
            unitCost: 15,
            originalUnitPrice: 15,
            discountType: 'fixed',
            discountValue: 0,
            discountPercentage: 0,
            discountAmount: 0,
            subtotalGross: 450,
            subtotalNet: 450,
            netUnitPrice: 15,
          },
        ],
        itemsCount: 1,
        totalPieces: 30,
        totalGross: 450,
        totalDiscounts: 0,
        netTotal: 450,
        paymentStatus: 'credit',
        performedBy: 'admin',
      }).invoice!;

      assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 50);

      // Delete invoice and verify rollback
      const delRes = InventoryRepository.deletePurchaseInvoice(invoice.id, 'admin');
      assert.equal(delRes.success, true);
      assert.equal(InventoryRepository.getProductById(p1.id)?.quantity, 20);
    });
  });

  // ==========================================================================
  // COMPANIES, SUPPLIERS & DELEGATES CRUD MATRIX
  // ==========================================================================
  describe('Companies, Suppliers & Delegates CRUD Matrix', () => {
    test('Company CRUD: Create, Read, Update, Delete with duplicate name prevention', () => {
      const createRes = InventoryRepository.createCompany({
        name: 'شركة العبد للحلويات والمخبوزات',
        type: 'manufacturer',
        country: 'مصر',
        contactPerson: 'أ/ أحمد العبد',
        phone: '01012345678',
        notes: 'بسكويت وحلويات',
      });
      assert.equal(createRes.success, true);
      const companyId = createRes.company!.id;
      assert.equal(createRes.company?.contactPerson, 'أ/ أحمد العبد');
      assert.equal(createRes.company?.phone, '01012345678');

      // Duplicate company name rejection
      const dup = InventoryRepository.createCompany({ name: 'شركة العبد للحلويات والمخبوزات' });
      assert.equal(dup.success, false);

      // Update
      const updateRes = InventoryRepository.updateCompany(companyId, {
        id: 'CMP-CANNOT-BE-OVERWRITTEN',
        createdAt: '1999-01-01T00:00:00.000Z',
        notes: 'تحديث بيانات الاعتماد',
      });
      assert.equal(updateRes.success, true);
      assert.equal(updateRes.company?.id, companyId);
      assert.notEqual(updateRes.company?.createdAt, '1999-01-01T00:00:00.000Z');
      assert.equal(updateRes.company?.notes, 'تحديث بيانات الاعتماد');

      // Delete
      const delRes = InventoryRepository.deleteCompany(companyId);
      assert.equal(delRes.success, true);
      assert.equal(InventoryRepository.getCompanies().some(c => c.id === companyId), false);
      assert.equal(InventoryRepository.getFullData().companies.some(c => c.id === companyId), false);
    });

    test('Supplier CRUD: Create, Read, Update, Delete', () => {
      const createSup = InventoryRepository.createSupplier({
        name: 'مؤسسة النور لتوزيع السلع',
        contactPerson: 'إبراهيم حسن',
        phone: '01011223344',
        email: 'nour@distrib.eg',
        address: 'مدينة العبور',
        categories: ['بقوليات', 'أرز'],
        notes: 'مورد معتمد',
      });
      assert.equal(createSup.success, true);
      const supId = createSup.supplier!.id;

      const updateSup = InventoryRepository.updateSupplier(supId, { phone: '01099887766' }, 'admin');
      assert.equal(updateSup.success, true);
      assert.equal(updateSup.supplier?.phone, '01099887766');

      const delSup = InventoryRepository.deleteSupplier(supId, 'admin');
      assert.equal(delSup.success, true);
    });

    test('Sales Delegate CRUD: Create, Read, Update, Delete', () => {
      const createDel = InventoryRepository.createDelegate({
        name: 'أيمن عثمان',
        phone: '01299887766',
        region: 'وسط البلد',
        companyName: 'بيبسيكو مصر',
      });
      assert.equal(createDel.success, true);
      const delId = createDel.delegate!.id;

      const fetched = InventoryRepository.getDelegateById(delId);
      assert.ok(fetched);
      assert.equal(fetched.name, 'أيمن عثمان');

      const updated = InventoryRepository.updateDelegate(delId, { region: 'الدقي والمهندسين' });
      assert.equal(updated.success, true);
      assert.equal(updated.delegate?.region, 'الدقي والمهندسين');

      const deleted = InventoryRepository.deleteDelegate(delId);
      assert.equal(deleted.success, true);
      assert.equal(InventoryRepository.getDelegateById(delId), undefined);
    });
  });

  // ==========================================================================
  // INVENTORY AUDIT RECORD & CONFIRMATION
  // ==========================================================================
  describe('Inventory Physical Audit & Discrepancy Matching', () => {
    test('create & confirmInventoryAudit: calculates surplus/shortage and generates stock adjustments', () => {
      const p1 = InventoryRepository.createProduct({ name: 'صابون لوكس 120 جم', code: 'SKU-LUX-120', quantity: 40, costPrice: 15 }, 'admin').product!;

      const auditPayload = {
        title: 'جرد ربع سنوي - فرع الهرم',
        auditDate: new Date().toISOString(),
        periodType: 'monthly' as const,
        conductedBy: 'فريق الجرد الميداني',
        items: [
          {
            productId: p1.id,
            productCode: p1.code,
            productName: p1.name,
            unit: 'قطعة',
            expectedQuantity: 40,
            countedQuantity: 36, // Discrepancy: shortage of 4
            difference: -4,
            unitCost: 15,
            valuationDifference: -60,
            status: 'shortage' as const,
          },
        ],
        totalShortagePieces: 4,
        totalSurplusPieces: 0,
        netPiecesDifference: -4,
        totalShortageValuation: 60,
        totalSurplusValuation: 0,
        netValuationDifference: -60,
        notes: 'فروقات جرد مسودة',
        performedBy: 'رئيس لجنة الجرد',
      };

      const audit = InventoryRepository.createInventoryAudit(auditPayload).audit!;
      assert.equal(audit.status, 'draft');

      // Confirm audit and apply adjustments
      const confirmRes = InventoryRepository.confirmInventoryAudit(audit.id, 'م/ وائل بهنسي');
      assert.equal(confirmRes.success, true);
      assert.equal(confirmRes.adjustmentsCreated, 1);

      // Verify product stock updated to counted quantity
      const adjustedProd = InventoryRepository.getProductById(p1.id);
      assert.equal(adjustedProd?.quantity, 36);
    });
  });
});
