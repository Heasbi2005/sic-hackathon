import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryRepository, emptyDatabase } from '../../server/inventoryRepository';
import { financialSummary } from '../../src/utils/financialSummary';
import { allocateNetAmounts, returnAmount, calculateInvoiceTotals } from '../../src/utils/invoice';
import { dashboardAnalytics } from '../../src/utils/dashboard';

function setup() {
  const repo = createInventoryRepository(emptyDatabase());
  const product = repo.createProduct({name:'Recorded product',code:'REAL',quantity:0,costPrice:0,salePrice:15,piecesPerCarton:12},'test').product!;
  const purchase = repo.createPurchaseInvoice({supplierName:'Supplier',invoiceNumber:'P-1',items:[{productId:product.id,quantityMode:'cartons',cartons:2,piecesPerCarton:12,cartonPrice:120,discountType:'percentage',discountValue:10,salePrice:15,batchNumber:'B1'}],invoiceDiscountType:'percentage',invoiceDiscountValue:10,performedBy:'test'});
  assert.equal(purchase.success,true);
  return {repo,productId:product.id,purchase:purchase.invoice!};
}

test('discounted cartons -> sale -> partial return reconciles historical profit and stock', () => {
  const {repo,productId,purchase} = setup();
  assert.equal(purchase.netTotal,194.4);
  assert.equal(repo.getProductById(productId)!.quantity,24);
  assert.equal(repo.getProductById(productId)!.costPrice,8.1);
  assert.equal(repo.getProductById(productId)!.salePrice,15);
  const sale = repo.createStockOutInvoice({customerName:'Customer',invoiceNumber:'S-1',items:[{productId,pieces:12,unitPrice:15,discountType:'percentage',discountValue:10}],invoiceDiscountType:'fixed',invoiceDiscountValue:12,performedBy:'test'}).invoice!;
  assert.equal(sale.finalTotal,150);
  assert.equal(sale.items[0].unitCostAtSale,8.1);
  assert.equal(sale.items[0].finalNetLineTotal,150);
  repo.updateProduct(productId,{salePrice:99});
  const ret = repo.recordCustomerReturn({productId,quantity:3,party:'Customer',reason:'Return',disposition:'resaleable',originalInvoiceId:sale.id,originalItemId:sale.items[0].id,performedBy:'test'});
  assert.equal(ret.success,true);
  assert.equal(ret.returnRecord!.totalRefundAmount,37.5);
  assert.equal(repo.getProductById(productId)!.quantity,15);
  assert.equal(repo.getProductById(productId)!.batches!.reduce((sum,b)=>sum+b.remainingQuantity,0),15);
  const summary = financialSummary(repo.getStockOutInvoices(),repo.getFullData().returns);
  assert.deepEqual(summary,{revenue:112.5,cogs:72.9,grossProfit:39.6,margin:35.2,missingCosts:false});
  assert.equal(repo.deleteStockOutInvoice(sale.id).success,false);
  assert.equal(repo.deleteReturn(ret.returnRecord!.id).success,true);
  assert.equal(repo.deleteStockOutInvoice(sale.id).success,true);
  assert.equal(repo.getProductById(productId)!.quantity,24);
  assert.equal(repo.getProductById(productId)!.batches!.reduce((sum,b)=>sum+b.remainingQuantity,0),24);
  assert.equal(repo.getFullData().movements.filter(m=>m.reference===sale.invoiceNumber).length,0);
});

test('supplier returns use all original discounts and can be reversed without changing valuation', () => {
  const {repo,productId,purchase} = setup();
  const ret = repo.recordSupplierReturn({productId,quantity:6,supplierName:'Supplier',reason:'Return',originalInvoiceId:purchase.id,originalItemId:purchase.items[0].id,performedBy:'test'});
  assert.equal(ret.success,true);
  assert.equal(ret.returnRecord!.totalRefundAmount,48.6);
  assert.equal(repo.getProductById(productId)!.quantity,18);
  assert.equal(repo.getProductById(productId)!.costPrice,8.1);
  assert.equal(repo.deletePurchaseInvoice(purchase.id).success,false);
  assert.equal(repo.deleteReturn(ret.returnRecord!.id).success,true);
  assert.equal(repo.getProductById(productId)!.quantity,24);
  assert.equal(repo.getProductById(productId)!.costPrice,8.1);
  assert.equal(repo.getPurchaseInvoices()[0].items[0].returnedQuantity,0);
});

test('invalid invoice/item links and fractional returns leave all state unchanged', () => {
  const {repo,productId,purchase} = setup();
  for (const patch of [{quantity:0.5},{originalItemId:'invalid'},{originalInvoiceId:'missing'}]) {
    const before = JSON.stringify(repo.getFullData());
    assert.equal(repo.recordSupplierReturn({productId,quantity:1,supplierName:'Supplier',reason:'Return',originalInvoiceId:purchase.id,originalItemId:purchase.items[0].id,performedBy:'test',...patch}).success,false);
    assert.equal(JSON.stringify(repo.getFullData()),before);
  }
});

