import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
const browser = await chromium.launch({headless:true,channel:'msedge'});
try {
 const page = await browser.newPage({viewport:{width:1365,height:900}});
 const failures=[];page.on('pageerror',error=>failures.push(error.message));
 const data={products:[],movements:[],returns:[],suppliers:[],companies:[],delegates:[],purchaseInvoices:[],stockOutInvoices:[],inventoryAudits:[]};
 const summary={balances:[],cashMovement:0,cashBalance:null,expenseTotal:0,damagedLoss:0,expensesComplete:false,netProfit:null,revenue:0,cogs:0,grossProfit:0,margin:0,missingCosts:false};
 let entries=[];
 await page.route('**/api/**',async route=>{
  const pathname=new URL(route.request().url()).pathname;
  let response={};
  if(pathname==='/api/auth/me')response={authenticated:true,user:{id:'isolated-admin',username:'admin',fullName:'Test administrator',role:'admin',status:'active'}};
  else if(pathname==='/api/inventory/data')response=data;
  else if(pathname==='/api/inventory/financial-summary')response={summary,entries};
  else if(pathname==='/api/inventory/financial-entries'){
   assert.ok(route.request().headers()['idempotency-key']);
   const body=route.request().postDataJSON();assert.equal(body.kind,'expense');assert.equal(body.amount,12.5);
   entries=[{...body,id:'fixture-entry'}];summary.expenseTotal=12.5;summary.cashMovement=-12.5;response={success:true};
  }
  else if(pathname==='/api/workspace/status')response={connected:false,storageMode:'local_json',message:'Isolated fixture'};
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response)});
 });
 await page.goto('http://127.0.0.1:4182/profit-loss');
 await page.getByRole('heading',{name:'الخلاصة المالية'}).waitFor();
 await page.getByText('فلوس لينا',{exact:true}).first().waitFor();
 await page.getByText('فلوس علينا',{exact:true}).first().waitFor();
 const dashboardTop=await page.getByText('رصيد الخزينة',{exact:true}).first().evaluate(element=>element.getBoundingClientRect().top);
 const accountingTop=await page.getByText('تسجيل المصروفات والحركات النقدية - تفاصيل للمحاسبة',{exact:true}).evaluate(element=>element.getBoundingClientRect().top);
 assert.ok(dashboardTop<accountingTop,'The daily dashboard must appear before accounting details');
 const downloadEvent=page.waitForEvent('download',{timeout:60000});await page.getByRole('button',{name:'تصدير PDF',exact:true}).click();const download=await downloadEvent;const pdfPath=path.join(os.tmpdir(),'v-inventory-financial-summary-simplified.pdf');await download.saveAs(pdfPath);
 for(const width of [1365,390]){
  await page.setViewportSize({width,height:900});
  if(width===390 && await page.getByRole('button',{name:'إغلاق القائمة'}).isVisible())await page.getByRole('button',{name:'إغلاق القائمة'}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Page overflows at ${width}px`);
  await page.screenshot({path:path.join(os.tmpdir(),`v-inventory-financial-dashboard-${width}.png`),fullPage:true});
 }
 await page.setViewportSize({width:1365,height:900});
 await page.getByText('تسجيل المصروفات والحركات النقدية - تفاصيل للمحاسبة',{exact:true}).click();
 await page.getByRole('heading',{name:'تسجيل حركة فلوس حصلت فعلاً'}).waitFor();
 await page.getByLabel('نوع القيد').selectOption('expense');
 await page.getByLabel('المبلغ الفعلي بالجنيه').fill('12.50');
 await page.getByLabel('تاريخ ووقت الحركة').fill('2026-11-03T12:00');
 await page.getByLabel('الوصف / مرجع المستند').fill('Isolated expense receipt');
 await page.getByRole('button',{name:'تسجيل القيد',exact:true}).click();
 await page.getByRole('status').filter({hasText:'تم تسجيل القيد المالي'}).waitFor();
 assert.equal(entries.length,1);
 assert.deepEqual(failures,[]);
 console.log('PASS: dashboard-first hierarchy, plain money labels, financial form submission, operation ID, desktop/mobile layout, no browser errors');
 console.log(path.join(os.tmpdir(),'v-inventory-financial-dashboard-1365.png'));
 console.log(pdfPath);
} finally {await browser.close();}
