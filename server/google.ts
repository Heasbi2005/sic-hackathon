export interface GoogleEnv {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GOOGLE_SHEET_ID: string;
  GOOGLE_DRIVE_ROOT_FOLDER_ID: string;
  AUTHORIZED_OWNER_EMAIL?: string;
  AUTHORIZED_EMAILS?: string;
  APP_URL: string;
}
export class GoogleApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export class GoogleClient {
  private token?: { value: string; expires: number };
  constructor(private env: GoogleEnv, private refreshToken?: string) {}
  async accessToken() {
    if (this.token && this.token.expires > Date.now() + 60000) return this.token.value;
    const refresh = this.refreshToken || this.env.GOOGLE_REFRESH_TOKEN;
    if (!refresh) throw new GoogleApiError(503, 'GOOGLE_REFRESH_TOKEN_MISSING');
    const r = await fetch('https://oauth2.googleapis.com/token', {method:'POST', body:new URLSearchParams({
      client_id:this.env.GOOGLE_CLIENT_ID, client_secret:this.env.GOOGLE_CLIENT_SECRET,
      refresh_token:refresh, grant_type:'refresh_token'
    }), signal:AbortSignal.timeout(15000)});
    const body = await r.json() as any;
    if (!r.ok || !body.access_token) throw new GoogleApiError(503, 'GOOGLE_TOKEN_REFRESH_FAILED');
    this.token = {value:body.access_token, expires:Date.now() + body.expires_in * 1000};
    return this.token.value;
  }
  async request(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await this.accessToken()}`);
    if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type','application/json');
    const r = await fetch(url, {...init,headers,signal:AbortSignal.timeout(25000)});
    if (!r.ok) {
      // Google response bodies may contain private resource information; never log them.
      throw new GoogleApiError(r.status === 429 ? 503 : 502, `GOOGLE_API_${r.status}`);
    }
    return r.status === 204 ? null : await r.json() as any;
  }
}
export const TABLES = ['products','movements','returns','suppliers','companies','delegates','purchaseInvoices','stockOutInvoices','paymentVouchers','inventoryAudits','auditLogs','users','files','operations','settings','purchaseItems','saleItems','auditItems','productBatches','financialEntries'] as const;
export type SheetData = Record<string, any[]>;
const title = (name: string) => `V2_${name}`;
const encode = (v: any) => v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v;
const decode = (v: any) => {
  if (typeof v === 'string' && (v.startsWith('{') || v.startsWith('['))) { try { return JSON.parse(v); } catch {} }
  return v;
};
export class SheetsRepository {
  private ids: Record<string,number> = {};
  constructor(private google: GoogleClient, private sheetId: string) {}
  private get base() { return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(this.sheetId)}`; }
  async initialize() {
    if (TABLES.every(t=>this.ids[title(t)] !== undefined)) return;
    const meta = await this.google.request(`${this.base}?fields=sheets.properties`);
    for (const s of meta.sheets || []) this.ids[s.properties.title] = s.properties.sheetId;
    const missing = TABLES.filter(t => this.ids[title(t)] === undefined);
    if (missing.length) {
      const r = await this.google.request(`${this.base}:batchUpdate`,{method:'POST',body:JSON.stringify({requests:missing.map(t=>({addSheet:{properties:{title:title(t),gridProperties:{rowCount:1000,columnCount:100}}}}))})});
      for (const reply of r.replies) this.ids[reply.addSheet.properties.title] = reply.addSheet.properties.sheetId;
    }
  }
  async read(): Promise<SheetData> {
    await this.initialize();
    const query = TABLES.map(t=>`ranges=${encodeURIComponent(`'${title(t)}'`)}`).join('&');
    const result = await this.google.request(`${this.base}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`);
    const data: SheetData = {};
    TABLES.forEach((t,i)=>{
      const [headers = [], ...rows] = result.valueRanges[i].values || [];
      if (headers.length && (headers[0] !== 'id' || new Set(headers).size !== headers.length)) throw new GoogleApiError(503,'SHEET_SCHEMA_MISMATCH');
      data[t] = rows.filter((r:any[])=>r[0] !== '' && r[0] !== undefined).map((r:any[])=>Object.fromEntries(headers.map((h:string,j:number)=>[h,decode(r[j] ?? '')])));
    });
    return data;
  }
  async write(data: SheetData, tables: string[]) {
    if (!Object.keys(this.ids).length) await this.initialize();
    const requests = tables.flatMap(t=>{
      const records = data[t] || [];
      const headers = ['id', ...Array.from(new Set(records.flatMap(r=>Object.keys(r)))).filter(k=>k !== 'id')];
      const values = [headers, ...records.map(r=>headers.map(h=>encode(r[h])))];
      if (values.some(row=>row.some(v=>typeof v === 'string' && v.length > 45000))) throw new GoogleApiError(422,'SHEET_CELL_TOO_LARGE');
      return [{updateSheetProperties:{properties:{sheetId:this.ids[title(t)],gridProperties:{rowCount:Math.max(1000,values.length),columnCount:Math.max(100,headers.length)}},fields:'gridProperties.rowCount,gridProperties.columnCount'}},{updateCells:{range:{sheetId:this.ids[title(t)]},fields:'userEnteredValue',rows:values.map(row=>({values:row.map(v=>({userEnteredValue:typeof v === 'number' ? {numberValue:v} : typeof v === 'boolean' ? {boolValue:v} : {stringValue:String(v)}}))}))}}];
    });
    // One atomic Sheets request includes stock, invoice, audit and idempotency records.
    await this.google.request(`${this.base}:batchUpdate`,{method:'POST',body:JSON.stringify({requests})});
  }
}
export class DriveRepository {
  constructor(private google: GoogleClient, private root: string) {}
  async trash(id: string) { return this.google.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`,{method:'PATCH',body:JSON.stringify({trashed:true})}); }
  async folder(name: string) {
    const q = `'${this.root.replace(/'/g,"\\'")}' in parents and name = '${name.replace(/'/g,"\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const existing = await this.google.request(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)`);
    if (existing.files[0]) return existing.files[0];
    return this.google.request('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',{method:'POST',body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder',parents:[this.root]})});
  }
  async upload(name: string, type: string, bytes: Blob, folderName = 'Attachments', operationId?: string) {
    const folder = await this.folder(folderName);
    if (operationId) {
      const q = `'${folder.id}' in parents and trashed = false and appProperties has { key='vInventoryOperation' and value='${operationId.replace(/'/g, "\\'")}' }`;
      const found = await this.google.request(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,size,webViewLink)`);
      if (found.files[0]) return found.files[0];
    }
    const form = new FormData();
    form.append('metadata',new Blob([JSON.stringify({name,parents:[folder.id],...(operationId ? {appProperties:{vInventoryOperation:operationId}} : {})})],{type:'application/json'}));
    form.append('file',bytes,name);
    return this.google.request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink',{method:'POST',body:form});
  }
}
