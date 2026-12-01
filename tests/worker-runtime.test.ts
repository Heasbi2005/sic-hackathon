import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

const names=['products','movements','returns','suppliers','companies','delegates','purchaseInvoices','stockOutInvoices','paymentVouchers','inventoryAudits','auditLogs','users','files','operations','settings','purchaseItems','saleItems','auditItems','productBatches','financialEntries'];
test('Worker: durable Sheets transactions, concurrency, RBAC, CSRF, logout and recovery',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'v-worker-'));
 await build({stdin:{contents:`import { InventoryCoordinator as Base } from './server/worker'; export { default } from './server/worker'; export class InventoryCoordinator extends Base { async seedSession(token,id) { const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(v=>v.toString(16).padStart(2,'0')).join(''); await this.ctx.storage.put('session:'+hash,{userId:id,expires:Date.now()+600000}); } async pendingWrite() { return this.ctx.storage.get('pending-write'); } }`,resolveDir:process.cwd(),loader:'ts'},outfile:path.join(root,'worker.mjs'),bundle:true,format:'esm',platform:'node',external:['cloudflare:workers']});
 const sheetRows: Record<string,any[][]> = Object.fromEntries(names.map(n=>[n,[]]));
 sheetRows.users=[['id','email','fullName','role','status'],['admin','admin@test.invalid','Admin','admin','active'],['viewer','viewer@test.invalid','Viewer','viewer','active']];

 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const jwk={...await exportJWK(publicKey),kid:'test-key',alg:'RS256',use:'sig'};
 let oauthNonce=''; let oauthEmail='admin@test.invalid'; let oauthAudience='test';
 let failNext=false; let commits=0;
 const outbound=async(request: Request)=>{
  const url=new URL(request.url);
  if(url.hostname === 'oauth2.googleapis.com') {
   const params=new URLSearchParams(await request.text());
   if(params.get('grant_type') === 'authorization_code') {
    const id_token=await new SignJWT({email:oauthEmail,email_verified:true,nonce:oauthNonce,name:'Admin'}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer('https://accounts.google.com').setAudience(oauthAudience).setSubject('google-user').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return Response.json({access_token:'access',expires_in:3600,id_token});
   }
   return Response.json({access_token:'access',expires_in:3600});
  }
  if(url.pathname === '/oauth2/v3/certs') return Response.json({keys:[jwk]});
  if(url.hostname === 'sheets.googleapis.com') {
   if(url.pathname.endsWith('/values:batchGet')) return Response.json({valueRanges:names.map(n=>({values:sheetRows[n]}))});
   if(request.method === 'GET') return Response.json({sheets:names.map((n,i)=>({properties:{title:`V2_${n}`,sheetId:i}}))});
   const payload=await request.json() as any; commits++;
   for(const r of payload.requests) if(r.updateCells) sheetRows[names[r.updateCells.range.sheetId]]=r.updateCells.rows.map((row:any)=>row.values.map((c:any)=>Object.values(c.userEnteredValue)[0]));
   if(failNext){failNext=false;return Response.json({}, {status:503});}
   return Response.json({});
  }
  if(url.pathname.startsWith('/upload/drive')) return Response.json({id:'file-1',webViewLink:'https://drive.google.com/file/d/file-1/view'});
  if(url.pathname.startsWith('/drive')) return Response.json({files:url.searchParams.get('q')?.includes('appProperties') ? [] : [{id:'attachments',name:'Attachments'}]});
  throw new Error('Unexpected outbound request '+url.origin+url.pathname);
 };
 const mf=new Miniflare({outboundService:outbound,modulesRoot:root,modules:true,scriptPath:path.join(root,'worker.mjs'),compatibilityDate:'2026-07-01',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryCoordinator',useSQLite:true}},bindings:{APP_URL:'https://inventory.test',GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test-secret',GOOGLE_REFRESH_TOKEN:'test-refresh',GOOGLE_SHEET_ID:'sheet',GOOGLE_DRIVE_ROOT_FOLDER_ID:'root',AUTHORIZED_EMAILS:'admin@test.invalid',DEVELOPER_RESET_SECRET:'developer-test-secret'},serviceBindings:{ASSETS:(r:Request)=>new URL(r.url).pathname==='/index.html'?new Response('<html>app</html>',{headers:{'Content-Type':'text/html'}}):new Response(null,{status:404})}});
 try {
 const namespace=await mf.getDurableObjectNamespace('INVENTORY'); const stub=namespace.get(namespace.idFromName('v-inventory-production')) as any;
 // Exercise the real OAuth callback and signed JWT verification inside workerd.
 const oauthStart=async()=>{
  const start=await mf.dispatchFetch('https://inventory.test/api/auth/google',{redirect:'manual'});
  assert.equal(start.status,302);assert.match(start.headers.get('set-cookie')!,/HttpOnly.*Secure/);
  const auth=new URL(start.headers.get('location')!);oauthNonce=auth.searchParams.get('nonce')!;
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
  return {state:auth.searchParams.get('state')!,cookie:start.headers.get('set-cookie')!.split(';')[0]};
 };
 const oauthCallback=(flow:any,cookie=flow.cookie)=>mf.dispatchFetch(`https://inventory.test/api/auth/callback?state=${flow.state}&code=test-code`,{redirect:'manual',headers:{Cookie:cookie}});
 let flow=await oauthStart(); const login=await oauthCallback(flow); assert.equal(login.headers.get('location'),'https://inventory.test/dashboard');assert.match(login.headers.get('set-cookie')!,/inventory_session=.*HttpOnly/);
 assert.match((await oauthCallback(flow)).headers.get('location')!,/error=oauth/);
 flow=await oauthStart(); assert.match((await oauthCallback(flow,'inventory_oauth=wrong')).headers.get('location')!,/error=oauth/);
 oauthEmail='unapproved@test.invalid'; flow=await oauthStart(); assert.match((await oauthCallback(flow)).headers.get('location')!,/error=unauthorized/);
 oauthEmail='admin@test.invalid';oauthAudience='wrong-client';flow=await oauthStart();assert.match((await oauthCallback(flow)).headers.get('location')!,/error=oauth/);oauthAudience='test';
 for(const id of ['admin','viewer']) await stub.seedSession(id,id);
 const request=(route:string,method='GET',body?:any,key=crypto.randomUUID(),user='admin',origin='https://inventory.test')=>mf.dispatchFetch(`https://inventory.test${route}`,{method,headers:{Cookie:`inventory_session=${user}`,Origin:origin,'Content-Type':'application/json','Idempotency-Key':key},...(body ? {body:JSON.stringify(body)} : {})});
 const page=await mf.dispatchFetch('https://inventory.test/products/id/edit');assert.equal(page.status,200);assert.equal(page.headers.get('cache-control'),'no-cache');assert.equal((await mf.dispatchFetch('https://inventory.test/assets/missing.js')).status,404);
 assert.equal((await mf.dispatchFetch('https://inventory.test/api/auth/me')).status,401);
 assert.equal((await request('/api/inventory/products','POST',{},undefined,'viewer')).status,401);
 assert.equal((await request('/api/inventory/data','GET',undefined,undefined,'viewer')).status,401);
  assert.equal((await request('/api/admin/users/invite','POST',{email:'second@test.invalid'})).status,403);
  assert.equal((await request('/api/inventory/products','POST',{},undefined,'admin','https://evil.test')).status,403);
  const companyCreate=await request('/api/inventory/companies','POST',{name:'شركة اختبار الحذف',contactPerson:'مسؤول الاختبار',phone:'01000000001'});assert.equal(companyCreate.status,200);const company=(await companyCreate.json() as any).company;
  let companyRows=(await (await request('/api/inventory/companies')).json() as any).companies;assert.equal(companyRows.length,1);assert.equal(companyRows[0].id,company.id);assert.equal(companyRows[0].phone,'01000000001');
  let companySnapshot=await (await request('/api/inventory/data')).json() as any;assert.equal(companySnapshot.companies.length,1);
  assert.equal((await request(`/api/inventory/companies/${company.id}`,'DELETE')).status,200);
  companyRows=(await (await request('/api/inventory/companies')).json() as any).companies;assert.equal(companyRows.length,0);
  companySnapshot=await (await request('/api/inventory/data')).json() as any;assert.equal(companySnapshot.companies.length,0);
  // A legacy trailing row must not resurrect an entity whose durable audit log
  // confirms deletion.
  sheetRows.companies.push([company.id]);
  companyRows=(await (await request('/api/inventory/companies')).json() as any).companies;assert.equal(companyRows.length,0);
  assert.equal((await request('/api/workspace/sync','POST',{})).status,200);
  assert.equal(sheetRows.companies.length,1);
  const create=await request('/api/inventory/products','POST',{code:'SKU-A',name:'صنف اختبار',quantity:10,costPrice:5,salePrice:9}); assert.equal(create.status,200); const product=(await create.json() as any).product;
 const snapshot=await (await request('/api/inventory/data')).json() as any; assert.equal(snapshot.products[0].id,product.id);
 const id=crypto.randomUUID(); const stock={productId:product.id,quantity:3,party:'customer',reference:'SALE-A'};
 assert.equal((await request('/api/inventory/stock-out','POST',stock,id)).status,200);
 assert.equal((await request('/api/inventory/stock-out','POST',stock,id)).status,200);
 assert.equal((await request('/api/inventory/stock-out','POST',{...stock,quantity:4},id)).status,409);
 let state=await (await request('/api/inventory/data')).json() as any; assert.equal(state.products[0].quantity,7); assert.equal(state.movements.filter((m:any)=>m.reference==='SALE-A').length,1);
 const racing=await Promise.all([request('/api/inventory/stock-out','POST',{...stock,quantity:5,reference:'RACE-1'}),request('/api/inventory/stock-out','POST',{...stock,quantity:5,reference:'RACE-2'})]);
 assert.deepEqual(racing.map(r=>r.status).sort(),[200,400]);
 state=await (await request('/api/inventory/data')).json() as any; assert.equal(state.products[0].quantity,2);
 failNext=true; const uncertain=crypto.randomUUID(); const receiving={productId:product.id,quantity:4,reference:'RECEIVE'};
 assert.equal((await request('/api/inventory/stock-in','POST',receiving,uncertain)).status,502);
 assert.equal((await request('/api/inventory/stock-in','POST',receiving,uncertain)).status,200);
 state=await (await request('/api/inventory/data')).json() as any; assert.equal(state.products[0].quantity,6);
 assert.equal(await stub.pendingWrite(),undefined); assert.ok(commits>=5);
 const purchase=await request('/api/inventory/purchase-invoices','POST',{invoiceNumber:'PURCHASE-WORKER-1',supplierName:'Supplier',items:[{productId:product.id,quantityMode:'pieces',quantity:4,unitCost:5,expiryDate:'2030-12-31',batchNumber:'FIRST-TRACKED-RECEIPT'}]}); assert.equal(purchase.status,200);const purchaseResult=await purchase.json() as any;
 state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.products[0].quantity,10);assert.equal(state.purchaseInvoices[0].items.length,1);assert.equal(state.purchaseInvoices[0].items[0].productId,product.id);assert.ok(sheetRows.purchaseItems.length>1);assert.equal(state.products[0].batches.reduce((n:any,b:any)=>n+b.remainingQuantity,0),10);
  const sale=await request('/api/inventory/stock-out-invoices','POST',{customerName:'Test customer',items:[{productId:product.id,pieces:2,originalUnitPrice:9}]});assert.equal(sale.status,200);const saleResult=await sale.json() as any;
  state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.products[0].quantity,8);assert.equal(state.stockOutInvoices[0].items.length,1);assert.ok(sheetRows.saleItems.length>1);
  const payment=await request('/api/inventory/payment-vouchers','POST',{direction:'IN',partyType:'customer',partyName:'Test customer',linkedInvoiceId:saleResult.invoice.id,linkedInvoiceType:'stock_out',amount:5,paymentMethod:'cash'});assert.equal(payment.status,200);
  state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.paymentVouchers.length,1);assert.equal(state.stockOutInvoices[0].amountPaid,5);assert.equal(state.stockOutInvoices[0].remainingAmount,13);
 const duplicateKey=crypto.randomUUID();const repeatBody={direction:'IN',partyType:'customer',partyName:'Test customer',linkedInvoiceId:saleResult.invoice.id,linkedInvoiceType:'stock_out',amount:5,paymentMethod:'cash'};
 const duplicateReceipts=await Promise.all([request('/api/inventory/payment-vouchers','POST',repeatBody,duplicateKey),request('/api/inventory/payment-vouchers','POST',repeatBody,duplicateKey)]);assert.deepEqual(duplicateReceipts.map(response=>response.status),[200,200]);
 state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.paymentVouchers.length,2);assert.equal(state.stockOutInvoices[0].amountPaid,10);assert.equal(state.stockOutInvoices[0].remainingAmount,8);
 const finalReceipts=await Promise.all([request('/api/inventory/payment-vouchers','POST',{...repeatBody,amount:8,overpaymentHandling:'reject'}),request('/api/inventory/payment-vouchers','POST',{...repeatBody,amount:8,overpaymentHandling:'reject'})]);assert.deepEqual(finalReceipts.map(response=>response.status).sort(),[200,400]);
 state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.stockOutInvoices[0].amountPaid,18);assert.equal(state.stockOutInvoices[0].paymentStatus,'paid');
 const voucherToVoid=state.paymentVouchers.find((voucher:any)=>voucher.amount===5);assert.equal((await request(`/api/inventory/payment-vouchers/${voucherToVoid.id}/void`,'POST',{reason:'Actual correction'})).status,200);
 const multilineNotes='ملاحظة فعلية\nسطر ثانٍ <نص>';assert.equal((await request(`/api/inventory/document-notes/stock_out/${saleResult.invoice.id}`,'PUT',{notes:multilineNotes})).status,200);
 state=await (await request('/api/inventory/data')).json() as any;assert.equal(state.stockOutInvoices[0].notes,multilineNotes);assert.equal(state.stockOutInvoices[0].amountPaid,13);assert.equal(state.stockOutInvoices[0].remainingAmount,5);assert.equal(state.stockOutInvoices[0].paymentStatus,'partial');assert.equal(state.paymentVouchers.find((voucher:any)=>voucher.id===voucherToVoid.id).status,'void');
 const creditResponse=await request('/api/inventory/stock-out-invoices','POST',{customerName:'Credit buyer',paymentStatus:'credit',items:[{productId:product.id,pieces:1,originalUnitPrice:10}]});
 assert.equal(creditResponse.status,200);const creditSale=(await creditResponse.json() as any).invoice;
 const paymentKey=crypto.randomUUID();const paymentBody={kind:'payment',amount:4,date:new Date().toISOString(),notes:'Actual receipt',invoiceId:creditSale.id,direction:'customer'};
 const payments=await Promise.all([request('/api/inventory/financial-entries','POST',paymentBody,paymentKey),request('/api/inventory/financial-entries','POST',paymentBody,paymentKey)]);
 assert.deepEqual(payments.map(response=>response.status),[200,200]);
 const accounting=(await (await request('/api/inventory/financial-summary')).json() as any);
 assert.equal(accounting.entries.length,1);assert.equal(accounting.summary.balances.find((balance:any)=>balance.id===creditSale.id).balance,6);
 assert.ok(sheetRows.financialEntries.length>1);
 assert.equal((await request('/api/inventory/financial-entries','POST',{...paymentBody,amount:7})).status,400);
 assert.equal((await request('/api/inventory/settings','PUT',{expiryAlertDays:60})).status,200);
 assert.equal((await request('/api/inventory/settings','PUT',{expiryAlertDays:59})).status,400);
 const expiryConfig=await (await request('/api/inventory/data')).json() as any;assert.equal(expiryConfig.expiryAlertDays,60);
 const file=await request('/api/files','POST',{fileName:'receipt.csv',mimeType:'text/csv',content:'id,total\n1,10',entityType:'products',entityId:product.id}); assert.equal(file.status,200);
  const files=await (await request('/api/files')).json() as any; assert.equal(files.files[0].entityId,product.id);
  assert.equal((await request('/api/files/file-1','DELETE')).status,200);assert.equal(((await (await request('/api/files')).json()) as any).files.length,0);
  const pdfData='data:application/pdf;base64,JVBERi0xLjQKJSVFT0YK';
  const pdfUpload=await request('/api/workspace/upload-report','POST',{fileName:'wide-report.pdf',mimeType:'application/pdf',fileData:pdfData,folderName:'Reports'});assert.equal(pdfUpload.status,200);assert.match((await pdfUpload.json() as any).url,/drive\.google\.com/);
  const maintenanceSummary=await request('/api/maintenance/summary');assert.equal(maintenanceSummary.status,200);assert.ok(((await maintenanceSummary.json()) as any).counts.products>0);
  assert.equal((await request('/api/maintenance/clean-slate','POST',{confirmation:'غير صحيحة'})).status,400);
  const developerRequest=(route:string,method='GET',body?:any,secret='developer-test-secret')=>mf.dispatchFetch(`https://inventory.test${route}`,{method,headers:{'Content-Type':'application/json','X-Developer-Reset-Key':secret},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await developerRequest('/api/developer/summary','GET',undefined,'wrong')).status,404);
  const beforeReset=await (await developerRequest('/api/developer/summary')).json() as any;assert.ok(beforeReset.counts.products>0);assert.ok(beforeReset.counts.stockOutInvoices>0);
  assert.equal((await developerRequest('/api/developer/clean-slate','POST',{confirmation:'wrong'})).status,400);
  const cleanResponse=await developerRequest('/api/developer/clean-slate','POST',{confirmation:'RESET V-INVENTORY PRODUCTION'});assert.equal(cleanResponse.status,200);const cleanResult=await cleanResponse.json() as any;assert.match(cleanResult.backupUrl,/drive\.google\.com/);assert.equal(cleanResult.preservedUsers,2);
  const afterReset=await (await developerRequest('/api/developer/summary')).json() as any;assert.deepEqual(Object.values(afterReset.counts),Array(Object.keys(afterReset.counts).length).fill(0));assert.equal(afterReset.userCount,2);
  const logout=await request('/api/auth/logout','POST'); assert.equal(logout.status,200); assert.match(logout.headers.get('set-cookie')!,/HttpOnly.*Max-Age=0; Secure/);
 assert.equal((await request('/api/auth/me')).status,401);
 } finally {await mf.dispose();await rm(root,{recursive:true,force:true});}
});
