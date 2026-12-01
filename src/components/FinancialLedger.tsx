import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { useInventory } from '../context/InventoryContext';
import type { FinancialEntry } from '../types/inventory';
import type { accountingSummary } from '../utils/accounting';

type Summary = ReturnType<typeof accountingSummary>;
const kinds: Array<[FinancialEntry['kind'],string]> = [['payment','دفعة فعلية لفاتورة'],['payment_history','تسجيل دفعة تاريخية فعلية'],['refund','استرداد نقدي فعلي لمرتجع'],['expense','مصروف تشغيل فعلي'],['opening_balance','رصيد نقدي افتتاحي مؤكد'],['expense_confirmation','تأكيد اكتمال مصروفات فترة التقرير']];
const money = (value:number|null) => value===null?'غير متاح':`${value.toLocaleString('ar-EG-u-nu-latn')} ج.م`;
export function FinancialLedger({onSummary}:{onSummary:(summary:Summary)=>void}) {
 const {currentUser,purchaseInvoices,stockOutInvoices,returns,refreshData} = useInventory();
 const [summary,setSummary] = useState<Summary|null>(null);
 const [entries,setEntries] = useState<FinancialEntry[]>([]);
 const [kind,setKind] = useState<FinancialEntry['kind']>('payment');
 const [direction,setDirection] = useState<'customer'|'supplier'>('customer');
 const [invoiceId,setInvoiceId] = useState('');
 const [amount,setAmount] = useState('');
 const [date,setDate] = useState('');
 const [notes,setNotes] = useState('');
 const [busy,setBusy] = useState(false);
 const [error,setError] = useState('');
 const [notice,setNotice] = useState('');
 const errorRef=useRef<HTMLDivElement>(null);
 async function load(signal?:AbortSignal) {
   const response=await apiFetch('/api/inventory/financial-summary',{signal});
   const data=await response.json();
   if (!response.ok) throw new Error(data.error || 'تعذر تحميل السجل المالي');
   setSummary(data.summary);setEntries(data.entries);onSummary(data.summary);
 }
 useEffect(()=>{const controller=new AbortController();load(controller.signal).catch(error=>{if(error.name!=='AbortError')setError(error.message);});return ()=>controller.abort();},[purchaseInvoices,stockOutInvoices,returns]);
 useEffect(()=>{if(error)errorRef.current?.focus();},[error]);
 const linked=['payment','payment_history','refund'].includes(kind);
 async function submit(event:React.FormEvent) {
   event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');
   try {
     const response=await apiFetch('/api/inventory/financial-entries',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,amount:kind==='expense_confirmation'?0:Number(amount),date:kind==='expense_confirmation'?new Date().toISOString():new Date(date).toISOString(),notes,...(linked?{invoiceId,direction}:{})})},currentUser?.id);
     const data=await response.json();if(!response.ok)throw new Error(data.error || 'تعذر تسجيل القيد');
     setAmount('');setNotes('');setNotice('تم تسجيل القيد المالي');await refreshData();await load();
   } catch(error) {setError(error instanceof Error?error.message:'تعذر تسجيل القيد');} finally {setBusy(false);}
 }
 const invoices=direction==='customer'?stockOutInvoices:purchaseInvoices;
 return <section className="bg-white border border-[#DDE3F0] rounded-2xl p-4 space-y-4" aria-labelledby="ledger-heading">
  <h2 id="ledger-heading" className="font-bold text-[#151D3B]">تسجيل حركة نقدية فعلية</h2>
  <p className="text-sm leading-6 text-[#69738D]">سجّل المصروف أو القبض أو الصرف بعد تنفيذه فعلياً. يُسجل رصيد بداية الخزينة مرة واحدة، ويصبح صافي الربح نهائياً بعد تأكيد اكتمال مصروفات الفترة.</p>
  {error && <div ref={errorRef} role="alert" tabIndex={-1} className="text-red-700 border border-red-200 p-3 rounded-lg">{error}</div>}
  {notice && <p role="status" className="text-green-700">{notice}</p>}
  {summary && <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
   {([['صافي إيراد المبيعات',summary.revenue],['تكلفة البضاعة المباعة',summary.cogs],['مجمل الربح',summary.grossProfit],['خسائر مرتجعات التوالف الفعلية',summary.damagedLoss],['حركة النقد المسجلة',summary.cashMovement],['الرصيد النقدي',summary.cashBalance],['مصروفات التشغيل المسجلة',summary.expenseTotal],['صافي الربح بعد المصروفات',summary.netProfit]] as const).map(([label,value])=><div key={label}><dt className="text-[#69738D]">{label}</dt><dd className="font-bold mt-1">{money(value)}</dd></div>)}
  </dl>}
  {summary && <p className="text-sm">هامش مجمل الربح: {summary.margin===null?'غير متاح':`${summary.margin}%`}</p>}
  {currentUser?.role==='admin' && <form onSubmit={submit} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
   <label className="text-sm">نوع القيد<select value={kind} onChange={event=>setKind(event.target.value as FinancialEntry['kind'])} className="block border rounded-lg p-2 w-full min-h-11">{kinds.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   {linked && <><label className="text-sm">الجهة<select value={direction} onChange={event=>{setDirection(event.target.value as 'customer'|'supplier');setInvoiceId('');}} className="block border rounded-lg p-2 w-full min-h-11"><option value="customer">عميل</option><option value="supplier">مورد</option></select></label>
   <label className="text-sm">الفاتورة<select required value={invoiceId} onChange={event=>setInvoiceId(event.target.value)} className="block border rounded-lg p-2 w-full min-h-11"><option value="">اختر الفاتورة</option>{invoices.filter(inv=>inv.status==='confirmed').map(inv=><option value={inv.id} key={inv.id}>{inv.invoiceNumber}</option>)}</select></label></>}
   {kind!=='expense_confirmation' && <><label className="text-sm">المبلغ الفعلي بالجنيه<input type="number" min={kind==='opening_balance'?0:0.01} step="0.01" required value={amount} onChange={event=>setAmount(event.target.value)} className="block border rounded-lg p-2 w-full min-h-11" /></label>
   <label className="text-sm">تاريخ ووقت الحركة<input type="datetime-local" required value={date} onChange={event=>setDate(event.target.value)} className="block border rounded-lg p-2 w-full min-h-11" /></label></>}
   <label className="text-sm">الوصف / مرجع المستند<input required value={notes} onChange={event=>setNotes(event.target.value)} className="block border rounded-lg p-2 w-full min-h-11" /></label>
   {kind==='expense_confirmation' && <p className="text-sm sm:col-span-2">بالتسجيل تؤكد أن جميع مصروفات التشغيل حتى الآن مسجلة فعلياً للفترة الكاملة المعروضة.</p>}
   <button disabled={busy} type="submit" className="bg-[#5148D8] text-white font-bold rounded-lg p-2 min-h-11 disabled:opacity-50">{busy?'جارٍ التسجيل…':'تسجيل القيد'}</button>
  </form>}
  {summary && <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="text-right font-semibold py-2">أرصدة الفواتير بعد الدفعات والمرتجعات</caption><thead><tr><th className="p-2 text-right">الفاتورة</th><th className="p-2 text-right">الجهة</th><th className="p-2 text-right">صافي المدفوع</th><th className="p-2 text-right">المتبقي</th><th className="p-2 text-right">الحالة</th></tr></thead><tbody>{summary.balances.map(balance=><tr key={`${balance.direction}:${balance.id}`} className="border-t"><td className="p-2">{balance.number}</td><td className="p-2">{balance.direction==='customer'?'عميل':'مورد'}</td><td className="p-2">{money(balance.paid)}</td><td className="p-2">{money(balance.balance===null?null:Math.abs(balance.balance))}</td><td className="p-2">{balance.balance===null?'غير متاح':balance.balance===0?'مسدد':balance.direction==='customer'?(balance.balance>0?'رصيد مدين لدى العميل':'رصيد دائن للعميل'):(balance.balance>0?'رصيد دائن للمورد':'رصيد مدين لدى المورد')}</td></tr>)}</tbody></table></div>}
  <details><summary className="cursor-pointer text-sm font-semibold">القيود المالية المسجلة ({entries.length})</summary><ul className="text-sm space-y-2 mt-3">{entries.map(entry=><li key={entry.id}>{new Date(entry.date).toLocaleString('ar-EG')} · {kinds.find(([kind])=>kind===entry.kind)?.[1]} · {money(entry.amount)} · {entry.notes}</li>)}</ul></details>
 </section>;
}
