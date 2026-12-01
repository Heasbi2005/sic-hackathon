import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInventoryRepository,emptyDatabase} from '../../server/inventoryRepository';
import {calculateFinancialSummary,buildPartyAccounts,getInvoicePaymentSnapshot} from '../../src/utils/accounting';
import {buildInvoicePdfConfig,buildPaymentVoucherPdfConfig,buildReportHtmlDocument} from '../../src/utils/pdfExport';
const note='تعليمات التسليم الفعلية\nسطر ثانٍ طويل <img src=x onerror=alert(1)> & مرجع العميل';
function setup(){const db=emptyDatabase();const repo=createInventoryRepository(db);const p=repo.createProduct({name:'Isolated product',code:'ACTUAL',quantity:1000,costPrice:100,salePrice:270,piecesPerCarton:10},'test').product!;return {repo,id:p.id};}
function sale(repo:any,id:string,paidAmount:number,extra:any={}){const result=repo.createStockOutInvoice({customerName:'عميل فعلي',customerId:'C1',items:[{productId:id,pieces:10,unitPrice:270}],paidAmount,paymentMethod:paidAmount>0?'cash':'credit',notes:note,performedBy:'test',...extra});assert.equal(result.success,true,result.error);return result.invoice!;}
const summary=(repo:any)=>calculateFinancialSummary(repo.getFullData());

test('2700 invoice / 2000 received / 700 owed never counts unpaid sales as cash',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);assert.equal(invoice.finalTotal,2700);assert.equal(invoice.initialPaidAmount,2000);assert.equal(invoice.amountPaid,2000);assert.equal(invoice.remainingAmount,700);assert.equal(invoice.paymentStatus,'partial');
 assert.equal(summary(repo).cashInBox,2000);assert.equal(summary(repo).customersOwedToUs,700);assert.equal(summary(repo).netSales,2700);
 const account=buildPartyAccounts(repo.getFullData()).find(account=>account.partyId==='C1')!;assert.equal(account.netBalance,700);
 for(const paid of [2700,0]){const state=setup();const inv=sale(state.repo,state.id,paid);assert.equal(inv.paymentStatus,paid===0?'credit':'paid');assert.equal(inv.remainingAmount,2700-paid);assert.equal(summary(state.repo).cashInBox,paid);}
});

test('subsequent identical-valued payments with distinct operation IDs settle exactly once; retries replay and voids preserve history',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);
 const payment:any={direction:'IN',partyType:'customer',partyId:'C1',partyName:'عميل فعلي',linkedInvoiceId:invoice.id,linkedInvoiceType:'stock_out',amount:350,paymentMethod:'cash',performedBy:'test',notes:note};
 const first=repo.createPaymentVoucher({...payment,operationId:'receipt-1'});assert.equal(first.success,true);
 assert.equal(repo.createPaymentVoucher({...payment,operationId:'receipt-1'}).voucher!.id,first.voucher!.id);
 assert.equal(repo.createPaymentVoucher({...payment,amount:351,operationId:'receipt-1'}).success,false);
 assert.equal(repo.createPaymentVoucher({...payment,operationId:'receipt-2'}).success,true);
 assert.equal(repo.getStockOutInvoiceById(invoice.id)!.paymentStatus,'paid');assert.equal(summary(repo).cashInBox,2700);assert.equal(summary(repo).customersOwedToUs,0);
 assert.equal(repo.cancelPaymentVoucher(first.voucher!.id,'Correction','test').success,true);assert.equal(repo.cancelPaymentVoucher(first.voucher!.id,'Retry','test').success,true);
 assert.equal(summary(repo).cashInBox,2350);assert.equal(summary(repo).customersOwedToUs,350);assert.equal(repo.getPaymentVouchers().length,2);assert.equal(repo.getPaymentVouchers().find(v=>v.id===first.voucher!.id)!.status,'void');
});

test('supplier purchase and PAY-OUT settle payable without counting the invoice as fully paid early',()=>{
 const {repo,id}=setup();const result=repo.createPurchaseInvoice({supplierName:'مورد فعلي',supplierId:'S1',items:[{productId:id,pieces:10,unitCost:270}],paidAmount:2000,paymentMethod:'cash',performedBy:'test',notes:note});assert.equal(result.success,true);
 assert.equal(summary(repo).cashInBox,-2000);assert.equal(summary(repo).suppliersOwedByUs,700);
 assert.equal(repo.createPaymentVoucher({operationId:'supplier-700',direction:'OUT',partyType:'supplier',partyId:'S1',partyName:'مورد فعلي',linkedInvoiceId:result.invoice!.id,linkedInvoiceType:'purchase',amount:700,paymentMethod:'bank_transfer',performedBy:'test'}).success,true);
 assert.equal(summary(repo).cashInBox,-2700);assert.equal(summary(repo).suppliersOwedByUs,0);
});

