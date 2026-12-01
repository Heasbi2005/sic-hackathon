import React from 'react';
export function InvoiceNotesField({value,onChange}:{value:string;onChange:(value:string)=>void}){
 return <label className="block text-xs font-bold text-[#151D3B]">ملاحظات <span className="font-normal text-[#69738D]">(اختياري)</span><textarea aria-label="ملاحظات" value={value} onChange={event=>onChange(event.target.value)} rows={3} dir="rtl" className="mt-2 block w-full min-h-24 resize-y rounded-xl border border-[#DDE3F0] bg-white p-3 font-normal leading-6 whitespace-pre-wrap break-words" /></label>;
}
export function InvoiceNotes({notes}:{notes?:string}){
 return notes?.trim()?<section className="invoice-notes whitespace-pre-wrap [overflow-wrap:anywhere] text-xs leading-6" dir="rtl"><strong className="block">ملاحظات</strong>{notes}</section>:null;
}
