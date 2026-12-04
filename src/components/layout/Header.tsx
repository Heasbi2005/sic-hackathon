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
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import type { ExpiryAlert } from '../../utils/expiry';
import type { Locale, MessageKey } from '../../i18n/dictionary';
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

export function getGreeting(locale: Locale = 'ar', date: Date = new Date()): string {
  const hour = date.getHours();
  if (locale === 'en') {
    return hour >= 4 && hour < 12 ? 'Good morning' : 'Good evening';
  }
  return hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
}

export function getGreetingName(displayName: string, fallback = 'User'): string {
  if (!displayName) return fallback;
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
  return compact || fallback;
}

export const LiveClock: React.FC = () => {
  const { locale, t } = useLocale();
  const [time, setTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const intlLocale = locale === 'ar' ? 'ar-EG' : 'en-US';
  const timeStr = useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        numberingSystem: 'latn',
      }).format(time),
    [intlLocale, time]
  );

  const dayStr = useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale, {
        weekday: 'long',
      }).format(time),
    [intlLocale, time]
  );

  return (
    <div
      className="flex items-center gap-1.5 rounded-md border border-border-default bg-surface-muted px-2.5 py-1 text-xs font-medium text-text-muted tabular-nums select-none"
      title={`${timeStr} • ${dayStr}`}
      aria-label={t('topbar.liveClock')}
    >
      <Clock className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
      <span className="font-semibold text-text-heading ltr-isolate">{timeStr}</span>
    </div>
  );
};

