import React, {Component, ReactNode} from 'react';
export class ApplicationErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(){console.error('Application page failed to load.');}
 render(){return this.state.failed?<div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-50 p-6"><div role="alert" className="max-w-md rounded-2xl border bg-white p-8 text-center"><h1 className="text-lg font-bold">تعذر تحميل الصفحة</h1><p className="my-4 text-sm text-slate-600">يرجى تحديث الصفحة للحصول على النسخة الحالية من النظام.</p><button className="rounded-xl bg-indigo-600 px-5 py-3 text-white" onClick={()=>window.location.reload()}>إعادة تحميل الصفحة</button></div></div>:this.props.children;}
}
