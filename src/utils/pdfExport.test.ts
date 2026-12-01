/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildInvoicePdfConfig } from './pdfExport';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../types/inventory';

describe('PDF Export Engine - Invoice Config Generation', () => {
  test('builds accurate PDF config for purchase invoice (wide and thermal profiles)', () => {
    const purchaseInvoice: PurchaseInvoice = {
      id: 'pinv-101',
      invoiceNumber: 'PINV-20261102-001',
      supplierName: 'شركة جهينة للصناعات الغذائية',
      date: '2026-11-02T10:00:00.000Z',
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          productName: 'حليب جهينة كامل الدسم 1 لتر',
          productCode: 'SKU-JUH-MILK-01',
          unit: 'كرتونة',
          quantityMode: 'cartons',
          cartons: 10,
          pieces: 120,
          quantity: 120,
          piecesPerCarton: 12,
          unitCost: 35,
          originalUnitPrice: 35,
          subtotalGross: 4200,
          discountType: 'percentage',
          discountValue: 5,
          discountPercentage: 5,
          discountAmount: 210,
          subtotalNet: 3990,
          netUnitPrice: 33.25,
        },
      ],
      itemsCount: 1,
      totalPieces: 120,
      totalGross: 4200,
      totalItemsDiscount: 210,
      invoiceDiscountType: 'fixed',
      invoiceDiscountValue: 0,
      invoiceDiscountAmount: 0,
      totalDiscounts: 210,
      netTotal: 3990,
      status: 'confirmed',
      paymentStatus: 'paid',
      performedBy: 'أحمد محمود',
      createdAt: '2026-11-02T10:00:00.000Z',
    };

    const configWide = buildInvoicePdfConfig({ type: 'purchase', data: purchaseInvoice }, { profile: 'STANDARD_WIDE' });

    assert.equal(configWide.documentNumber, 'PINV-20261102-001');
    assert.equal(configWide.profile, 'STANDARD_WIDE');
    assert.equal(configWide.partyName, 'شركة جهينة للصناعات الغذائية');
    assert.equal(configWide.columns.length, 6);
    assert.equal(configWide.data?.length, 1);
    assert.ok(configWide.title.includes('PINV-20261102-001'));
    assert.ok(configWide.summaryStats && configWide.summaryStats.length >= 4);

    const configThermal = buildInvoicePdfConfig({ type: 'purchase', data: purchaseInvoice }, { profile: 'THERMAL_80' });
    assert.equal(configThermal.profile, 'THERMAL_80');
  });

  test('builds accurate PDF config for Stock Out / Sales Dispatch Invoice', () => {
    const stockOutInvoice: StockOutInvoice = {
      id: 'sinv-201',
      invoiceNumber: 'SINV-20261102-888',
      customerName: 'سوبرماركت أولاد رجب',
      customerPhone: '01001234567',
      date: '2026-11-02T14:30:00.000Z',
      items: [
        {
          id: 'item-2',
          productId: 'prod-2',
          productName: 'جبنة دومتي فيتا بلس 500 جم',
          productCode: 'SKU-DOMTI-FETA-500',
          pieces: 24,
          cartons: 2,
          piecesPerCarton: 12,
          originalUnitPrice: 40,
          discountAmount: 48,
          discountPercentage: 5,
          netUnitPrice: 38,
          lineNetTotal: 912,
        },
      ],
      itemsCount: 1,
      totalPieces: 24,
      subtotal: 960,
      totalDiscount: 48,
      finalTotal: 912,
      status: 'confirmed',
      paymentStatus: 'credit',
      performedBy: 'مدير المخزن',
      createdAt: '2026-11-02T14:30:00.000Z',
    };

    const config = buildInvoicePdfConfig({ type: 'stock_out', data: stockOutInvoice });
    assert.equal(config.documentNumber, 'SINV-20261102-888');
    assert.equal(config.partyName, 'سوبرماركت أولاد رجب');
    assert.equal(config.partyPhone, '01001234567');
    assert.equal(config.data?.length, 1);
    assert.ok(config.title.includes('SINV-20261102-888'));
  });

  test('builds accurate PDF config for Customer and Supplier Returns', () => {
    const customerReturn: InventoryReturn = {
      id: 'ret-cust-001',
      direction: 'customer',
      productId: 'prod-1',
      productCode: 'SKU-001',
      productName: 'عصير بيتي برتقال 1 لتر',
      quantity: 5,
      unit: 'قطعة',
      reason: 'تلف عبوة أثناء النقل',
      disposition: 'damaged',
      party: 'سوبرماركت الأمانة',
      originalReference: 'INV-1234',
      totalRefundAmount: 150,
      performedBy: 'أمين المستودع',
      timestamp: '2026-11-02T12:00:00.000Z',
      status: 'confirmed',
    };

    const custConfig = buildInvoicePdfConfig({ type: 'customer_return', data: customerReturn });
    assert.equal(custConfig.badge, 'سند استلام مرتجع عميل');
    assert.equal(custConfig.partyName, 'سوبرماركت الأمانة');
    assert.equal(custConfig.data?.[0].productName, 'عصير بيتي برتقال 1 لتر');

    const supplierReturn: InventoryReturn = {
      ...customerReturn,
      id: 'ret-sup-002',
      direction: 'supplier',
      party: 'شركة المراعي',
    };

    const supConfig = buildInvoicePdfConfig({ type: 'supplier_return', data: supplierReturn });
    assert.equal(supConfig.badge, 'سند إشعار خصم مرتجع لمورد');
    assert.equal(supConfig.partyName, 'شركة المراعي');
  });
});
