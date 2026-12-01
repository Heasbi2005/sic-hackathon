import { DurableObject } from 'cloudflare:workers';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createInventoryRepository, emptyDatabase } from './inventoryRepository';
import type { DatabaseSchema } from './inventoryRepository';
import { GoogleClient, GoogleApiError, GoogleEnv, SheetsRepository, DriveRepository, TABLES, SheetData } from './google';

interface Env extends GoogleEnv { ASSETS: Fetcher; INVENTORY: DurableObjectNamespace<InventoryCoordinator>; DEVELOPER_RESET_SECRET?: string; }
const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const ttl = 7 * 86400;
const json = (body: unknown, status = 200) => Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const cookie = (name: string,value: string,age: number,secure = true) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
const cookies = (r: Request) => {
  const result: Record<string,string> = {};
  for (const part of (r.headers.get('Cookie') || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) result[part.slice(0,index).trim()] = part.slice(index+1).trim();
  }
  return result;
};
const random = () => crypto.randomUUID()+crypto.randomUUID();
const isLocalHost = (hostname: string) =>
  ['localhost', '127.0.0.1', '0.0.0.0'].includes(hostname) ||
  hostname.startsWith('192.168.') ||
  hostname.startsWith('10.') ||
  hostname.startsWith('172.') ||
  hostname.endsWith('.local');
async function digest(value: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join(''); }
const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const operationalCounts = (value: DatabaseSchema) => ({
  products:value.products.length,companies:value.companies.length,suppliers:value.suppliers.length,
  delegates:value.delegates.length,purchaseInvoices:value.purchaseInvoices.length,
  stockOutInvoices:value.stockOutInvoices.length,returns:value.returns.length,movements:value.movements.length,
  paymentVouchers:value.paymentVouchers.length,inventoryAudits:(value.inventoryAudits || []).length,
  financialEntries:(value.financialEntries || []).length,
});

const CHILD_TABLES = [['purchaseInvoices','purchaseItems','items'],['stockOutInvoices','saleItems','items'],['inventoryAudits','auditItems','items'],['products','productBatches','batches']] as const;
const DELETE_ACTION_TABLES: Record<string,string> = {
  PRODUCT_DELETED: 'products',
  SUPPLIER_DELETED: 'suppliers',
  COMPANY_DELETED: 'companies',
  DELEGATE_DELETED: 'delegates',
  RETURN_DELETED: 'returns',
  INVOICE_PURCHASE_DELETED: 'purchaseInvoices',
  INVOICE_STOCK_OUT_DELETED: 'stockOutInvoices',
  INVENTORY_AUDIT_DELETED: 'inventoryAudits',
  DELETE_products: 'products',
  DELETE_suppliers: 'suppliers',
  DELETE_companies: 'companies',
  DELETE_delegates: 'delegates',
  DELETE_returns: 'returns',
  DELETE_invoices: 'purchaseInvoices',
  'DELETE_purchase-invoices': 'purchaseInvoices',
  'DELETE_stock-out-invoices': 'stockOutInvoices',
  DELETE_audits: 'inventoryAudits',
};

/**
 * Repairs duplicate/trailing rows left by older sheet sync implementations and
 * honors durable delete audit records. The first row wins because every table
 * rewrite stores the newest authoritative snapshot before any legacy tail.
 */
