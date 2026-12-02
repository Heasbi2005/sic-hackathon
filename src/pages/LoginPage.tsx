/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [storeName, setStoreName] = useState('');
  const [fullName, setFullName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage('');
    setInfoMessage('');
    try {
      const response = await fetch(mode === 'login' ? '/api/auth/login' : '/api/auth/signup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'login' ? { email, password } : { email, password, storeName, fullName }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        setErrorMessage(data.error || 'تعذر تسجيل الدخول. يرجى المحاولة مرة أخرى.');
        return;
      }
      if (data.needsConfirmation) {
        setInfoMessage(data.message || 'تم إنشاء الحساب. أكّد بريدك ثم سجّل الدخول.');
        setMode('login');
        return;
      }
      window.location.assign('/dashboard');
    } catch {
      setErrorMessage('تعذر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass = 'w-full px-3.5 py-3 min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-400';

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-3 sm:p-4" dir="rtl">
      <div className="w-full max-w-md">
        {/* Card */}
        <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-8 border border-slate-200/90 shadow-xl shadow-slate-200/50">
          {/* Header with AI Village Logo */}
          <div className="text-center mb-6 sm:mb-7">
            <img
              src="/assets/aistudio/vhublogoBG_7454c07d.png"
              alt="V-Inventory - AI Village"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl sm:rounded-3xl mx-auto mb-3 object-contain bg-white p-1.5 shadow-md shadow-indigo-500/10 border border-slate-200"
            />
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              نظام V-Inventory
            </h1>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              إدارة مخازن التوزيع والسلع الاستهلاكية
            </p>
            <div className="inline-flex items-center gap-1.5 mt-2.5 px-3 py-1 bg-amber-50 text-amber-900 text-xs font-bold rounded-full border border-amber-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>تحت إدارة المهندس وائل بهنسي</span>
            </div>
          </div>

          {/* Mode switch */}
          <div className="grid grid-cols-2 gap-1 p-1 mb-5 bg-slate-100 rounded-xl text-sm font-bold">
            <button type="button" onClick={() => { setMode('login'); setErrorMessage(''); }} className={`py-2 rounded-lg ${mode === 'login' ? 'bg-white shadow text-indigo-700' : 'text-slate-500'}`}>تسجيل الدخول</button>
            <button type="button" onClick={() => { setMode('signup'); setErrorMessage(''); }} className={`py-2 rounded-lg ${mode === 'signup' ? 'bg-white shadow text-indigo-700' : 'text-slate-500'}`}>حساب ومتجر جديد</button>
          </div>

          {/* Messages */}
          {errorMessage && (
            <div role="alert" className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          )}
          {infoMessage && (
            <div role="status" className="mb-4 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <p className="leading-relaxed">{infoMessage}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && (
              <>
                <label className="block text-xs font-bold text-slate-700">اسم المتجر
                  <input className={`${inputClass} mt-1`} value={storeName} onChange={e => setStoreName(e.target.value)} required maxLength={150} placeholder="مثال: سوبر ماركت النور" />
                </label>
                <label className="block text-xs font-bold text-slate-700">اسمك (اختياري)
                  <input className={`${inputClass} mt-1`} value={fullName} onChange={e => setFullName(e.target.value)} maxLength={150} autoComplete="name" />
                </label>
              </>
            )}
            <label className="block text-xs font-bold text-slate-700">البريد الإلكتروني
              <input className={`${inputClass} mt-1`} type="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label className="block text-xs font-bold text-slate-700">كلمة المرور
              <input className={`${inputClass} mt-1`} type="password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </label>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-2 py-3 px-4 min-h-[48px] bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:bg-indigo-400 text-white font-bold text-sm rounded-xl shadow-md shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>جاري التحقق...</span>
                </>
              ) : (
                <span>{mode === 'login' ? 'تسجيل الدخول' : 'إنشاء الحساب والمتجر'}</span>
              )}
            </button>
          </form>

          {/* Footer Notice & AI Village Attribution */}
          <div className="mt-6 pt-5 border-t border-slate-100 text-center space-y-2">
            <div className="flex items-center justify-center gap-2">
              <img
                src="/assets/aistudio/vhublogoBG_7454c07d.png"
                alt="AI Village"
                className="w-4 h-4 rounded-full object-contain"
              />
              <span className="text-xs font-semibold text-slate-700">
                تم التطوير بواسطة شركة AI Village
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              جميع الحقوق محفوظة © 2026
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
