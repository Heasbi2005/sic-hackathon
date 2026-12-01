import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const source=path.resolve(process.argv[2] || 'data/inventory-database.json');
const output=path.resolve(process.argv[3] || 'data/migration-inventory.json');
if(source === output) throw new Error('Migration output must not overwrite the source.');
const input=JSON.parse(await readFile(source,'utf8'));
const collections=['products','movements','returns','suppliers','companies','delegates','purchaseInvoices','stockOutInvoices','paymentVouchers','inventoryAudits','auditLogs'];
const result: Record<string,unknown>={};
for(const name of collections){
 const records=input[name] ?? [];
 if(!Array.isArray(records)) throw new Error(`Invalid collection: ${name}`);
 const ids=new Set();
 for(const row of records){
  if(!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error(`Missing/duplicate stable ID in ${name}`);
  ids.add(row.id);
 }
 result[name]=records;
}
for(const p of input.products){
 for(const key of ['quantity','costPrice','salePrice']) if(typeof p[key] !== 'number' || !Number.isFinite(p[key]) || p[key]<0) throw new Error(`Invalid ${key} in product ${p.id}`);
}
result.storeName=input.storeName || 'V-Inventory';result.currency=input.currency || 'ج.م';result.updatedAt=input.updatedAt;
result.migration={version:1,preparedAt:new Date().toISOString()};
await writeFile(output,JSON.stringify(result,null,2),'utf8');
console.log(JSON.stringify({output,counts:Object.fromEntries(collections.map(n=>[n,(result[n] as any[]).length]))},null,2));
