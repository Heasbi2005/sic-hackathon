/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { BrandLogo } from '../brand/BrandLogo';
import {
  NAV_GROUPS,
  isNavItemVisible,
  isNavPathActive,
} from '../../config/navigation';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const COLLAPSE_STORAGE_KEY = 'vinventory_sidebar_collapsed';

function readInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { stats, returns } = useInventory();
  const { logout, currentUser } = useAuth();
  const { showToast } = useToast();
  const { dir, locale, t } = useLocale();
  const { path, navigate } = useRouter();
  const asideRef = useRef<HTMLElement>(null);

  const [isDesktopShell, setIsDesktopShell] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 992px)').matches : true
  );
  const [userCollapsed, setUserCollapsed] = useState<boolean>(readInitialCollapsed);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const mdMedia = window.matchMedia('(min-width: 768px)');
    const lgMedia = window.matchMedia('(min-width: 992px)');
    const update = () => {
      setIsDesktopShell(mdMedia.matches);
      setIsWideDesktop(lgMedia.matches);
    };
    update();
    mdMedia.addEventListener('change', update);
    lgMedia.addEventListener('change', update);
    return () => {
      mdMedia.removeEventListener('change', update);
      lgMedia.removeEventListener('change', update);
    };
  }, []);

  // Lock body scroll and manage focus only for the mobile slide-over drawer
  useEffect(() => {
    if (!isOpen || isDesktopShell) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    asideRef.current?.querySelector('button')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen, isDesktopShell]);

  const isCompactRail = isDesktopShell && (!isWideDesktop || userCollapsed);

  const toggleDesktopCollapse = () => {
    setUserCollapsed(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const handleNavClick = (itemPath: string) => {
    navigate(itemPath);
    if (!isDesktopShell) {
      onClose();
    }
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups(prev => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError'), 'error');
    }
  };

  const getBadgeValue = (badgeKey?: 'lowStock' | 'returns'): number | undefined => {
    if (badgeKey === 'lowStock') {
      return stats.lowStockCount > 0 ? stats.lowStockCount : undefined;
    }
    if (badgeKey === 'returns') {
      return returns.length > 0 ? returns.length : undefined;
    }
    return undefined;
  };

  // Critical CSS cascade safety:
  // On mobile (<768px), when closed, translate off-screen.
  // On desktop (>=768px), NEVER apply off-screen translation so the sidebar is always visible.
  const drawerTransformClass = isDesktopShell
    ? 'translate-x-0'
    : isOpen
      ? 'translate-x-0'
      : 'rtl:translate-x-full ltr:-translate-x-full';

  const widthClass = isDesktopShell
    ? isCompactRail
      ? 'w-[72px]'
      : 'w-[252px]'
    : 'w-[272px]';

  return (
    <>
      {/* Mobile drawer backdrop */}
      {!isDesktopShell && isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        ref={asideRef}
        dir={dir}
        inert={!isDesktopShell && !isOpen}
        aria-hidden={!isDesktopShell && !isOpen ? true : undefined}
        role={!isDesktopShell && isOpen ? 'dialog' : undefined}
        aria-modal={!isDesktopShell && isOpen ? true : undefined}
        onKeyDown={event => {
          if (isDesktopShell) return;
          if (event.key === 'Escape') onClose();
          if (event.key !== 'Tab') return;
          const buttons = Array.from(
            asideRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []
          );
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        className={`fixed inset-y-0 start-0 z-50 flex h-screen shrink-0 flex-col border-e border-border-dark-subtle bg-surface-sidebar text-text-on-dark transition-[width,transform] duration-200 ease-in-out md:sticky md:top-0 md:translate-x-0 ${widthClass} ${drawerTransformClass}`}
        aria-label={t('nav.sidebarLabel')}
      >
        {/* Brand Header + Collapse/Close Control */}
        <div
          className={`flex h-[var(--topbar-height)] shrink-0 items-center border-b border-border-dark-subtle ${
            isCompactRail ? 'justify-center px-2' : 'justify-between gap-2 px-3.5'
          }`}
        >
          {!isCompactRail && (
            <button
              type="button"
              className="flex min-w-0 items-center text-start cursor-pointer"
              onClick={() => handleNavClick('/dashboard')}
            >
              <BrandLogo variant="dark-bg" size="sm" showTagline={false} />
            </button>
          )}

          {isDesktopShell ? (
            isWideDesktop ? (
              <button
                type="button"
                onClick={toggleDesktopCollapse}
                title={isCompactRail ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
                aria-label={isCompactRail ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-on-dark-muted transition-colors hover:bg-surface-sidebar-hover hover:text-text-on-dark cursor-pointer"
              >
                {isCompactRail ? (
                  <PanelLeftOpen className="size-4.5 rtl-flip" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="size-4.5 rtl-flip" aria-hidden="true" />
                )}
              </button>
            ) : (
              <button
                type="button"
                className="flex size-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-extrabold text-text-on-brand cursor-pointer"
                onClick={() => handleNavClick('/dashboard')}
                title={t('app.name')}
                aria-label={t('nav.dashboard')}
              >
                H
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-9 min-w-9 items-center justify-center rounded-md p-2 text-text-on-dark-muted transition-colors hover:bg-surface-sidebar-hover hover:text-text-on-dark cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="size-4.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav
          className={`min-h-0 flex-1 overflow-y-auto py-3 ${
            isCompactRail ? 'space-y-2 px-2' : 'space-y-3.5 px-2.5'
          }`}
          aria-label={t('nav.mainNavLabel')}
        >
          {NAV_GROUPS.map((group, groupIndex) => {
            const visibleItems = group.items.filter(item =>
              isNavItemVisible(item, currentUser?.role)
            );
            if (visibleItems.length === 0) return null;

            const isGroupCollapsed =
              !isCompactRail && group.collapsible !== false && Boolean(collapsedGroups[group.id]);
            const groupTitle = t(group.titleKey);

            return (
              <div key={group.id}>
                {isCompactRail || group.hideTitle ? (
                  groupIndex > 0 && (
                    <div
                      className="mx-2 my-2 border-t border-border-dark-subtle/70"
                      aria-hidden="true"
                    />
                  )
                ) : group.collapsible !== false ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isGroupCollapsed}
                    className={`mb-1 flex w-full items-center justify-between px-2.5 py-1 text-[11px] font-bold text-text-on-dark-muted/75 hover:text-text-on-dark transition-colors cursor-pointer ${
                      locale === 'en' ? 'uppercase tracking-wider' : ''
                    }`}
                  >
                    <span className="truncate">{groupTitle}</span>
                    <ChevronRight
                      className={`size-3.5 shrink-0 transition-transform duration-150 ${
                        isGroupCollapsed ? 'rtl-flip' : 'rotate-90'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <div
                    className={`mb-1 px-2.5 py-1 text-[11px] font-bold text-text-on-dark-muted/75 ${
                      locale === 'en' ? 'uppercase tracking-wider' : ''
                    }`}
                  >
                    {groupTitle}
                  </div>
                )}

                {!isGroupCollapsed && (
                  <div className="space-y-0.5">
                    {visibleItems.map(item => {
                      const active = isNavPathActive(path, item.path);
                      const Icon = item.icon;
                      const label = t(item.labelKey);
                      const badge = getBadgeValue(item.badgeKey);

                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => handleNavClick(item.path)}
                          aria-current={active ? 'page' : undefined}
                          aria-label={label}
                          title={isCompactRail ? label : undefined}
                          className={`group relative flex w-full items-center rounded-lg transition-colors cursor-pointer ${
                            isCompactRail
                              ? 'justify-center h-10 px-0'
                              : 'justify-between gap-2 px-3 py-2 min-h-9.5 text-[13px] text-start'
                          } ${
                            active
                              ? 'bg-brand-600 font-semibold text-text-on-brand shadow-xs'
                              : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
                          }`}
                        >
                          <span
                            className={`flex min-w-0 items-center ${
                              isCompactRail ? 'justify-center' : 'gap-2.5'
                            }`}
                          >
                            <Icon
                              className={`size-[18px] shrink-0 ${
                                active
                                  ? 'text-text-on-brand'
                                  : 'text-text-on-dark-muted group-hover:text-text-on-dark'
                              }`}
                              aria-hidden="true"
                            />
                            {!isCompactRail && <span className="truncate">{label}</span>}
                          </span>

                          {badge !== undefined &&
                            (isCompactRail ? (
                              <span
                                className={`absolute top-1.5 end-1.5 size-2 rounded-full ${
                                  item.badgeTone === 'danger' ? 'bg-brand-500' : 'bg-accent-yellow'
                                }`}
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ltr-isolate ${
                                  active
                                    ? 'bg-surface-card text-brand-600'
                                    : item.badgeTone === 'danger'
                                      ? 'bg-brand-600 text-text-on-brand'
                                      : 'bg-accent-yellow text-text-heading'
                                }`}
                              >
                                {badge}
                              </span>
                            ))}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Footer: compact inventory summary + logout */}
        <div
          className={`shrink-0 border-t border-border-dark-subtle ${
            isCompactRail ? 'p-2' : 'space-y-2 p-3'
          }`}
        >
          {!isCompactRail && (
            <div className="rounded-lg border border-border-dark-subtle bg-surface-sidebar-hover/60 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs text-text-on-dark-muted">
                <span className="truncate">{t('nav.registeredItems')}</span>
                <span className="font-bold tabular-nums ltr-isolate text-text-on-dark">
                  {stats.totalProducts.toLocaleString('en-US')}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-text-on-dark-muted">
                <span className="truncate">{t('nav.totalStock')}</span>
                <span className="font-bold tabular-nums ltr-isolate text-text-on-dark">
                  {stats.totalQuantity.toLocaleString('en-US')}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title={isCompactRail ? t('nav.logout') : undefined}
            aria-label={t('nav.logout')}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border border-border-dark-subtle bg-transparent text-xs font-semibold text-text-on-dark-muted transition-colors hover:border-brand-600 hover:bg-brand-600 hover:text-text-on-brand cursor-pointer ${
              isCompactRail ? 'h-9 px-0' : 'px-3 py-2'
            }`}
          >
            <LogOut className="size-4 rtl-flip shrink-0" aria-hidden="true" />
            {!isCompactRail && <span>{t('nav.logout')}</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
