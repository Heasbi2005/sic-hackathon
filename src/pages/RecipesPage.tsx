import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, Trash2, Save, Camera } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';

type Ingredient = { name: string; quantityText?: string };
type Recipe = { id: string; title: string; description?: string; servings?: number; prepMinutes?: number; cookMinutes?: number; ingredients: Ingredient[]; steps: { text: string }[]; tags: string[]; updatedAt: string };
const splitRows = (raw: string) => raw.split('\n').map(s => s.trim()).filter(Boolean);

export const RecipesPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { locale, dir } = useLocale();
  const en = locale === 'en';
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selected, setSelected] = useState<Recipe | null>(null);
  const [creating, setCreating] = useState(false);
  const [uploadDraftId, setUploadDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const copy = en ? { title: 'Recipe library', sub: 'Upload a recipe photo, review the extracted draft, and save it to your private team library.', add: 'New recipe', empty: 'No recipes saved yet.', name: 'Recipe name', desc: 'Description', ingredients: 'Ingredients — one per line', steps: 'Steps — one per line', servings: 'Servings', prep: 'Prep minutes', cook: 'Cook minutes', save: 'Save recipe', cancel: 'Back to recipes', saved: 'Recipe saved', remove: 'Delete', confirm: 'Delete this recipe?', manual: 'Manual recipe', photo: 'Choose a recipe photo. AI will prepare a draft for you to review before saving.' } : { title: 'مكتبة الوصفات', sub: 'ارفع صورة الوصفة وراجع المسودة المستخرجة ثم احفظها في مكتبة فريقك الخاصة.', add: 'وصفة جديدة', empty: 'لا توجد وصفات محفوظة بعد.', name: 'اسم الوصفة', desc: 'الوصف', ingredients: 'المكونات — مكون في كل سطر', steps: 'الخطوات — خطوة في كل سطر', servings: 'عدد الحصص', prep: 'وقت التحضير بالدقائق', cook: 'وقت الطهي بالدقائق', save: 'حفظ الوصفة', cancel: 'العودة للوصفات', saved: 'تم حفظ الوصفة', remove: 'حذف', confirm: 'هل تريد حذف هذه الوصفة؟', manual: 'وصفة يدوية', photo: 'اختر صورة للوصفة. سيجهز الذكاء الاصطناعي مسودة لمراجعتها قبل الحفظ.' };
  const [form, setForm] = useState({ title: '', description: '', ingredients: '', steps: '', servings: '', prepMinutes: '', cookMinutes: '' });
  const authFetch = (input: RequestInfo | URL, init?: RequestInit) => apiFetch(input, init, currentUser?.id);
  const load = async () => {
    setBusy(true); setError('');
    try { const r = await authFetch('/api/recipes'); const data = await r.json(); if (!r.ok) throw new Error(data.error?.message || data.error || 'Could not load recipes'); setRecipes(data.recipes || []); }
    catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, [currentUser?.id]);
  const ingredients = useMemo(() => splitRows(form.ingredients).map(line => { const parts = line.split(/\s+[—–-]\s+/, 2); return parts.length === 2 ? { quantityText: parts[0], name: parts[1] } : { name: line }; }), [form.ingredients]);
  const openNew = () => { setSelected(null); setUploadDraftId(null); setCreating(true); setForm({ title: '', description: '', ingredients: '', steps: '', servings: '', prepMinutes: '', cookMinutes: '' }); };
  const openRecipe = (r: Recipe) => { setSelected(r); setCreating(false); setForm({ title: r.title, description: r.description || '', ingredients: r.ingredients.map(i => `${i.quantityText ? `${i.quantityText} — ` : ''}${i.name}`).join('\n'), steps: r.steps.map(s => s.text).join('\n'), servings: r.servings ? String(r.servings) : '', prepMinutes: r.prepMinutes != null ? String(r.prepMinutes) : '', cookMinutes: r.cookMinutes != null ? String(r.cookMinutes) : '' }); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const payload = { title: form.title.trim(), description: form.description.trim(), ingredients, steps: splitRows(form.steps).map(text => ({ text })), ...(uploadDraftId ? { draftId: uploadDraftId } : {}), servings: form.servings ? Number(form.servings) : undefined, prepMinutes: form.prepMinutes ? Number(form.prepMinutes) : undefined, cookMinutes: form.cookMinutes ? Number(form.cookMinutes) : undefined, tags: [] };
      const response = await authFetch(selected ? `/api/recipes/${selected.id}` : '/api/recipes', { method: selected ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', ...(selected ? { 'If-Match': selected.updatedAt } : {}), 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(payload) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || data.error?.code || 'Could not save recipe');
      await load(); setSelected(data.recipe); setCreating(false); setUploadDraftId(null); // Keep the saved recipe open for confirmation/editing.
    } catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); } finally { setBusy(false); }
  };
  const remove = async () => { if (!selected || !window.confirm(copy.confirm)) return; setBusy(true); try { const r = await authFetch(`/api/recipes/${selected.id}`, { method: 'DELETE' }); if (!r.ok) throw new Error('Could not delete recipe'); setSelected(null); setCreating(false); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); } finally { setBusy(false); } };
  const uploadPhoto = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4_500_000) { setError(en ? 'Use a JPEG, PNG, or WebP image under 4.5 MB.' : 'استخدم صورة JPEG أو PNG أو WebP بحجم أقل من 4.5 ميجابايت.'); return; }
    setBusy(true); setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read file')); reader.onerror = () => reject(new Error('Could not read file')); reader.readAsDataURL(file); });
      const response = await authFetch('/api/recipes/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base64: dataUrl, mimeType: file.type }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || 'Photo extraction failed');
      const c = data.candidate;
      setSelected(null); setCreating(true); setUploadDraftId(data.draftId);
      setForm({ title: c.title || '', description: c.description || '', ingredients: (c.ingredients || []).map((i: Ingredient) => `${i.quantityText ? `${i.quantityText} — ` : ''}${i.name}`).join('\n'), steps: (c.steps || []).map((s: { text: string }) => s.text).join('\n'), servings: c.servings ? String(c.servings) : '', prepMinutes: c.prepMinutes ? String(c.prepMinutes) : '', cookMinutes: c.cookMinutes ? String(c.cookMinutes) : '' });
    } catch (e) { setError(e instanceof Error ? e.message : 'Photo extraction failed'); }
    finally { setBusy(false); }
  };
  const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500';
  return <main dir={dir} className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><span className="rounded-2xl bg-emerald-50 p-3 text-emerald-700"><BookOpen /></span><div><h1 className="text-2xl font-bold text-slate-900">{copy.title}</h1><p className="mt-1 text-sm text-slate-500">{copy.sub}</p></div></div>{!selected && <button onClick={openNew} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white"><Plus size={18}/>{copy.add}</button>}</header>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {!selected && <><div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><Camera size={19} className="mt-0.5 shrink-0"/><div className="flex-1"><p>{copy.photo}</p><label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-amber-900 px-3 py-2 font-semibold text-white">{busy ? '…' : (en ? 'Choose recipe photo' : 'اختر صورة الوصفة')}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => { void uploadPhoto(e.target.files?.[0]); e.currentTarget.value = ''; }}/></label></div></div>{busy && !recipes.length ? <p className="text-slate-500">…</p> : recipes.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-500">{copy.empty}</div> : <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{recipes.map(r => <button key={r.id} onClick={() => openRecipe(r)} className="rounded-2xl border border-slate-200 bg-white p-5 text-start shadow-sm hover:border-emerald-400"><h2 className="text-lg font-bold text-slate-900">{r.title}</h2><p className="mt-2 line-clamp-2 text-sm text-slate-600">{r.description || `${r.ingredients.length} ${en ? 'ingredients' : 'مكونات'} · ${r.steps.length} ${en ? 'steps' : 'خطوات'}`}</p></button>)}</section>}</>}
    {(selected || creating) && <form onSubmit={save} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><div className="flex justify-between gap-3"><h2 className="text-xl font-bold">{selected ? selected.title : copy.manual}</h2><button type="button" onClick={() => { setSelected(null); setCreating(false); setUploadDraftId(null); setForm({ title: '', description: '', ingredients: '', steps: '', servings: '', prepMinutes: '', cookMinutes: '' }); }} className="text-sm text-slate-600">{copy.cancel}</button></div><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm font-medium">{copy.name}<input required maxLength={160} className={input} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}/></label><label className="space-y-1 text-sm font-medium">{copy.desc}<input maxLength={2000} className={input} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}/></label></div><div className="grid gap-4 sm:grid-cols-3">{([[copy.servings,'servings'],[copy.prep,'prepMinutes'],[copy.cook,'cookMinutes']] as const).map(([label,key]) => <label key={key} className="space-y-1 text-sm font-medium">{label}<input type="number" min="0" className={input} value={(form as any)[key]} onChange={e => setForm({ ...form, [key]: e.target.value })}/></label>)}</div><label className="block space-y-1 text-sm font-medium">{copy.ingredients}<textarea required rows={6} className={input} value={form.ingredients} onChange={e => setForm({ ...form, ingredients: e.target.value })} placeholder={en ? '2 cups — flour' : 'كوبان — دقيق'}/></label><label className="block space-y-1 text-sm font-medium">{copy.steps}<textarea required rows={6} className={input} value={form.steps} onChange={e => setForm({ ...form, steps: e.target.value })}/></label><div className="flex flex-wrap gap-3"><button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50"><Save size={17}/>{copy.save}</button>{selected && <button type="button" disabled={busy} onClick={() => void remove()} className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-red-700"><Trash2 size={17}/>{copy.remove}</button>}</div></form>}
  </main>;
};
