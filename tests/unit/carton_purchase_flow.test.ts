import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryRepository } from '../../server/storage';
import { calculatePackagePurchase, roundMoney } from '../../src/utils/financialEngine';

describe('Carton Purchase Mode & Multi-Company Selection Flow', () => {
  test('carton purchase calculations accurately derive total units and unit cost', () => {
    // 10 cartons, 24 pieces per carton, 240 EGP per carton
    const res = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 10,
      unitsPerCarton: 24,
      cartonPrice: 240,
      pieces: 0,
      unitPrice: 0,
    });

    assert.equal(res.mode, 'cartons');
    assert.equal(res.cartons, 10);
    assert.equal(res.unitsPerCarton, 24);
    assert.equal(res.totalUnits, 240);
    assert.equal(res.totalPrice, 2400);
    assert.equal(res.unitCost, 10);
    assert.equal(res.autoFellBackToPieces, false);
  });

  test('creating purchase invoice in carton mode updates inventory quantity and records carton snapshot', () => {
    InventoryRepository.resetToInitialData();

    // Create a product with pack size of 20
    const prodRes = InventoryRepository.createProduct(
      {
        name: 'شيبسي عائلي بالجبنة',
        code: 'CHIPS-FAM-CHEESE',
        quantity: 0,
        costPrice: 5,
        piecesPerCarton: 20,
      } as any,
      'admin'
    );
    assert.equal(prodRes.success, true);
    const product = prodRes.product!;

    // Receive 5 cartons @ 100 EGP per carton (5 EGP per piece)
    const invoiceNum = `REC-CARTON-${Date.now()}`;
    const invoiceRes = InventoryRepository.createPurchaseInvoice({
      invoiceNumber: invoiceNum,
      supplierName: 'شركة شيبسي للصناعات الغذائية',
      performedBy: 'admin',
      items: [
        {
          productId: product.id,
          productName: product.name,
          quantityMode: 'cartons',
          cartons: 5,
          piecesPerCarton: 20,
          cartonPrice: 100,
          unitCost: 5,
          pieces: 100,
          quantity: 100,
        },
      ],
    });

    assert.equal(invoiceRes.success, true);
    assert.ok(invoiceRes.invoice);

    const savedItem = invoiceRes.invoice.items[0];
    assert.equal(savedItem.quantityMode, 'cartons');
    assert.equal(savedItem.cartons, 5);
    assert.equal(savedItem.piecesPerCarton, 20);
    assert.equal(savedItem.cartonPrice, 100);
    assert.equal(savedItem.quantity, 100);

    // Verify product stock incremented by 100 pieces (5 cartons * 20 pieces)
    const updatedProd = InventoryRepository.getProductById(product.id);
    assert.ok(updatedProd);
    assert.equal(updatedProd.quantity, 100);
  });

  test('carton mode computes pieces before a carton price is entered', () => {
    // The user has typed the carton count and pack size, but not the price yet.
    const res = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 3,
      unitsPerCarton: 12,
      cartonPrice: 0,
      pieces: 0,
      unitPrice: 0,
    });

    // The mode must stay cartons so the carton inputs do not disappear.
    assert.equal(res.mode, 'cartons');
    assert.equal(res.autoFellBackToPieces, false);
    assert.equal(res.totalUnits, 36);
    assert.equal(res.unitCost, 0);
    assert.equal(res.totalPrice, 0);
  });

  test('carton price is derived from the unit price when only the latter is known', () => {
    const res = calculatePackagePurchase({
      mode: 'cartons',
      cartons: 2,
      unitsPerCarton: 24,
      cartonPrice: 0,
      unitPrice: 5,
    });

    assert.equal(res.mode, 'cartons');
    assert.equal(res.totalUnits, 48);
    assert.equal(res.cartonPrice, 120);
    assert.equal(res.unitCost, 5);
    assert.equal(res.totalPrice, 240);
  });

  test('the pack size entered on a receipt is saved on the product for next time', () => {
    InventoryRepository.resetToInitialData();

    const prodRes = InventoryRepository.createProduct(
      {
        name: 'بسكويت كرتونة متغيرة',
        code: 'BISCUIT-PACK-CHANGE',
        quantity: 0,
        costPrice: 4,
        piecesPerCarton: 12,
      } as any,
      'admin'
    );
    assert.equal(prodRes.success, true);
    const product = prodRes.product!;

    const invoiceRes = InventoryRepository.createPurchaseInvoice({
      invoiceNumber: `REC-PACK-${Date.now()}`,
      supplierName: 'شركة بسكويت',
      performedBy: 'admin',
      items: [
        {
          productId: product.id,
          productName: product.name,
          quantityMode: 'cartons',
          cartons: 2,
          piecesPerCarton: 24, // label says 24, not the stored 12
          cartonPrice: 120,
          pieces: 48,
          quantity: 48,
        },
      ],
    });

    assert.equal(invoiceRes.success, true);
    const updatedProd = InventoryRepository.getProductById(product.id);
    assert.ok(updatedProd);
    assert.equal(updatedProd.quantity, 48);
    assert.equal(updatedProd.piecesPerCarton, 24);
  });

  test('a receipt changes the catalog sale price only when explicitly provided', () => {
    InventoryRepository.resetToInitialData();
    const created = InventoryRepository.createProduct({
      name: 'Receipt price test',
      code: 'RECEIPT-PRICE',
      quantity: 0,
      costPrice: 4,
      salePrice: 8,
      piecesPerCarton: 12,
    }, 'admin');
    assert.ok(created.success && created.product);
    const productId = created.product.id;
    const receive = (invoiceNumber: string, catalogSalePrice?: number) =>
      InventoryRepository.createPurchaseInvoice({
        invoiceNumber,
        supplierName: 'Test supplier',
        performedBy: 'admin',
        items: [{ productId, quantity: catalogSalePrice === undefined ? 1 : 2, unitCost: 4, catalogSalePrice }],
      });

    assert.equal(receive('REC-PRICE-OMITTED').success, true);
    assert.equal(InventoryRepository.getProductById(productId)?.salePrice, 8);

    assert.equal(receive('REC-PRICE-SET', 9.5).success, true);
    assert.equal(InventoryRepository.getProductById(productId)?.salePrice, 9.5);
    assert.equal(InventoryRepository.getProductById(productId)?.saleCartonPrice, 114);
    assert.equal(receive('REC-PRICE-INVALID', -1).success, false);
    assert.equal(InventoryRepository.getProductById(productId)?.salePrice, 9.5);
  });
});