test('cent allocation and cumulative partial refunds conserve totals, including zero and loss', () => {
  assert.deepEqual(allocateNetAmounts([1,1,1],0.01),[1,0.99,1]);
  assert.equal([0,1,2].reduce((sum,already)=>sum+returnAmount(1,3,already,1),0),1);
  assert.equal(calculateInvoiceTotals([{pieces:1,lineSubtotal:10,lineDiscount:0}], 'percentage',150).invoiceDiscountAmount,10);
  const inv:any = {status:'confirmed',finalTotal:5,items:[{pieces:1,unitCostAtSale:10}]};
  assert.equal(financialSummary([inv],[]).grossProfit,-5);
  delete inv.items[0].unitCostAtSale;
  assert.equal(financialSummary([inv],[]).grossProfit,null);
});

test('dashboard revenue reverses confirmed customer refunds on their recorded day', () => {
 const date = new Date('2026-11-03T12:00:00Z');
 const inv:any={status:'confirmed',date:date.toISOString(),finalTotal:100};
 const ret:any={direction:'customer',status:'confirmed',timestamp:date.toISOString(),totalRefundAmount:25};
 assert.equal(dashboardAnalytics([], [inv], [], 'today', date, [ret]).todaySales,75);
});


test('a failed persistence rolls back stock, invoices, returns and audit writes atomically', () => {
  let writes = 0;
  // Seed via an independent in-memory repository; never touch disk or Google.
  const initial = setup().repo.getFullData();
  const failing = createInventoryRepository(initial,() => { writes++; throw new Error('isolated write failure'); });
  const before = JSON.stringify(failing.getFullData());
  assert.throws(()=>failing.createStockOutInvoice({customerName:'Buyer',items:[{productId:initial.products[0].id,pieces:1,unitPrice:15}],performedBy:'test'}),/isolated write failure/);
  assert.equal(JSON.stringify(failing.getFullData()),before);
  assert.equal(writes,1);
});


test('stock-only returns do not invent a financial refund from the current product price', () => {
  const {repo,productId} = setup();
  const ret = repo.recordCustomerReturn({productId,quantity:1,party:'Buyer',reason:'Unlinked stock receipt',disposition:'resaleable',performedBy:'test'});
  assert.equal(ret.success,true);
  assert.equal(ret.returnRecord!.totalRefundAmount,undefined);
  assert.equal(financialSummary([],repo.getFullData().returns).grossProfit,null);
});

test('purchase invoice discount edits reconcile WAC and subsequent cancellation', () => {
 const {repo,productId,purchase}=setup();
 assert.equal(repo.updatePurchaseInvoice(purchase.id,{invoiceDiscountType:'fixed',invoiceDiscountValue:24},'test').success,true);
 assert.equal(repo.getProductById(productId)!.costPrice,8);
 assert.equal(repo.getPurchaseInvoices()[0].items[0].finalNetLineTotal,192);
 assert.equal(repo.deletePurchaseInvoice(purchase.id,'test').success,true);
 assert.equal(repo.getProductById(productId)!.quantity,0);
 assert.equal(repo.getProductById(productId)!.batches!.reduce((sum,b)=>sum+b.remainingQuantity,0),0);
});


test('actual payments, refunds, expenses and opening cash reconcile independently from revenue', () => {
 const {repo,productId} = setup();
 const sale=repo.createStockOutInvoice({customerName:'Buyer',invoiceNumber:'CREDIT',paymentStatus:'credit',items:[{productId,pieces:10,unitPrice:15}],performedBy:'test'}).invoice!;
 const post=(operationId:string,kind:any,amount:number,extra:any={})=>repo.recordFinancialEntry({operationId,kind,amount,date:'2026-11-03T10:00:00.000Z',notes:'Actual document',performedBy:'test',...extra});
 assert.equal(post('opening','opening_balance',1000,{date:'2020-01-01T00:00:00.000Z'}).success,true);
 const payment={invoiceId:sale.id,direction:'customer'};
 assert.equal(post('pay1','payment',100,payment).success,true);
 assert.equal(post('pay1','payment',100,payment).success,true);
 assert.equal(post('pay1','payment',101,payment).success,false);
 assert.equal(repo.getFullData().financialEntries!.filter(e=>e.operationId==='pay1').length,1);
 assert.equal(repo.getAccountingSummary().balances.find(b=>b.id===sale.id)!.balance,50);
 const ret=repo.recordCustomerReturn({productId,quantity:5,party:'Buyer',reason:'Actual return',disposition:'resaleable',originalInvoiceId:sale.id,originalItemId:sale.items[0].id,performedBy:'test'});
 assert.equal(ret.success,true);
 assert.equal(repo.getAccountingSummary().balances.find(b=>b.id===sale.id)!.balance,-25);
 assert.equal(post('refund','refund',25,payment).success,true);
 assert.equal(post('refund-excess','refund',1,payment).success,false);
 assert.equal(post('expense','expense',10).success,true);
 const summary=repo.getAccountingSummary();
 assert.equal(summary.revenue,75);
 assert.equal(summary.grossProfit,34.5);
 assert.equal(summary.expenseTotal,10);
 assert.equal(summary.netProfit,null);
 assert.equal(summary.cashMovement,-129.4); // purchase payment -194.4 +100 -25 -10
 assert.equal(summary.cashBalance,870.6);
 assert.equal(summary.balances.find(b=>b.id===sale.id)!.balance,0);
 assert.equal(post('close','expense_confirmation',0,{date:new Date().toISOString()}).success,true);
 assert.equal(repo.getAccountingSummary().netProfit,24.5);
});

