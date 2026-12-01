/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInventoryRepository,
  emptyDatabase,
  INITIAL_COMPANIES,
} from '../../server/inventoryRepository';
import {
  distributeInvoiceDiscountProRata,
  distributeSaleInvoiceDiscountProRata,
  roundMoney,
  toCartonsAndPieces,
} from '../../src/utils/financialEngine';
import { Product } from '../../src/types/inventory';

test('Unified Invoice System — Real Database Product Search (Pillar 2)', async t => {
  const repo = createInventoryRepository(emptyDatabase());

  // Seed sample FMCG test products
  repo.createProduct(
    {
      name: 'شيبسي عائلي كرانشي جبنة متبلة',
      code: 'SHP-CRN-01',
      barcode: '6223001234567',
      additionalBarcodes: ['06223001234567', '9988776655'],
      brand: 'شركة شيبسي للصناعات الغذائية',
      category: 'مقرمشات وشيبسي',
      unit: 'قطعة',
      piecesPerCarton: 24,
      costPrice: 8.5,
      purchaseCartonPrice: 204.0,
      salePrice: 10.0,
      saleCartonPrice: 240.0,
      quantity: 100,
    },
    'TestAdmin'
  );

  repo.createProduct(
    {
      name: 'حليب جهينة كامل الدسم 1 لتر',
      code: 'JUH-MLK-01',
      barcode: '6221009876543',
      brand: 'شركة جهينة للصناعات الغذائية',
      category: 'ألبان وجبن',
      unit: 'علبة',
      piecesPerCarton: 12,
      costPrice: 38.0,
      purchaseCartonPrice: 456.0,
      salePrice: 44.0,
      saleCartonPrice: 528.0,
      quantity: 50,
    },
    'TestAdmin'
  );

  await t.test('searches products by partial Arabic name with normalization', () => {
    // Alif with hamza vs plain alif normalization
    const results1 = repo.searchProducts('عائلي');
    assert.equal(results1.length, 1);
    assert.equal(results1[0].code, 'SHP-CRN-01');

    const results2 = repo.searchProducts('جهينه'); // with haa instead of taa marbuta
    assert.equal(results2.length, 1);
    assert.equal(results2[0].code, 'JUH-MLK-01');
  });

  await t.test('searches products by exact and partial SKU code', () => {
    const results = repo.searchProducts('SHP-CRN');
    assert.equal(results.length, 1);
    assert.equal(results[0].name, 'شيبسي عائلي كرانشي جبنة متبلة');
  });

  await t.test('searches products by barcode (primary & additional barcodes)', () => {
    // Primary barcode
    const results1 = repo.searchProducts('6223001234567');
    assert.equal(results1.length, 1);
    assert.equal(results1[0].code, 'SHP-CRN-01');

    // Additional barcode
    const results2 = repo.searchProducts('9988776655');
    assert.equal(results2.length, 1);
    assert.equal(results2[0].code, 'SHP-CRN-01');
  });

  await t.test('filters search results by company/brand', () => {
    const results = repo.searchProducts('', {
      companyId: 'شركة جهينة للصناعات الغذائية',
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].code, 'JUH-MLK-01');
  });
});

test('Unified Invoice System — Product Creation & Duplicate Rejection (Pillar 3)', async t => {
  const repo = createInventoryRepository(emptyDatabase());

  await t.test('creates a complete product from invoice modal and assigns permanent PRD- ID', () => {
    const res = repo.createProduct(
      {
        name: 'بسكويت أوريو شوكولاتة كرتونة',
        code: 'OREO-101',
        barcode: '7622210123456',
        brand: 'كادبوري مصر (مونديليز)',
        category: 'بسكويت وكيك',
        unit: 'قطعة',
        piecesPerCarton: 12,
        costPrice: 5.0,
        purchaseCartonPrice: 60.0,
        salePrice: 7.0,
        saleCartonPrice: 84.0,
        minStockLimit: 15,
      },
      'InvoiceOperator'
    );

    assert.equal(res.success, true);
    assert.ok(res.product);
    assert.ok(res.product.id.startsWith('PRD-'));
    assert.equal(res.product.name, 'بسكويت أوريو شوكولاتة كرتونة');
    assert.equal(res.product.piecesPerCarton, 12);
  });

  await t.test('rejects product creation with duplicate SKU code', () => {
    const res = repo.createProduct(
      {
        name: 'نسخة مكررة من الأوريو',
        code: 'OREO-101', // duplicate code
        barcode: '1111222233334',
      },
      'InvoiceOperator'
    );

    assert.equal(res.success, false);
    assert.match(res.error || '', /مسجل مسبقاً/);
  });

  await t.test('rejects product creation with duplicate Barcode', () => {
    const res = repo.createProduct(
      {
        name: 'صنف آخر بباركود مكرر',
        code: 'DIFF-SKU-99',
        barcode: '7622210123456', // duplicate barcode
      },
      'InvoiceOperator'
    );

    assert.equal(res.success, false);
    assert.match(res.error || '', /الباركود ده مسجل بالفعل/);
  });
});

