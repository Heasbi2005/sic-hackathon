import { expiryAlerts } from './expiry';
import type { Product, StockMovement, StockOutInvoice, InventoryReturn } from '../types/inventory';
export type DashboardPeriod = 'today' | '7days' | '30days' | 'month';
const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'});
export function cairoDay(value: string | Date): string {
 const date = new Date(value);
 if (!Number.isFinite(date.getTime())) return '';
 const parts = dayFormatter.formatToParts(date);
 return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value).join('-');
}
export function stockExpiryFlags(product:Product,today=cairoDay(new Date()),alertDays=30) {
 const alerts=expiryAlerts([product],alertDays,today);return {soon:alerts.some(alert=>alert.status==='expiring_soon'),past:alerts.some(alert=>alert.status==='expired')};
}
export function dashboardAnalytics(products:Product[], invoices:StockOutInvoice[], movements:StockMovement[], period:DashboardPeriod, now=new Date(), returns:InventoryReturn[] = [], expiryAlertDays=60) {
 const today=cairoDay(now);
 const start=new Date(`${today}T12:00:00Z`);
 const count=period==='today'?1:period==='7days'?7:period==='30days'?30:Number(today.slice(-2));
 const days=Array.from({length:count},(_,i)=>{const date=new Date(start);date.setUTCDate(date.getUTCDate()-count+1+i);const key=date.toISOString().slice(0,10);return {key,label:`${date.getUTCDate()}/${date.getUTCMonth()+1}`,sales:0,inbound:0,outbound:0};});
 const byDay=new Map(days.map(day=>[day.key,day]));
 let todaySales=0;
 for(const invoice of invoices){if(invoice.status!=='confirmed')continue;const key=cairoDay(invoice.date||invoice.createdAt);const amount=Number(invoice.finalTotal??invoice.netTotal??0);if(!Number.isFinite(amount))continue;if(key===today)todaySales+=amount;const day=byDay.get(key);if(day)day.sales+=amount;}
 for(const ret of returns){if(ret.direction !== 'customer' || ret.status !== 'confirmed')continue;const key=cairoDay(ret.timestamp);const amount=ret.totalRefundAmount ?? 0;if(key===today)todaySales-=amount;const day=byDay.get(key);if(day)day.sales-=amount;}
 for(const movement of movements){const day=byDay.get(cairoDay(movement.timestamp));if(!day)continue;const quantity=Math.abs(Number(movement.quantity));if(!Number.isFinite(quantity))continue;if(movement.type==='stock_in')day.inbound+=quantity;if(movement.type==='stock_out')day.outbound+=quantity;}
 let value=0,low=0,out=0,expiring=0,expired=0;
 const groups=new Map<string,number>();
 for(const product of products){if(product.isArchived)continue;const amount=Math.max(0,product.quantity)*Math.max(0,product.costPrice);if(Number.isFinite(amount)){value+=amount;const group=product.category||'غير مصنف';groups.set(group,(groups.get(group)||0)+amount);}if(product.quantity<=0)out++;else if(product.quantity<=product.minStockLimit)low++;
 const {soon,past}=stockExpiryFlags(product,today,expiryAlertDays);
 if(soon)expiring++;if(past)expired++;
 }
 return {days,todaySales:Math.round(todaySales*100)/100,value:Math.round(value*100)/100,low,out,expiring,expired,groups:[...groups].map(([label,value])=>({label,value})).filter(g=>g.value>0).sort((a,b)=>b.value-a.value)};
}
