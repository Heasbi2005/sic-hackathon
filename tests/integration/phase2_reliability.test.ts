import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryRepository } from '../../server/storage';

test('sale rejects combined repeated lines exceeding stock without changing quantities or movements', () => {
 InventoryRepository.resetToInitialData();
 const product = InventoryRepository.createProduct({name:'اختبار تكرار البنود',code:'QA-DUPLICATE',quantity:10,costPrice:5,salePrice:10},'اختبار').product!;
 const before = JSON.stringify(InventoryRepository.getFullData());
 const result = InventoryRepository.createStockOutInvoice({customerName:'عميل اختبار',performedBy:'اختبار',items:[{productId:product.id,pieces:6,originalUnitPrice:10},{productId:product.id,pieces:6,originalUnitPrice:10}]});
 assert.equal(result.success,false);
 assert.equal(JSON.stringify(InventoryRepository.getFullData()),before);
});

test('sale rejects non-finite and fractional piece quantities', () => {
 InventoryRepository.resetToInitialData();
 const product = InventoryRepository.createProduct({name:'اختبار كمية',code:'QA-QUANTITY',quantity:10,costPrice:5,salePrice:10},'اختبار').product!;
 for(const pieces of [Infinity,1.5,NaN,-1]) {
 const before=JSON.stringify(InventoryRepository.getFullData());
 assert.equal(InventoryRepository.createStockOutInvoice({customerName:'عميل اختبار',performedBy:'اختبار',items:[{productId:product.id,pieces,originalUnitPrice:10}]}).success,false);
 assert.equal(JSON.stringify(InventoryRepository.getFullData()),before);
 }
});

test('goods receipt with barcode assigns barcode to new product and updates existing product', () => {
  InventoryRepository.resetToInitialData();

  // 1. Goods receipt with new item and custom barcode
  const customBarcode = '6221234567890';
  const resNew = InventoryRepository.createPurchaseInvoice({
    supplierName: 'شركة اختبار التوريد',
    performedBy: 'م/ وائل بهنسي',
    items: [
      {
        productName: 'صنف جديد بالباركود المسحوب',
        barcode: customBarcode,
        quantity: 24,
        unitCost: 15,
      },
    ],
  });

  assert.equal(resNew.success, true);
  const createdInv = resNew.invoice!;
  assert.equal(createdInv.items[0].barcode, customBarcode);

  // Verify product in db has the barcode
  const foundByBarcode = InventoryRepository.getProductByBarcode(customBarcode);
  assert.ok(foundByBarcode);
  assert.equal(foundByBarcode.barcode, customBarcode);
  assert.equal(foundByBarcode.quantity, 24);

  // 2. Goods receipt for existing product that had no barcode or needed barcode link
  const prodWithoutBarcode = InventoryRepository.createProduct(
    { name: 'صنف بدون باركود', code: 'NO-BARCODE', barcode: '', quantity: 5, costPrice: 20, salePrice: 30 },
    'اختبار'
  ).product!;

  const newScannedBarcode = '6229876543210';
  const resExisting = InventoryRepository.createPurchaseInvoice({
    supplierName: 'شركة توريد ثانية',
    performedBy: 'م/ وائل بهنسي',
    items: [
      {
        productId: prodWithoutBarcode.id,
        barcode: newScannedBarcode,
        quantity: 10,
        unitCost: 20,
      },
    ],
  });

  assert.equal(resExisting.success, true);
  const updatedProd = InventoryRepository.getProductById(prodWithoutBarcode.id)!;
  assert.equal(updatedProd.barcode, newScannedBarcode);
  assert.equal(updatedProd.quantity, 15);

  const foundUpdated = InventoryRepository.getProductByBarcode(newScannedBarcode);
  assert.ok(foundUpdated);
  assert.equal(foundUpdated.id, prodWithoutBarcode.id);
});
