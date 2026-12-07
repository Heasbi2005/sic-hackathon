/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  determineStockStatus,
  validateStockOut,
  calculateStockMetrics,
  getMovementLabel,
  convertCartonsToPieces,
  calculateCustomerReturn,
  evaluateProductReorder,
  evaluateReorderAlerts,
} from './inventory';
import { Product } from '../types/inventory';

test('determineStockStatus correctly identifies FMCG stock levels', () => {
  assert.equal(determineStockStatus(15, 5), 'available');
  assert.equal(determineStockStatus(5, 5), 'low_stock');
  assert.equal(determineStockStatus(2, 5), 'low_stock');
  assert.equal(determineStockStatus(0, 5), 'out_of_stock');
  assert.equal(determineStockStatus(-1, 5), 'out_of_stock');
});

test('convertCartonsToPieces accurately converts packaging quantities', () => {
  // 10 cartons of HoHos (24 pieces each) = 240 pieces
  assert.equal(convertCartonsToPieces(10, 24), 240);
  // 5 cartons of Chipsy (12 packs each) = 60 packs
  assert.equal(convertCartonsToPieces(5, 12), 60);
  // zero or negative fallback
  assert.equal(convertCartonsToPieces(0, 24), 0);
  assert.equal(convertCartonsToPieces(5, 0), 5); // fallback to 1 piece
});

test('calculateCustomerReturn correctly handles resaleable vs damaged disposition', () => {
  const currentSaleable = 100;
  const currentDamaged = 4;

  // Case 1: Resaleable goods -> increases saleable stock
  const resaleableResult = calculateCustomerReturn(
    currentSaleable,
    currentDamaged,
    10,
    'resaleable'
  );
  assert.equal(resaleableResult.newSaleableStock, 110);
  assert.equal(resaleableResult.newDamagedStock, 4);
  assert.equal(resaleableResult.addedToSaleable, true);

  // Case 2: Damaged goods -> DOES NOT increase saleable stock! Adds to damaged stock only
  const damagedResult = calculateCustomerReturn(
    currentSaleable,
    currentDamaged,
    6,
    'damaged'
  );
  assert.equal(damagedResult.newSaleableStock, 100); // unchanged!
  assert.equal(damagedResult.newDamagedStock, 10); // 4 + 6 = 10
  assert.equal(damagedResult.addedToSaleable, false);

  // Case 3: Quarantined goods -> held without adding to saleable stock
  const quarantineResult = calculateCustomerReturn(
    currentSaleable,
    currentDamaged,
    5,
    'quarantine'
  );
  assert.equal(quarantineResult.newSaleableStock, 100);
  assert.equal(quarantineResult.addedToSaleable, false);
});

test('validateStockOut prevents invalid quantities and overdrafts', () => {
  // Valid case
  const validResult = validateStockOut(50, 10);
  assert.equal(validResult.valid, true);
  assert.equal(validResult.error, undefined);

  // Exact stock quantity is allowed
  const exactResult = validateStockOut(50, 50);
  assert.equal(exactResult.valid, true);

  // Negative or zero quantity rejected
  const zeroResult = validateStockOut(50, 0);
  assert.equal(zeroResult.valid, false);
  assert.match(zeroResult.error!, /أكبر من الصفر/);

  // Overdraft rejected
  const overdraftResult = validateStockOut(20, 25);
  assert.equal(overdraftResult.valid, false);
  assert.match(overdraftResult.error!, /أكبر من الرصيد المتوفر/);
});

