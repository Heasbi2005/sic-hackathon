import React, {useEffect,useRef,useState} from 'react';
import {useInventory} from '../../context/InventoryContext';
import {apiFetch} from '../../services/api';
import {Card} from '../ui/Card';
import {Button} from '../ui/Button';
import {ConfirmDialog} from '../ui/ConfirmDialog';
export function DriveAttachments() {
 const {products,currentUser,showToast}=useInventory();
 const [file,setFile]=useState<File|null>(null);
 const [productId,setProductId]=useState('');
 const [uploading,setUploading]=useState(false);
 const [files,setFiles]=useState<any[]>([]);
 const [pendingDelete,setPendingDelete]=useState<any>(null);
 const [deleting,setDeleting]=useState(false);
 const input=useRef<HTMLInputElement>(null);
 const refresh=async()=>{try{const r=await apiFetch('/api/files');if(r.ok)setFiles((await r.json()).files || []);}catch{showToast('تعذر تحميل المرفقات.','error');}};
 useEffect(()=>{void refresh();},[]);
 const upload=async(event:React.FormEvent)=>{
  event.preventDefault();if(!file || uploading)return;
  if(file.size>5*1024*1024){showToast('الحد الأقصى للملف ٥ ميجابايت.','error');return;}
  setUploading(true);
  try {
   const fileData=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('read'));reader.onload=()=>resolve(String(reader.result));reader.readAsDataURL(file);});
   const response=await apiFetch('/api/files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileName:file.name,mimeType:file.type,fileData,...(productId?{entityType:'products',entityId:productId}:{})})},currentUser?.id);
   const data=await response.json();if(!response.ok)throw new Error(data.error || 'تعذر رفع الملف إلى Google Drive.');
   setFile(null);if(input.current)input.current.value='';await refresh();showToast('تم حفظ الملف في Google Drive وربطه بالسجل.');
  }catch(error){showToast(error instanceof Error?error.message:'تعذر رفع الملف إلى Google Drive.','error');}
  finally{setUploading(false);}
 };
 const trash=async()=>{
  if(!pendingDelete || deleting)return;setDeleting(true);
  try{const r=await apiFetch(`/api/files/${encodeURIComponent(pendingDelete.id)}`,{method:'DELETE'},currentUser?.id);if(!r.ok)throw new Error('delete');setPendingDelete(null);await refresh();showToast('تم نقل الملف إلى سلة مهملات Google Drive.');}
  catch{showToast('تعذر نقل الملف إلى سلة المهملات.','error');}finally{setDeleting(false);}
 };
 return <Card className="space-y-4">
  <h2 className="text-base font-bold text-[#151D3B]">مرفقات Google Drive</h2>
  {currentUser?.role==='admin' && <form onSubmit={upload} className="space-y-3">
   <div><label htmlFor="drive-attachment" className="block text-xs font-semibold mb-2">الملف (PDF، صورة، CSV أو Excel — حتى ٥ ميجابايت)</label><input ref={input} id="drive-attachment" type="file" accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx" required disabled={uploading} onChange={e=>setFile(e.target.files?.[0] || null)} className="block w-full text-sm" /></div>
   <div><label htmlFor="attachment-product" className="block text-xs font-semibold mb-2">ربط بصنف (اختياري)</label><select id="attachment-product" value={productId} disabled={uploading} onChange={e=>setProductId(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2 text-sm"><option value="">مرفق عام</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {p.code}</option>)}</select></div>
   <Button type="submit" disabled={!file || uploading} isLoading={uploading}>{uploading?'جارٍ الرفع...':'رفع إلى Google Drive'}</Button>
  </form>}
  {!files.length?<p className="text-xs text-slate-500">لا توجد مرفقات محفوظة بعد.</p>:<ul className="divide-y divide-slate-100">{files.slice().reverse().slice(0,30).map(f=><li key={f.id} className="py-2 text-sm"><a href={f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`} target="_blank" rel="noreferrer" className="text-indigo-600 underline">{f.name || f.id}</a>{currentUser?.role==='admin' && <button type="button" aria-label={`نقل ${f.name || f.id} إلى سلة المهملات`} onClick={()=>setPendingDelete(f)} className="mx-3 text-xs text-rose-700">نقل إلى سلة المهملات</button>}{f.entityId && <span className="block text-xs text-slate-500">{products.find(p=>p.id===f.entityId)?.name || f.entityId}</span>}</li>)}</ul>}
 <ConfirmDialog isOpen={!!pendingDelete} onClose={()=>setPendingDelete(null)} onConfirm={trash} title="نقل الملف إلى سلة المهملات" description={`سيتم نقل «${pendingDelete?.name || ''}» إلى سلة مهملات Google Drive. يمكنك استعادته من Drive.`} confirmText="نقل إلى سلة المهملات" isLoading={deleting} />
 </Card>;
}
