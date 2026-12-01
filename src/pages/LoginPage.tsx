/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const error = new URLSearchParams(window.location.search).get('error');
  const errorMessage = error === 'unauthorized' ? 'هذا الحساب غير مصرح له بالدخول إلى نظام المخزون.' : error === 'setup' ? 'تعذر إكمال ربط Google. يرجى إعادة المحاولة.' : error ? 'تعذر تسجيل الدخول باستخدام Google. يرجى المحاولة مرة أخرى.' : '';
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    window.location.assign('/api/auth/google');
  };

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

          {/* Error Message */}
          {errorMessage && (
            <div role="alert" className="mb-6 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-2 py-3 px-4 min-h-[48px] bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:bg-indigo-400 text-white font-bold text-sm rounded-xl shadow-md shadow-indigo-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>جاري التحقق والدخول...</span>
                </>
              ) : (
                <span>تسجيل الدخول باستخدام Google</span>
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
