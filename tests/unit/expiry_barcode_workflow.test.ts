import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expiryAlerts,expiryAlertLevel,expiryDays,inventoryDay,validExpiryDate,earliestRemainingExpiry} from '../../src/utils/expiry';
import {newProductScanPath,safeReturnPath} from '../../src/utils/barcodeWorkflow';
import {parseBarcode} from '../../src/utils/barcodeParser';
import {createInventoryRepository,emptyDatabase} from '../../server/inventoryRepository';
const product=(extra:any={})=>({id:'P',name:'Real product',quantity:20,expiryDate:'2020-01-01',...extra}) as any;
const batch=(id:string,date?:string,quantity=5)=>({id,batchNumber:id,expiryDate:date,remainingQuantity:quantity,status:'active'}) as any;

test('expiry alerts use remaining batches, deduplicate stable IDs, and ignore stale aggregate/depleted dates',()=>{
 const p=product({batches:[batch('old','2020-01-01',0),batch('soon','2026-11-20'),batch('expired','2026-11-03'),batch('undated'),batch('soon','2026-11-20')]});
 const alerts=expiryAlerts([p],30,'2026-11-04');
 assert.equal(alerts.length,2);assert.deepEqual(alerts.map(a=>a.status),['expired','expiring_soon']);
 assert.equal(earliestRemainingExpiry(p),'2026-11-03');
 assert.equal(expiryAlerts([product({batches:[batch('gone','2020-01-01',0)]})],30,'2026-11-04').length,0);
 assert.equal(expiryAlerts([product({quantity:0})],30,'2026-11-04').length,0);
});
test('Cairo day boundaries, invalid/missing dates and the mandatory 60-day expiry window',()=>{
 assert.equal(inventoryDay(new Date('2026-11-03T23:00:00Z')),'2026-11-04');
 assert.equal(expiryDays('2026-11-04','2026-11-04'),0);assert.equal(expiryDays('2026-02-30'),null);assert.equal(expiryDays(undefined),null);
 assert.equal(validExpiryDate('2026-02-29'),false);assert.equal(validExpiryDate('2028-02-29'),true);
 assert.equal(expiryAlerts([product({expiryDate:'2027-01-04'})],10,'2026-11-04').length,0);
 assert.equal(expiryAlerts([product({expiryDate:'2026-11-20'})],10,'2026-11-04').length,1);
 assert.deepEqual([60,31,30,15,14,8,7,4,3,0,-1].map(expiryAlertLevel),['initial','initial','action','action','important','important','danger','danger','critical','critical','expired']);
});
test('basic codes never acquire metadata; GS1 supplies only encoded fields; routes preserve a safe origin',()=>{
 const basic=parseBarcode('6221001010111');assert.equal(basic.gs1Data,undefined);
 const path=new URL(newProductScanPath('(01)06221001010111(17)270415(10)ACTUAL-LOT','/quick-sell?customer=real'),'https://inventory.invalid');
 assert.equal(path.pathname,'/products/new');assert.equal(path.searchParams.get('barcode'),'6221001010111');assert.equal(path.searchParams.get('expiryDate'),'2027-04-15');assert.equal(path.searchParams.get('batchNumber'),'ACTUAL-LOT');
 assert.equal(path.searchParams.get('returnTo'),'/quick-sell?customer=real');
 assert.equal(new URL(newProductScanPath('6221001010111','/stock-in'),'https://inventory.invalid').searchParams.has('expiryDate'),false);
 assert.equal(parseBarcode('https://example.com/item?17=270415').gs1Data,undefined);
 for(const path of ['//evil.test/','https://evil.test/','/\\evil.test/','/products/new'])assert.equal(safeReturnPath(path),'/inventory');
});
test('server validates primary/alias/GTIN duplicate barcodes on creation, edit and linking',()=>{
 const repo=createInventoryRepository(emptyDatabase());
 const first=repo.createProduct({name:'First',code:'SKU1',barcode:'6221001010111',additionalBarcodes:['PACK-ONE']},'test');assert.equal(first.success,true);
 for(const data of [{barcode:'06221001010111'},{barcode:'PACK-ONE'},{additionalBarcodes:['6221001010111']}])assert.equal(repo.createProduct({name:'Duplicate',code:'SKU2',...data},'test').success,false);
 const second=repo.createProduct({name:'Second',code:'SKU2',barcode:'SECOND'},'test').product!;
 assert.equal(repo.updateProduct(second.id,{additionalBarcodes:['PACK-ONE']}).success,false);
 assert.equal(repo.updateProduct(first.product!.id,{additionalBarcodes:['PACK-ONE','PACK-TWO']}).success,true);
});
test('expiry-only receipts preserve old lot dates, reject conflicts atomically and deplete alerts on stock issue',()=>{
 const repo=createInventoryRepository(emptyDatabase());
 const p=repo.createProduct({name:'Expiry product',code:'EXP',quantity:5,costPrice:2,expiryDate:'2098-01-01',batchNumber:'ORIGINAL'},'test').product!;
 assert.equal(repo.stockIn({productId:p.id,quantity:5,reference:'Actual receipt',expiryDate:'2099-01-01',performedBy:'test'}).success,true);
 let stored=repo.getProductById(p.id)!;assert.equal(stored.batches!.length,2);assert.equal(stored.batches!.find(batch=>batch.batchNumber==='ORIGINAL')!.expiryDate,'2098-01-01');
 const before=JSON.stringify(repo.getFullData());assert.equal(repo.stockIn({productId:p.id,quantity:1,reference:'Conflict',batchNumber:'ORIGINAL',expiryDate:'2097-01-01',performedBy:'test'}).success,false);assert.equal(JSON.stringify(repo.getFullData()),before);
 assert.equal(repo.stockOut({productId:p.id,quantity:10,party:'Buyer',reference:'Issue',performedBy:'test'}).success,true);
 stored=repo.getProductById(p.id)!;assert.equal(stored.batches!.reduce((sum,b)=>sum+b.remainingQuantity,0),0);assert.equal(expiryAlerts([stored],36500).length,0);
});
test('customer returns restore original batch expiry and stock adjustments cannot leave ghost alerts',()=>{
 const repo=createInventoryRepository(emptyDatabase());const p=repo.createProduct({name:'Return lot',code:'RET',quantity:5,costPrice:2,expiryDate:'2099-01-01',batchNumber:'LOT'},'test').product!;
 const sale=repo.createStockOutInvoice({customerName:'Buyer',items:[{productId:p.id,pieces:5,unitPrice:4}],performedBy:'test'}).invoice!;
 assert.equal(repo.recordCustomerReturn({productId:p.id,quantity:2,party:'Buyer',reason:'Actual return',disposition:'resaleable',originalInvoiceId:sale.id,originalItemId:sale.items[0].id,performedBy:'test'}).success,true);
 assert.equal(expiryAlerts([repo.getProductById(p.id)!],36500)[0].expiryDate,'2099-01-01');
 assert.equal(repo.stockAdjustment(p.id,0,'Physical count','test').success,true);assert.equal(expiryAlerts([repo.getProductById(p.id)!],36500).length,0);
});
test('invalid dates and expiry setting ranges reject without mutations',()=>{
 const repo=createInventoryRepository(emptyDatabase());assert.equal(repo.createProduct({name:'Bad date',code:'BAD',expiryDate:'2026-02-30'},'test').success,false);
 assert.equal(repo.updateSettings({expiryAlertDays:60}).success,true);assert.equal(repo.getFullData().expiryAlertDays,60);
 for(const days of [59,0.5,3651,NaN])assert.equal(repo.updateSettings({expiryAlertDays:days}).success,false);
 assert.equal(repo.getFullData().expiryAlertDays,60);
});
