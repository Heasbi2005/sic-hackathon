import React, { useEffect, useState } from 'react';
import { AlertTriangle, DatabaseBackup, ExternalLink, LockKeyhole, RotateCcw } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';

type Summary = { counts: Record<string,number>; storeName: string; userCount: number };
type ResetResult = { backupName: string; backupUrl: string; after: Record<string,number>; preservedUsers: number };

const labels: Record<string,string> = {
  products:'الأصناف',companies:'الشركات',suppliers:'الموردون',delegates:'المندوبون',
  purchaseInvoices:'فواتير الاستلام',stockOutInvoices:'فواتير البيع',returns:'المرتجعات',
  movements:'حركات المخزون',paymentVouchers:'سندات الدفع',inventoryAudits:'الجرد المخزني',financialEntries:'القيود المالية',
};

export const MaintenancePage: React.FC = () => {
  const { refreshData } = useInventory();
  const { currentUser } = useAuth();
  const [summary,setSummary]=useState<Summary | null>(null);
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<ResetResult | null>(null);

  useEffect(()=>{ void (async()=>{
    const response=await apiFetch('/api/maintenance/summary',undefined,currentUser?.id);
    if(response.ok)setSummary(await response.json()); else setError('تعذر تحميل ملخص بيانات النظام.');
  })(); },[currentUser?.id]);

  const reset=async()=>{
    if(confirmation !== 'تصفير النظام' || busy)return;
    setBusy(true);setError('');
    try {
      const response=await apiFetch('/api/maintenance/clean-slate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation})},currentUser?.id);
      const body=await response.json();
      if(!response.ok)throw new Error(body.error || 'تعذر تنفيذ التصفير.');
      setResult(body);setSummary(previous=>previous ? {...previous,counts:body.after} : previous);setConfirmation('');
      await refreshData();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'تعذر تنفيذ التصفير.'); }
    finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-4xl space-y-6" dir="rtl">
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <div className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-indigo-50 text-indigo-700"><LockKeyhole /></span>
        <div><h1 className="text-xl font-black text-slate-950">صيانة نسخة الإنتاج</h1><p className="mt-1 text-sm leading-7 text-slate-600">صفحة خاصة بحساب المالك. لا تظهر في القوائم، ولا تعمل بدون جلسة Google مصرح بها.</p></div>
      </div>
    </section>

    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="font-black text-slate-900">البيانات الموجودة حاليًا</h2><p className="text-xs text-slate-500">{summary?.storeName || 'V-Inventory'} · المستخدمون المحفوظون: {summary?.userCount ?? '—'}</p></div><DatabaseBackup className="text-indigo-600" /></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Object.entries(summary?.counts || labels).map(([key,value])=><div key={key} className="rounded-2xl border border-slate-200 bg-slate-50 p-3"><p className="text-xs text-slate-500">{labels[key] || key}</p><p className="mt-1 text-2xl font-black text-slate-900">{typeof value === 'number' ? value : '—'}</p></div>)}
      </div>
    </section>

    <section className="rounded-3xl border border-rose-200 bg-rose-50 p-5 sm:p-8">
      <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 shrink-0 text-rose-700"/><div><h2 className="font-black text-rose-950">تجهيز نسخة نظيفة للتسليم</h2><p className="mt-1 text-sm leading-7 text-rose-900">سيتم أولًا حفظ نسخة JSON كاملة داخل مجلد Backups على Google Drive، ثم مسح بيانات التشغيل. حساب المالك وربط Google وإعدادات النظام لن تُمسح.</p></div></div>
      <label className="mt-5 block text-sm font-bold text-rose-950">للتأكيد اكتب: <span className="font-black">تصفير النظام</span>
        <input value={confirmation} onChange={event=>setConfirmation(event.target.value)} autoComplete="off" className="mt-2 min-h-12 w-full rounded-xl border border-rose-300 bg-white px-4 outline-none focus:ring-2 focus:ring-rose-500" />
      </label>
      <button type="button" onClick={()=>void reset()} disabled={confirmation !== 'تصفير النظام' || busy} className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-rose-800 bg-rose-700 px-5 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-40"><RotateCcw className="h-4 w-4"/>{busy?'جارٍ إنشاء النسخة الاحتياطية والتصفير…':'إنشاء نسخة احتياطية ثم التصفير'}</button>
      {error&&<p role="alert" className="mt-3 text-sm font-bold text-rose-800">{error}</p>}
    </section>

    {result&&<section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 sm:p-8"><h2 className="font-black text-emerald-950">تم التصفير بنجاح</h2><p className="mt-1 text-sm text-emerald-900">تم الحفاظ على {result.preservedUsers} مستخدم وإنشاء النسخة: {result.backupName}</p><a href={result.backupUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-700 bg-white px-4 py-3 text-sm font-bold text-emerald-800">فتح النسخة الاحتياطية <ExternalLink className="h-4 w-4"/></a></section>}
  </div>;
};