test('Unified Invoice System — Centralized Financial Calculation Engine (Pillar 4)', async t => {
  await t.test('Purchase Invoice: calculates line gross, pro-rata discount, and expected selling profit', () => {
    const items = [
      {
        productId: 'P1',
        productName: 'صنف 1',
        totalPieces: 100,
        baseUnitPrice: 10.0, // gross = 1,000
        lineDiscountType: 'PERCENT' as const,
        lineDiscountValue: 10, // line discount = 100, subtotal = 900
        salePrice: 15.0, // expected sell = 1,500
      },
      {
        productId: 'P2',
        productName: 'صنف 2',
        totalPieces: 50,
        baseUnitPrice: 20.0, // gross = 1,000
        lineDiscountType: 'FIXED' as const,
        lineDiscountValue: 100, // line discount = 100, subtotal = 900
        salePrice: 28.0, // expected sell = 1,400
      },
    ];

    // General invoice discount = 180 EGP (allocated 90 EGP to each row pro-rata)
    const result = distributeInvoiceDiscountProRata(items, 'FIXED', 180);

    assert.equal(result.grossTotal, 2000.0);
    assert.equal(result.totalLineDiscounts, 200.0);
    assert.equal(result.subTotalBeforeInvoiceDiscount, 1800.0);
    assert.equal(result.invoiceDiscountAmount, 180.0);
    assert.equal(result.finalNetTotal, 1620.0);

    // Row 1 net = 900 - 90 = 810 (8.10 EGP/piece)
    assert.equal(result.lines[0].finalNetLineTotal, 810.0);
    assert.equal(result.lines[0].finalNetUnitPrice, 8.1);

    // Row 2 net = 900 - 90 = 810 (16.20 EGP/piece)
    assert.equal(result.lines[1].finalNetLineTotal, 810.0);
    assert.equal(result.lines[1].finalNetUnitPrice, 16.2);

    // Expected profit calculations
    const totalExpectedRevenue = 100 * 15.0 + 50 * 28.0; // 1,500 + 1,400 = 2,900
    const expectedProfit = roundMoney(totalExpectedRevenue - result.finalNetTotal); // 2,900 - 1,620 = 1,280
    assert.equal(expectedProfit, 1280.0);
    const expectedMarginPercent = roundMoney((expectedProfit / totalExpectedRevenue) * 100);
    assert.equal(expectedMarginPercent, 44.14);
  });

  await t.test('Sales Invoice: calculates net sales, COGS, actual gross profit, and anti-loss guardrails', () => {
    const saleItems = [
      {
        productId: 'P1',
        productName: 'صنف مبيعات رابح',
        totalPieces: 10,
        baseSellPrice: 50.0, // gross = 500
        lineDiscountType: 'PERCENT' as const,
        lineDiscountValue: 10, // discount = 50, subtotal = 450
        baseBuyPrice: 35.0,
        unitCostWAC: 35.0, // COGS = 350
      },
      {
        productId: 'P2',
        productName: 'صنف مبيعات خاسر (أقل من التكلفة)',
        totalPieces: 5,
        baseSellPrice: 20.0, // sell = 20, but WAC = 25!
        lineDiscountType: 'FIXED' as const,
        lineDiscountValue: 0,
        baseBuyPrice: 25.0,
        unitCostWAC: 25.0, // COGS = 125
      },
    ];

    const result = distributeSaleInvoiceDiscountProRata(
      saleItems,
      'FIXED',
      50, // 50 EGP invoice discount
      0, // 0 tax
      0 // 0 shipping
    );

    assert.equal(result.grossTotal, 600.0);
    assert.equal(result.totalLineDiscounts, 50.0);
    assert.equal(result.subTotalBeforeInvoiceDiscount, 550.0);
    assert.equal(result.invoiceDiscountAmount, 50.0);
    assert.equal(result.finalNetTotal, 500.0);

    // COGS = (10 * 35) + (5 * 25) = 350 + 125 = 475.0
    assert.equal(result.totalCOGS, 475.0);

    // Actual Gross Profit = 500 - 475 = 25.0 EGP
    assert.equal(result.totalGrossProfit, 25.0);
    assert.equal(result.overallProfitMarginPercent, 5.0); // 25 / 500 = 5%

    // Guardrail: P2 must trigger a loss warning
    assert.equal(result.hasLossWarning, true);
    assert.equal(result.lines[1].guardrailStatus, 'loss');
  });

  await t.test('Carton & Piece Conversion Engine: correctly handles pack size U_pack', () => {
    const packSize = 24;
    const cartons = 5;
    const loose = 7;

    const totalPieces = cartons * packSize + loose; // 5 * 24 + 7 = 127
    assert.equal(totalPieces, 127);

    const unpacked = toCartonsAndPieces(totalPieces, packSize);
    assert.equal(unpacked.cartons, 5);
    assert.equal(unpacked.loosePieces, 7);
  });
});

