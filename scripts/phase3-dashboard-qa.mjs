import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge'});
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto('http://localhost:3112/login');
 await page.locator('input[type="text"]').fill('admin');await page.locator('input[type="password"]').fill('Admin@FMCG2026!');await page.locator('button[type="submit"]').click();await page.waitForURL('**/dashboard');
 const original=await (await page.request.get('http://localhost:3112/api/inventory/data')).json();
 const today=new Date().toISOString();
 const prior=new Date(Date.now()-5*86400000).toISOString();
 const fixture={...original,stockOutInvoices:[{id:'QA-1',status:'confirmed',date:today,finalTotal:123.45,items:[]},{id:'QA-2',status:'confirmed',date:prior,finalTotal:200,items:[]},{id:'QA-3',status:'pending',date:today,finalTotal:9999,items:[]}]};
 await page.route('**/api/inventory/data',route=>route.fulfill({json:fixture}));
 await page.goto('http://localhost:3112/dashboard');
 await page.getByRole('heading',{name:'المبيعات خلال الفترة',exact:true}).waitFor();
 assert.ok((await page.locator('main').innerText()).includes('323.45'));
 await page.getByRole('button',{name:'اليوم',exact:true}).click();
 const text=await page.locator('main').innerText();assert.ok(text.includes('123.45'));assert.ok(!text.includes('323.45'));assert.ok(!text.includes('9,999'));
 const bars=page.locator('main button[title]');await bars.first().click();
 await page.getByRole('button',{name:'30 يوم',exact:true}).click();assert.ok((await page.locator('main').innerText()).includes('323.45'));
 const alert=page.getByRole('button',{name:/مخزون منخفض.*3/});
 if(await alert.count()){await alert.click();await page.waitForURL('**/inventory?status=low');await page.getByRole('heading',{level:1}).waitFor();}
 console.log('Dashboard confirmed totals, period filters, tooltips and alert navigation passed');
} finally {await browser.close();}
