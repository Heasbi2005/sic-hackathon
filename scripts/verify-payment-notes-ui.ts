import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createInventoryRepository,emptyDatabase} from '../server/inventoryRepository';
import {calculateFinancialSummary} from '../src/utils/accounting';
import {buildInvoicePdfConfig,buildPaymentVoucherPdfConfig,buildReportHtmlDocument,type PrintableInvoice} from '../src/utils/pdfExport';
import {resolvePrintProfile,calculateThermalPageHeightMm,type PrintProfileName} from '../src/utils/printProfiles';
const output=path.join(os.tmpdir(),'v-inventory-payment-notes-qa');await fs.mkdir(output,{recursive:true});
const repo=createInventoryRepository(emptyDatabase());
const product=repo.createProduct({name:'منتج اختبار مالي',code:'UI-TEST',barcode:'6220000000001',quantity:1000,costPrice:1000,salePrice:2700,piecesPerCarton:1},'test').product!;
const notes='التسليم على العنوان المؤكد\nيرجى الاتصال قبل الوصول';
const browser=await chromium.launch({headless:true,channel:'msedge'});
try{
 const page=await browser.newPage({viewport:{width:1365,height:1000}});const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());const parts=url.pathname.split('/').filter(Boolean);const body=route.request().method()==='GET'?{}:route.request().postDataJSON() || {};let result:any={};let status=200;
  if(url.pathname==='/api/auth/me')result={authenticated:true,user:{id:'isolated-admin',fullName:'Local test',role:'admin',status:'active'}};
  else if(url.pathname==='/api/inventory/data')result=repo.getFullData();
  else if(parts[2]==='stock-out-invoices' && route.request().method()==='POST')result=repo.createStockOutInvoice({...body,performedBy:'test'});
  else if(parts[2]==='payment-vouchers' && route.request().method()==='POST')result=parts[4]==='void'?repo.cancelPaymentVoucher(parts[3],body.reason,'test'):repo.createPaymentVoucher({...body,operationId:route.request().headers()['idempotency-key'],performedBy:'test'});
  else if(parts[2]==='document-notes')result=repo.updateDocumentNotes(parts[3],parts[4],body.notes,'test');
  else if(parts[2]==='barcode'){const found=repo.getProductByBarcode(decodeURIComponent(parts[3]));result=found?{found:true,product:found}:{found:false};if(!found)status=404;}
  else if(url.pathname==='/api/workspace/status')result={connected:false,storageMode:'local_json'};
  if(result.success===false)status=400;await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
 });
 await page.goto('http://127.0.0.1:4184/quick-sell');const scan=page.getByPlaceholder('امسح الباركود، أو اكتب SKU واضغط Enter للإضافة المباشرة...');await scan.waitFor();
 await page.getByLabel('اسم العميل',{exact:true}).fill('عميل متحقق');await scan.fill(product.barcode);await scan.press('Enter');
 await page.getByLabel('المبلغ المدفوع الآن',{exact:true}).fill('2000');await page.getByLabel('طريقة الدفع',{exact:true}).selectOption('cash');await page.getByLabel('ملاحظات',{exact:true}).fill(notes);
 await page.getByRole('button',{name:'حفظ الفاتورة وتأكيد صرف البضاعة',exact:true}).click();await page.waitForFunction(()=>document.body.innerText.includes('تم حفظ'));
 const invoice=repo.getStockOutInvoices()[0];assert.equal(invoice.finalTotal,2700);assert.equal(invoice.amountPaid,2000);assert.equal(invoice.remainingAmount,700);assert.equal(invoice.paymentStatus,'partial');assert.equal(invoice.notes,notes);assert.equal(calculateFinancialSummary(repo.getFullData()).cashInBox,2000);
 await page.goto('http://127.0.0.1:4184/accounts');const accountRow=page.locator('tr').filter({hasText:'عميل متحقق'});await accountRow.getByRole('button',{name:/إيصال استلام|سند قبض|تحصيل/}).click();assert.equal(await page.getByLabel('قيمة الدفعة الحالية',{exact:true}).inputValue(),'700');
 await page.getByRole('button',{name:/إصدار (إيصال استلام|PAY-IN)/,exact:true}).click();await page.waitForFunction(()=>document.body.innerText.includes('PAY-IN-00001'));
 assert.equal(repo.getStockOutInvoiceById(invoice.id)!.paymentStatus,'paid');assert.equal(calculateFinancialSummary(repo.getFullData()).cashInBox,2700);assert.equal(calculateFinancialSummary(repo.getFullData()).customersOwedToUs,0);
 await page.goto('http://127.0.0.1:4184/invoices');const row=page.locator('tr').filter({hasText:invoice.invoiceNumber});await row.getByTitle('معاينة الفاتورة وطباعتها كـ PDF').click();
 const edited=notes+'\nمرجع إضافي <بيانات نصية>';await page.getByLabel('ملاحظات',{exact:true}).fill(edited);await page.getByRole('button',{name:'حفظ الملاحظات',exact:true}).click();await page.waitForFunction(()=>document.body.innerText.includes('تم حفظ الملاحظات'));
 assert.equal(repo.getStockOutInvoiceById(invoice.id)!.notes,edited);assert.equal(repo.getStockOutInvoiceById(invoice.id)!.amountPaid,2700);
 for(const width of [1365,390]){await page.setViewportSize({width,height:1000});await page.waitForFunction(()=>matchMedia('(min-width:1024px)').matches || document.querySelector('aside')!.getBoundingClientRect().left>=innerWidth);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(output,`invoice-notes-${width}.png`),fullPage:true,animations:'disabled'});}
 assert.deepEqual(errors,[]);console.log('PASS: actual UI 2700/2000/700, Accounts settlement, notes persistence and RTL desktop/mobile');
 if(!process.argv.includes('--skip-pdf')){
  await page.setViewportSize({width:1365,height:1000});
  const downloadEvent=page.waitForEvent('download',{timeout:60000});await page.getByTitle('تصدير وحفظ الفاتورة كملف PDF').click();const downloaded=await downloadEvent;await downloaded.saveAs(path.join(output,'sale-STANDARD_WIDE.pdf'));
  console.log('PASS: actual invoice PDF download after notes edit');
  const printRepo=createInventoryRepository(emptyDatabase());const p=printRepo.createProduct({name:'منتج مستند فعلي',code:'PRINT',quantity:1000,costPrice:100,salePrice:270,piecesPerCarton:10},'test').product!;
  const longNotes=notes+'\n'+('تفاصيل التسليم مؤكدة ومتعددة الأسطر. '.repeat(20))+'\nمرجع_طويل_'+('ABC123'.repeat(35));
  const purchase=printRepo.createPurchaseInvoice({supplierName:'مورد اختبار',items:[{productId:p.id,pieces:10,unitCost:100}],paidAmount:200,paymentMethod:'cash',notes:longNotes,performedBy:'test'}).invoice!;
  const sale=printRepo.createStockOutInvoice({customerName:'عميل اختبار',items:[{productId:p.id,pieces:10,unitPrice:270}],paidAmount:2000,paymentMethod:'cash',notes:longNotes,performedBy:'test'}).invoice!;
  const customerReturn=printRepo.recordCustomerReturn({productId:p.id,quantity:1,party:'عميل اختبار',reason:'سبب المرتجع الفعلي',disposition:'resaleable',originalInvoiceId:sale.id,originalItemId:sale.items[0].id,settlementMode:'credit',notes:longNotes,performedBy:'test'}).returnRecord!;
  const supplierReturn=printRepo.recordSupplierReturn({productId:p.id,quantity:1,supplierName:'مورد اختبار',reason:'سبب المرتجع الفعلي',originalInvoiceId:purchase.id,originalItemId:purchase.items[0].id,settlementMode:'credit',notes:longNotes,performedBy:'test'}).returnRecord!;
  const incoming=printRepo.createPaymentVoucher({direction:'IN',partyType:'customer',partyName:'عميل اختبار',amount:20,notes:longNotes,performedBy:'test'}).voucher!;
  const outgoing=printRepo.createPaymentVoucher({direction:'OUT',partyType:'supplier',partyName:'مورد اختبار',amount:20,notes:longNotes,performedBy:'test'}).voucher!;
  const docs:Array<{name:string;invoice?:PrintableInvoice;voucher?:typeof incoming}>=[{name:'sale',invoice:{type:'stock_out',data:sale}},{name:'purchase',invoice:{type:'purchase',data:purchase}},{name:'customer-return',invoice:{type:'customer_return',data:customerReturn}},{name:'supplier-return',invoice:{type:'supplier_return',data:supplierReturn}},{name:'pay-in',voucher:incoming},{name:'pay-out',voucher:outgoing}];
  const printPage=await browser.newPage();await printPage.route('https://fonts.**',route=>route.abort());
  for(const doc of docs)for(const profileName of ['STANDARD_WIDE','THERMAL_80','THERMAL_58'] as PrintProfileName[]){
   const config=doc.invoice?buildInvoicePdfConfig(doc.invoice,{profile:profileName}):buildPaymentVoucherPdfConfig(doc.voucher!,profileName);const profile=resolvePrintProfile(profileName);const width=profile.renderWidthPx;
   await printPage.setViewportSize({width,height:1200});await printPage.setContent(buildReportHtmlDocument(config),{waitUntil:'domcontentloaded'});await printPage.emulateMedia({media:'print'});
   assert.equal(await printPage.locator('.invoice-notes').count(),1);assert.ok((await printPage.locator('.invoice-notes').innerText()).includes('مرجع_طويل_'));
   const overflow=await printPage.locator('.invoice-notes').evaluate(element=>element.scrollWidth>element.clientWidth+1);assert.equal(overflow,false,`${doc.name} ${profileName} notes clipped`);
   const height=await printPage.evaluate(()=>document.body.scrollHeight);const heightMm=calculateThermalPageHeightMm(height,profile);
   if(!(doc.name==='sale' && profileName==='STANDARD_WIDE'))await printPage.pdf({path:path.join(output,`${doc.name}-${profileName}.pdf`),printBackground:true,...(profile.thermal?{width:`${profile.pageWidthMm}mm`,height:`${heightMm}mm`,preferCSSPageSize:false}:{preferCSSPageSize:true})});
   if(doc.name==='sale')await printPage.screenshot({path:path.join(output,`sale-${profileName}.png`),fullPage:true});
  }
  console.log('PASS: 18 rendered PDF documents across sales, purchases, both return types and payment vouchers in wide/80mm/58mm; multiline notes wrap without horizontal clipping');
 }
 console.log(output);
}finally{await browser.close();}