export function normalizeSheetTables(tables: SheetData): SheetData {
  const normalized: SheetData = {};
  for (const [table, rows] of Object.entries(tables)) {
    const seen = new Set<string>();
    normalized[table] = (rows || []).filter(row => {
      const id = String(row?.id || '').trim();
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  const deletedByTable = new Map<string,Set<string>>();
  for (const log of normalized.auditLogs || []) {
    const table = DELETE_ACTION_TABLES[String(log.action || '')];
    const id = String(log.entityId || '').trim();
    if (!table || !id) continue;
    const ids = deletedByTable.get(table) || new Set<string>();
    ids.add(id);
    deletedByTable.set(table,ids);
  }
  for (const [table, ids] of deletedByTable) {
    normalized[table] = (normalized[table] || []).filter(row => !ids.has(String(row?.id || '').trim()));
  }
  return normalized;
}

export function fromSheets(tables: SheetData): DatabaseSchema {
  tables = normalizeSheetTables(tables);
  const data: any = emptyDatabase();
  for (const key of Object.keys(data)) if (Array.isArray(data[key])) data[key] = tables[key] || [];
  for (const item of tables.settings || []) if (['storeName','currency','expiryAlertDays','updatedAt'].includes(item.id)) data[item.id] = item.value;
  for (const [parent,children,field] of CHILD_TABLES) {
    data[parent] = data[parent].map((record:any)=>({...record,[field]:(tables[children] || []).some(r=>r.parentId === record.id) ? tables[children].filter(r=>r.parentId === record.id).map(({parentId,itemId,id,...rest}:any)=>({...rest,id:itemId || id})) : record[field] || []}));
  }
  return data;
}
export function toSheets(data: DatabaseSchema, original: SheetData): SheetData {
  const tables = {...original};
  for (const [key,value] of Object.entries(data)) if (Array.isArray(value)) tables[key] = value;
  for (const [parent,children,field] of CHILD_TABLES) {
    tables[children] = [];
    tables[parent] = (tables[parent] || []).map(record=>{
      const copy={...record}; delete copy[field];
      for (const child of record[field] || []) { const itemId=child.id || crypto.randomUUID(); tables[children].push({...child,id:`${record.id}:${itemId}`,itemId,parentId:record.id}); }
      return copy;
    });
  }
  tables.settings = ['storeName','currency','expiryAlertDays','updatedAt'].map(id=>({id,value:(data as any)[id]}));
  return tables;
}

export class InventoryCoordinator extends DurableObject<Env> {
  private queue: Promise<unknown> = Promise.resolve();
  private google?: GoogleClient;
  private sheets?: SheetsRepository;
  private localMode = false;
  constructor(ctx: DurableObjectState, env: Env) { super(ctx,env); }
  fetch(request: Request): Promise<Response> {
    // A promise queue serializes external read-modify-write operations, including retries.
    const work = this.queue.then(()=>this.handle(request)).catch(error=>{
      console.error('Inventory request failed',error instanceof GoogleApiError ? error.code : 'INTERNAL_ERROR');
      return json({success:false,error:error instanceof GoogleApiError ? 'تعذر الاتصال بخدمات Google. تحقق من إعدادات الربط وصلاحيات الحساب.' : 'تعذر إتمام العملية. يرجى المحاولة مرة أخرى.'},error instanceof GoogleApiError ? error.status : 500);
    });
    this.queue = work.then(()=>{});
    return work;
  }
  async alarm() {
    for (const prefix of ['oauth:','session:','oauth-rate:']) {
      const entries=await this.ctx.storage.list<any>({prefix});
      const expired=[...entries].filter(([,v])=>v.expires < Date.now()).map(([key])=>key);
      if (expired.length) await this.ctx.storage.delete(expired);
    }
    await this.ctx.storage.setAlarm(Date.now()+86400000);
  }
  private async ensureCleanup() { if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now()+86400000); }
  private owners() { return (this.env.AUTHORIZED_OWNER_EMAIL || this.env.AUTHORIZED_EMAILS || '').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean); }
  private async hasGoogleRefreshToken() { return Boolean(await this.ctx.storage.get<string>('google-refresh-token') || this.env.GOOGLE_REFRESH_TOKEN); }
  private async readTables(): Promise<SheetData> {
    const hasToken = await this.hasGoogleRefreshToken();
    if (this.localMode && !hasToken) {
      let stored = await this.ctx.storage.get<SheetData>('local-dev-tables');
      if (!stored) {
        stored = toSheets(emptyDatabase(), {});
        const email = (this.owners()[0] || 'vinventorywael@gmail.com').toLowerCase();
        stored.users = [{
          id: 'local-owner-id',
          email,
          fullName: 'م/ وائل بهنسي (المشرف العام)',
          picture: '',
          role: 'admin',
          status: 'active',
          createdAt: new Date().toISOString(),
          lastLogin: new Date().toISOString()
        }];
        await this.ctx.storage.put('local-dev-tables', stored);
      }
      return stored;
    }
    const { sheets } = await this.repositories();
    return sheets.read();
  }
  private async repositories() {
    const hasToken = await this.hasGoogleRefreshToken();
    if (this.localMode && !hasToken) {
      return {
        sheets: {
          read: async () => this.readTables(),
          write: async (data: SheetData, tables: string[]) => { await this.ctx.storage.put('local-dev-tables', data); },
          initialize: async () => {}
        } as any,
        drive: {
          folder: async (name: string) => ({ id: `local-${name}`, name }),
          upload: async (name: string, mimeType: string, blob: Blob, folder?: string, key?: string) => ({
            id: `local-file-${crypto.randomUUID()}`,
            name,
            mimeType,
            webViewLink: '#',
            webContentLink: '#'
          }),
          trash: async (id: string) => {}
        } as any
      };
    }
    if (!this.google) this.google = new GoogleClient(this.env,await this.ctx.storage.get<string>('google-refresh-token'));
    if (!this.sheets) this.sheets = new SheetsRepository(this.google,this.env.GOOGLE_SHEET_ID);
    const pending = await this.ctx.storage.get<any>('pending-write');
    if (pending) {
      const data = pending.data || JSON.parse((await Promise.all(Array.from({length:pending.chunks},(_,i)=>this.ctx.storage.get<string>(`pending-chunk:${i}`)))).join(''));
      await this.sheets.write(data,pending.tables);
      await this.clearPending(pending.chunks || 0);
    }
    return {sheets:this.sheets,drive:new DriveRepository(this.google,this.env.GOOGLE_DRIVE_ROOT_FOLDER_ID)};
  }
  private async clearPending(chunks: number) {
    await this.ctx.storage.transaction(async txn=>{
      await txn.delete(['pending-write',...Array.from({length:chunks},(_,i)=>`pending-chunk:${i}`)]);
    });
  }
  private async commit(data: SheetData, tables: string[]) {
    const hasToken = await this.hasGoogleRefreshToken();
    if (this.localMode && !hasToken) {
      await this.ctx.storage.put('local-dev-tables', data);
      return;
    }
    const {sheets} = await this.repositories();
    // Validate before creating a recovery journal; invalid requests must not block future work.
    for (const table of tables) for (const row of data[table] || []) for (const value of Object.values(row)) {
      if ((typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')).length > 45000) throw new GoogleApiError(422,'SHEET_CELL_TOO_LARGE');
    }
    const serialized = JSON.stringify(Object.fromEntries(tables.map(t=>[t,data[t]])));
    const chunks = Array.from({length:Math.ceil(serialized.length/24000)},(_,i)=>serialized.slice(i*24000,(i+1)*24000));
    await this.ctx.storage.transaction(async txn=>{
      for (let i=0;i<chunks.length;i++) await txn.put(`pending-chunk:${i}`,chunks[i]);
      await txn.put('pending-write',{chunks:chunks.length,tables});
    });
    await sheets.write(data,tables);
    await this.clearPending(chunks.length);
  }
  private async cleanSlate(tables: SheetData, drive: DriveRepository) {
    const data=fromSheets(tables);
    const backupName=`V-Inventory-before-clean-slate-${new Date().toISOString().replace(/:/g,'-')}.json`;
    const backup=await drive.upload(backupName,'application/json',new Blob([JSON.stringify(data)],{type:'application/json'}),'Backups',crypto.randomUUID());
    const cleaned: DatabaseSchema={...emptyDatabase(),storeName:data.storeName || 'V-Inventory',currency:data.currency || 'ج.م',expiryAlertDays:Math.max(60,Number(data.expiryAlertDays) || 60),updatedAt:new Date().toISOString()};
    const cleanedTables=toSheets(cleaned,tables);
    cleanedTables.files=[];cleanedTables.operations=[];
    const changed=TABLES.filter(table=>table !== 'users' && JSON.stringify(cleanedTables[table]) !== JSON.stringify(tables[table]));
    await this.commit(cleanedTables,changed);
    return {success:true,message:'تم إنشاء النسخة الاحتياطية وتصفير بيانات التشغيل.',backupName:backup.name || backupName,backupUrl:backup.webViewLink,before:operationalCounts(data),after:operationalCounts(cleaned),preservedUsers:(tables.users || []).length};
  }
  private async currentUser(request: Request, tables?: SheetData) {
    const token = cookies(request).inventory_session;
    if (!token) return null;
    const session = await this.ctx.storage.get<any>(`session:${await digest(token)}`);
    if (!session || session.expires < Date.now()) return null;
    const records = tables || await this.readTables();
    const user = records.users.find(u=>u.id === session.userId);
    return user?.status === 'active' && this.owners().includes(String(user.email).toLowerCase()) ? user : null;
  }
  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url); const path = url.pathname; const method = request.method;
    const isLocal = isLocalHost(url.hostname);
    this.localMode = isLocal;
    const origin = isLocal ? url.origin : new URL(this.env.APP_URL).origin;
    const secure = origin.startsWith('https:');
    if (path === '/api/developer/summary' || path === '/api/developer/clean-slate') {
      if (request.headers.get('X-Developer-Reset-Authorized') !== '1') return json({error:'المسار غير موجود.'},404);
      const {sheets,drive}=await this.repositories();
      const tables=await this.readTables();
      const data=fromSheets(tables);
      if (path === '/api/developer/summary' && method === 'GET') return json({success:true,counts:operationalCounts(data),storeName:data.storeName,userCount:tables.users.length});
      if (path !== '/api/developer/clean-slate' || method !== 'POST') return json({error:'الطريقة غير مسموحة.'},405);
      const body=await this.readBody(request);if(body instanceof Response)return body;
      if(body.confirmation !== 'RESET V-INVENTORY PRODUCTION') return json({success:false,error:'عبارة التأكيد غير صحيحة.'},400);
      return json(await this.cleanSlate(tables,drive));
    }
    const reqOrigin = request.headers.get('Origin');
    if (!['GET','HEAD','OPTIONS'].includes(method)) {
      const allowed = isLocal
        ? (!reqOrigin || isLocalHost(new URL(reqOrigin).hostname))
        : reqOrigin === origin;
      if (!allowed) return json({error:'مصدر الطلب غير مسموح'},403);
    }
    if (method === 'OPTIONS') return new Response(null,{status:204});
    if (path === '/api/health' || path === '/health') return json({status:'ok',runtime:'cloudflare-worker'});
    if (path === '/api/auth/google' && method === 'GET') {
      if (!this.env.GOOGLE_CLIENT_ID || !this.env.GOOGLE_CLIENT_SECRET) {
        if (isLocal) {
          const email = (this.owners()[0] || 'vinventorywael@gmail.com').toLowerCase();
          const tables = await this.readTables();
          let user = tables.users.find(u => String(u.email).toLowerCase() === email);
          if (!user) {
            user = {
              id: 'local-owner-id',
              email,
              fullName: 'م/ وائل بهنسي (المشرف العام)',
              picture: '',
              role: 'admin',
              status: 'active',
              createdAt: new Date().toISOString(),
              lastLogin: new Date().toISOString()
            };
            tables.users.push(user);
            await this.commit(tables, ['users']);
          }
          const session = random();
          await this.ctx.storage.put(`session:${await digest(session)}`, { userId: user.id, expires: Date.now() + ttl * 1000 });
          const headers = new Headers({ Location: `${origin}/dashboard`, 'Cache-Control': 'no-store' });
          headers.append('Set-Cookie', cookie('inventory_session', session, ttl, secure));
          return new Response(null, { status: 302, headers });
        }
        return json({ error: 'لم يكتمل إعداد تسجيل الدخول باستخدام Google.' }, 503);
      }
      const rateKey=`oauth-rate:${await digest(request.headers.get('CF-Connecting-IP') || 'local')}`;
      const previous=await this.ctx.storage.get<any>(rateKey);
      const rate=previous?.expires > Date.now() ? previous : {count:0,expires:Date.now()+60000};
      if (rate.count >= 10) return json({error:'محاولات تسجيل الدخول كثيرة. يرجى الانتظار دقيقة.'},429);
      rate.count++;await this.ctx.storage.put(rateKey,rate);await this.ensureCleanup();
      const state = random(), verifier = random(), nonce = random();
      // First owner login (or reconnect after revocation) must obtain offline access automatically.
      const setup = url.searchParams.get('setup') === '1' || !(await this.hasGoogleRefreshToken());
      await this.ctx.storage.put(`oauth:${await digest(state)}`,{verifier,nonce,setup,expires:Date.now()+600000});
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      auth.search = new URLSearchParams({client_id:this.env.GOOGLE_CLIENT_ID,redirect_uri:`${origin}/api/auth/callback`,response_type:'code',scope:setup ? 'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets' : 'openid email profile',state,nonce,code_challenge:base64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))),code_challenge_method:'S256',...(setup ? {access_type:'offline',prompt:'consent'} : {prompt:'select_account'})}).toString();
      return new Response(null,{status:302,headers:{Location:auth.href,'Set-Cookie':cookie('inventory_oauth',state,600,secure),'Cache-Control':'no-store'}});
    }
    if (path === '/api/auth/callback' && method === 'GET') {
      const state = url.searchParams.get('state') || '';
      const key = `oauth:${await digest(state)}`; const flow = await this.ctx.storage.get<any>(key);
      await this.ctx.storage.delete(key);
      const fail = (code: string) => new Response(null,{status:302,headers:{Location:`${origin}/login?error=${code}`,'Set-Cookie':cookie('inventory_oauth','',0,secure),'Cache-Control':'no-store'}});
      if (!flow || flow.expires < Date.now() || cookies(request).inventory_oauth !== state || !url.searchParams.get('code')) return fail('oauth');
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({code:url.searchParams.get('code')!,client_id:this.env.GOOGLE_CLIENT_ID,client_secret:this.env.GOOGLE_CLIENT_SECRET,redirect_uri:`${origin}/api/auth/callback`,grant_type:'authorization_code',code_verifier:flow.verifier}),signal:AbortSignal.timeout(15000)});
      const tokens = await tokenResponse.json() as any;
      if (!tokenResponse.ok || !tokens.id_token) return fail('oauth');
      let claims;
      try { ({payload:claims} = await jwtVerify(tokens.id_token,jwks,{issuer:['https://accounts.google.com','accounts.google.com'],audience:this.env.GOOGLE_CLIENT_ID})); } catch { return fail('oauth'); }
      if (claims.nonce !== flow.nonce || claims.email_verified !== true || typeof claims.email !== 'string') return fail('oauth');
      const email = claims.email.toLowerCase();
      // Strict single-owner access: only the owner account may authenticate.
      if (!this.owners().includes(email)) return fail('unauthorized');
      if (flow.setup) {
        if (!tokens.refresh_token) return fail('setup');
        // Refresh tokens remain inside Cloudflare encrypted storage and are never returned to browsers.
        await this.ctx.storage.put('google-refresh-token',tokens.refresh_token); this.google = undefined; this.sheets = undefined;
        try {
          // Create the required Sheets tabs and Drive folders once; reuse them on every later login.
          const resources = await this.repositories();
          await resources.sheets.initialize();
          for (const folder of ['Invoices','Purchases','Product Images','Attachments','Reports','Exports','Backups']) await resources.drive.folder(folder);
        } catch (error) {
          console.error('Google resource initialization failed',error instanceof GoogleApiError ? error.code : 'INTERNAL_ERROR');
        }
      }
      let tables: SheetData;
      try {
        tables = await (await this.repositories()).sheets.read();
      } catch (error) {
        // A revoked or invalid stored token must lead back to the reconnect flow, not raw JSON.
        if (error instanceof GoogleApiError) {
          if (!this.env.GOOGLE_REFRESH_TOKEN) await this.ctx.storage.delete('google-refresh-token');
          this.google = undefined; this.sheets = undefined;
          return fail('setup');
        }
        throw error;
      }
      let user = tables.users.find(u=>String(u.email).toLowerCase() === email);
      if (user && user.status !== 'active') return fail('unauthorized');
      if (!user) { user = {id:crypto.randomUUID(),email,username:email,fullName:String(claims.name || email),role:'admin',status:'active',createdAt:new Date().toISOString()}; tables.users.push(user); }
      user.lastLogin = new Date().toISOString();
      tables.auditLogs.push({id:crypto.randomUUID(),action:'USER_LOGIN',entity:'User',entityId:user.id,performedBy:user.email,timestamp:new Date().toISOString(),details:'Google login'});
      await this.commit(tables,['users','auditLogs']);
      const session = random(); await this.ctx.storage.put(`session:${await digest(session)}`,{userId:user.id,expires:Date.now()+ttl*1000});
      const headers = new Headers({Location:`${origin}/dashboard`,'Cache-Control':'no-store'});
      headers.append('Set-Cookie',cookie('inventory_session',session,ttl,secure)); headers.append('Set-Cookie',cookie('inventory_oauth','',0,secure));
      return new Response(null,{status:302,headers});
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      const token = cookies(request).inventory_session;
      if (token) await this.ctx.storage.delete(`session:${await digest(token)}`);
      return new Response(JSON.stringify({success:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','Set-Cookie':cookie('inventory_session','',0,secure)}});
    }
    if (path === '/api/auth/login') return json({error:'استخدم تسجيل الدخول باستخدام Google.'},410);
    // Check cookie before contacting Google: unauthenticated requests must be cheap and reliable.
    if (!cookies(request).inventory_session) return json({authenticated:false,error:'من فضلك سجل الدخول أولاً.'},401);
    const rawSession = await this.ctx.storage.get<any>(`session:${await digest(cookies(request).inventory_session)}`);
    if (!rawSession || rawSession.expires < Date.now()) return json({authenticated:false,error:'انتهت صلاحية الجلسة. سجل الدخول مجدداً.'},401);
    const {sheets,drive} = await this.repositories(); const tables = await this.readTables();
    const user = await this.currentUser(request,tables);
    if (!user) return json({authenticated:false,error:'انتهت صلاحية الجلسة. سجل الدخول مجدداً.'},401);
    if (path === '/api/auth/me') return json({authenticated:true,user});
    if (method !== 'GET' && user.role !== 'admin') return json({error:'غير مصرح بتنفيذ هذه العملية.'},403);
    if (path.startsWith('/api/maintenance/') && user.role !== 'admin') return json({error:'غير مصرح بتنفيذ هذه العملية.'},403);
    if (path === '/api/maintenance/summary' && method === 'GET') {
      const data=fromSheets(tables);
      return json({success:true,counts:operationalCounts(data),storeName:data.storeName,userCount:tables.users.length});
    }
    if (path === '/api/maintenance/clean-slate' && method === 'POST') {
      const confirmation=await this.readBody(request);if(confirmation instanceof Response)return confirmation;
      if (confirmation.confirmation !== 'تصفير النظام') return json({success:false,error:'عبارة التأكيد غير صحيحة.'},400);
      return json(await this.cleanSlate(tables,drive));
    }
    if (path === '/api/ready' || path === '/ready') return json({ready:true,storage:'google_sheets'});
    if (path === '/api/workspace/status' || path === '/api/workspace/init') {
      const connected = await this.hasGoogleRefreshToken();
      return json({success:true,status:{connected,configured:true,authenticatedWithGoogle:connected,storageMode:'google_workspace',userEmail:user.email,userName:user.fullName,lastSyncTimestamp:tables.settings.find(r=>r.id==='updatedAt')?.value,spreadsheetId:this.env.GOOGLE_SHEET_ID,spreadsheetUrl:`https://docs.google.com/spreadsheets/d/${this.env.GOOGLE_SHEET_ID}/edit`,driveFolderId:this.env.GOOGLE_DRIVE_ROOT_FOLDER_ID,driveFolderUrl:`https://drive.google.com/drive/folders/${this.env.GOOGLE_DRIVE_ROOT_FOLDER_ID}`,backupsFolderReady:connected,attachmentsFolderReady:connected}});
    }
    if (path === '/api/integrations/sheets/health') return json({connected:true,status:'connected',message:'متصل بـ Google Sheets',spreadsheetId:this.env.GOOGLE_SHEET_ID});
    if (path === '/api/workspace/sync' && method === 'POST') {
      const synchronized = fromSheets(tables);
      synchronized.updatedAt = new Date().toISOString();
      const repaired = toSheets(synchronized,tables);
      const changed = TABLES.filter(table => JSON.stringify(repaired[table]) !== JSON.stringify(tables[table]));
      if (changed.length) await this.commit(repaired,changed);
      return json({success:true,message:'تمت مطابقة البيانات وتنظيف السجلات المحذوفة في Google Sheets',repairedTables:changed.length});
    }
    if (path === '/api/integrations/sheets/test-sync') return json({success:true,message:'البيانات محفوظة مباشرة في Google Sheets'});
    if (path === '/api/admin/users') {
      if (user.role !== 'admin') return json({error:'غير مصرح'},403);
      const ownerEmails = this.owners();
      return json({users:tables.users.filter(u=>ownerEmails.includes(String(u.email).toLowerCase()))});
    }
    const body: any = method === 'GET' || method === 'DELETE' ? {} : await this.readBody(request);
    if (body instanceof Response) return body;
    const userManagement = /^\/api\/admin\/users(?:\/|$)/.test(path);
    if (userManagement) return json({error:'النظام مخصص لحساب المالك فقط ولا يسمح بإضافة أو تعديل المستخدمين.'},403);
    const externalKey = request.headers.get('Idempotency-Key') || '';
    const externalFingerprint = await digest(`${user.id}:${method}:${path}:${JSON.stringify(body)}`);
    if (method === 'POST' && ['/api/files','/api/workspace/backup','/api/workspace/upload-report'].includes(path)) {
      if (!/^[a-zA-Z0-9_-]{1,150}$/.test(externalKey)) return json({error:'معرف العملية مطلوب.'},400);
      const prior = tables.operations.find(o=>o.id === externalKey);
      if (prior) return prior.fingerprint === externalFingerprint ? json(prior.result) : json({error:'معرف العملية مستخدم لطلب مختلف.'},409);
    }
    const rememberExternal = async (result: any, file: any) => {
      tables.files.push(file);
      tables.operations.push({id:externalKey,fingerprint:externalFingerprint,result,createdAt:new Date().toISOString()});
      tables.auditLogs.push({id:crypto.randomUUID(),action:'FILE_UPLOAD',entity:'GoogleDrive',entityId:file.id,performedBy:user.email,timestamp:new Date().toISOString(),details:file.name || ''});
      await this.commit(tables,['files','operations','auditLogs']);
      return json(result);
    };
    const data = fromSheets(tables);
    if (path === '/api/workspace/backup' && method === 'POST') {
      const file = await drive.upload(`V-Inventory-${new Date().toISOString().replace(/:/g,'-')}.json`,'application/json',new Blob([JSON.stringify(data)],{type:'application/json'}),'Backups',externalKey);
      return rememberExternal({success:true,file,backupUrl:file.webViewLink,backupName:file.name},file);
    }
    if ((path === '/api/files' || path === '/api/workspace/upload-report') && method === 'POST') {
      if ((typeof body.fileData !== 'string' && typeof body.content !== 'string') || !body.fileName) return json({error:'بيانات الملف غير صالحة.'},400);
      const match = (body.fileData || '').match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
      const type = (match?.[1] || body.mimeType || '').split(';')[0];
      if (!['application/pdf','image/png','image/jpeg','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].includes(type)) return json({error:'نوع الملف غير مدعوم.'},400);
      let bytes: Uint8Array;
      try { bytes = typeof body.content === 'string' ? new TextEncoder().encode(body.content) : Uint8Array.from(atob(match?.[2] || body.fileData),c=>c.charCodeAt(0)); } catch { return json({error:'بيانات الملف غير صالحة.'},400); }
      if (bytes.length > 5*1024*1024) return json({error:'الحد الأقصى للملف ٥ ميجابايت.'},413);
      if (body.entityType && (!['products','purchaseInvoices','stockOutInvoices','suppliers'].includes(body.entityType) || !tables[body.entityType].some(r=>r.id === body.entityId))) return json({error:'السجل المرتبط غير موجود.'},400);
      const file = await drive.upload(String(body.fileName).replace(/[\r\n/\\]/g,'_').slice(0,180),type,new Blob([bytes.buffer as ArrayBuffer],{type}),body.folderName === 'Reports' ? 'Reports' : 'Attachments',externalKey);
      const record = {...file,entityType:body.entityType || '',entityId:body.entityId || '',uploadedBy:user.id,createdAt:new Date().toISOString()};
      return rememberExternal({success:true,file:record,fileUrl:file.webViewLink,url:file.webViewLink},record);
    }
    const deleteFile=path.match(/^\/api\/files\/([^/]+)$/);
    if (deleteFile && method==='DELETE') {
      const file=tables.files.find(f=>f.id===deleteFile[1]);
      if (!file) return json({error:'الملف غير موجود.'},404);
      if (!file.deletedAt) await drive.trash(file.id);
      file.deletedAt ||= new Date().toISOString();
      await this.commit(tables,['files']);return json({success:true});
    }
    if (path === '/api/files' && method === 'GET') return json({files:tables.files.filter(f=>!f.deletedAt)});
    return this.inventory(request,url,body,user,tables,data);
  }
  private async readBody(request: Request) {
    if (Number(request.headers.get('Content-Length') || 0) > 8*1024*1024) return json({error:'حجم الطلب كبير جداً.'},413);
    try { const text = await request.text(); if (text.length > 8*1024*1024) return json({error:'حجم الطلب كبير جداً.'},413); const parsed=text ? JSON.parse(text) : {}; return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : json({error:'صيغة البيانات غير صحيحة.'},400); } catch { return json({error:'صيغة البيانات غير صحيحة.'},400); }
  }
  private async inventory(request: Request,url: URL,body: any,user: any,tables: SheetData,data: DatabaseSchema): Promise<Response> {
    const repo = createInventoryRepository(data); const path = url.pathname.replace('/api/inventory/',''); const method = request.method;
    const [resource,id,action] = path.split('/').map(decodeURIComponent); const actor = user.fullName || user.email;
    if (method === 'GET') {
      if (resource === 'data') return json(repo.getFullData());
      if (resource === 'analytics') return json(repo.getAnalytics(Object.fromEntries(url.searchParams) as any));
      if (resource === 'financial-summary') return json({summary:repo.getAccountingSummary(),entries:repo.getFullData().financialEntries || []});
      if (resource === 'audit-logs') return json({logs:repo.getAuditLogs()});
      if (resource === 'reconciliation') return json(repo.getReconciliationReport());
      if (resource === 'barcode') { const product=repo.getProductByBarcode(id); return json({found:!!product,product},product ? 200 : 404); }
      if (resource === 'returns' && id === 'eligible-invoices') {
        const direction = url.searchParams.get('direction') === 'supplier' ? 'supplier' : 'customer';
        const q = url.searchParams.get('q') || undefined;
        const invoices = direction === 'customer'
          ? repo.getEligibleCustomerReturnInvoices(q)
          : repo.getEligibleSupplierReturnInvoices(q);
        return json({ success: true, invoices });
      }
      if (resource === 'returns' && id === 'check-eligibility') {
        const direction = url.searchParams.get('direction') === 'supplier' ? 'supplier' : 'customer';
        const invoiceId = url.searchParams.get('invoiceId') || url.searchParams.get('invoiceNumber') || url.searchParams.get('id') || '';
        return json(repo.checkInvoiceReturnEligibility(invoiceId, direction));
      }
      if (resource === 'stock-out-invoices' && url.searchParams.get('returnable') === 'true') {
        const invoices = repo.getEligibleCustomerReturnInvoices(url.searchParams.get('q') || undefined);
        return json({ invoices });
      }
      if ((resource === 'invoices' || resource === 'purchase-invoices') && url.searchParams.get('returnable') === 'true') {
        const invoices = repo.getEligibleSupplierReturnInvoices(url.searchParams.get('q') || undefined);
        return json({ invoices });
      }
      if (resource === 'products' && !id) {
        const q = url.searchParams.get('q');
        const companyId = url.searchParams.get('companyId') || undefined;
        const limit = url.searchParams.get('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined;
        if (q !== null || companyId !== undefined) {
          const products = repo.searchProducts(q || '', { companyId, limit });
          return json({ success: true, products });
        }
      }
      const mapping: Record<string,[string,string]> = {products:['products','product'],suppliers:['suppliers','supplier'],companies:['companies','company'],delegates:['delegates','delegate'],invoices:['purchaseInvoices','invoice'],'purchase-invoices':['purchaseInvoices','invoice'],'stock-out-invoices':['stockOutInvoices','invoice'],'payment-vouchers':['paymentVouchers','voucher'],audits:['inventoryAudits','audit'],returns:['returns','return'],movements:['movements','movement']};
      const entry = mapping[resource];
      if (entry) { const rows = (repo.getFullData() as any)[entry[0]] || []; const row = id ? rows.find((r:any)=>r.id === id) : null; return id ? json({[entry[1]]:row},row ? 200 : 404) : json({[resource === 'purchase-invoices' ? 'invoices' : resource === 'stock-out-invoices' ? 'invoices' : resource === 'payment-vouchers' ? 'vouchers' : resource === 'audits' ? 'audits' : resource]:rows}); }
      return json({error:'المسار غير موجود.'},404);
    }
    const key = request.headers.get('Idempotency-Key');
    if (!key || key.length > 150) return json({error:'معرف العملية مطلوب.'},400);
    const fingerprint = await digest(`${user.id}:${method}:${url.pathname}:${JSON.stringify(body)}`);
    tables.operations ||= [];
    const existing = tables.operations.find(o=>o.id === key);
    if (existing) return existing.fingerprint === fingerprint ? json(existing.result) : json({error:'معرف العملية مستخدم لطلب مختلف.'},409);
    let result: any;
    const numeric = ['quantity','newQuantity','costPrice','salePrice','catalogSalePrice','wholesalePrice','unitCost','minStockLimit','piecesPerCarton','damagedQuantity','cartons','loosePieces','pieces','originalUnitPrice','discountValue','discountPercentage','invoiceDiscountValue','additionalCharges','initialPaidAmount','countedQuantity','paidAmount','amountPaid','amount'];
    const valid = (value: any): boolean => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      for (const field of numeric) if (value[field] !== undefined && (typeof value[field] !== 'number' || !Number.isFinite(value[field]) || value[field] < 0)) return false;
      if (value.items !== undefined && (!Array.isArray(value.items) || value.items.length > 200 || !value.items.every(valid))) return false;
      return true;
    };
    if (!valid(body)) return json({error:'الكميات والأسعار يجب أن تكون أرقاماً صحيحة وغير سالبة.'},400);
    if (resource === 'products' && method === 'PUT' && ((body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) || (body.code !== undefined && (typeof body.code !== 'string' || !body.code.trim())))) return json({error:'اسم الصنف وكوده مطلوبان.'},400);
    const params = {...body,performedBy:actor,operationId:key};
    if(resource==='legacy-payment' && method==='PUT')result=repo.repairLegacyPayment(id,action,body.paidAmount,body.paymentMethod,actor);
    else if(resource==='document-notes' && method==='PUT')result=repo.updateDocumentNotes(id,action,body.notes,actor);
    else if (resource === 'financial-entries' && method === 'POST') result=repo.recordFinancialEntry({...params,operationId:key});
    else if (resource === 'products') {
      if (method === 'POST' && !id) result=repo.createProduct(body,actor);
      else if (method === 'PUT' && id) result=repo.updateProduct(id,body,actor);
      else if (method === 'DELETE' && id) result=repo.deleteProduct(id,actor);
      else if (method === 'POST' && action === 'barcodes') { const p=repo.getProductById(id); if (!p) return json({error:'الصنف غير موجود.'},404); const barcode=String(body.barcode || '').trim(); if (!barcode) return json({error:'الباركود مطلوب.'},400); result=repo.updateProduct(id,{additionalBarcodes:[...new Set([...(p.additionalBarcodes || []),barcode])]}); }
    } else if (resource === 'stock-in' && method === 'POST') result=repo.stockIn(params);
    else if (resource === 'stock-out' && method === 'POST') result=repo.stockOut(params);
    else if (resource === 'adjustment' && method === 'POST') result=repo.stockAdjustment(body.productId,body.newQuantity,body.reason,actor);
    else if (resource === 'returns') {
      if (method === 'DELETE') result=repo.deleteReturn(id,actor);
      else if (method === 'POST' && id === 'customer') result=repo.recordCustomerReturn(params);
      else if (method === 'POST' && id === 'supplier') result=repo.recordSupplierReturn(params);
    } else if (resource === 'suppliers') {
      if (method === 'POST') result=repo.createSupplier(body); else if (method === 'PUT') result=repo.updateSupplier(id,body,actor); else if (method === 'DELETE') result=repo.deleteSupplier(id,actor);
    } else if (resource === 'companies') {
      if (method === 'POST') result=repo.createCompany(body,actor); else if (method === 'PUT') result=repo.updateCompany(id,body,actor); else if (method === 'DELETE') result=repo.deleteCompany(id,actor);
    } else if (resource === 'delegates') {
      if (method === 'POST') result=repo.createDelegate(body); else if (method === 'PUT') result=repo.updateDelegate(id,body); else if (method === 'DELETE') result=repo.deleteDelegate(id);
    } else if (resource === 'invoices' || resource === 'purchase-invoices') {
      if (method === 'POST') result=repo.createPurchaseInvoice(params); else if (method === 'PUT') result=repo.updatePurchaseInvoice(id,body,actor); else if (method === 'DELETE') result=repo.deletePurchaseInvoice(id,actor);
    } else if (resource === 'stock-out-invoices') {
      if (method === 'POST') result=repo.createStockOutInvoice(params); else if (method === 'DELETE') result=repo.deleteStockOutInvoice(id,actor);
    } else if (resource === 'payment-vouchers') {
      if (method === 'POST' && !id) result=repo.createPaymentVoucher(params);
      else if(method==='POST' && id && action==='void')result=repo.cancelPaymentVoucher(id,body.reason,actor);
    } else if (resource === 'audits') {
      if (method === 'POST' && action === 'confirm') result=repo.confirmInventoryAudit(id,actor); else if (method === 'POST' && !id) result=repo.createInventoryAudit(params); else if (method === 'DELETE') result=repo.deleteInventoryAudit(id,actor);
    } else if (resource === 'import' && method === 'POST') {
      if (tables.products.length || tables.movements.length || tables.purchaseInvoices.length || tables.stockOutInvoices.length) return json({error:'الاستيراد الأولي متاح فقط قبل تسجيل بيانات الإنتاج.'},409);
      result={success:repo.importBackup(body)};
    } else if (resource === 'settings' && method === 'PUT') {
      if(body.expiryAlertDays!==undefined && (!Number.isSafeInteger(body.expiryAlertDays)||body.expiryAlertDays<60||body.expiryAlertDays>3650))return json({error:'مدة تنبيه الصلاحية يجب ألا تقل عن 60 يوماً'},400);
      const updated=repo.getFullData(); if(body.expiryAlertDays!==undefined)updated.expiryAlertDays=body.expiryAlertDays; if (typeof body.storeName === 'string') updated.storeName=body.storeName.slice(0,150); if (typeof body.currency === 'string') updated.currency=body.currency.slice(0,20); result={success:true};
    }
    if (!result) return json({error:'المسار غير موجود.'},404);
    if (!result.success) return json(result,400);
    if ((repo.getFullData().auditLogs?.length || 0) === (data.auditLogs?.length || 0)) repo.recordAuditLog(`${method}_${resource}`,'Inventory',id || result.product?.id || result.supplier?.id || '',actor,'تم حفظ العملية');
    const updated = repo.getFullData(); updated.updatedAt=new Date().toISOString();
    const after=toSheets(updated,tables);
    tables.operations ||= [];
    after.operations=[...tables.operations,{id:key,fingerprint,result,createdAt:new Date().toISOString()}];
    const changed=TABLES.filter(t=>JSON.stringify(after[t]) !== JSON.stringify(tables[t]));
    await this.commit(after,changed);
    return json(result);
  }
}
export default {
  async fetch(request: Request,env: Env): Promise<Response> {
    const url=new URL(request.url);
    if (url.pathname.startsWith('/api/') || ['/health','/ready'].includes(url.pathname)) {
      if (!env.APP_URL) return json({error:'APP_URL_NOT_CONFIGURED'},503);
      const isLocal = isLocalHost(url.hostname);
      if (!isLocal && url.origin !== new URL(env.APP_URL).origin) return json({error:'INVALID_HOST'},403);
      if (url.pathname.startsWith('/api/developer/')) {
        const configuredSecret=env.DEVELOPER_RESET_SECRET || '';
        const providedSecret=request.headers.get('X-Developer-Reset-Key') || '';
        if (!configuredSecret || !providedSecret || await digest(configuredSecret) !== await digest(providedSecret)) return json({error:'المسار غير موجود.'},404);
        const headers=new Headers(request.headers);
        headers.delete('X-Developer-Reset-Key');
        headers.set('X-Developer-Reset-Authorized','1');
        request=new Request(request,{headers});
      }
      return env.INVENTORY.get(env.INVENTORY.idFromName('v-inventory-production')).fetch(request);
    }
    let response = await env.ASSETS.fetch(request);
    if (response.status === 404 && ['GET','HEAD'].includes(request.method) && !url.pathname.split('/').pop()?.includes('.')) {
      response = await env.ASSETS.fetch(new Request(new URL('/index.html',url),request));
    }
    if (response.headers.get('Content-Type')?.includes('text/html')) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control','no-cache');headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','SAMEORIGIN');
      return new Response(response.body,{status:response.status,headers});
    }
    return response;
  }
} satisfies ExportedHandler<Env>;
