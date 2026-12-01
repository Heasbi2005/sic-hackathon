/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useInventory } from '../../context/InventoryContext';
import { useRouter } from '../../router/Router';
import {
  AlertTriangle,
  Bell,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  LogOut,
  Menu,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import { QuickCalculatorModal } from '../calculator/QuickCalculatorModal';
import type { ExpiryAlert } from '../../utils/expiry';

interface HeaderProps {
  onToggleSidebar?: () => void;
}

interface FloatingPanelPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

const AVATAR_SRC = '/assets/profile-avatar-cartoon.png';

/**
 * Time-based greeting:
 * 04:00 AM to 11:59 AM -> "صباح الخير"
 * 12:00 PM to 03:59 AM -> "مساء الخير"
 */
export function getGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  return hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
}

/**
 * Extracts a clean, friendly display name from email, full name, or username
 */
export function getGreetingName(displayName: string): string {
  if (!displayName) return 'وائل';
  let cleaned = displayName
    .replace(/^v?inventory\s*account\s*/i, '')
    .replace(/\(.*?\)/g, '')
    .trim();
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@')[0];
  }
  cleaned = cleaned.replace(/^vinventory_?/i, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const compact = words.length > 2 ? words.slice(0, 2).join(' ') : cleaned;
  if (/^[a-z]/i.test(compact)) {
    return compact.charAt(0).toUpperCase() + compact.slice(1);
  }
  return compact || 'وائل';
}

const liveTimeFormatter = new Intl.DateTimeFormat('ar-EG', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  numberingSystem: 'latn',
});

const liveDayFormatter = new Intl.DateTimeFormat('ar-EG', {
  weekday: 'long',
});

/**
 * Isolated Live Clock component to prevent re-rendering the parent Header on every tick
 */