test('calculateStockMetrics computes correct totals and valuation', () => {
  const sampleProducts: Product[] = [
    {
      id: '1',
      code: 'HOHOS-CHOCO',
      barcode: '6221001234567',
      name: 'هوهوز كيك شوكولاتة',
      brand: 'إيديتا',
      category: 'بسكويت وكيك',
      unit: 'قطعة',
      piecesPerCarton: 24,
      quantity: 120,
      minStockLimit: 24,
      costPrice: 5,
      salePrice: 7,
      location: 'ممر أ - رف 1',
      status: 'available',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: '2',
      code: 'CHIPSY-CHEESE',
      barcode: '6221009876543',
      name: 'شيبسي عائلي جبنة متبلة',
      brand: 'شيبسي',
      category: 'مقرمشات وشيبسي',
      unit: 'كيس',
      piecesPerCarton: 12,
      quantity: 10,
      minStockLimit: 24,
      costPrice: 8,
      salePrice: 10,
      location: 'ممر ب - رف 3',
      status: 'low_stock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const metrics = calculateStockMetrics(sampleProducts);

  assert.equal(metrics.totalProducts, 2);
  assert.equal(metrics.totalQuantity, 130); // 120 + 10
  assert.equal(metrics.lowStockCount, 1);
  assert.equal(metrics.outOfStockCount, 0);
  assert.equal(metrics.totalValuation, 680); // (120*5) + (10*8) = 600 + 80 = 680
});

test('getMovementLabel returns proper Arabic titles and signs', () => {
  assert.equal(getMovementLabel('stock_in').title, 'استلام بضاعة');
  assert.equal(getMovementLabel('purchase').title, 'استلام بضاعة');
  assert.equal(getMovementLabel('stock_out').title, 'صرف بضاعة');
  assert.equal(getMovementLabel('sale').title, 'صرف بضاعة');
  assert.equal(getMovementLabel('customer_return').title, 'مرتجع عميل');
  assert.equal(getMovementLabel('supplier_return').title, 'مرتجع لمورد');
  const unknown = getMovementLabel('transfer' as 'sale');
  assert.equal(unknown.title, 'حركة مخزون');
  assert.ok(unknown.badgeClass);
});

test('evaluateProductReorder returns null when stock is safely above reorder point', () => {
  const healthyProduct: Product = {
    id: 'prod-healthy',
    code: 'SAFE-01',
    barcode: '622100000001',
    name: 'شيبسي عائلي بالجبنة',
    brand: 'شيبسي',
    category: 'شيبسي وسناكس',
    unit: 'كيس',
    piecesPerCarton: 12,
    quantity: 50,
    minStockLimit: 20, // Reorder Point is 20, current is 50 -> Safe!
    costPrice: 8,
    salePrice: 10,
    location: 'ممر أ - رف 1',
    status: 'available',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const alert = evaluateProductReorder(healthyProduct);
  assert.equal(alert, null);
});

test('evaluateProductReorder triggers smart alert when stock hits or dips below reorder point', () => {
  const lowProduct: Product = {
    id: 'prod-low',
    code: 'HOHOS-01',
    barcode: '622100000002',
    name: 'هوهوز كيك شوكولاتة',
    brand: 'إيديتا',
    category: 'كيك وحلويات',
    unit: 'قطعة',
    piecesPerCarton: 24,
    quantity: 10,
    minStockLimit: 30, // Reorder Point
    costPrice: 5,
    salePrice: 7,
    location: 'ممر ب - رف 2',
    status: 'low_stock',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const alert = evaluateProductReorder(lowProduct);
  assert.notEqual(alert, null);
  assert.equal(alert?.productId, 'prod-low');
  assert.equal(alert?.currentQuantity, 10);
  assert.equal(alert?.minStockLimit, 30);
  assert.equal(alert?.deficitPieces, 20); // 30 - 10 = 20 pieces deficit
  assert.equal(alert?.deficitCartons, 1); // Math.ceil(20 / 24) = 1 carton
  assert.equal(alert?.urgency, 'critical'); // 10 <= floor(30 * 0.35) = 10
  assert.ok(alert!.suggestedOrderCartons >= 1);
  assert.ok(alert!.estimatedReorderCost > 0);
});

test('evaluateProductReorder accurately flags completely out of stock items', () => {
  const outProduct: Product = {
    id: 'prod-out',
    code: 'MOLTO-01',
    barcode: '622100000003',
    name: 'مولتو ميني كرواسون',
    brand: 'إيديتا',
    category: 'كرواسون ومخبوزات',
    unit: 'قطعة',
    piecesPerCarton: 20,
    quantity: 0,
    minStockLimit: 40,
    costPrice: 6,
    salePrice: 9,
    location: 'ممر ج - رف 1',
    status: 'out_of_stock',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const alert = evaluateProductReorder(outProduct);
  assert.notEqual(alert, null);
  assert.equal(alert?.urgency, 'out_of_stock');
  assert.equal(alert?.deficitPieces, 40);
  assert.equal(alert?.deficitCartons, 2); // 40 / 20 = 2 cartons
});

test('evaluateReorderAlerts sorts alerts by severity: out_of_stock first, then critical, then warning', () => {
  const items: Product[] = [
    {
      id: 'p1',
      code: 'WARN',
      barcode: '622100000004',
      name: 'صنف تنبيه عادي',
      brand: 'تيست',
      category: 'عام',
      unit: 'قطعة',
      piecesPerCarton: 10,
      quantity: 18,
      minStockLimit: 20, // 18 / 20 = 90% (warning)
      costPrice: 5,
      salePrice: 8,
      location: 'رف 1',
      status: 'low_stock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'p2',
      code: 'OUT',
      barcode: '622100000005',
      name: 'صنف نفد تماماً',
      brand: 'تيست',
      category: 'عام',
      unit: 'قطعة',
      piecesPerCarton: 10,
      quantity: 0,
      minStockLimit: 20, // out_of_stock
      costPrice: 5,
      salePrice: 8,
      location: 'رف 2',
      status: 'out_of_stock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'p3',
      code: 'CRIT',
      barcode: '622100000006',
      name: 'صنف نقص حرج',
      brand: 'تيست',
      category: 'عام',
      unit: 'قطعة',
      piecesPerCarton: 10,
      quantity: 3,
      minStockLimit: 20, // 3 / 20 <= 35% (critical)
      costPrice: 5,
      salePrice: 8,
      location: 'رف 3',
      status: 'low_stock',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'p4',
      code: 'SAFE',
      barcode: '622100000007',
      name: 'صنف آمن لا يظهر في التنبيهات',
      brand: 'تيست',
      category: 'عام',
      unit: 'قطعة',
      piecesPerCarton: 10,
      quantity: 100,
      minStockLimit: 20, // Safe!
      costPrice: 5,
      salePrice: 8,
      location: 'رف 4',
      status: 'available',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const alerts = evaluateReorderAlerts(items);
  assert.equal(alerts.length, 3); // SAFE item omitted
  assert.equal(alerts[0].urgency, 'out_of_stock');
  assert.equal(alerts[0].productCode, 'OUT');
  assert.equal(alerts[1].urgency, 'critical');
  assert.equal(alerts[1].productCode, 'CRIT');
  assert.equal(alerts[2].urgency, 'warning');
  assert.equal(alerts[2].productCode, 'WARN');
});
