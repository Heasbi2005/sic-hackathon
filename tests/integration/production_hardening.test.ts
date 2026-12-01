import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {InventoryRepository} from '../../server/storage';
import {isBatchSellable,findBestFEFOBatch} from '../../src/utils/financialEngine';

test('failed durable write throws and subsequent reads restore last saved inventory',t=>{
 InventoryRepository.resetToInitialData();
 const before=InventoryRepository.getFullData().products.length;
 const spy=t.mock.method(fs,'writeFileSync',()=>{throw new Error('disk full');});
 t.mock.method(console,'error',()=>{});
 assert.throws(()=>InventoryRepository.createProduct({name:'حفظ فاشل',code:'QA-DISK',quantity:3,costPrice:5},'اختبار'),/تعذّر حفظ/);
 spy.mock.restore();
 assert.equal(InventoryRepository.getFullData().products.length,before);
});
test('FEFO rejects expired, quarantined and invalid expiry batches',()=>{
 const at=new Date('2026-11-03T12:00:00Z');
 const batches=[{remainingQuantity:10,expiryDate:'2026-01-01'},{remainingQuantity:10,expiryDate:'bad'},{remainingQuantity:10,status:'quarantine'},{remainingQuantity:10,status:'expired'},{remainingQuantity:10,expiryDate:'2026-11-10'}];
 assert.equal(findBestFEFOBatch(batches,at),batches[4]);
 assert.equal(isBatchSellable(batches[0],at),false);
});

test('sales cannot consume expired stock or spill a selected batch into another',()=>{
 InventoryRepository.resetToInitialData();
 const product=InventoryRepository.createProduct({name:'اختبار الصلاحية',code:'QA-EXPIRY',quantity:10,costPrice:5,salePrice:10,batches:[{id:'old',productId:'',batchNumber:'OLD',receivedQuantity:5,remainingQuantity:5,unitCost:5,status:'active',expiryDate:'2020-01-01',createdAt:'2020-01-01'},{id:'fresh',productId:'',batchNumber:'FRESH',receivedQuantity:5,remainingQuantity:5,unitCost:5,status:'active',expiryDate:'2099-01-01',createdAt:'2026-01-01'}]} as any,'اختبار').product!;
 const args={customerName:'عميل',performedBy:'اختبار'};
 assert.equal(InventoryRepository.createStockOutInvoice({...args,items:[{productId:product.id,pieces:6,originalUnitPrice:10}]}).success,false);
 assert.equal(InventoryRepository.createStockOutInvoice({...args,items:[{productId:product.id,pieces:1,batchNumber:'OLD',originalUnitPrice:10}]}).success,false);
 const result=InventoryRepository.createStockOutInvoice({...args,items:[{productId:product.id,pieces:5,batchNumber:'FRESH',originalUnitPrice:10}]});
 assert.equal(result.success,true);
 const stored=InventoryRepository.getFullData().products.find(p=>p.id===product.id)!;
 assert.equal(stored.quantity,5);assert.equal(stored.batches?.find(b=>b.id==='old')?.remainingQuantity,5);assert.equal(stored.batches?.find(b=>b.id==='fresh')?.remainingQuantity,0);
});