test('returns offset debt first; actual refund vouchers reverse cash and supplier/customer credits',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2700);
 const ret=repo.recordCustomerReturn({productId:id,quantity:1,party:'عميل فعلي',reason:'Return',disposition:'resaleable',originalInvoiceId:invoice.id,originalItemId:invoice.items[0].id,settlementMode:'credit',performedBy:'test',notes:note});assert.equal(ret.success,true);assert.equal(summary(repo).cashInBox,2700);assert.equal(summary(repo).customersOwedByUs,270);
 const refund=repo.createPaymentVoucher({operationId:'refund',direction:'OUT',partyType:'customer',partyId:'C1',partyName:'عميل فعلي',linkedInvoiceId:invoice.id,linkedInvoiceType:'stock_out',amount:270,performedBy:'test'});assert.equal(refund.success,true,refund.error);assert.equal(summary(repo).cashInBox,2430);assert.equal(summary(repo).customersOwedByUs,0);
 assert.equal(repo.cancelPaymentVoucher(refund.voucher!.id,'Refund correction','test').success,true);assert.equal(summary(repo).cashInBox,2700);assert.equal(summary(repo).customersOwedByUs,270);
});

test('overpayment credits refund without duplicate balances and cannot be invalidated beneath an active refund',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,0);
 const payment=repo.createPaymentVoucher({operationId:'advance',direction:'IN',partyType:'customer',partyId:'C1',partyName:'عميل فعلي',linkedInvoiceId:invoice.id,linkedInvoiceType:'stock_out',amount:2800,overpaymentHandling:'credit',performedBy:'test'});assert.equal(payment.success,true);assert.equal(summary(repo).customersOwedByUs,100);
 const refund=repo.createPaymentVoucher({operationId:'advance-refund',direction:'OUT',partyType:'customer',partyId:'C1',partyName:'عميل فعلي',amount:100,performedBy:'test'});assert.equal(refund.success,true,refund.error);assert.equal(summary(repo).cashInBox,2700);assert.equal(summary(repo).customersOwedByUs,0);
 assert.equal(repo.cancelPaymentVoucher(payment.voucher!.id,'Invalid reversal','test').success,false);
 assert.equal(repo.cancelPaymentVoucher(refund.voucher!.id,'Correct reversal','test').success,true);assert.equal(summary(repo).customersOwedByUs,100);
});

test('different party IDs with the same name never merge debts or accept each other’s payment',()=>{
 const {repo,id}=setup();const first=sale(repo,id,0);sale(repo,id,0,{customerId:'C2'});
 const accounts=buildPartyAccounts(repo.getFullData()).filter(account=>account.partyType==='customer');assert.equal(accounts.length,2);assert.equal(accounts[0].receivables,2700);assert.equal(accounts[1].receivables,2700);
 assert.equal(repo.createPaymentVoucher({direction:'IN',partyType:'customer',partyId:'C2',partyName:'عميل فعلي',linkedInvoiceId:first.id,linkedInvoiceType:'stock_out',amount:10,performedBy:'test'}).success,false);
});

test('invalid payment inputs and persistence failure roll back every financial and stock mutation',()=>{
 const {repo,id}=setup();for(const paidAmount of [-1,NaN,Infinity]){const before=JSON.stringify(repo.getFullData());const result=repo.createStockOutInvoice({customerName:'Buyer',items:[{productId:id,pieces:1,unitPrice:270}],paidAmount,performedBy:'test'});assert.equal(result.success,false);assert.equal(JSON.stringify(repo.getFullData()),before);}
 assert.equal(repo.createStockOutInvoice({customerName:'Buyer',items:[{productId:id,pieces:1,unitPrice:270}],paymentStatus:'partial',performedBy:'test'}).success,false);
 const failing=createInventoryRepository(repo.getFullData(),()=>{throw new Error('isolated failed persistence');});const before=JSON.stringify(failing.getFullData());assert.throws(()=>sale(failing,id,2000),/isolated failed persistence/);assert.equal(JSON.stringify(failing.getFullData()),before);
});

