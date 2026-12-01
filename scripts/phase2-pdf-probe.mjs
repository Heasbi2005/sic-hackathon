import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const out = `${process.env.TEMP}/v-inventory-phase2-pdf`;
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'msedge'});
try {
 const page = await browser.newPage({acceptDownloads:true});
 await page.goto('http://localhost:3113');
 for(const count of [2,100]) {
  const download = page.waitForEvent('download',{timeout:90000});
  const result = await page.evaluate(async count=>{
   const {exportReportPdf}=await import('/src/utils/pdfExport.ts');
   try {await exportReportPdf({title:'فاتورة اختبار عربية',documentNumber:`QA-${count}`,partyName:'شركة الاختبار',columns:[{header:'الصنف',key:'name'},{header:'الكمية',key:'quantity'},{header:'الإجمالي',key:'total'}],data:Array.from({length:count},(_,i)=>({name:`حليب عربي ${i+1}`,quantity:12,total:123.45}))},`فاتورة-QA-${count}.pdf`);return 'success';}catch(e){return e.stack;}
  }, count);
  console.log(result);
  const file = await download;
  await file.saveAs(`${out}/${file.suggestedFilename()}`);
  console.log(`${out}/${file.suggestedFilename()}`);
 }
} finally {await browser.close();}
