/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { brandConfig } from '../../config/brand';
import { Avatar } from '../ui/Avatar';
import { WorkspaceSwitcher } from '../team/WorkspaceSwitcher';
import { QuickCalculatorModal } from '../calculator/QuickCalculatorModal';
import type { ExpiryAlert } from '../../utils/expiry';
import {
  AlertTriangle,
  Bell,
  Bot,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  HelpCircle,
  History,
  LogOut,
  Menu,
  PackagePlus,
  Plus,
  Search,
  Settings,
  ShoppingCart,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface HeaderProps {
  onToggleSidebar?: () => void;
}

interface FloatingPanelPosition {
  top: number;
  insetInlineEnd: number;
  width: number;
  maxHeight: number;
}

export function getGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  return hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
}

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
      className="flex items-center gap-1.5 bg-surface-muted border border-border-default px-2.5 py-1 rounded-md text-xs font-medium text-text-muted tabular-nums select-none"
      title={`${timeStr} • ${dayStr}`}
      aria-label="الساعة الحية"
    >
      <Clock className="size-3.5 text-text-muted shrink-0" aria-hidden="true" />
      <span className="font-semibold text-text-heading ltr-isolate">{timeStr}</span>
    </div>
  );
};

function getExpiryAlertPresentation(alert: ExpiryAlert) {
  if (alert.level === 'expired') {
    return {
      label: 'منتهي الصلاحية',
      message: 'أوقف البيع وتصرف في الصنف فوراً',
      tone: 'border-danger/30 bg-danger-bg text-danger-text',
      badge: 'bg-danger text-text-on-brand',
    };
  }
  if (alert.level === 'critical') {
    return {
      label: 'حرج جداً',
      message: `متبقي ${alert.daysRemaining} ${alert.daysRemaining === 1 ? 'يوم' : 'أيام'} فقط — لازم تتصرف فوراً`,
      tone: 'border-danger/30 bg-danger-bg text-danger-text',
      badge: 'bg-danger text-text-on-brand',
    };
  }
  if (alert.level === 'danger' || alert.level === 'important' || alert.level === 'action') {
    return {
      label: alert.level === 'danger' ? 'خطر' : 'تحذير مهم',
      message: `متبقي ${alert.daysRemaining} يوماً — راجع البيع أو المرتجع`,
      tone: 'border-warning/40 bg-warning-bg text-warning-text',
      badge: 'bg-accent-yellow text-text-heading',
    };
  }
  return {
    label: 'تنبيه أولي',
    message: `متبقي ${alert.daysRemaining} يوماً — راقب الصنف وخطط لتصريفه`,
    tone: 'border-info/25 bg-info-bg text-info-text',
    badge: 'bg-info text-text-on-brand',
  };
}

function calculatePanelPosition(
  trigger: HTMLElement,
  preferredWidth: number,
  preferredMaxHeight: number,
  isRtl: boolean
): FloatingPanelPosition {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const viewportTop = window.visualViewport?.offsetTop || 0;
  const margin = viewportWidth < 640 ? 12 : 16;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(preferredWidth, viewportWidth - margin * 2);

  const rawEnd = isRtl ? rect.left : viewportWidth - rect.right;
  const insetInlineEnd = Math.min(Math.max(rawEnd, margin), viewportWidth - width - margin);
  const top = Math.max(viewportTop + margin, rect.bottom + 8);
  const availableHeight = Math.max(180, viewportTop + viewportHeight - top - margin);

  return {
    top,
    insetInlineEnd,
    width,
    maxHeight: viewportWidth < 640 ? availableHeight : Math.min(preferredMaxHeight, availableHeight),
  };
}

