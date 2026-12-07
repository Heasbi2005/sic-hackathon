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
import { getBreadcrumbsForPath, normalizeRole } from '../../config/navigation';
import { Avatar } from '../ui/Avatar';
import { WorkspaceSwitcher } from '../team/WorkspaceSwitcher';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { CommandPalette } from './CommandPalette';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { CalculatorPopover } from '../calculator/CalculatorPopover';
import { getUnpaidReceivableInvoices } from '../../utils/navBadges';
import { getInvoicePaymentSnapshot } from '../../utils/accounting';
import type { ExpiryAlert } from '../../utils/expiry';
import type { Locale, MessageKey } from '../../i18n/dictionary';
import {
  AlertTriangle,
  Bell,
  Calculator,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  LogOut,
  Menu,
  PackagePlus,
  Plus,
  Receipt,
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
  const { expiryAlerts, reorderAlerts, stockOutInvoices, currency, isSoundEnabled, toggleSound, workspaceStatus } =
    useInventory();
  const { locale, dir, isRtl, t } = useLocale();
  const { path, navigate } = useRouter();

  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [alertsTab, setAlertsTab] = useState<'stock' | 'expiry' | 'receivables'>('stock');
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);

  const [alertsPosition, setAlertsPosition] = useState<FloatingPanelPosition | null>(null);
  const [profilePosition, setProfilePosition] = useState<FloatingPanelPosition | null>(null);

  const quickCreateRef = useRef<HTMLDivElement>(null);
  const calcButtonRef = useRef<HTMLButtonElement>(null);
  const alertsButtonRef = useRef<HTMLButtonElement>(null);
  const alertsPanelRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const profilePanelRef = useRef<HTMLDivElement>(null);

  const userRole = normalizeRole(currentUser?.role);
  const isViewer = userRole === 'viewer';
  const fallbackName = locale === 'ar' ? 'المستخدم' : 'User';
  const displayName =
    currentUser?.fullName || workspaceStatus?.userName || currentUser?.username || fallbackName;
  const roleLabel =
    userRole === 'admin'
      ? t('topbar.roleAdmin')
      : userRole === 'staff'
        ? t('topbar.roleStaff')
        : t('topbar.roleViewer');
  const roleSubtitle =
    userRole === 'admin'
      ? t('topbar.roleSubtitleAdmin')
      : userRole === 'staff'
        ? t('topbar.roleSubtitleStaff')
        : t('topbar.roleSubtitleViewer');
  const greeting = useMemo(() => getGreeting(locale), [locale]);
  const greetingName = useMemo(
    () => getGreetingName(displayName, fallbackName),
    [displayName, fallbackName]
  );

  const breadcrumbs = useMemo(() => getBreadcrumbsForPath(path), [path]);

  const unpaidReceivables = useMemo(
    () => getUnpaidReceivableInvoices(stockOutInvoices),
    [stockOutInvoices]
  );
  const notificationCount =
    reorderAlerts.length + expiryAlerts.length + unpaidReceivables.length;
  const notificationLabel = notificationCount > 99 ? '99+' : String(notificationCount);

  // Global keyboard shortcuts: Ctrl/Cmd+K (Command Palette), F9 (Calculator), ? (Shortcuts), G+key
  useEffect(() => {
    let pendingG = false;
    let pendingTimer: number | undefined;
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };

    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen(prev => !prev);
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        setIsCalculatorOpen(prev => !prev);
        return;
      }
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen(prev => !prev);
        return;
      }

      const lower = e.key.toLowerCase();
      if (pendingG) {
        pendingG = false;
        if (pendingTimer) window.clearTimeout(pendingTimer);
        if (lower === 'd') { e.preventDefault(); navigate('/dashboard'); }
        else if (lower === 's') { e.preventDefault(); navigate('/sales/new'); }
        else if (lower === 'p') { e.preventDefault(); navigate('/purchases/new'); }
        else if (lower === 'i') { e.preventDefault(); navigate('/inventory/items'); }
        return;
      }
      if (lower === 'g') {
        pendingG = true;
        pendingTimer = window.setTimeout(() => { pendingG = false; }, 800);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => {
      window.removeEventListener('keydown', handleGlobalShortcuts);
      if (pendingTimer) window.clearTimeout(pendingTimer);
    };
  }, [navigate]);

  useEffect(() => {
    const updatePositions = () => {
      if (isAlertsOpen && alertsButtonRef.current) {
        setAlertsPosition(calculatePanelPosition(alertsButtonRef.current, 400, 560, isRtl));
      }
      if (isProfileOpen && profileButtonRef.current) {
        setProfilePosition(calculatePanelPosition(profileButtonRef.current, 280, 420, isRtl));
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
  }, [isQuickCreateOpen, isAlertsOpen, isProfileOpen]);

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError'), 'error');
    }
  };

  const quickCreateActions = [
    { label: t('topbar.quickSellAction'), path: '/sales/new', icon: ShoppingCart },
    { label: t('topbar.stockInAction'), path: '/purchases/new', icon: PackagePlus },
    { label: t('topbar.addProductAction'), path: '/inventory/items/new', icon: Plus },
    { label: t('topbar.newVoucherAction'), path: '/finance/treasury#voucher', icon: Receipt },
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

            <div className="grid grid-cols-3 border-b border-border-default bg-surface-card text-xs">
              {(
                [
                  ['stock', t('notifications.tabStock'), reorderAlerts.length],
                  ['expiry', t('notifications.tabExpiry'), expiryAlerts.length],
                  ['receivables', t('notifications.tabReceivables'), unpaidReceivables.length],
                ] as const
              ).map(([tabId, label, cnt]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setAlertsTab(tabId)}
                  className={`flex cursor-pointer items-center justify-center gap-1 border-b-2 py-2 font-medium transition-colors ${
                    alertsTab === tabId
                      ? 'border-brand-600 text-brand-700 font-semibold'
                      : 'border-transparent text-text-muted hover:text-text-heading'
                  }`}
                >
                  <span>{label}</span>
                  <span className="tabular-nums text-[11px] ltr-isolate">({cnt})</span>
                </button>
              ))}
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
              ) : alertsTab === 'expiry' ? (
                expiryAlerts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
                ) : (
                  expiryAlerts.map(alert => {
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
                            navigate(`/inventory/items/${encodeURIComponent(alert.productId)}`);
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
                  })
                )
              ) : alertsTab === 'stock' ? (
                reorderAlerts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
                ) : (
                  reorderAlerts.map(alert => (
                    <article
                      key={alert.productId}
                      className="rounded-md border border-border-default bg-surface-card p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsAlertsOpen(false);
                          navigate(`/inventory/items/${encodeURIComponent(alert.productId)}`);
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
                  ))
                )
              ) : unpaidReceivables.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">{t('dash.allClear')}</p>
              ) : (
                unpaidReceivables.map(inv => {
                  const snap = getInvoicePaymentSnapshot(inv);
                  return (
                    <article
                      key={inv.id}
                      className="rounded-md border border-border-default bg-surface-card p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsAlertsOpen(false);
                          navigate(`/sales/invoices?q=${encodeURIComponent(inv.invoiceNumber)}`);
                        }}
                        className="w-full cursor-pointer text-start"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-text-heading">
                            {inv.customerName}
                          </span>
                          <span className="shrink-0 text-xs font-semibold tabular-nums text-danger-text ltr-isolate">
                            {snap.remainingAmount.toFixed(2)} {currency}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-text-muted">
                          <span className="ltr-isolate">{inv.invoiceNumber}</span>
                          <span className="ltr-isolate">{inv.date.slice(0, 10)}</span>
                        </div>
                      </button>
                    </article>
                  );
                })
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-border-default bg-surface-card p-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsAlertsOpen(false);
                  navigate('/inventory/items');
                }}
                className="cursor-pointer rounded-md bg-surface-muted px-3 py-1.5 text-center text-xs font-semibold text-text-heading transition-colors hover:bg-border-default"
              >
                {t('topbar.browseItems')}
              </button>
              {!isViewer && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAlertsOpen(false);
                    navigate('/purchases/new');
                  }}
                  className="cursor-pointer rounded-md bg-success-bg px-3 py-1.5 text-center text-xs font-semibold text-success-text transition-colors hover:bg-success-bg/80"
                >
                  {t('topbar.receiveStock')}
                </button>
              )}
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
                onClick={() => {
                  setIsProfileOpen(false);
                  setIsShortcutsOpen(true);
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
              >
                <span className="flex items-center gap-2">
                  <HelpCircle className="size-4 text-text-muted" />
                  <span>{t('shortcuts.title')}</span>
                </span>
                <kbd className="rounded border border-border-default bg-surface-muted px-1.5 py-0.5 text-[10px] text-text-muted ltr-isolate">
                  ?
                </kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsProfileOpen(false);
                  setIsPaletteOpen(true);
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
              >
                <span className="flex items-center gap-2">
                  <Search className="size-4 text-text-muted" />
                  <span>{t('topbar.help')}</span>
                </span>
                <kbd className="rounded border border-border-default bg-surface-muted px-1.5 py-0.5 text-[10px] text-text-muted ltr-isolate">
                  Ctrl+K
                </kbd>
              </button>
              <div className="my-1 border-t border-border-default" />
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
        className="sticky top-0 z-30 flex h-[var(--topbar-height)] items-center justify-between gap-2 border-b border-border-default bg-surface-topbar px-3 sm:gap-3 sm:px-5"
      >
        {/* Start side: mobile drawer toggle + breadcrumb */}
        <div className="flex min-w-0 items-center gap-2">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-default text-text-body hover:bg-surface-muted hover:text-text-heading md:hidden"
              aria-label={t('topbar.openSidebar')}
            >
              <Menu className="size-4" aria-hidden="true" />
            </button>
          )}

          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 text-xs md:flex">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={`${crumb.labelKey}-${idx}`}>
                  {idx > 0 && (
                    <ChevronRight
                      className="size-3.5 shrink-0 text-text-subtle rtl-flip"
                      aria-hidden="true"
                    />
                  )}
                  {crumb.route && !isLast ? (
                    <button
                      type="button"
                      onClick={() => navigate(crumb.route!)}
                      className="truncate font-medium text-text-muted hover:text-text-heading cursor-pointer"
                    >
                      {t(crumb.labelKey)}
                    </button>
                  ) : (
                    <span
                      className={`truncate ${
                        isLast ? 'font-semibold text-text-heading' : 'text-text-muted'
                      }`}
                    >
                      {t(crumb.labelKey)}
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Center/Search trigger (opens Ctrl+K command palette) */}
        <div className="flex flex-1 items-center justify-center max-w-md">
          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-border-input bg-surface-card px-2.5 text-xs text-text-muted transition-colors hover:border-border-strong hover:text-text-heading"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('topbar.searchPlaceholder')}</span>
            </span>
            <kbd className="hidden shrink-0 rounded border border-border-default bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-text-muted sm:inline-block ltr-isolate">
              Ctrl+K
            </kbd>
          </button>
        </div>

        {/* End side: + New dropdown · Calculator (F9) · Notifications · Language · Workspace (if >1) · User menu */}
        <div className="flex shrink-0 items-center gap-1.5">
          {!isViewer && (
            <div ref={quickCreateRef} className="relative">
              <button
                type="button"
                onClick={() => setIsQuickCreateOpen(prev => !prev)}
                aria-expanded={isQuickCreateOpen}
                aria-haspopup="menu"
                className="flex h-8 cursor-pointer items-center gap-1 rounded-md bg-brand-600 px-2.5 text-xs font-semibold text-text-on-brand transition-colors hover:bg-brand-700"
              >
                <Plus className="size-3.5 stroke-[2.4]" aria-hidden="true" />
                <span className="hidden sm:inline">{t('topbar.quickCreate')}</span>
              </button>

              {isQuickCreateOpen && (
                <div
                  role="menu"
                  className="absolute top-full end-0 z-50 mt-1.5 w-52 rounded-lg border border-border-default bg-surface-card p-1 text-start shadow-lg animate-in fade-in duration-150"
                >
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
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
                      >
                        <Icon className="size-4 shrink-0 text-brand-600" aria-hidden="true" />
                        <span>{action.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Calculator popover trigger (F9) */}
          <button
            ref={calcButtonRef}
            type="button"
            onClick={() => setIsCalculatorOpen(prev => !prev)}
            title={t('topbar.calculatorAction')}
            aria-label={t('topbar.calculatorAction')}
            aria-expanded={isCalculatorOpen}
            className={`flex size-8 cursor-pointer items-center justify-center rounded-md transition-colors ${
              isCalculatorOpen
                ? 'bg-brand-50 text-brand-600'
                : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
            }`}
          >
            <Calculator className="size-4" aria-hidden="true" />
          </button>

          {/* Notifications Bell */}
          <button
            ref={alertsButtonRef}
            type="button"
            onClick={() => {
              setIsAlertsOpen(prev => !prev);
              setIsProfileOpen(false);
            }}
            className={`relative flex size-8 cursor-pointer items-center justify-center rounded-md transition-colors ${
              isAlertsOpen
                ? 'bg-brand-50 text-brand-600'
                : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
            }`}
            aria-label={t('topbar.notifications')}
            title={t('topbar.notifications')}
          >
            <Bell className="size-4" aria-hidden="true" />
            {notificationCount > 0 && (
              <span className="ltr-isolate absolute -top-0.5 -end-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] font-bold text-text-on-brand">
                {notificationLabel}
              </span>
            )}
          </button>

          <LanguageSwitcher variant="pill" />

          {/* Only renders if user belongs to > 1 workspace */}
          <WorkspaceSwitcher />

          {/* User Menu */}
          <button
            ref={profileButtonRef}
            type="button"
            onClick={() => {
              setIsProfileOpen(prev => !prev);
              setIsAlertsOpen(false);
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

      <CommandPalette isOpen={isPaletteOpen} onClose={() => setIsPaletteOpen(false)} />
      <KeyboardShortcutsDialog isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

      <CalculatorPopover
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
        anchorEl={calcButtonRef.current}
      />

      {alertsPortal}
      {profilePortal}
    </>
  );
};