export const LiveClock: React.FC = () => {
  const [time, setTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const timeStr = liveTimeFormatter.format(time);
  const dayStr = liveDayFormatter.format(time);

  return (
    <div
      className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/60 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-medium text-slate-600 tabular-nums shadow-2xs select-none"
      title={`الوقت الحالي: ${timeStr} • ${dayStr}`}
      aria-label="الساعة الحية"
    >
      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden xs:inline" aria-hidden="true" />
      <span className="font-mono font-bold text-slate-800">{timeStr}</span>
      <span className="text-slate-300 hidden md:inline">•</span>
      <span className="font-bold text-slate-700 hidden md:inline">{dayStr}</span>
    </div>
  );
};

function getPageTitle(path: string): string {
  if (path === '/' || path === '/dashboard') return 'لوحة التحكم';
  if (path.startsWith('/companies') || path.startsWith('/company')) return 'الشركات ومساحات العمل';
  if (path.startsWith('/quick-sell')) return 'البيع السريع';
  if (path.startsWith('/stock-in')) return 'إذن استلام وتوريد بضاعة';
  if (path.startsWith('/stock-out')) return 'صرف بضاعة';
  if (path.startsWith('/invoices/new') || path.startsWith('/invoices/create')) return 'فاتورة جديدة';
  if (path === '/invoices') return 'سجل الفواتير';
  if (path === '/inventory') return 'إدارة المخزون';
  if (path === '/products/new' || path === '/inventory/new') return 'إضافة صنف جديد';
  if (path.startsWith('/products/') && path.endsWith('/edit')) return 'تعديل صنف';
  if (path.startsWith('/products/')) return 'تفاصيل الصنف';
  if (path.startsWith('/inventory-audit') || path.startsWith('/audit')) return 'الجرد الفعلي والمطابقة';
  if (path.startsWith('/accounts') || path.startsWith('/payments')) return 'الخزينة وحسابات الأطراف';
  if (path.startsWith('/smart-returns') || path.startsWith('/returns')) return 'المرتجعات الذكية';
  if (path.startsWith('/profit-loss') || path.startsWith('/reports') || path.startsWith('/analytics')) return 'الأرباح والتقارير';
  if (path.startsWith('/movements')) return 'حركة المخزن';
  if (path.startsWith('/suppliers')) return 'الموردون';
  if (path.startsWith('/settings')) return 'الإعدادات';
  return 'V-Inventory';
}

function getExpiryAlertPresentation(alert: ExpiryAlert) {
  if (alert.level === 'expired') return { label: 'منتهي الصلاحية', message: 'أوقف البيع وتصرف في الصنف فوراً', tone: 'border-red-200 bg-red-50 text-red-800', badge: 'bg-red-100 text-red-800' };
  if (alert.level === 'critical') return { label: 'حرج جداً', message: `متبقي ${alert.daysRemaining} ${alert.daysRemaining === 1 ? 'يوم' : 'أيام'} فقط — لازم تتصرف فوراً`, tone: 'border-red-200 bg-red-50 text-red-800', badge: 'bg-red-100 text-red-800' };
  if (alert.level === 'danger') return { label: 'خطر', message: `متبقي ${alert.daysRemaining} أيام — جهّز الإجراء النهائي`, tone: 'border-orange-200 bg-orange-50 text-orange-900', badge: 'bg-orange-100 text-orange-900' };
  if (alert.level === 'important') return { label: 'تحذير مهم', message: `متبقي ${alert.daysRemaining} يوماً — راجع البيع أو المرتجع`, tone: 'border-amber-200 bg-amber-50 text-amber-900', badge: 'bg-amber-100 text-amber-900' };
  if (alert.level === 'action') return { label: 'ابدأ تتصرف', message: `متبقي ${alert.daysRemaining} يوماً على انتهاء الصلاحية`, tone: 'border-yellow-200 bg-yellow-50 text-yellow-900', badge: 'bg-yellow-100 text-yellow-900' };
  return { label: 'تنبيه أولي', message: `متبقي ${alert.daysRemaining} يوماً — راقب الصنف وخطط لتصريفه`, tone: 'border-blue-200 bg-blue-50 text-blue-900', badge: 'bg-blue-100 text-blue-900' };
}

function calculatePanelPosition(
  trigger: HTMLElement,
  preferredWidth: number,
  preferredMaxHeight: number
): FloatingPanelPosition {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const viewportTop = window.visualViewport?.offsetTop || 0;
  const margin = viewportWidth < 640 ? 12 : 16;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(preferredWidth, viewportWidth - margin * 2);
  const desiredLeft = rect.right - width;
  const left = Math.min(Math.max(desiredLeft, margin), viewportWidth - width - margin);
  const top = Math.max(viewportTop + margin, rect.bottom + 8);

  const availableHeight = Math.max(180, viewportTop + viewportHeight - top - margin);

  return {
    top,
    left,
    width,
    maxHeight: viewportWidth < 640 ? availableHeight : Math.min(preferredMaxHeight, availableHeight),
  };
}

export const Header: React.FC<HeaderProps> = ({ onToggleSidebar }) => {
  const {
    currentUser,
    logout,
    expiryAlerts,
    reorderAlerts,
    isSoundEnabled,
    toggleSound,
    workspaceStatus,
    companies,
  } = useInventory();
  const { path, navigate, params } = useRouter();

  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [alertsPosition, setAlertsPosition] = useState<FloatingPanelPosition | null>(null);
  const [profilePosition, setProfilePosition] = useState<FloatingPanelPosition | null>(null);

  const alertsButtonRef = useRef<HTMLButtonElement>(null);
  const alertsPanelRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const profilePanelRef = useRef<HTMLDivElement>(null);

  const displayName =
    currentUser?.fullName || workspaceStatus?.userName || currentUser?.username || 'وائل';
  const roleLabel = currentUser?.role === 'admin' ? 'مدير النظام' : 'مشاهد';
  const roleSubtitle = currentUser?.role === 'admin' ? 'إدارة مخازن التوزيع' : 'مشاهد النظام';
  const pageTitle = useMemo(() => getPageTitle(path), [path]);
  const greeting = useMemo(() => getGreeting(), []);
  const greetingName = useMemo(() => getGreetingName(displayName), [displayName]);

  const currentCompany = useMemo(() => {
    const queryParams = new URLSearchParams(path.split('?')[1] || '');
    const cid = params.companyId || queryParams.get('companyId') || queryParams.get('company');
    if (!cid) return null;
    return companies.find(c => c.id === cid || c.name === cid) || null;
  }, [params.companyId, path, companies]);

  const notificationCount = reorderAlerts.length + expiryAlerts.length;
  const notificationLabel = notificationCount > 99 ? '99+' : String(notificationCount);

  useEffect(() => {
    const updatePositions = () => {
      if (isAlertsOpen && alertsButtonRef.current) {
        setAlertsPosition(calculatePanelPosition(alertsButtonRef.current, 400, 600));
      }
      if (isProfileOpen && profileButtonRef.current) {
        setProfilePosition(calculatePanelPosition(profileButtonRef.current, 280, 400));
      }
    };

    if (!isAlertsOpen) setAlertsPosition(null);
    if (!isProfileOpen) setProfilePosition(null);
    if (!isAlertsOpen && !isProfileOpen) return;

    updatePositions();
    window.addEventListener('resize', updatePositions);
    window.addEventListener('scroll', updatePositions, true);
    window.visualViewport?.addEventListener('resize', updatePositions);
    window.visualViewport?.addEventListener('scroll', updatePositions);

    return () => {
      window.removeEventListener('resize', updatePositions);
      window.removeEventListener('scroll', updatePositions, true);
      window.visualViewport?.removeEventListener('resize', updatePositions);
      window.visualViewport?.removeEventListener('scroll', updatePositions);
    };
  }, [isAlertsOpen, isProfileOpen]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAlertsOpen(false);
        setIsProfileOpen(false);
      }
    };

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isAlertsOpen &&
        !alertsButtonRef.current?.contains(target) &&
        !alertsPanelRef.current?.contains(target)
      ) {
        setIsAlertsOpen(false);
      }
      if (
        isProfileOpen &&
        !profileButtonRef.current?.contains(target) &&
        !profilePanelRef.current?.contains(target)
      ) {
        setIsProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isAlertsOpen, isProfileOpen]);

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch {
      navigate('/login');
    }
  };

  const googleStatus = workspaceStatus?.connected
    ? { label: 'Google Drive متصل', shortLabel: 'متصل', tone: 'connected' as const }
    : workspaceStatus?.needsReauth
      ? { label: 'إعادة ربط Google', shortLabel: 'تحذير', tone: 'warning' as const }
      : { label: 'ربط Google Drive', shortLabel: 'غير متصل', tone: 'neutral' as const };

  const alertsPortal =
    isAlertsOpen && alertsPosition && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={alertsPanelRef}
            id="header-alerts-panel"
            role="dialog"
            aria-labelledby="header-alerts-title"
            dir="rtl"
            style={{
              top: alertsPosition.top,
              left: alertsPosition.left,
              width: alertsPosition.width,
              maxHeight: alertsPosition.maxHeight,
            }}
            className="fixed z-[100] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-right shadow-xl animate-in fade-in duration-150"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 id="header-alerts-title" className="text-xs font-bold text-slate-900">
                  تنبيهات المخزون ({notificationCount})
                </h2>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSound}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    isSoundEnabled
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                  title={isSoundEnabled ? 'كتم صوت التنبيهات' : 'تفعيل صوت التنبيهات'}
                >
                  {isSoundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsAlertsOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
                  aria-label="إغلاق التنبيهات"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-slate-50/50 p-3">
              {notificationCount === 0 ? (
                <div className="flex min-h-36 flex-col items-center justify-center text-center py-4">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 mb-1.5" aria-hidden="true" />
                  <p className="text-xs font-bold text-slate-800">المخزون سليم تماماً</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">لا توجد نواقص أو أصناف منتهية الصلاحية</p>
                </div>
              ) : (
                <>
                  {expiryAlerts.map(alert => {
                    const presentation = getExpiryAlertPresentation(alert);
                    return (
                      <article key={alert.id} className={`rounded-xl border p-3 shadow-xs ${presentation.tone}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAlertsOpen(false);
                            navigate(`/products/${alert.productId}`);
                          }}
                          className="w-full text-right cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-black text-xs block text-slate-900">{alert.productName}</span>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${presentation.badge}`}>
                              {presentation.label}
                            </span>
                          </div>
                          <span className="mt-1 block text-xs font-bold">{presentation.message}</span>
                          <div className="flex items-center justify-between text-[11px] mt-1 text-slate-700">
                            <span>
                              تاريخ الصلاحية: <span dir="ltr" className="font-mono font-bold">{alert.expiryDate}</span>
                            </span>
                            <span className="text-slate-500 font-mono">
                              {alert.batchNumber ? `تشغيلة ${alert.batchNumber} · ` : ''}{alert.quantity} قطعة
                            </span>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                  {reorderAlerts.map(alert => (
                    <article key={alert.productId} className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsAlertsOpen(false);
                          navigate(`/products/${alert.productId}`);
                        }}
                        className="w-full text-right"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-slate-900 truncate">{alert.productName}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            alert.urgency === 'out_of_stock' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {alert.urgency === 'out_of_stock' ? 'نفاد تام' : 'نقص حرج'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono mt-1">
                          <span>الرصيد: {alert.currentQuantity} ق</span>
                          <span>حد الطلب: {alert.minStockLimit} ق</span>
                        </div>
                      </button>
                    </article>
                  ))}
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-200 bg-white p-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/inventory');
                }}
                className="py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
              >
                استعراض الأصناف
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/stock-in');
                }}
                className="py-1.5 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors cursor-pointer text-center"
              >
                توريد واستلام
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  const profilePortal =
    isProfileOpen && profilePosition && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={profilePanelRef}
            id="header-profile-panel"
            role="menu"
            aria-label="قائمة الحساب"
            dir="rtl"
            style={{
              top: profilePosition.top,
              left: profilePosition.left,
              width: profilePosition.width,
              maxHeight: profilePosition.maxHeight,
            }}
            className="fixed z-[100] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl animate-in fade-in duration-150"
          >
            <div className="border-b border-slate-100 bg-slate-50/60 p-3">
              <div className="flex items-center gap-2.5 mb-2">
                <img
                  src={AVATAR_SRC}
                  alt={`صورة ${displayName}`}
                  className="h-9 w-9 rounded-full border border-slate-200 object-cover bg-indigo-50 shadow-2xs shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 truncate">{displayName}</p>
                  <p className="text-[10px] text-slate-400 font-medium truncate">{roleSubtitle}</p>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-block rounded-md px-2 py-0.5 text-[10px] font-bold bg-indigo-50 text-indigo-700">
                  {roleLabel}
                </span>
                <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  متصل الآن
                </span>
              </div>
            </div>

            <div className="p-1 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileOpen(false);
                  navigate('/settings');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Settings className="h-4 w-4 text-slate-400" />
                <span>الإعدادات</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between">
        {/* Right side: mobile menu button + current page path title */}
        <div className="flex items-center gap-3 min-w-0">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden cursor-pointer"
              aria-label="فتح القائمة الجانبية"
            >
              <Menu className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          )}
          {currentCompany ? (
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-500 truncate">
              <button
                type="button"
                onClick={() => navigate('/companies')}
                className="hover:text-indigo-600 cursor-pointer transition-colors"
              >
                الشركات
              </button>
              <span>/</span>
              <button
                type="button"
                onClick={() => navigate(`/companies/${currentCompany.id}`)}
                className="font-bold text-slate-800 hover:text-indigo-600 cursor-pointer truncate max-w-[120px] transition-colors"
              >
                {currentCompany.name}
              </button>
              <span>/</span>
              <span className="font-bold text-slate-900 truncate">{pageTitle}</span>
            </div>
          ) : (
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {pageTitle}
            </h1>
          )}
        </div>

        {/* Left side: LiveClock + Calculator + Cloud Status + Alerts bell + Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* 1. Clean Live Clock */}
          <LiveClock />

          {/* 2. Quick Calculator Icon */}
          <button
            type="button"
            onClick={() => setIsCalculatorOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-200 transition-colors cursor-pointer"
            title="حاسبة سريعة"
            aria-label="فتح الحاسبة السريعة"
          >
            <Calculator className="h-4 w-4" aria-hidden="true" />
          </button>

          {/* 3. Cloud Sync Status */}
          <button
            type="button"
            onClick={() => navigate('/settings?tab=sheets')}
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-2 sm:px-2.5 transition-colors cursor-pointer ${
              googleStatus.tone === 'connected'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : googleStatus.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
            title={googleStatus.label}
          >
            <span className="relative flex h-2 w-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  googleStatus.tone === 'connected'
                    ? 'bg-emerald-500'
                    : googleStatus.tone === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
                }`}
              />
            </span>
            <span className="hidden lg:inline text-[11px] font-bold whitespace-nowrap">
              {googleStatus.shortLabel}
            </span>
          </button>

          {/* 4. Alerts Bell */}
          <button
            ref={alertsButtonRef}
            type="button"
            onClick={() => {
              setIsAlertsOpen(prev => !prev);
              setIsProfileOpen(false);
            }}
            className={`relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              isAlertsOpen
                ? 'border-indigo-300 bg-indigo-50 text-indigo-600'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
            aria-label="التنبيهات"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {notificationCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                {notificationLabel}
              </span>
            )}
          </button>

          {/* 5. User Profile with Dynamic Greeting */}
          <button
            ref={profileButtonRef}
            type="button"
            onClick={() => {
              setIsProfileOpen(prev => !prev);
              setIsAlertsOpen(false);
            }}
            className="flex items-center gap-2 rounded-xl p-1 sm:px-2.5 sm:py-1 hover:bg-slate-100 transition-colors cursor-pointer text-right group border border-transparent hover:border-slate-200/80"
            aria-label={`حساب ${displayName}`}
            aria-expanded={isProfileOpen}
            aria-haspopup="menu"
          >
            <div className="relative shrink-0">
              <img
                src={AVATAR_SRC}
                alt={`صورة ${displayName}`}
                className="h-8 w-8 rounded-full border border-slate-200 object-cover bg-indigo-50 shadow-2xs group-hover:border-indigo-300 transition-colors"
              />
              <span className="absolute bottom-0 -start-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
            </div>

            <div className="hidden sm:flex flex-col justify-center text-right min-w-0 max-w-[130px] md:max-w-[180px]">
              <div className="flex items-center gap-1 leading-tight">
                <span className="text-xs font-medium text-slate-500 shrink-0">{greeting}،</span>
                <span className="text-xs font-bold text-slate-900 truncate">{greetingName}</span>
              </div>
              <span className="text-[10px] text-slate-400 font-medium leading-none mt-0.5 truncate">
                {roleSubtitle}
              </span>
            </div>

            <ChevronDown className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-600 transition-transform duration-150 shrink-0 hidden sm:block" />
          </button>
        </div>
      </header>

      <QuickCalculatorModal
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
      />

      {alertsPortal}
      {profilePortal}
    </>
  );
};
