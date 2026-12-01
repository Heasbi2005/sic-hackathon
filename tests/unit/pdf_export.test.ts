/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildInvoicePdfConfig } from '../../src/utils/pdfExport';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../../src/types/inventory';

describe('Phase 1: PDF Export Config & Invoice Layout Unit Tests', () => {
  // ==========================================================================
  // PURCHASE INVOICE PDF CONFIGURATION
  // ==========================================================================
  describe('Purchase Invoice PDF Config', () => {
    const mockPurchase: PurchaseInvoice = {
      id: 'PINV-TEST-001',
      invoiceNumber: 'PINV-2026-9901',
      supplierName: 'شركة إيديتا للصناعات الغذائية',
      supplierId: 'CMP-01',
      date: '2026-11-02T10:00:00.000Z',
      items: [
        {
          id: 'item-1',
          productId: 'PRD-01',
          productName: 'هوهوز شوكولاتة',
          productCode: 'SKU-HOHOS',
          unit: 'كرتونة',
          quantityMode: 'cartons',
          cartons: 10,
          pieces: 120,
          quantity: 120,
          piecesPerCarton: 12,
          unitCost: 10,
          originalUnitPrice: 10,
          subtotalGross: 1200,
          discountType: 'percentage',
          discountValue: 10,
          discountPercentage: 10,
          discountAmount: 120,
          subtotalNet: 1080,
          netUnitPrice: 9,
        },
      ],
      itemsCount: 1,
      totalPieces: 120,
      totalGross: 1200,
      totalItemsDiscount: 120,
      invoiceDiscountType: 'fixed',
      invoiceDiscountValue: 80,
      invoiceDiscountAmount: 80,
      totalDiscounts: 200,
      netTotal: 1000,
      status: 'confirmed',
      paymentStatus: 'paid',
      performedBy: 'أمين المخزن',
      createdAt: '2026-11-02T10:00:00.000Z',
    };

    test('builds STANDARD_WIDE configuration with 6 table columns and Arabic financial metrics', () => {
      const config = buildInvoicePdfConfig({ type: 'purchase', data: mockPurchase }, { profile: 'STANDARD_WIDE' });

      assert.equal(config.documentNumber, 'PINV-2026-9901');
      assert.equal(config.profile, 'STANDARD_WIDE');
      assert.equal(config.partyName, 'شركة إيديتا للصناعات الغذائية');
      assert.equal(config.columns.length, 6);
      assert.equal(config.data?.length, 1);
      assert.ok(config.title.includes('PINV-2026-9901'));
      assert.ok(config.summaryStats && config.summaryStats.length >= 4);

      // Verify row values
      const firstRow = config.data![0];
      assert.ok(firstRow.productName.includes('هوهوز شوكولاتة'));
      assert.ok(firstRow.quantityLabel.includes('10 كرتونة'));
      assert.equal(firstRow.subtotalNet, 1080);
    });

    test('builds thermal 80mm configuration with compact styling', () => {
      const thermalConfig = buildInvoicePdfConfig({ type: 'purchase', data: mockPurchase }, { profile: 'THERMAL_80' });
      assert.equal(thermalConfig.profile, 'THERMAL_80');
      assert.equal(thermalConfig.documentNumber, 'PINV-2026-9901');
    });
  });

  // ==========================================================================
  // STOCK OUT (SALES DISPATCH) PDF CONFIGURATION
  // ==========================================================================
  describe('Stock Out Invoice PDF Config', () => {
    const mockStockOut: StockOutInvoice = {
      id: 'SOINV-TEST-002',
      invoiceNumber: 'SINV-2026-1234',
      customerName: 'سوبرماركت التوحيد والنور',
      customerPhone: '01012345678',
      date: '2026-11-02T12:00:00.000Z',
      items: [
        {
          id: 'so-item-1',
          productId: 'PRD-02',
          productName: 'شيبسي عائلي طماطم',
          productCode: 'SKU-CHIPS-TOM',
          pieces: 48,
          cartons: 2,
          piecesPerCarton: 24,
          originalUnitPrice: 15,
          discountAmount: 72,
          discountPercentage: 10,
          netUnitPrice: 13.5,
          lineNetTotal: 648,
        },
      ],
      itemsCount: 1,
      totalPieces: 48,
      subtotal: 720,
      totalDiscount: 72,
      finalTotal: 648,
      status: 'confirmed',
      paymentStatus: 'credit',
      performedBy: 'مسؤول المبيعات',
      createdAt: '2026-11-02T12:00:00.000Z',
    };

    test('builds sales dispatch config including customer info and credit payment status', () => {
      const config = buildInvoicePdfConfig({ type: 'stock_out', data: mockStockOut });

      assert.equal(config.documentNumber, 'SINV-2026-1234');
      assert.equal(config.partyName, 'سوبرماركت التوحيد والنور');
      assert.equal(config.partyPhone, '01012345678');
      assert.equal(config.data?.length, 1);
      assert.ok(config.title.includes('SINV-2026-1234'));
      assert.ok(config.summaryStats?.some(s => s.label.includes('الصافي')));
    });
  });

  // ==========================================================================
  // RETURNS (CUSTOMER & SUPPLIER) PDF CONFIGURATION
  // ==========================================================================
  describe('Customer & Supplier Returns PDF Config', () => {
    test('builds customer return PDF layout with disposition and refund metrics', () => {
      const custReturn: InventoryReturn = {
        id: 'RET-C-001',
        direction: 'customer',
        productId: 'PRD-01',
        productCode: 'SKU-HOHOS',
        productName: 'هوهوز كيك شوكولاتة',
        quantity: 5,
        unit: 'قطعة',
        reason: 'تلف ظاهري في العبوة',
        disposition: 'damaged',
        party: 'عميل نقدي',
        originalUnitPrice: 10,
        originalDiscountAmount: 5,
        netRefundUnitRate: 9,
        totalRefundAmount: 45,
        performedBy: 'أمين المستودع',
        timestamp: '2026-11-02T13:00:00.000Z',
        status: 'confirmed',
      };

      const config = buildInvoicePdfConfig({ type: 'customer_return', data: custReturn });
      assert.equal(config.documentNumber, 'RET-C-001');
      assert.ok(config.title.includes('مرتجع عميل'));
      assert.equal(config.partyName, 'عميل نقدي');
      assert.equal(config.data?.length, 1);
    });

    test('builds supplier return PDF layout with vendor crediting details', () => {
      const suppReturn: InventoryReturn = {
        id: 'RET-S-002',
        direction: 'supplier',
        productId: 'PRD-02',
        productCode: 'SKU-CHIPS',
        productName: 'شيبسي ملح',
        quantity: 12,
        unit: 'قطعة',
        reason: 'قرب انتهاء الصلاحية',
        party: 'شركة شيبسي للصناعات الغذائية',
        originalUnitPrice: 12,
        netRefundUnitRate: 10.5,
        totalRefundAmount: 126,
        performedBy: 'مدير المخزن',
        timestamp: '2026-11-02T14:00:00.000Z',
        status: 'confirmed',
      };

      const config = buildInvoicePdfConfig({ type: 'supplier_return', data: suppReturn });
      assert.equal(config.documentNumber, 'RET-S-002');
      assert.ok(config.title.includes('مرتجع لمورد'));
      assert.equal(config.partyName, 'شركة شيبسي للصناعات الغذائية');
    });
  });
});