test('Unified Invoice System — Stock & Ledger State Transitions', async t => {
  const repo = createInventoryRepository(emptyDatabase());

  // Create product with 0 stock
  const prodRes = repo.createProduct(
    {
      name: 'عصير بيور مانجو 1 لتر',
      code: 'JUH-MNGO-01',
      unit: 'علبة',
      piecesPerCarton: 12,
      costPrice: 25.0,
      salePrice: 32.0,
      quantity: 0,
    },
    'Admin'
  );
  assert.equal(prodRes.success, true);
  const prodId = prodRes.product!.id;

  await t.test('Purchase Invoice increases stock, never decreases it', () => {
    const purchaseRes = repo.createPurchaseInvoice({
      invoiceNumber: 'PUR-TEST-001',
      date: '2026-11-04',
      supplierId: 'CMP-06',
      supplierName: 'شركة جهينة للصناعات الغذائية',
      items: [
        {
          productId: prodId,
          productName: 'عصير بيور مانجو 1 لتر',
          quantityMode: 'cartons',
          cartons: 10,
          piecesPerCarton: 12,
          pieces: 120, // 10 cartons * 12
          cartonPrice: 300.0,
          originalUnitPrice: 25.0,
          unitCost: 25.0,
          grossTotal: 3000.0,
          netTotal: 3000.0,
        },
      ],
      totalGross: 3000.0,
      netTotal: 3000.0,
      paymentMethod: 'credit',
      amountPaid: 0,
      remainingAmount: 3000.0,
      performedBy: 'Admin',
    });

    assert.equal(purchaseRes.success, true);
    const updatedProd = repo.getProductById(prodId);
    assert.equal(updatedProd?.quantity, 120); // stock strictly increased
  });

  await t.test('Sales Invoice decreases stock, never increases it, and prevents overdraft', () => {
    // 1. Valid sale: 50 pieces
    const saleRes = repo.createStockOutInvoice({
      invoiceNumber: 'SAL-TEST-001',
      date: '2026-11-04',
      customerName: 'سوبر ماركت التوحيد',
      items: [
        {
          productId: prodId,
          productName: 'عصير بيور مانجو 1 لتر',
          pieces: 50,
          quantity: 50,
          originalUnitPrice: 32.0,
          unitPrice: 32.0,
          grossTotal: 1600.0,
          netTotal: 1600.0,
        },
      ],
      totalGross: 1600.0,
      netTotal: 1600.0,
      paymentMethod: 'cash',
      amountPaid: 1600.0,
      performedBy: 'Admin',
    });

    assert.equal(saleRes.success, true);
    const updatedProd = repo.getProductById(prodId);
    assert.equal(updatedProd?.quantity, 70); // 120 - 50 = 70

    // 2. Overdraft attempt: 100 pieces when only 70 available
    const overdraftRes = repo.createStockOutInvoice({
      invoiceNumber: 'SAL-TEST-OVERDRAFT',
      date: '2026-11-04',
      customerName: 'عميل وهمي',
      items: [
        {
          productId: prodId,
          productName: 'عصير بيور مانجو 1 لتر',
          pieces: 100,
          quantity: 100,
          originalUnitPrice: 32.0,
          unitPrice: 32.0,
          grossTotal: 3200.0,
          netTotal: 3200.0,
        },
      ],
      totalGross: 3200.0,
      netTotal: 3200.0,
      performedBy: 'Admin',
    });

    assert.equal(overdraftRes.success, false);
    assert.match(overdraftRes.error || '', /تتجاوز الرصيد المتاح/);
    assert.equal(repo.getProductById(prodId)?.quantity, 70); // Stock strictly preserved!
  });
});