function getExpiryAlertPresentation(
  alert: ExpiryAlert,
  t: (key: MessageKey | (string & {}), fallback?: string) => string
) {
  if (alert.level === 'expired') {
    return {
      label: t('topbar.expiryExpired'),
      message: t('topbar.expiryExpiredMsg'),
      tone: 'border-danger/30 bg-danger-bg text-danger-text',
      badge: 'bg-danger text-text-on-brand',
    };
  }
  if (alert.level === 'critical') {
    const dayWord =
      alert.daysRemaining === 1
        ? t('topbar.expiryCriticalMsgDay')
        : t('topbar.expiryCriticalMsgDays');
    return {
      label: t('topbar.expiryCritical'),
      message: `${t('topbar.expiryCriticalMsgPrefix')} ${alert.daysRemaining} ${dayWord} ${t('topbar.expiryCriticalMsgSuffix')}`,
      tone: 'border-danger/30 bg-danger-bg text-danger-text',
      badge: 'bg-danger text-text-on-brand',
    };
  }
  if (alert.level === 'danger' || alert.level === 'important' || alert.level === 'action') {
    return {
      label: alert.level === 'danger' ? t('topbar.expiryDanger') : t('topbar.expiryWarning'),
      message: `${t('topbar.expiryCriticalMsgPrefix')} ${alert.daysRemaining} ${t('topbar.expiryWarningMsgSuffix')}`,
      tone: 'border-warning/40 bg-warning-bg text-warning-text',
      badge: 'bg-accent-yellow text-text-heading',
    };
  }
  return {
    label: t('topbar.expiryNotice'),
    message: `${t('topbar.expiryCriticalMsgPrefix')} ${alert.daysRemaining} ${t('topbar.expiryNoticeMsgSuffix')}`,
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
  const { locale, dir, isRtl, t } = useLocale();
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

  const fallbackName = locale === 'ar' ? 'المستخدم' : 'User';
  const displayName =
    currentUser?.fullName || workspaceStatus?.userName || currentUser?.username || fallbackName;
  const roleLabel = currentUser?.role === 'admin' ? t('topbar.roleAdmin') : t('topbar.roleViewer');
  const roleSubtitle =
    currentUser?.role === 'admin' ? t('topbar.roleSubtitleAdmin') : t('topbar.roleSubtitleViewer');
  const greeting = useMemo(() => getGreeting(locale), [locale]);
  const greetingName = useMemo(
    () => getGreetingName(displayName, fallbackName),
    [displayName, fallbackName]
  );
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
      showToast(t('auth.logoutSuccess'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError'), 'error');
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
          { label: t('topbar.quickSellAction'), path: '/quick-sell', icon: ShoppingCart },
          { label: t('topbar.newInvoiceAction'), path: '/invoices/new', icon: FileText },
          { label: t('topbar.stockInAction'), path: '/stock-in', icon: PackagePlus },
          { label: t('topbar.addProductAction'), path: '/products/new', icon: Plus },
        ]
      : []),
    { label: t('topbar.browseItemsAction'), path: '/inventory', icon: Building2 },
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
                  {t('topbar.alertsTitle')} ({notificationCount})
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
                  title={isSoundEnabled ? t('topbar.muteSound') : t('topbar.enableSound')}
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
                  className="flex size-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading cursor-pointer"
                  aria-label={t('topbar.closeAlerts')}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-surface-muted/60 p-3">
              {notificationCount === 0 ? (
                <div className="flex min-h-36 flex-col items-center justify-center py-4 text-center">
                  <CheckCircle2 className="mb-1.5 size-8 text-success" aria-hidden="true" />
                  <p className="text-xs font-bold text-text-heading">{t('topbar.stockHealthy')}</p>
                  <p className="mt-0.5 text-[11px] text-text-muted">
                    {t('topbar.stockHealthyDesc')}
                  </p>
                </div>
              ) : (
                <>
                  {expiryAlerts.map(alert => {
                    const presentation = getExpiryAlertPresentation(alert, t);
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
                          className="w-full cursor-pointer text-start"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="block text-xs font-bold text-text-heading">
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
                          <div className="mt-1 flex items-center justify-between text-[11px] text-text-body">
                            <span>
                              {t('topbar.expiryDate')}{' '}
                              <span className="ltr-isolate font-semibold">{alert.expiryDate}</span>
                            </span>
                            <span className="tabular-nums text-text-muted">
                              {alert.batchNumber
                                ? `${t('topbar.batchLabel')} ${alert.batchNumber} · `
                                : ''}
                              {alert.quantity} {t('topbar.unitPiece')}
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
                        className="w-full cursor-pointer text-start"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-text-heading">
                            {alert.productName}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              alert.urgency === 'out_of_stock'
                                ? 'bg-danger-bg text-danger-text'
                                : 'bg-warning-bg text-warning-text'
                            }`}
                          >
                            {alert.urgency === 'out_of_stock'
                              ? t('topbar.outOfStockBadge')
                              : t('topbar.criticalLowBadge')}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-text-muted">
                          <span>
                            {t('topbar.stockBalance')} {alert.currentQuantity} {t('topbar.unitPiece')}
                          </span>
                          <span>
                            {t('topbar.reorderLimit')} {alert.minStockLimit} {t('topbar.unitPiece')}
                          </span>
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
                className="cursor-pointer rounded-md bg-surface-muted px-3 py-1.5 text-center text-xs font-semibold text-text-heading transition-colors hover:bg-border-default"
              >
                {t('topbar.browseItems')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/stock-in');
                }}
                className="cursor-pointer rounded-md bg-success-bg px-3 py-1.5 text-center text-xs font-semibold text-success-text transition-colors hover:bg-success-bg/80"
              >
                {t('topbar.receiveStock')}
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
            aria-label={t('topbar.accountMenu')}
            dir={dir}
            style={{
              top: profilePosition.top,
              insetInlineEnd: profilePosition.insetInlineEnd,
              width: profilePosition.width,
              maxHeight: profilePosition.maxHeight,
            }}
            className="fixed z-[100] overflow-hidden rounded-lg border border-border-default bg-surface-card text-start shadow-lg animate-in fade-in duration-150"
          >
            <div className="border-b border-border-default bg-surface-muted/60 p-3">
              <div className="mb-2 flex items-center gap-2.5">
                <Avatar
                  src={brandConfig.avatarPlaceholderSrc}
                  name={displayName}
                  alt={`${t('topbar.avatarAlt')} ${displayName}`}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-text-heading">
                    {greeting}
                    {locale === 'ar' ? '، ' : ', '}
                    {greetingName}
                  </p>
                  <p className="truncate text-[11px] font-medium text-text-muted">{roleSubtitle}</p>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-block rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                  {roleLabel}
                </span>
                <span className="flex items-center gap-1 text-[11px] font-semibold text-success-text">
                  <span className="size-1.5 rounded-full bg-success" />
                  {storageConnected ? t('topbar.connected') : t('topbar.local')}
                </span>
              </div>
            </div>

            <div className="space-y-0.5 p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileOpen(false);
                  navigate('/settings');
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
              >
                <Settings className="size-4 text-text-muted" />
                <span>{t('nav.settings')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-danger-text transition-colors hover:bg-danger-bg"
              >
                <LogOut className="size-4 rtl-flip" />
                <span>{t('nav.logout')}</span>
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
        className="sticky top-0 z-30 flex h-[var(--topbar-height)] items-center justify-between gap-2 border-b border-border-default bg-surface-topbar px-3 sm:gap-4 sm:px-5"
      >
        {/* Start side: mobile menu toggle + red "+" quick create + history + pill search */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-default text-text-body hover:bg-surface-muted hover:text-text-heading md:hidden"
              aria-label={t('topbar.openSidebar')}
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
              aria-label={t('topbar.quickCreate')}
              title={t('topbar.quickCreate')}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-brand-600 text-text-on-brand shadow-xs transition-colors hover:bg-brand-700"
            >
              <Plus className="size-4.5 stroke-[2.4]" aria-hidden="true" />
            </button>

            {isQuickCreateOpen && (
              <div
                role="menu"
                className="absolute top-full start-0 z-50 mt-2 w-52 rounded-lg border border-border-default bg-surface-card p-1.5 text-start shadow-lg animate-in fade-in duration-150"
              >
                <p className="px-2.5 py-1 text-[11px] font-bold text-text-muted">
                  {t('topbar.quickCreate')}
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
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
                    >
                      <Icon className="size-4 shrink-0 text-brand-600" aria-hidden="true" />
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
            title={t('topbar.history')}
            aria-label={t('topbar.history')}
            className="hidden sm:flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading"
          >
            <History className="size-4.5" aria-hidden="true" />
          </button>

          {/* Thin-bordered pill search bar */}
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="hidden xs:flex h-8.5 max-w-xs flex-1 items-center gap-2 rounded-full border border-border-input bg-surface-muted/50 px-3 transition-all focus-within:border-brand-600 focus-within:bg-surface-card focus-within:ring-2 focus-within:ring-brand-600/15 sm:max-w-sm"
          >
            <Search className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t('topbar.searchPlaceholder')}
              aria-label={t('topbar.searchPlaceholder')}
              className="w-full bg-transparent text-start text-xs text-text-heading placeholder:text-text-muted focus:outline-none"
            />
          </form>
        </div>

        {/* End side: Store dropdown + Bilingual Switcher + Bell + Help + Avatar */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <WorkspaceSwitcher />

          {/* Store / Company Dropdown */}
          <div ref={storeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsStoreMenuOpen(prev => !prev)}
              aria-expanded={isStoreMenuOpen}
              aria-haspopup="menu"
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-text-heading transition-colors hover:bg-surface-muted sm:px-2.5"
            >
              <span
                className={`size-2 shrink-0 rounded-full ${
                  storageConnected ? 'bg-success' : 'bg-text-subtle'
                }`}
                title={storageConnected ? t('topbar.connected') : t('topbar.offline')}
              />
              <span className="hidden max-w-[130px] truncate sm:inline">
                {currentCompany?.name || brandConfig.name}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            </button>

            {isStoreMenuOpen && (
              <div
                role="menu"
                className="absolute top-full end-0 z-50 mt-2 w-56 rounded-lg border border-border-default bg-surface-card p-1.5 text-start shadow-lg animate-in fade-in duration-150"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsStoreMenuOpen(false);
                    navigate('/companies');
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-xs font-bold text-text-heading transition-colors hover:bg-surface-muted"
                >
                  <span>{t('nav.companies')}</span>
                  <span className="ltr-isolate text-[10px] text-text-muted">
                    {companies.length}
                  </span>
                </button>
                {companies.length > 0 && (
                  <div className="mt-1 max-h-48 space-y-0.5 overflow-y-auto border-t border-border-default pt-1">
                    {companies.slice(0, 8).map(c => (
                      <button
                        key={c.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsStoreMenuOpen(false);
                          navigate(`/companies/${c.id}`);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                          currentCompany?.id === c.id
                            ? 'bg-brand-50 font-semibold text-brand-700'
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

          {/* Bilingual Locale Switcher (always accessible on desktop & tablet/mobile) */}
          <LanguageSwitcher variant="pill" />

          {/* Alerts Bell */}
          <button
            ref={alertsButtonRef}
            type="button"
            onClick={() => {
              setIsAlertsOpen(prev => !prev);
              setIsProfileOpen(false);
              setIsHelpOpen(false);
            }}
            className={`relative flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors ${
              isAlertsOpen
                ? 'bg-brand-50 text-brand-600'
                : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
            }`}
            aria-label={t('topbar.notifications')}
            title={t('topbar.notifications')}
          >
            <Bell className="size-4.5" aria-hidden="true" />
            {notificationCount > 0 && (
              <span className="ltr-isolate absolute -top-0.5 -end-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] font-bold text-text-on-brand">
                {notificationLabel}
              </span>
            )}
          </button>

          {/* Help & Quick Tools */}
          <div ref={helpMenuRef} className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => {
                setIsHelpOpen(prev => !prev);
                setIsAlertsOpen(false);
                setIsProfileOpen(false);
              }}
              aria-expanded={isHelpOpen}
              aria-haspopup="menu"
              aria-label={t('topbar.help')}
              title={t('topbar.help')}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
            >
              <HelpCircle className="size-4.5" aria-hidden="true" />
            </button>

            {isHelpOpen && (
              <div
                role="menu"
                className="absolute top-full end-0 z-50 mt-2 w-56 rounded-lg border border-border-default bg-surface-card p-1.5 text-start shadow-lg animate-in fade-in duration-150"
              >
                <div className="mb-1 border-b border-border-default px-2.5 py-1.5">
                  <LiveClock />
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    setIsCalculatorOpen(true);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
                >
                  <Calculator className="size-4 text-brand-600" aria-hidden="true" />
                  <span>{t('topbar.calculatorAction')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    navigate('/agent');
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
                >
                  <Bot className="size-4 text-info" aria-hidden="true" />
                  <span>{t('nav.agent')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsHelpOpen(false);
                    navigate('/settings?tab=sheets');
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
                >
                  <Settings className="size-4 text-text-muted" aria-hidden="true" />
                  <span>{t('topbar.syncStatusAction')}</span>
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
            className="relative flex cursor-pointer items-center justify-center rounded-full p-0.5 transition-all hover:ring-2 hover:ring-brand-600/25"
            aria-label={`${t('topbar.accountLabel')} ${displayName}`}
            aria-expanded={isProfileOpen}
            aria-haspopup="menu"
          >
            <Avatar
              src={brandConfig.avatarPlaceholderSrc}
              name={displayName}
              alt={`${t('topbar.avatarAlt')} ${displayName}`}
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
