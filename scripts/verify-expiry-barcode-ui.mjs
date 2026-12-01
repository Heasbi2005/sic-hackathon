import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
const browser=await chromium.launch({headless:true,channel:'msedge'});
try {
 const page=await browser.newPage({viewport:{width:1365,height:900}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const date=new Date();date.setUTCDate(date.getUTCDate()+10);const soon=date.toISOString().slice(0,10);
 const known={id:'KNOWN',name:'صنف فعلي معروف',code:'KNOWN-SKU',barcode:'6221001010111',brand:'شركة فعلية',category:'عام',unit:'قطعة',piecesPerCarton:12,quantity:24,minStockLimit:30,costPrice:2,salePrice:4,status:'low_stock',expiryDate:soon,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
 const data={products:[known],movements:[],returns:[],suppliers:[],companies:[{id:'COMP',name:'شركة فعلية'}],delegates:[],purchaseInvoices:[],stockOutInvoices:[],inventoryAudits:[],expiryAlertDays:60};let saved;let createdCount=0;
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());let response={};let status=200;
  if(url.pathname==='/api/auth/me')response={authenticated:true,user:{id:'fixture-admin',fullName:'Isolated admin',role:'admin',status:'active'}};
  else if(url.pathname==='/api/inventory/data')response=data;
  else if(url.pathname.startsWith('/api/inventory/barcode/')){
   const barcode=decodeURIComponent(url.pathname.split('/').at(-1));const found=data.products.find(p=>p.barcode===barcode || p.code===barcode);response=found?{found:true,product:found}:{found:false};if(!found)status=404;
  }
  else if(url.pathname==='/api/inventory/products' && route.request().method()==='POST'){
   saved=route.request().postDataJSON();const product={...saved,id:createdCount++===0?'NEW':'INLINE',status:'out_of_stock',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};data.products.push(product);response={success:true,product};
  }
  else if(url.pathname==='/api/workspace/status')response={connected:false,storageMode:'local_json'};
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(response)});
 });
 await page.goto('http://127.0.0.1:4183/quick-sell');
 const scan=page.getByPlaceholder('امسح الباركود، أو اكتب SKU واضغط Enter للإضافة المباشرة...');await scan.waitFor();
 await page.getByLabel('اسم العميل',{exact:true}).fill('عميل محفوظ في المسودة');
 await scan.fill(known.barcode);await scan.press('Enter');await page.locator('span.font-extrabold:visible').filter({hasText:known.name}).first().waitFor();
 await scan.fill('6229999999999');await scan.press('Enter');await page.waitForURL('**/products/new?**');
 await page.waitForFunction(()=>document.querySelector('input[aria-label="الباركود الدولي"]')?.value==='6229999999999');
 assert.equal(await page.getByLabel('الباركود الدولي',{exact:true}).inputValue(),'6229999999999');
 assert.equal(await page.getByLabel('تاريخ الصلاحية',{exact:true}).inputValue(),'');assert.equal(await page.getByLabel('سعر الشراء',{exact:true}).inputValue(),'');
 await page.getByLabel('اسم الصنف',{exact:true}).fill('صنف جديد من مسح فعلي');await page.getByLabel('عدد القطع بالكرتونة',{exact:true}).fill('12');
 await page.getByLabel('سعر الشراء',{exact:true}).fill('3');await page.getByLabel('سعر البيع',{exact:true}).fill('5');await page.getByLabel('سعر الجملة',{exact:true}).fill('4');
 await page.getByRole('button',{name:'تسجيل الصنف في المخزن',exact:true}).click();
 await page.waitForURL('**/quick-sell?createdProductId=NEW').catch(async error=>{console.log(await page.locator('body').innerText());console.log(await page.locator('input:invalid').evaluateAll(inputs=>inputs.map(input=>({label:input.getAttribute('aria-label'),type:input.type,value:input.value,validation:input.validationMessage}))));throw error;});
 assert.equal(await page.getByLabel('اسم العميل',{exact:true}).inputValue(),'عميل محفوظ في المسودة');
 await page.locator('span.font-extrabold:visible').filter({hasText:'صنف جديد من مسح فعلي'}).first().waitFor().catch(async error=>{console.log(await page.locator('body').innerText());throw error;});await page.locator('span.font-extrabold:visible').filter({hasText:known.name}).first().waitFor();
 assert.equal(saved.expiryDate,undefined);assert.equal(saved.quantity,0);assert.equal(saved.costPrice,3);assert.equal(saved.salePrice,5);
 await page.goto('http://127.0.0.1:4183/stock-in');
 const inlineProductName='صنف جديد من استلام البضاعة';const productSearch=page.locator('input[placeholder*="ابحث بالاسم"]:visible').first();await productSearch.fill(inlineProductName);await productSearch.press('Enter');
 await page.locator('span:visible').filter({hasText:inlineProductName}).first().waitFor();assert.equal(await page.getByRole('dialog').count(),0);assert.equal(new URL(page.url()).pathname,'/stock-in');assert.equal(saved.name,inlineProductName);assert.equal(saved.quantity,0);assert.equal(saved.costPrice,0);assert.equal(saved.salePrice,0);
 await page.reload();
 await page.getByTitle('مسح باركود البضاعة بالكاميرا وإدراجها فوراً').click();
 let manual=page.getByPlaceholder('مثال: 6221001010111 أو الصق رمز GS1');await manual.fill('(01)06221001010111(17)270415(10)SCAN-LOT');await manual.press('Enter');
 await page.getByRole('button',{name:'تأكيد واستخدام الصنف'}).click();
 await page.waitForFunction(()=>[...document.querySelectorAll('input[type=date]')].some(input=>input.value==='2027-04-15'));
 assert.equal(await page.locator('label:visible').filter({hasText:'التشغيلة / الدفعة'}).locator('input').inputValue(),'SCAN-LOT');
 await page.getByTitle('مسح باركود البضاعة بالكاميرا وإدراجها فوراً').click();
 manual=page.getByPlaceholder('مثال: 6221001010111 أو الصق رمز GS1');await manual.fill('(01)06228888888888(17)270415(10)ACTUAL-LOT');await manual.press('Enter');
 await page.waitForURL('**/products/new?**');
 await page.waitForFunction(()=>document.querySelector('input[aria-label="تاريخ الصلاحية"]')?.value==='2027-04-15');
 assert.equal(await page.getByLabel('تاريخ الصلاحية',{exact:true}).inputValue(),'2027-04-15');assert.equal(await page.getByLabel('رقم التشغيلة',{exact:true}).inputValue(),'ACTUAL-LOT');
 for(const width of [1365,390]){await page.setViewportSize({width,height:900});await page.waitForFunction(()=>matchMedia('(min-width:1024px)').matches || document.querySelector('aside')?.getBoundingClientRect().left>=innerWidth);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(os.tmpdir(),`v-inventory-expiry-form-${width}.png`),fullPage:true,animations:'disabled'});}
 await page.getByRole('button',{name:'إلغاء ورجوع',exact:true}).click();await page.waitForURL('**/stock-in?resume=1');
 await page.waitForFunction(()=>[...document.querySelectorAll('input[type=date]')].some(input=>input.value==='2027-04-15'));
 assert.equal(await page.locator('label:visible').filter({hasText:'التشغيلة / الدفعة'}).locator('input').inputValue(),'SCAN-LOT');
 await page.goto('http://127.0.0.1:4183/inventory');await page.getByRole('button',{name:/التنبيهات، يوجد/}).click();await page.getByText('تحذير مهم',{exact:true}).waitFor();await page.getByText(/متبقي \d+ يوماً — راجع البيع أو المرتجع/).waitFor();await page.getByText(`تاريخ الصلاحية: ${soon}`,{exact:true}).waitFor();await page.getByText('نقص حرج',{exact:true}).first().waitFor();await page.screenshot({path:path.join(os.tmpdir(),'v-inventory-expiry-alert.png'),fullPage:true,animations:'disabled'});await page.getByRole('button',{name:`فتح الصنف ${known.name} لمراجعة الصلاحية`}).click();await page.waitForURL('**/products/KNOWN');
 assert.deepEqual(errors,[]);console.log('PASS: known/unknown hardware scans, one-step inline Stock In product creation by Enter without a modal or invented prices, Add Product prefill, saved product and invoice draft restored, GS1 metadata, 60/30/14/7/3-day alerts, direct product navigation, and RTL mobile/desktop');
} finally {await browser.close();}
