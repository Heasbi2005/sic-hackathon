import { parseBarcode } from './barcodeParser';
export const WORKFLOW_SAVE_EVENT='inventory-save-scanner-draft';
export function safeReturnPath(path:string|null):string {
 if(!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\'))return '/inventory';
 const url=new URL(path,'https://inventory.invalid');
 return url.origin==='https://inventory.invalid' && !['/products/new','/inventory/new'].includes(url.pathname) ? url.pathname+url.search : '/inventory';
}
export function newProductScanPath(raw:string, returnTo:string):string {
 const origin=new URL(safeReturnPath(returnTo),'https://inventory.invalid');origin.searchParams.delete('createdProductId');origin.searchParams.delete('resume');
 const parsed=parseBarcode(raw);const query=new URLSearchParams({barcode:parsed.primaryCode || raw,returnTo:origin.pathname+origin.search});
 if(parsed.gs1Data?.expirationDate)query.set('expiryDate',parsed.gs1Data.expirationDate);
 if(parsed.gs1Data?.batchNumber)query.set('batchNumber',parsed.gs1Data.batchNumber);
 return `/products/new?${query}`;
}
export function beginNewScannedProduct(raw:string,navigate:(path:string)=>void){
 window.dispatchEvent(new Event(WORKFLOW_SAVE_EVENT));
 navigate(newProductScanPath(raw,window.location.pathname+window.location.search));
}