export const Header: React.FC<HeaderProps> = ({ onToggleSidebar }) => {
  const { currentUser, logout } = useAuth();
  const { showToast } = useToast();
  const {
    expiryAlerts,
    reorderAlerts,
    isSoundEnabled,
    toggleSound,
    workspaceStatus,
    companies,
  } = useInventory();
  const { locale, dir, isRtl, toggleLocale, t } = useLocale();
  const { path, navigate, params } = useRouter();

  const [searchQuery, setSearchQuery] = useState('');
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
  const [isStoreMenuOpen, setIsStoreMenuOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);

  const [alertsPosition, setAlertsPosition] = useState<FloatingPanelPosition | null>(null);
  const [profilePosition, setProfilePosition] = useState<FloatingPanelPosition | null>(null);

  const quickCreateRef = useRef<HTMLDivElement>(null);
  const storeMenuRef = useRef<HTMLDivElement>(null);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const alertsButtonRef = useRef<HTMLButtonElement>(null);
  const alertsPanelRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const profilePanelRef = useRef<HTMLDivElement>(null);

  const displayName =
    currentUser?.fullName || workspaceStatus?.userName || currentUser?.username || 'وائل';
  const roleLabel = currentUser?.role === 'admin' ? 'مدير النظام' : 'مشاهد';
  const roleSubtitle = currentUser?.role === 'admin' ? 'إدارة مخازن التوزيع' : 'مشاهد النظام';
  const greeting = useMemo(() => getGreeting(), []);
  const greetingName = useMemo(() => getGreetingName(displayName), [displayName]);
  const isViewer = currentUser?.role === 'viewer';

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
        setAlertsPosition(calculatePanelPosition(alertsButtonRef.current, 400, 560, isRtl));
      }
      if (isProfileOpen && profileButtonRef.current) {
        setProfilePosition(calculatePanelPosition(profileButtonRef.current, 280, 400, isRtl));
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
  }, [isAlertsOpen, isProfileOpen, isRtl]);

  useEffect(() => {
    const closeAll = () => {
      setIsQuickCreateOpen(false);
      setIsStoreMenuOpen(false);
      setIsHelpOpen(false);
      setIsAlertsOpen(false);
      setIsProfileOpen(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll();
    };

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isQuickCreateOpen && !quickCreateRef.current?.contains(target)) {
        setIsQuickCreateOpen(false);
      }
      if (isStoreMenuOpen && !storeMenuRef.current?.contains(target)) {
        setIsStoreMenuOpen(false);
      }
      if (isHelpOpen && !helpMenuRef.current?.contains(target)) {
        setIsHelpOpen(false);
      }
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
  }, [isQuickCreateOpen, isStoreMenuOpen, isHelpOpen, isAlertsOpen, isProfileOpen]);

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess', 'تم تسجيل الخروج بنجاح.'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError', 'تعذر تسجيل الخروج. يرجى المحاولة مرة أخرى.'), 'error');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      navigate('/inventory');
      return;
    }
    if (/^(inv|pinv|sinv|#)/i.test(q)) {
      navigate(`/invoices?q=${encodeURIComponent(q)}`);
    } else {
      navigate(`/inventory?q=${encodeURIComponent(q)}`);
    }
  };

  const quickCreateActions = [
    ...(!isViewer
      ? [
          { label: 'بيع بضاعة (سريع)', path: '/quick-sell', icon: ShoppingCart },
          { label: 'فاتورة جديدة', path: '/invoices/new', icon: FileText },
          { label: 'استلام بضاعة', path: '/stock-in', icon: PackagePlus },
          { label: 'إضافة صنف جديد', path: '/products/new', icon: Plus },
        ]
      : []),
    { label: 'استعراض الأصناف', path: '/inventory', icon: Building2 },
  ];

  const storageConnected =
    workspaceStatus?.connected || workspaceStatus?.storageMode === 'supabase';

  const alertsPortal =
    isAlertsOpen && alertsPosition && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={alertsPanelRef}
            id="header-alerts-panel"
            role="dialog"
            aria-labelledby="header-alerts-title"
            dir={dir}
            style={{
              top: alertsPosition.top,
              insetInlineEnd: alertsPosition.insetInlineEnd,
              width: alertsPosition.width,
              maxHeight: alertsPosition.maxHeight,
            }}
            className="fixed z-[100] flex flex-col overflow-hidden rounded-lg border border-border-default bg-surface-card text-start shadow-lg animate-in fade-in duration-150"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-default bg-surface-card px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-md bg-warning-bg text-warning-text">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                </span>
                <h2 id="header-alerts-title" className="text-xs font-bold text-text-heading">
                  تنبيهات المخزون ({notificationCount})
                </h2>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSound}
                  className={`flex size-7 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                    isSoundEnabled
                      ? 'border-info/30 bg-info-bg text-info-text'
                      : 'border-border-default bg-surface-muted text-text-muted'
                  }`}
                  title={isSoundEnabled ? 'كتم صوت التنبيهات' : 'تفعيل صوت التنبيهات'}
                >
                  {isSoundEnabled ? (
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="size-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsAlertsOpen(false)}
                  className="flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
                  aria-label="إغلاق التنبيهات"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-surface-muted/60 p-3">
              {notificationCount === 0 ? (
                <div className="flex min-h-36 flex-col items-center justify-center text-center py-4">
                  <CheckCircle2 className="size-8 text-success mb-1.5" aria-hidden="true" />
                  <p className="text-xs font-bold text-text-heading">المخزون سليم تماماً</p>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    لا توجد نواقص أو أصناف منتهية الصلاحية
                  </p>
                </div>
              ) : (
                <>
                  {expiryAlerts.map(alert => {
                    const presentation = getExpiryAlertPresentation(alert);
                    return (
                      <article
                        key={alert.id}
                        className={`rounded-md border p-3 shadow-xs ${presentation.tone}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setIsAlertsOpen(false);
                            navigate(`/products/${alert.productId}`);
                          }}
                          className="w-full text-start cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold text-xs block text-text-heading">
                              {alert.productName}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${presentation.badge}`}
                            >
                              {presentation.label}
                            </span>
                          </div>
                          <span className="mt-1 block text-xs font-semibold">
                            {presentation.message}
                          </span>
                          <div className="flex items-center justify-between text-[11px] mt-1 text-text-body">
                            <span>
                              تاريخ الصلاحية:{' '}
                              <span className="ltr-isolate font-semibold">{alert.expiryDate}</span>
                            </span>
                            <span className="text-text-muted tabular-nums">
                              {alert.batchNumber ? `تشغيلة ${alert.batchNumber} · ` : ''}
                              {alert.quantity} قطعة
                            </span>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                  {reorderAlerts.map(alert => (
                    <article
                      key={alert.productId}
                      className="rounded-md border border-border-default bg-surface-card p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsAlertsOpen(false);
                          navigate(`/products/${alert.productId}`);
                        }}
                        className="w-full text-start cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-text-heading truncate">
                            {alert.productName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              alert.urgency === 'out_of_stock'
                                ? 'bg-danger-bg text-danger-text'
                                : 'bg-warning-bg text-warning-text'
                            }`}
                          >
                            {alert.urgency === 'out_of_stock' ? 'نفاد تام' : 'نقص حرج'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-text-muted tabular-nums mt-1">
                          <span>الرصيد: {alert.currentQuantity} ق</span>
                          <span>حد الطلب: {alert.minStockLimit} ق</span>
                        </div>
                      </button>
                    </article>
                  ))}
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-border-default bg-surface-card p-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/inventory');
                }}
                className="py-1.5 px-3 rounded-md bg-surface-muted hover:bg-border-default text-text-heading text-xs font-semibold transition-colors cursor-pointer text-center"
              >
                استعراض الأصناف
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/stock-in');
                }}
                className="py-1.5 px-3 rounded-md bg-success-bg hover:bg-success-bg/80 text-success-text text-xs font-semibold transition-colors cursor-pointer text-center"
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
            dir={dir}
            style={{
              top: profilePosition.top,
              insetInlineEnd: profilePosition.insetInlineEnd,
              width: profilePosition.width,
              maxHeight: profilePosition.maxHeight,
            }}
            className="fixed z-[100] overflow-hidden rounded-lg border border-border-default bg-surface-card shadow-lg animate-in fade-in duration-150 text-start"
          >
            <div className="border-b border-border-default bg-surface-muted/60 p-3">
              <div className="flex items-center gap-2.5 mb-2">
                <Avatar
                  src={brandConfig.avatarPlaceholderSrc}
                  name={displayName}
                  alt={`صورة ${displayName}`}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-text-heading truncate">
                    {greeting}، {greetingName}
                  </p>
                  <p className="text-[11px] text-text-muted font-medium truncate">{roleSubtitle}</p>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-block rounded-md px-2 py-0.5 text-[10px] font-bold bg-brand-50 text-brand-700">
                  {roleLabel}
                </span>
                <span className="text-[11px] text-success-text font-semibold flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-success" />
                  {storageConnected ? 'متصل' : 'محلي'}
                </span>
              </div>
            </div>

            <div className="p-1.5 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileOpen(false);
                  navigate('/settings');
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
              >
                <Settings className="size-4 text-text-muted" />
                <span>{t('nav.settings', 'الإعدادات')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-danger-text hover:bg-danger-bg transition-colors cursor-pointer"
              >
                <LogOut className="size-4 rtl-flip" />
                <span>{t('nav.logout', 'تسجيل الخروج')}</span>
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <header
        dir={dir}
        className="sticky top-0 z-30 h-[var(--topbar-height)] bg-surface-topbar border-b border-border-default px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4"
      >
        {/* Start side: mobile menu toggle + red "+" quick create + history + pill search */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border-default text-text-body hover:bg-surface-muted hover:text-text-heading lg:hidden cursor-pointer"
              aria-label="فتح القائمة الجانبية"
            >
              <Menu className="size-4.5" aria-hidden="true" />
            </button>
          )}

          {/* Circular red "+" Quick Create button */}
          <div ref={quickCreateRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsQuickCreateOpen(prev => !prev)}
              aria-expanded={isQuickCreateOpen}
              aria-haspopup="menu"
              aria-label={t('topbar.quickCreate', 'إنشاء سريع')}
              title={t('topbar.quickCreate', 'إنشاء سريع')}
              className="flex size-8 items-center justify-center rounded-full bg-brand-600 hover:bg-brand-700 text-text-on-brand shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="size-4.5 stroke-[2.4]" aria-hidden="true" />
            </button>

            {isQuickCreateOpen && (
              <div
                role="menu"
                className="absolute top-full start-0 mt-2 z-50 w-52 rounded-lg border border-border-default bg-surface-card p-1.5 shadow-lg animate-in fade-in duration-150 text-start"
              >
                <p className="px-2.5 py-1 text-[11px] font-bold text-text-muted">
                  {t('topbar.quickCreate', 'إنشاء سريع')}
                </p>
                {quickCreateActions.map(action => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.path}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsQuickCreateOpen(false);
                        navigate(action.path);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
                    >
                      <Icon className="size-4 text-brand-600 shrink-0" aria-hidden="true" />
                      <span>{action.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* History shortcut icon */}
          <button
            type="button"
            onClick={() => navigate('/movements')}
            title={t('topbar.history', 'سجل الحركات')}
            aria-label={t('topbar.history', 'سجل الحركات')}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
          >
            <History className="size-4.5" aria-hidden="true" />
          </button>

          {/* Thin-bordered pill search bar */}
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="hidden xs:flex items-center flex-1 max-w-xs sm:max-w-sm h-8.5 rounded-full border border-border-input bg-surface-muted/50 px-3 gap-2 focus-within:bg-surface-card focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/15 transition-all"
          >
            <Search className="size-3.5 text-text-muted shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('topbar.searchPlaceholder', 'بحث في الأصناف أو الفواتير...')}
              aria-label={t('topbar.searchPlaceholder', 'بحث في الأصناف أو الفواتير...')}
              className="w-full bg-transparent text-xs text-text-heading placeholder:text-text-muted focus:outline-none text-start"
            />
          </form>
        </div>

        {/* End side: Store dropdown + Locale toggle + Bell + Settings + Help + Avatar */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <WorkspaceSwitcher />
          {/* Store / Company Dropdown */}
          <div ref={storeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsStoreMenuOpen(prev => !prev)}
              aria-expanded={isStoreMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1.5 h-8 rounded-md px-2 sm:px-2.5 text-xs font-semibold text-text-heading hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <span
                className={`size-2 rounded-full shrink-0 ${
                  storageConnected ? 'bg-success' : 'bg-text-subtle'
                }`}
                title={storageConnected ? 'متصل' : 'غير متصل'}
              />
              <span className="hidden sm:inline truncate max-w-[130px]">
                {currentCompany?.name || brandConfig.name}
              </span>
              <ChevronDown className="size-3.5 text-text-muted shrink-0" aria-hidden="true" />
            </button>

            {isStoreMenuOpen && (
              <div
                role="menu"
                className="absolute top-full end-0 mt-2 z-50 w-56 rounded-lg border border-border-default bg-surface-card p-1.5 shadow-lg animate-in fade-in duration-150 text-start"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsStoreMenuOpen(false);
                    navigate('/companies');
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-bold text-text-heading hover:bg-surface-muted transition-colors cursor-pointer"
                >
                  <span>{t('nav.companies', 'الشركات والمخازن')}</span>
                  <span className="text-[10px] text-text-muted ltr-isolate">
                    {companies.length}
                  </span>
                </button>
                {companies.length > 0 && (
                  <div className="mt-1 border-t border-border-default pt-1 max-h-48 overflow-y-auto space-y-0.5">
                    {companies.slice(0, 8).map(c => (
                      <button
                        key={c.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsStoreMenuOpen(false);
                          navigate(`/companies/${c.id}`);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          currentCompany?.id === c.id
                            ? 'bg-brand-50 text-brand-700 font-semibold'
                            : 'text-text-body hover:bg-surface-muted'
                        }`}
                      >
                        <span className="truncate">{c.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Locale Switcher */}
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('locale.label', 'تغيير اللغة')}
            title={t('locale.label', 'تغيير اللغة')}
            className="hidden md:inline-flex h-7 items-center justify-center rounded-md border border-border-default px-2 text-[11px] font-bold text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>

          {/* Alerts Bell */}
          <button
            ref={alertsButtonRef}
            type="button"
            onClick={() => {
              setIsAlertsOpen(prev => !prev);
              setIsProfileOpen(false);
              setIsHelpOpen(false);
            }}
            className={`relative flex size-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
              isAlertsOpen
                ? 'bg-brand-50 text-brand-600'
                : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
            }`}
            aria-label={t('topbar.notifications', 'التنبيهات')}
            title={t('topbar.notifications', 'التنبيهات')}
          >
            <Bell className="size-4.5" aria-hidden="true" />
            {notificationCount > 0 && (
              <span className="absolute -top-0.5 -end-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] font-bold text-text-on-brand ltr-isolate">
                {notificationLabel}
              </span>
            )}
          </button>

          {/* Settings Gear */}
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label={t('topbar.settings', 'الإعدادات')}
            title={t('topbar.settings', 'الإعدادات')}
            className="flex size-8 items-center justify-center rounded-full text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
          >
            <Settings className="size-4.5" aria-hidden="true" />
          </button>

          {/* Help & Quick Tools */}
          <div ref={helpMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setIsHelpOpen(prev => !prev);
                setIsAlertsOpen(false);
                setIsProfileOpen(false);
              }}
              aria-expanded={isHelpOpen}
              aria-haspopup="menu"
              aria-label={t('topbar.help', 'المساعدة')}
              title={t('topbar.help', 'المساعدة')}
              className="flex size-8 items-center justify-center rounded-full text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
            >
              <HelpCircle className="size-4.5" aria-hidden="true" />
            </button>

            {isHelpOpen && (
              <div
                role="menu"
                className="absolute top-full end-0 mt-2 z-50 w-52 rounded-lg border border-border-default bg-surface-card p-1.5 shadow-lg animate-in fade-in duration-150 text-start"
              >
                <div className="px-2.5 py-1.5 border-b border-border-default mb-1">
                  <LiveClock />
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    setIsCalculatorOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
                >
                  <Calculator className="size-4 text-brand-600" aria-hidden="true" />
                  <span>الحاسبة السريعة</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    navigate('/agent');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
                >
                  <Bot className="size-4 text-info" aria-hidden="true" />
                  <span>{t('nav.agent', 'المساعد الذكي')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    navigate('/settings?tab=sheets');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body hover:bg-surface-muted hover:text-text-heading transition-colors cursor-pointer"
                >
                  <Settings className="size-4 text-text-muted" aria-hidden="true" />
                  <span>حالة المزامنة والربط</span>
                </button>
              </div>
            )}
          </div>

          {/* Profile Avatar */}
          <button
            ref={profileButtonRef}
            type="button"
            onClick={() => {
              setIsProfileOpen(prev => !prev);
              setIsAlertsOpen(false);
              setIsHelpOpen(false);
            }}
            className="relative flex items-center justify-center rounded-full p-0.5 hover:ring-2 hover:ring-brand-600/25 transition-all cursor-pointer"
            aria-label={`حساب ${displayName}`}
            aria-expanded={isProfileOpen}
            aria-haspopup="menu"
          >
            <Avatar
              src={brandConfig.avatarPlaceholderSrc}
              name={displayName}
              alt={`صورة ${displayName}`}
              size="sm"
            />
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
