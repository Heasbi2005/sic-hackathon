import { useEffect, useRef } from 'react';
import type { Product } from '../types/inventory';
import { WORKFLOW_SAVE_EVENT } from './barcodeWorkflow';
/** Save only when leaving for Add Product; ordinary navigation never revives a stale invoice. */
export function useScannerWorkflow<T>(state:T, restore:(draft:T)=>void, products:Product[], select:(product:Product)=>void) {
 const latest=useRef({state,restore,select});latest.current={state,restore,select};
 const consumed=useRef(false);
 const key=useRef(`inventory-scanner-draft:${window.location.pathname}`);
 useEffect(()=>{
  const save=()=>{try{sessionStorage.setItem(key.current,JSON.stringify(latest.current.state));}catch{}};
  window.addEventListener(WORKFLOW_SAVE_EVENT,save);
  const query=new URLSearchParams(window.location.search);
  if(query.has('createdProductId') || query.has('resume')){try{const draft=sessionStorage.getItem(key.current);if(draft)latest.current.restore(JSON.parse(draft));sessionStorage.removeItem(key.current);}catch{}}
  return ()=>window.removeEventListener(WORKFLOW_SAVE_EVENT,save);
 },[]);
 useEffect(()=>{
  const query=new URLSearchParams(window.location.search);const id=query.get('createdProductId');
  if(!id || consumed.current)return;const product=products.find(product=>product.id===id);if(!product)return;
  consumed.current=true;
  // Restore state has committed before choosing the newly created product.
  const timer=window.setTimeout(()=>latest.current.select(product),0);return ()=>window.clearTimeout(timer);
 },[products]);
}
