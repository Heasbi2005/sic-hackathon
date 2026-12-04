import React, {useEffect,useRef,useState} from 'react';
import {useInventory} from '../../context/InventoryContext';
import {useAuth} from '../../context/AuthContext';
import {apiFetch} from '../../services/api';
import { Card, Button, Select, ConfirmDialog } from '../ui';
export function DriveAttachments() {
 const {products,showToast}=useInventory();
 const {currentUser}=useAuth();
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
   const data=await response.json();if(!response.ok)throw new Error(data.error || 'تعذر رفع الملف.');
   setFile(null);if(input.current)input.current.value='';await refresh();showToast('تم حفظ الملف في التخزين السحابي وربطه بالسجل.');
  }catch(error){showToast(error instanceof Error?error.message:'تعذر رفع الملف.','error');}
  finally{setUploading(false);}
 };
 const trash=async()=>{
  if(!pendingDelete || deleting)return;setDeleting(true);
  try{const r=await apiFetch(`/api/files/${encodeURIComponent(pendingDelete.id)}`,{method:'DELETE'},currentUser?.id);if(!r.ok)throw new Error('delete');setPendingDelete(null);await refresh();showToast('تم حذف الملف من التخزين.');}
  catch{showToast('تعذر حذف الملف.','error');}finally{setDeleting(false);}
 };
  return <Card className="space-y-4">
   <h2 className="text-base font-bold text-text-heading">مرفقات التخزين السحابي</h2>
   {currentUser?.role==='admin' && <form onSubmit={upload} className="space-y-3">
    <div><label htmlFor="drive-attachment" className="block text-xs font-semibold mb-2 text-text-body">الملف (PDF، صورة، CSV أو Excel — حتى ٥ ميجابايت)</label><input ref={input} id="drive-attachment" type="file" accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx" required disabled={uploading} onChange={e=>setFile(e.target.files?.[0] || null)} className="block w-full text-sm" /></div>
    <div><label htmlFor="attachment-product" className="block text-xs font-semibold mb-2 text-text-body">ربط بصنف (اختياري)</label><Select id="attachment-product" value={productId} disabled={uploading} onChange={e=>setProductId(e.target.value)}><option value="">مرفق عام</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {p.code}</option>)}</Select></div>
    <Button type="submit" disabled={!file || uploading} isLoading={uploading}>{uploading?'جارٍ الرفع...':'رفع الملف'}</Button>
   </form>}
   {!files.length?<p className="text-xs text-text-muted">لا توجد مرفقات محفوظة بعد.</p>:<ul className="divide-y divide-border-default">{files.slice().reverse().slice(0,30).map(f=><li key={f.id} className="py-2 text-sm"><a href={f.webViewLink || '#'} target="_blank" rel="noreferrer" className="text-info underline">{f.name || f.id}</a>{currentUser?.role==='admin' && <button type="button" aria-label={`حذف ${f.name || f.id}`} onClick={()=>setPendingDelete(f)} className="mx-3 text-xs text-danger-text cursor-pointer">حذف</button>}{f.entityId && <span className="block text-xs text-text-muted">{products.find(p=>p.id===f.entityId)?.name || f.entityId}</span>}</li>)}</ul>}
 <ConfirmDialog isOpen={!!pendingDelete} onClose={()=>setPendingDelete(null)} onConfirm={trash} title="حذف الملف" description={`سيتم حذف «${pendingDelete?.name || ''}» من التخزين السحابي.`} confirmText="حذف" isLoading={deleting} />
 </Card>;
}