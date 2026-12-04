import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import type { FinancialEntry } from '../types/inventory';
import type { accountingSummary } from '../utils/accounting';
import { Button, Card, Input, Select, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from './ui';

type Summary = ReturnType<typeof accountingSummary>;
const kinds: Array<[FinancialEntry['kind'],string]> = [['payment','دفعة فعلية لفاتورة'],['payment_history','تسجيل دفعة تاريخية فعلية'],['refund','استرداد نقدي فعلي لمرتجع'],['expense','مصروف تشغيل فعلي'],['opening_balance','رصيد نقدي افتتاحي مؤكد'],['expense_confirmation','تأكيد اكتمال مصروفات فترة التقرير']];
const money = (value:number|null) => value===null?'غير متاح':`${value.toLocaleString('ar-EG-u-nu-latn')} ج.م`;
export function FinancialLedger({onSummary}:{onSummary:(summary:Summary)=>void}) {
 const {purchaseInvoices,stockOutInvoices,returns,refreshData} = useInventory();
 const {currentUser} = useAuth();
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
 return <Card className="space-y-4" aria-labelledby="ledger-heading">
  <h2 id="ledger-heading" className="font-bold text-text-heading">تسجيل حركة نقدية فعلية</h2>
  <p className="text-sm leading-6 text-text-muted">سجّل المصروف أو القبض أو الصرف بعد تنفيذه فعلياً. يُسجل رصيد بداية الخزينة مرة واحدة، ويصبح صافي الربح نهائياً بعد تأكيد اكتمال مصروفات الفترة.</p>
  {error && <div ref={errorRef} role="alert" tabIndex={-1} className="text-danger-text bg-danger-bg border border-danger/25 p-3 rounded-md">{error}</div>}
  {notice && <p role="status" className="text-success-text bg-success-bg border border-success/25 p-3 rounded-md">{notice}</p>}
  {summary && <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
   {([['صافي إيراد المبيعات',summary.revenue],['تكلفة البضاعة المباعة',summary.cogs],['مجمل الربح',summary.grossProfit],['خسائر مرتجعات التوالف الفعلية',summary.damagedLoss],['حركة النقد المسجلة',summary.cashMovement],['الرصيد النقدي',summary.cashBalance],['مصروفات التشغيل المسجلة',summary.expenseTotal],['صافي الربح بعد المصروفات',summary.netProfit]] as const).map(([label,value])=><div key={label}><dt className="text-text-muted">{label}</dt><dd className="font-bold text-text-heading mt-1 tabular-nums">{money(value)}</dd></div>)}
  </dl>}
  {summary && <p className="text-sm text-text-body">هامش مجمل الربح: {summary.margin===null?'غير متاح':`${summary.margin}%`}</p>}
  {currentUser?.role==='admin' && <form onSubmit={submit} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
   <Select label="نوع القيد" value={kind} onChange={event=>setKind(event.target.value as FinancialEntry['kind'])}>{kinds.map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select>
   {linked && <><Select label="الجهة" value={direction} onChange={event=>{setDirection(event.target.value as 'customer'|'supplier');setInvoiceId('');}}><option value="customer">عميل</option><option value="supplier">مورد</option></Select>
   <Select label="الفاتورة" required value={invoiceId} onChange={event=>setInvoiceId(event.target.value)}><option value="">اختر الفاتورة</option>{invoices.filter(inv=>inv.status==='confirmed').map(inv=><option value={inv.id} key={inv.id}>{inv.invoiceNumber}</option>)}</Select></>}
   {kind!=='expense_confirmation' && <><Input label="المبلغ الفعلي بالجنيه" type="number" min={kind==='opening_balance'?0:0.01} step="0.01" required value={amount} onChange={event=>setAmount(event.target.value)} />
   <Input label="تاريخ ووقت الحركة" type="datetime-local" required value={date} onChange={event=>setDate(event.target.value)} /></>}
   <Input label="الوصف / مرجع المستند" required value={notes} onChange={event=>setNotes(event.target.value)} />
   {kind==='expense_confirmation' && <p className="text-sm sm:col-span-2 text-text-muted">بالتسجيل تؤكد أن جميع مصروفات التشغيل حتى الآن مسجلة فعلياً للفترة الكاملة المعروضة.</p>}
   <Button disabled={busy} isLoading={busy} type="submit" className="min-h-10">{busy?'جارٍ التسجيل…':'تسجيل القيد'}</Button>
  </form>}
  {summary && <TableContainer><Table><caption className="text-start font-semibold px-4 py-2 text-text-heading">أرصدة الفواتير بعد الدفعات والمرتجعات</caption><TableHeader><TableRow><TableHead>الفاتورة</TableHead><TableHead>الجهة</TableHead><TableHead>صافي المدفوع</TableHead><TableHead>المتبقي</TableHead><TableHead>الحالة</TableHead></TableRow></TableHeader><TableBody>{summary.balances.map(balance=><TableRow key={`${balance.direction}:${balance.id}`}><TableCell className="ltr-isolate">{balance.number}</TableCell><TableCell>{balance.direction==='customer'?'عميل':'مورد'}</TableCell><TableCell className="tabular-nums">{money(balance.paid)}</TableCell><TableCell className="tabular-nums">{money(balance.balance===null?null:Math.abs(balance.balance))}</TableCell><TableCell>{balance.balance===null?'غير متاح':balance.balance===0?'مسدد':balance.direction==='customer'?(balance.balance>0?'رصيد مدين لدى العميل':'رصيد دائن للعميل'):(balance.balance>0?'رصيد دائن للمورد':'رصيد مدين لدى المورد')}</TableCell></TableRow>)}</TableBody></Table></TableContainer>}
  <details><summary className="cursor-pointer text-sm font-semibold text-text-heading">القيود المالية المسجلة ({entries.length})</summary><ul className="text-sm space-y-2 mt-3 text-text-body">{entries.map(entry=><li key={entry.id}>{new Date(entry.date).toLocaleString('ar-EG')} · {kinds.find(([kind])=>kind===entry.kind)?.[1]} · {money(entry.amount)} · {entry.notes}</li>)}</ul></details>
 </Card>;
}
