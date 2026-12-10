/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  ChevronUp,
  Languages,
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
import { Avatar } from '../ui/Avatar';
import { brandConfig } from '../../config/brand';
import {
  NAV_GROUPS,
  getNavGroupForRoute,
  isNavItemActiveForPath,
  isNavItemVisible,
  isNavPathActive,
  navItemHref,
  normalizeRole,
  type NavGroupConfig,
} from '../../config/navigation';
import { computeNavBadge } from '../../utils/navBadges';
import { HesabiAgentMark } from '../brand/HesabiAgentMark';
import { useAiMention } from '../../context/AiMentionContext';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const COLLAPSE_STORAGE_KEY = 'hesabi_sidebar_collapsed';
const GROUPS_STORAGE_PREFIX = 'hesabi_sidebar_groups_';

function readInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readPersistedGroups(userId?: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${GROUPS_STORAGE_PREFIX}${userId || 'anon'}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { products, reorderAlerts, expiryAlerts, stockOutInvoices } = useInventory();
  const { logout, currentUser } = useAuth();
  const { showToast } = useToast();
  const { dir, locale, toggleLocale, t } = useLocale();
  const { path, search, navigate } = useRouter();
  const { openAssistant, isAssistantOpen } = useAiMention();
  const asideRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);

  const [isDesktopShell, setIsDesktopShell] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 992px)').matches : true
  );
  const [userCollapsed, setUserCollapsed] = useState<boolean>(readInitialCollapsed);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() =>
    readPersistedGroups(currentUser?.id)
  );
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  useEffect(() => {
    setCollapsedGroups(readPersistedGroups(currentUser?.id));
  }, [currentUser?.id]);

  // Auto-expand the active route's group whenever the route changes
  useEffect(() => {
    const activeGroup = getNavGroupForRoute(path);
    if (activeGroup && activeGroup.collapsible) {
      setCollapsedGroups(prev => {
        if (!prev[activeGroup.id]) return prev;
        const next = { ...prev, [activeGroup.id]: false };
        try {
          window.localStorage.setItem(
            `${GROUPS_STORAGE_PREFIX}${currentUser?.id || 'anon'}`,
            JSON.stringify(next)
          );
        } catch {
          // Ignore storage restrictions
        }
        return next;
      });
    }
  }, [path, currentUser?.id]);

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

  const handleNavClick = (itemRoute: string) => {
    navigate(itemRoute);
    if (!isDesktopShell) {
      onClose();
    }
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups(prev => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(
          `${GROUPS_STORAGE_PREFIX}${currentUser?.id || 'anon'}`,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const handleLogout = async () => {
    setIsUserMenuOpen(false);
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError'), 'error');
    }
  };

  const handleGroupKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-nav-item="true"]')
    );
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx === -1 || buttons.length === 0) return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowDown'
        ? (idx + 1) % buttons.length
        : (idx - 1 + buttons.length) % buttons.length;
    buttons[nextIdx]?.focus();
  };

  const topGroups = useMemo(() => NAV_GROUPS.filter(g => !g.pinnedBottom), []);
  const bottomGroups = useMemo(() => NAV_GROUPS.filter(g => g.pinnedBottom), []);

  const userRole = normalizeRole(currentUser?.role);
  const roleLabel =
    userRole === 'admin'
      ? t('topbar.roleAdmin')
      : userRole === 'staff'
        ? t('topbar.roleStaff')
        : t('topbar.roleViewer');
  const displayName = currentUser?.fullName || currentUser?.username || roleLabel;

  const drawerTransformClass = isDesktopShell
    ? 'translate-x-0'
    : isOpen
      ? 'translate-x-0'
      : 'rtl:translate-x-full ltr:-translate-x-full';

  const widthClass = isDesktopShell
    ? isCompactRail
      ? 'w-[64px]'
      : 'w-[248px]'
    : 'w-[248px]';

  const renderGroup = (group: NavGroupConfig, groupIndex: number) => {
    const visibleItems = group.items.filter(item => isNavItemVisible(item, currentUser?.role));
    if (visibleItems.length === 0) return null;

    const isGroupCollapsed =
      !isCompactRail && group.collapsible && Boolean(collapsedGroups[group.id]);
    const groupTitle = t(group.titleKey);

    return (
      <div key={group.id} role="group" aria-label={groupTitle}>
        {isCompactRail || group.hideTitle ? (
          groupIndex > 0 && (
            <div className="mx-2 my-1.5 border-t border-border-dark-subtle/70" aria-hidden="true" />
          )
        ) : group.collapsible ? (
          <button
            type="button"
            onClick={() => toggleGroup(group.id)}
            aria-expanded={!isGroupCollapsed}
            className="mb-0.5 flex w-full cursor-pointer items-center justify-between px-2.5 py-1 text-xs font-medium text-text-on-dark-muted/75 transition-colors duration-150 hover:text-text-on-dark"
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
          <div className="mb-0.5 px-2.5 py-1 text-xs font-medium text-text-on-dark-muted/75">
            {groupTitle}
          </div>
        )}

        {!isGroupCollapsed && (
          <div className="space-y-0.5" onKeyDown={handleGroupKeyDown}>
            {visibleItems.map(item => {
              const active = isNavItemActiveForPath(path, item, search);
              const Icon = item.icon;
              const label = t(item.labelKey);
              const badge = computeNavBadge(item.badgeSource, {
                products,
                reorderAlerts,
                expiryAlerts,
                stockOutInvoices,
              });

              return (
                <button
                  key={item.id}
                  type="button"
                  data-nav-item="true"
                  onClick={() => handleNavClick(navItemHref(item))}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                  title={isCompactRail ? label : undefined}
                  className={`group relative flex min-h-11 w-full cursor-pointer items-center rounded-md transition-colors duration-150 ${
                    isCompactRail ? 'justify-center px-0' : 'justify-between gap-2 px-3 text-start text-[15px]'
                  } ${
                    active
                      ? 'bg-white/10 font-semibold text-text-on-dark before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-e-full before:bg-brand-600'
                      : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
                  }`}
                >
                  <span
                    className={`flex min-w-0 items-center ${
                      isCompactRail ? 'justify-center' : 'gap-2.5'
                    }`}
                  >
                    <Icon
                      className={`size-[18px] shrink-0 stroke-[1.85] ${
                        active
                          ? 'text-text-on-dark'
                          : 'text-text-on-dark-muted group-hover:text-text-on-dark'
                      }`}
                      aria-hidden="true"
                    />
                    {!isCompactRail && <span className="truncate">{label}</span>}
                  </span>

                  {badge &&
                    (isCompactRail ? (
                      <span
                        className={`absolute top-1.5 end-1.5 size-2 rounded-full ${
                          badge.severity === 'danger' ? 'bg-danger' : 'bg-accent-yellow'
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none ltr-isolate ${
                          badge.severity === 'danger'
                            ? 'bg-danger text-text-on-brand'
                            : 'bg-warning-bg text-warning-text'
                        }`}
                      >
                        {badge.label}
                      </span>
                    ))}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {!isDesktopShell && isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 md:hidden"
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
        className={`fixed inset-y-0 start-0 z-50 flex h-dvh shrink-0 flex-col border-e border-border-dark-subtle bg-surface-sidebar text-text-on-dark transition-[width,transform] duration-150 ease-out md:sticky md:top-0 md:self-start md:translate-x-0 ${widthClass} ${drawerTransformClass}`}
        aria-label={t('nav.sidebarLabel')}
      >
        {/* Brand Header + Collapse/Close Control */}
        <div
          className={`flex h-[var(--topbar-height)] shrink-0 items-center border-b border-border-dark-subtle ${
            isCompactRail ? 'justify-center px-2' : 'justify-between gap-2 px-3'
          }`}
        >
          {!isCompactRail && (
            <button
              type="button"
              className="flex min-w-0 cursor-pointer items-center text-start"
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
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-on-dark-muted transition-colors duration-150 hover:bg-surface-sidebar-hover hover:text-text-on-dark"
              >
                {isCompactRail ? (
                  <PanelLeftOpen className="size-4 rtl-flip" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="size-4 rtl-flip" aria-hidden="true" />
                )}
              </button>
            ) : (
              <button
                type="button"
                className="flex size-9 cursor-pointer items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-text-on-brand"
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
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md p-2 text-text-on-dark-muted transition-colors duration-150 hover:bg-surface-sidebar-hover hover:text-text-on-dark"
              aria-label={t('common.close')}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Scrollable Primary Nav Groups */}
        <nav
          ref={navRef}
          className={`min-h-0 flex-1 overflow-y-auto py-2.5 ${
            isCompactRail ? 'space-y-1.5 px-2' : 'space-y-2.5 px-2'
          }`}
          aria-label={t('nav.mainNavLabel')}
        >
          {topGroups.slice(0, 1).map((group, idx) => renderGroup(group, idx))}

          {/* Dedicated Hesabi Intelligence Workspace entry */}
          <div className="space-y-1">
            {(() => {
              const inIntelligence = path.startsWith('/intelligence');
              const activeIntelTab = new URLSearchParams(search).get('tab') || 'overview';
              const intelLinks = [
                { id: 'overview', label: t('intel.ws.tabOverview'), href: '/intelligence' },
                { id: 'plan', label: t('intel.ws.tabDecisions'), href: '/intelligence?tab=plan' },
                { id: 'scenarios', label: t('intel.ws.tabScenarios'), href: '/intelligence?tab=scenarios' },
                { id: 'planning', label: t('intel.ws.tabPlanning'), href: '/intelligence?tab=planning' },
                { id: 'assistant', label: t('intel.ws.tabAdvisor'), href: '/intelligence?tab=assistant' },
                { id: 'approvals', label: t('intel.ws.tabActivity'), href: '/intelligence?tab=approvals' },
              ];

              return (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/intelligence');
                      if (!isDesktopShell) onClose();
                    }}
                    aria-current={inIntelligence ? 'page' : undefined}
                    title={isCompactRail ? t('intel.ws.brand') : undefined}
                    className={`group relative flex min-h-11 w-full cursor-pointer items-center rounded-md transition-colors duration-150 ${
                      isCompactRail ? 'justify-center px-0' : 'justify-start gap-2.5 px-3 text-start text-[15px]'
                    } ${
                      inIntelligence
                        ? 'bg-white/10 font-semibold text-text-on-dark'
                        : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
                    }`}
                  >
                    <HesabiAgentMark className="size-[22px] shrink-0" />
                    {!isCompactRail && <span className="truncate">{t('intel.ws.brand')}</span>}
                  </button>

                  {!isCompactRail && inIntelligence && (
                    <div className="ms-4 space-y-0.5 border-s border-border-dark-subtle ps-2.5">
                      {intelLinks.map(link => {
                        const isCurrent = activeIntelTab === link.id;
                        return (
                          <button
                            key={link.id}
                            type="button"
                            onClick={() => {
                              navigate(link.href);
                              if (!isDesktopShell) onClose();
                            }}
                            aria-current={isCurrent ? 'page' : undefined}
                            className={`flex min-h-9 w-full cursor-pointer items-center rounded-md px-2.5 text-start text-xs transition-colors duration-150 ${
                              isCurrent
                                ? 'bg-white/10 font-semibold text-text-on-dark'
                                : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
                            }`}
                          >
                            <span className="truncate">{link.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {topGroups.slice(1).map((group, idx) => renderGroup(group, idx + 1))}
        </nav>

        <div
          className={`shrink-0 border-t border-border-dark-subtle py-2 ${
            isCompactRail ? 'px-2' : 'px-2'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (path.startsWith('/intelligence')) {
                navigate('/intelligence');
              } else {
                openAssistant();
              }
              if (!isDesktopShell) onClose();
            }}
            aria-haspopup="dialog"
            aria-expanded={isAssistantOpen}
            aria-label={t('intel.launcher')}
            title={isCompactRail ? t('nav.agent') : undefined}
            className={`group relative flex min-h-11 w-full cursor-pointer items-center rounded-md transition-colors duration-150 ${
              isCompactRail ? 'justify-center px-0' : 'justify-start gap-2.5 px-3 text-start text-[15px]'
            } ${
              isAssistantOpen || path.startsWith('/intelligence')
                ? 'bg-white/10 font-semibold text-text-on-dark'
                : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
            }`}
          >
            <HesabiAgentMark className="size-[22px] shrink-0" />
            {!isCompactRail && <span className="truncate">{t('nav.agent')}</span>}
          </button>
        </div>

        {/* Pinned Bottom Entries (Settings) */}
        <div
          className={`shrink-0 py-2 ${
            isCompactRail ? 'px-2' : 'px-2'
          }`}
        >
          {bottomGroups.map(group => renderGroup(group, 0))}
        </div>

        {/* Compact User / Workspace Footer Menu */}
        <div className="relative shrink-0 border-t border-border-dark-subtle p-2">
          {isUserMenuOpen && !isCompactRail && (
            <div
              role="menu"
              className="mb-1.5 space-y-0.5 rounded-lg border border-border-dark-subtle bg-surface-sidebar-hover p-1 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleLocale();
                  setIsUserMenuOpen(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-text-on-dark-muted hover:bg-surface-sidebar hover:text-text-on-dark"
              >
                <span className="flex items-center gap-2">
                  <Languages className="size-3.5" aria-hidden="true" />
                  <span>{t('locale.languageLabel')}</span>
                </span>
                <span className="font-semibold text-text-on-dark">{t('locale.switch')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-brand-500 hover:bg-surface-sidebar"
              >
                <LogOut className="size-3.5 rtl-flip" aria-hidden="true" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          )}

          {isCompactRail ? (
            <button
              type="button"
              onClick={handleLogout}
              title={`${displayName} (${roleLabel}) — ${t('nav.logout')}`}
              aria-label={t('nav.logout')}
              className="flex h-9 w-full cursor-pointer items-center justify-center rounded-md text-text-on-dark-muted transition-colors duration-150 hover:bg-surface-sidebar-hover hover:text-text-on-dark"
            >
              <LogOut className="size-[18px] rtl-flip" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsUserMenuOpen(prev => !prev)}
              aria-expanded={isUserMenuOpen}
              aria-haspopup="menu"
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start transition-colors duration-150 hover:bg-surface-sidebar-hover"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Avatar
                  src={brandConfig.avatarPlaceholderSrc}
                  name={displayName}
                  alt={displayName}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-text-on-dark">{displayName}</p>
                  <p className="truncate text-[11px] text-text-on-dark-muted">{roleLabel}</p>
                </div>
              </div>
              <ChevronUp
                className={`size-3.5 shrink-0 text-text-on-dark-muted transition-transform duration-150 ${
                  isUserMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