test('legacy partial payment amount stays unknown until actual historical payment is entered', () => {
 const seeded=setup();
 const created=seeded.repo.createStockOutInvoice({customerName:'Buyer',paymentStatus:'credit',items:[{productId:seeded.productId,pieces:1,unitPrice:15}],performedBy:'test'}).invoice!;
 const legacyData=structuredClone(seeded.repo.getFullData());
 const legacyInvoice=legacyData.stockOutInvoices.find(item=>item.id===created.id)!;
 delete legacyInvoice.initialPaidAmount;delete legacyInvoice.amountPaid;delete legacyInvoice.remainingAmount;legacyInvoice.paymentStatus='partial';delete legacyInvoice.paymentMethod;
 const repo=createInventoryRepository(legacyData);
 const invoice=repo.getStockOutInvoiceById(created.id)!;
 assert.equal(repo.getAccountingSummary().cashMovement,null);
 const base:any={operationId:'history',amount:5,date:'2026-11-03T11:00:00.000Z',notes:'Historical payment receipt',invoiceId:invoice.id,direction:'customer',performedBy:'test'};
 const snapshot=JSON.stringify(repo.getFullData());
 assert.equal(repo.recordFinancialEntry({...base,kind:'payment'}).success,false);
 assert.equal(JSON.stringify(repo.getFullData()),snapshot);
 assert.equal(repo.recordFinancialEntry({...base,kind:'payment_history'}).success,true);
 assert.equal(repo.getAccountingSummary().balances.find(b=>b.id===invoice.id)!.balance,10);
});


test('explicit partial invoice payments persist and invalid payment amounts roll back receipt stock', () => {
 const {repo,productId}=setup();
 const invoice=repo.createPurchaseInvoice({supplierName:'Supplier',invoiceNumber:'PARTIAL',paymentStatus:'partial',initialPaidAmount:25,items:[{productId,pieces:10,unitCost:5}],performedBy:'test'});
 assert.equal(invoice.success,true);
 assert.equal(repo.getAccountingSummary().balances.find(balance=>balance.id===invoice.invoice!.id)!.balance,25);
 const before=JSON.stringify(repo.getFullData());
 assert.equal(repo.createPurchaseInvoice({supplierName:'Supplier',invoiceNumber:'INVALID-PAID',paymentStatus:'partial',initialPaidAmount:100,items:[{productId,pieces:1,unitCost:5}],performedBy:'test'}).success,false);
 assert.equal(JSON.stringify(repo.getFullData()),before);
});


test('repeated return operation IDs replay the same result and reject changed requests', () => {
 const {repo,productId,purchase}=setup();
 const params={operationId:'return-once',productId,quantity:2,supplierName:'Supplier',reason:'Original return',originalInvoiceId:purchase.id,originalItemId:purchase.items[0].id,performedBy:'test'};
 const first=repo.recordSupplierReturn({...params});assert.equal(first.success,true);
 const quantity=repo.getProductById(productId)!.quantity;
 assert.deepEqual(repo.recordSupplierReturn({...params}),first);
 assert.equal(repo.getProductById(productId)!.quantity,quantity);
 assert.equal(repo.recordSupplierReturn({...params,quantity:3}).success,false);
 assert.equal(repo.getProductById(productId)!.quantity,quantity);
});


test('damaged returns reverse COGS while recording damage separately from gross profit', () => {
 const {repo,productId}=setup();
 const sale=repo.createStockOutInvoice({customerName:'Buyer',items:[{productId,pieces:1,unitPrice:15}],performedBy:'test'}).invoice!;
 assert.equal(repo.recordCustomerReturn({productId,quantity:1,party:'Buyer',reason:'Damaged',disposition:'damaged',originalInvoiceId:sale.id,originalItemId:sale.items[0].id,performedBy:'test'}).success,true);
 const summary=repo.getAccountingSummary();
 assert.equal(summary.revenue,0);assert.equal(summary.cogs,0);assert.equal(summary.grossProfit,0);assert.equal(summary.damagedLoss,8.1);
});
