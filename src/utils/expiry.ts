import type { Product } from '../types/inventory';
const formatter = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'});
export function inventoryDay(now=new Date()): string {
 const parts=formatter.formatToParts(now);return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value).join('-');
}
export function validExpiryDate(value: unknown): boolean {
 if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(`${value}T12:00:00Z`);return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}
export function expiryDays(value?:string, today=inventoryDay()): number | null {
 const key=value?.slice(0,10);return key && validExpiryDate(key) ? (Date.parse(`${key}T12:00:00Z`)-Date.parse(`${today}T12:00:00Z`))/86400000 : null;
}
export type ExpiryAlertLevel = 'expired'|'initial'|'action'|'important'|'danger'|'critical';
export interface ExpiryAlert {id:string;productId:string;productName:string;batchId?:string;batchNumber?:string;expiryDate:string;quantity:number;daysRemaining:number;status:'expired'|'expiring_soon';level:ExpiryAlertLevel}
export function expiryAlertLevel(daysRemaining:number):ExpiryAlertLevel {
 if(daysRemaining<0)return 'expired';
 if(daysRemaining<=3)return 'critical';
 if(daysRemaining<=7)return 'danger';
 if(daysRemaining<=14)return 'important';
 if(daysRemaining<=30)return 'action';
 return 'initial';
}
export function expiryAlerts(products:Product[], alertDays=60, today=inventoryDay()):ExpiryAlert[] {
 const alerts=new Map<string,ExpiryAlert>();
 for(const product of products){
  // A tracked product must never fall back to its stale aggregate expiry.
  const sources=product.batches?.length ? product.batches.filter(batch=>batch.remainingQuantity>0 && batch.status!=='depleted').map(batch=>({id:batch.id,batchNumber:batch.batchNumber,expiryDate:batch.expiryDate,quantity:batch.remainingQuantity})) : product.quantity>0 ? [{id:undefined,batchNumber:product.batchNumber,expiryDate:product.expiryDate,quantity:product.quantity}] : [];
  for(const source of sources){const days=expiryDays(source.expiryDate,today);if(days===null || days>Math.max(60,alertDays))continue;const id=`expiry:${product.id}:${source.id || 'product'}`;alerts.set(id,{id,productId:product.id,productName:product.name,batchId:source.id,batchNumber:source.batchNumber,expiryDate:source.expiryDate!,quantity:source.quantity,daysRemaining:days,status:days<0?'expired':'expiring_soon',level:expiryAlertLevel(days)});}
 }
 return [...alerts.values()].sort((a,b)=>a.daysRemaining-b.daysRemaining || a.id.localeCompare(b.id));
}
export function earliestRemainingExpiry(product:Product):string|undefined {
 const dates=product.batches?.length ? product.batches.filter(batch=>batch.remainingQuantity>0 && batch.status!=='depleted').map(batch=>batch.expiryDate) : product.quantity>0?[product.expiryDate]:[];
 return dates.filter((date):date is string=>!!date && validExpiryDate(date.slice(0,10))).sort()[0];
}