test('notes-only edits preserve payment history, support empty values and print safe multiline Arabic across all invoice profiles',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);const paymentSnapshot=getInvoicePaymentSnapshot(invoice);
 assert.equal(repo.updateDocumentNotes('stock_out',invoice.id,note,'test').success,true);assert.deepEqual(getInvoicePaymentSnapshot(repo.getStockOutInvoiceById(invoice.id)!),paymentSnapshot);
 for(const profile of ['STANDARD_WIDE','THERMAL_80','THERMAL_58'] as const){const config=buildInvoicePdfConfig({type:'stock_out',data:repo.getStockOutInvoiceById(invoice.id)!},{profile});assert.equal(config.notes,note);const html=buildReportHtmlDocument(config);assert.match(html,/white-space: pre-wrap/);assert.match(html,/&lt;img/);assert.ok(!html.includes('<img src=x'));assert.ok(html.includes('سطر ثانٍ'));assert.match(html,/سداد جزئي/);}
 assert.equal(repo.updateDocumentNotes('stock_out',invoice.id,'','test').success,true);const html=buildReportHtmlDocument(buildInvoicePdfConfig({type:'stock_out',data:repo.getStockOutInvoiceById(invoice.id)!}));assert.ok(!html.includes('class="notes-box invoice-notes"'));
});

test('legacy partial records remain unchanged until an actual historical payment is supplied',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);const db=structuredClone(repo.getFullData());const legacy=db.stockOutInvoices[0];delete legacy.amountPaid;delete legacy.initialPaidAmount;delete legacy.remainingAmount;legacy.paymentStatus='partial';const original=JSON.stringify(legacy);
 const restored=createInventoryRepository(db);assert.equal(JSON.stringify(restored.getFullData().stockOutInvoices[0]),original);assert.equal(getInvoicePaymentSnapshot(restored.getStockOutInvoiceById(invoice.id)!).paymentDataIncomplete,true);assert.equal(summary(restored).paymentDataIncomplete,true);
 assert.equal(restored.repairLegacyPayment('stock_out',invoice.id,2000,'cash','test').success,true);assert.equal(summary(restored).cashInBox,2000);assert.equal(summary(restored).customersOwedToUs,700);
});

test('cash-bearing invoice deletion is blocked; unpaid cancellation reverses stock/debt safely',()=>{
 const {repo,id}=setup();const paid=sale(repo,id,2000);assert.equal(repo.deleteStockOutInvoice(paid.id,'test').success,false);assert.equal(summary(repo).cashInBox,2000);
 const unpaid=sale(repo,id,0,{invoiceNumber:'UNPAID-CANCEL',allowDuplicateFingerprint:true});const stock=repo.getProductById(id)!.quantity;assert.equal(repo.deleteStockOutInvoice(unpaid.id,'test').success,true);assert.equal(repo.getProductById(id)!.quantity,stock+10);assert.equal(summary(repo).customersOwedToUs,700);
});


test('stale Paid caches are rebuilt from initial receipts and actual confirmed voucher allocations',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);const db=structuredClone(repo.getFullData());db.stockOutInvoices[0].amountPaid=2700;db.stockOutInvoices[0].remainingAmount=0;db.stockOutInvoices[0].paymentStatus='paid';
 const restored=createInventoryRepository(db);assert.equal(restored.getStockOutInvoiceById(invoice.id)!.paymentStatus,'partial');assert.equal(restored.getStockOutInvoiceById(invoice.id)!.amountPaid,2000);assert.equal(summary(restored).cashInBox,2000);assert.equal(summary(restored).customersOwedToUs,700);
});

test('optional notes persist after reload on purchases, sales, both returns and payment vouchers without changing balances',()=>{
 const {repo,id}=setup();const invoice=sale(repo,id,2000);
 const purchase=repo.createPurchaseInvoice({supplierName:'Supplier',items:[{productId:id,pieces:10,unitCost:100}],paidAmount:0,performedBy:'test'}).invoice!;
 const customerReturn=repo.recordCustomerReturn({productId:id,quantity:1,party:'عميل فعلي',reason:'Return',disposition:'resaleable',originalInvoiceId:invoice.id,originalItemId:invoice.items[0].id,settlementMode:'credit',performedBy:'test'}).returnRecord!;
 const supplierReturn=repo.recordSupplierReturn({productId:id,quantity:1,supplierName:'Supplier',reason:'Return',originalInvoiceId:purchase.id,originalItemId:purchase.items[0].id,settlementMode:'credit',performedBy:'test'}).returnRecord!;
 const voucher=repo.createPaymentVoucher({direction:'IN',partyType:'customer',partyId:'C1',partyName:'عميل فعلي',amount:100,performedBy:'test'}).voucher!;
 const before=summary(repo);
 for(const [type,document] of [['stock_out',invoice],['purchase',purchase],['customer_return',customerReturn],['supplier_return',supplierReturn],['payment',voucher]] as const){assert.equal(repo.updateDocumentNotes(type,document.id,note,'test').success,true);}
 const reloaded=createInventoryRepository(structuredClone(repo.getFullData()));const data=reloaded.getFullData();
 for(const document of [...data.purchaseInvoices,...data.stockOutInvoices,...data.returns,...data.paymentVouchers])assert.equal(document.notes,note);
 assert.deepEqual(summary(reloaded),before);
});
