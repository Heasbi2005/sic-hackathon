/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryRepository } from '../../server/storage';
import {
  determineStockStatus,
  calculateCustomerReturn,
  validateStockOut,
} from '../../src/utils/inventory';
import {
  calculateLineItem,
  calculateInvoiceTotals,
  calculatePreservedReturn,
} from '../../src/utils/invoice';

describe('Phase 1: UI Actions, Trigger Logic & Schema Validators Unit Tests', { concurrency: 1 }, () => {
  beforeEach(() => {
    InventoryRepository.resetToInitialData();
  });

  // ==========================================================================
  // QUICK SELL UI TRIGGERS & CART STATE MACHINE
  // ==========================================================================
  describe('QuickSell Cart State & Button Action Triggers', () => {
    test('Add to Cart: increments quantity for existing item, adds new item if not present', () => {
      // Simulation of QuickSell cart reducer / state handler
      interface CartItem {
        productId: string;
        name: string;
        quantity: number;
        unitPrice: number;
        availableStock: number;
      }

      let cart: CartItem[] = [];

      function addToCart(product: { id: string; name: string; salePrice: number; quantity: number }, qtyToAdd = 1) {
        const existingIndex = cart.findIndex(i => i.productId === product.id);
        const currentQtyInCart = existingIndex >= 0 ? cart[existingIndex].quantity : 0;

        if (currentQtyInCart + qtyToAdd > product.quantity) {
          return { success: false, error: 'الكمية المطلوبة تتجاوز الرصيد المتوفر في المخزن' };
        }

        if (existingIndex >= 0) {
          cart[existingIndex].quantity += qtyToAdd;
        } else {
          cart.push({
            productId: product.id,
            name: product.name,
            quantity: qtyToAdd,
            unitPrice: product.salePrice,
            availableStock: product.quantity,
          });
        }
        return { success: true };
      }

      const p1 = { id: 'PRD-01', name: 'عصير تفاح', salePrice: 15, quantity: 10 };

      // Trigger 1: Add first item
      const res1 = addToCart(p1, 2);
      assert.equal(res1.success, true);
      assert.equal(cart.length, 1);
      assert.equal(cart[0].quantity, 2);

      // Trigger 2: Increment same item
      const res2 = addToCart(p1, 3);
      assert.equal(res2.success, true);
      assert.equal(cart[0].quantity, 5);

      // Trigger 3: Prevent overdraft above stock (requesting 6 more when already 5 in cart out of 10)
      const res3 = addToCart(p1, 6);
      assert.equal(res3.success, false);
      assert.ok(res3.error?.includes('تتجاوز الرصيد المتوفر'));
      assert.equal(cart[0].quantity, 5); // Cart untouched
    });

    test('Checkout Validation: disables submit button when cart is empty or customer name is missing on credit', () => {
      function canSubmitOrder(cartLength: number, paymentMethod: 'cash' | 'credit', customerName: string): { canSubmit: boolean; reason?: string } {
        if (cartLength === 0) {
          return { canSubmit: false, reason: 'السلة فارغة' };
        }
        if (paymentMethod === 'credit' && !customerName.trim()) {
          return { canSubmit: false, reason: 'اسم العميل مطلوب للبيع الآجل' };
        }
        return { canSubmit: true };
      }

      // Empty cart -> disabled
      assert.equal(canSubmitOrder(0, 'cash', '').canSubmit, false);

      // Cash with items -> enabled
      assert.equal(canSubmitOrder(2, 'cash', '').canSubmit, true);

      // Credit without customer -> disabled
      const creditNoCust = canSubmitOrder(1, 'credit', '');
      assert.equal(creditNoCust.canSubmit, false);
      assert.equal(creditNoCust.reason, 'اسم العميل مطلوب للبيع الآجل');

      // Credit with customer -> enabled
      assert.equal(canSubmitOrder(1, 'credit', 'سوبرماركت البركة').canSubmit, true);
    });
  });

  // ==========================================================================
  // INVENTORY REORDER ALERTS & STOCK STATUS STATE MACHINE
  // ==========================================================================
  describe('Inventory Stock Status & Reorder Alert Rules', () => {
    test('determineStockStatus: evaluates stock thresholds into status enums accurately', () => {
      // Available: quantity > minStockLimit
      assert.equal(determineStockStatus(50, 10), 'available');
      // Low stock: 0 < quantity <= minStockLimit
      assert.equal(determineStockStatus(10, 10), 'low_stock');
      assert.equal(determineStockStatus(3, 10), 'low_stock');
      // Out of stock: quantity <= 0
      assert.equal(determineStockStatus(0, 10), 'out_of_stock');
      assert.equal(determineStockStatus(-1, 10), 'out_of_stock');
    });

    test('Reorder Point Trigger: flags items needing replenishment and computes recommended order quantity', () => {
      interface ReorderItem {
        id: string;
        name: string;
        quantity: number;
        minStockLimit: number;
        piecesPerCarton: number;
      }

      function computeReplenishmentNeeds(item: ReorderItem, safetyMultiplier = 2) {
        const isBelowLimit = item.quantity <= item.minStockLimit;
        if (!isBelowLimit) {
          return { needsReorder: false, recommendedPieces: 0, recommendedCartons: 0 };
        }
        const deficit = (item.minStockLimit * safetyMultiplier) - item.quantity;
        const recommendedPieces = Math.max(1, deficit);
        const pack = Math.max(1, item.piecesPerCarton || 1);
        const recommendedCartons = Math.ceil(recommendedPieces / pack);

        return {
          needsReorder: true,
          recommendedPieces,
          recommendedCartons,
        };
      }

      const safeItem: ReorderItem = { id: '1', name: 'أرز 1 كجم', quantity: 100, minStockLimit: 20, piecesPerCarton: 10 };
      assert.equal(computeReplenishmentNeeds(safeItem).needsReorder, false);

      const criticalItem: ReorderItem = { id: '2', name: 'زيت 1 لتر', quantity: 5, minStockLimit: 20, piecesPerCarton: 12 };
      const needed = computeReplenishmentNeeds(criticalItem);
      assert.equal(needed.needsReorder, true);
      assert.equal(needed.recommendedPieces, 35); // 20 * 2 - 5 = 35
      assert.equal(needed.recommendedCartons, 3);  // 35 / 12 = 2.91 -> 3 cartons
    });
  });

  // ==========================================================================
  // PHYSICAL INVENTORY AUDIT DISCREPANCY & RECONCILIATION LOGIC
  // ==========================================================================
  describe('Physical Audit Reconciliation State Machine', () => {
    test('Audit Discrepancy Matching: classifies matched, surplus, and shortage items', () => {
      function evaluateAuditItem(expected: number, counted: number, unitCost: number) {
        const diff = counted - expected;
        const valDiff = diff * unitCost;

        let status: 'matched' | 'shortage' | 'surplus' = 'matched';
        if (diff < 0) status = 'shortage';
        if (diff > 0) status = 'surplus';

        return {
          difference: diff,
          valuationDifference: valDiff,
          status,
        };
      }

      // Matched: 50 expected, 50 counted
      const match = evaluateAuditItem(50, 50, 10);
      assert.equal(match.status, 'matched');
      assert.equal(match.difference, 0);
      assert.equal(match.valuationDifference, 0);

      // Shortage (عجز): 50 expected, 45 counted
      const shortage = evaluateAuditItem(50, 45, 10);
      assert.equal(shortage.status, 'shortage');
      assert.equal(shortage.difference, -5);
      assert.equal(shortage.valuationDifference, -50);

      // Surplus (فائض): 50 expected, 58 counted
      const surplus = evaluateAuditItem(50, 58, 10);
      assert.equal(surplus.status, 'surplus');
      assert.equal(surplus.difference, 8);
      assert.equal(surplus.valuationDifference, 80);
    });

    test('Audit Action: Confirming audit automatically updates ledger and realigns stock', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'تونة صن شاين 185 جم', code: 'SKU-TUNA-SUN', quantity: 100, costPrice: 40 },
        'admin'
      ).product!;

      // Create draft audit
      const auditRes = InventoryRepository.createInventoryAudit({
        title: 'جرد قسم المعلبات',
        auditDate: new Date().toISOString(),
        periodType: 'quarterly',
        conductedBy: 'لجنة الجرد',
        items: [
          {
            productId: prod.id,
            productCode: prod.code,
            productName: prod.name,
            unit: 'قطعة',
            expectedQuantity: 100,
            countedQuantity: 92, // 8 pieces shortage
            difference: -8,
            unitCost: 40,
            valuationDifference: -320,
            status: 'shortage',
          },
        ],
        totalShortagePieces: 8,
        totalSurplusPieces: 0,
        netPiecesDifference: -8,
        totalShortageValuation: 320,
        totalSurplusValuation: 0,
        netValuationDifference: -320,
        performedBy: 'رئيس اللجنة',
      });

      assert.equal(auditRes.success, true);
      assert.ok(auditRes.audit);

      // Confirm audit
      const confirmRes = InventoryRepository.confirmInventoryAudit(auditRes.audit.id, 'م/ وائل بهنسي');
      assert.equal(confirmRes.success, true);
      assert.equal(confirmRes.adjustmentsCreated, 1);

      // Verify product quantity updated to counted quantity
      const updated = InventoryRepository.getProductById(prod.id);
      assert.equal(updated?.quantity, 92);
    });
  });

  // ==========================================================================
  // SCHEMA & DTO PAYLOAD VALIDATION
  // ==========================================================================
  describe('Authoritative Schema & Payload Validation Guardrails', () => {
    test('Product Payload: rejects empty names, missing SKU, and duplicate primary barcode', () => {
      // 1. Missing name
      const noName = InventoryRepository.createProduct({ code: 'SKU-TEST' }, 'admin');
      assert.equal(noName.success, false);
      assert.equal(noName.error, 'اسم الصنف مطلوب');

      // 2. Missing code
      const noCode = InventoryRepository.createProduct({ name: 'منتج بدون كود' }, 'admin');
      assert.equal(noCode.success, false);
      assert.equal(noCode.error, 'كود الصنف مطلوب');

      // 3. Valid creation
      const valid = InventoryRepository.createProduct(
        { name: 'مسحوق تايد 1 كجم', code: 'SKU-TIDE-1KG', barcode: '6221111999888' },
        'admin'
      );
      assert.equal(valid.success, true);

      // 4. Duplicate barcode rejection
      const dupBarcode = InventoryRepository.createProduct(
        { name: 'مسحوق أريال 1 كجم', code: 'SKU-ARIEL-1KG', barcode: '6221111999888' },
        'admin'
      );
      assert.equal(dupBarcode.success, false);
      assert.ok(dupBarcode.error?.includes('مسجل بالفعل'));
    });

    test('Purchase Invoice Payload: rejects empty items array and empty supplier name', () => {
      // Empty items
      const emptyItems = InventoryRepository.createPurchaseInvoice({
        supplierName: 'شركة النيل للتوزيع',
        items: [],
        performedBy: 'أمين المخزن',
      });
      assert.equal(emptyItems.success, false);
      assert.ok(emptyItems.error?.includes('يجب إضافة صنف واحد'));

      // Empty supplier name
      const emptySupplier = InventoryRepository.createPurchaseInvoice({
        supplierName: '',
        items: [{ productId: 'any', quantity: 10, originalUnitPrice: 5 } as any],
        performedBy: 'أمين المخزن',
      });
      assert.equal(emptySupplier.success, false);
      assert.ok(emptySupplier.error?.includes('اسم شركة التوريد مطلوب'));
    });

    test('Stock Out Invoice Payload: rejects invalid products and insufficient stock', () => {
      const prod = InventoryRepository.createProduct(
        { name: 'صابون سائل فيري 500 مل', code: 'SKU-FAIRY-500', quantity: 15 },
        'admin'
      ).product!;

      // Requesting more than available
      const overdraft = InventoryRepository.createStockOutInvoice({
        customerName: 'مطعم الشرق',
        items: [
          {
            productId: prod.id,
            pieces: 25, // Available is only 15
            originalUnitPrice: 20,
          } as any,
        ],
        performedBy: 'الكاشير',
      });

      assert.equal(overdraft.success, false);
      assert.ok(overdraft.error?.includes('تتجاوز الرصيد المتاح'));
    });
  });
});
