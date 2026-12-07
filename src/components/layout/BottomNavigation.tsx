/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import { LogOut, Menu, X } from 'lucide-react';
import { useRouter } from '../../router/Router';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import {
  ALL_NAV_ITEMS,
  MOBILE_PRIMARY_TAB_PATHS,
  NAV_GROUPS,
  isNavItemVisible,
  isNavPathActive,
} from '../../config/navigation';
import { computeNavBadge } from '../../utils/navBadges';
import { LanguageSwitcher } from '../common/LanguageSwitcher';

interface BottomNavigationProps {
  onOpenSidebar?: () => void;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = () => {
  const { path, navigate } = useRouter();
  const { products, reorderAlerts, expiryAlerts, stockOutInvoices } = useInventory();
  const { currentUser, logout } = useAuth();
  const { showToast } = useToast();
  const { dir, t } = useLocale();
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  if (path === '/login' || !currentUser) {
    return null;
  }

  const primarySet = new Set<string>(MOBILE_PRIMARY_TAB_PATHS);

  const primaryItems = MOBILE_PRIMARY_TAB_PATHS.map(p =>
    ALL_NAV_ITEMS.find(item => item.route === p)
  )
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .filter(item => isNavItemVisible(item, currentUser.role));

  const moreGroups = NAV_GROUPS.map(group => ({
    ...group,
    items: group.items.filter(
      item => !primarySet.has(item.route) && isNavItemVisible(item, currentUser.role)
    ),
  })).filter(group => group.items.length > 0);

  const isMenuSubpageActive = moreGroups.some(group =>
    group.items.some(item => isNavPathActive(path, item.route))
  );
  const isMenuActive = isMoreOpen || isMenuSubpageActive;

  const handleNavigate = (targetPath: string) => {
    setIsMoreOpen(false);
    navigate(targetPath);
  };

  const handleLogout = async () => {
    setIsMoreOpen(false);
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError'), 'error');
    }
  };

  return (
    <>
      <nav
        aria-label={t('nav.mobileNavLabel')}
        className="fixed bottom-0 inset-x-0 z-40 h-16 border-t border-border-default bg-surface-card/95 px-2 shadow-md backdrop-blur-md md:hidden"
        dir={dir}
      >
        <div className="relative mx-auto flex h-full max-w-lg items-center justify-around">
          {primaryItems.map(item => {
            const Icon = item.icon;
            const active = isNavPathActive(path, item.route);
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
                onClick={() => handleNavigate(item.route)}
                aria-current={active ? 'page' : undefined}
                className="group relative flex h-full min-h-12 flex-1 cursor-pointer select-none flex-col items-center justify-center py-1 transition-transform duration-150 active:scale-95"
              >
                {active && (
                  <motion.div
                    layoutId="nav-active-bg"
                    className="pointer-events-none absolute inset-x-1.5 inset-y-1.5 -translate-y-1 rounded-xl bg-brand-600 shadow-xs"
                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                  />
                )}

                <div
                  className={`relative z-10 flex flex-col items-center justify-center transition-all duration-150 ${
                    active
                      ? '-translate-y-1 font-bold text-text-on-brand'
                      : 'font-medium text-text-muted hover:text-text-heading'
                  }`}
                >
                  <div className="relative">
                    <Icon
                      className={`size-5 transition-transform duration-150 ${
                        active ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8]'
                      }`}
                    />

                    {badge && (
                      <span
                        className={`absolute -top-1.5 -end-2 z-20 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-surface-card px-1 text-[9px] font-bold ltr-isolate ${
                          badge.severity === 'danger'
                            ? 'bg-danger text-text-on-brand'
                            : 'bg-warning-bg text-warning-text'
                        }`}
                      >
                        {badge.label}
                      </span>
                    )}
                  </div>

                  <span className="mt-0.5 max-w-[68px] truncate text-[10px] leading-tight">
                    {t(item.labelKey)}
                  </span>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsMoreOpen(true)}
            aria-current={isMenuActive ? 'page' : undefined}
            className="group relative flex h-full min-h-12 flex-1 cursor-pointer select-none flex-col items-center justify-center py-1 transition-transform duration-150 active:scale-95"
          >
            {isMenuActive && (
              <motion.div
                layoutId="nav-active-bg"
                className="pointer-events-none absolute inset-x-1.5 inset-y-1.5 -translate-y-1 rounded-xl bg-brand-600 shadow-xs"
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              />
            )}

            <div
              className={`relative z-10 flex flex-col items-center justify-center transition-all duration-150 ${
                isMenuActive
                  ? '-translate-y-1 font-bold text-text-on-brand'
                  : 'font-medium text-text-muted hover:text-text-heading'
              }`}
            >
              <div className="relative">
                <Menu
                  className={`size-5 transition-transform duration-150 ${
                    isMenuActive ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8]'
                  }`}
                />
                {reorderAlerts.length > 0 && (
                  <span className="absolute -top-1 -end-1 z-20 flex size-2.5 rounded-full bg-accent-yellow ring-2 ring-surface-card" />
                )}
              </div>

              <span className="mt-0.5 max-w-[68px] truncate text-[10px] leading-tight">
                {t('nav.systemMenu')}
              </span>
            </div>
          </button>
        </div>
      </nav>

      {isMoreOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45 backdrop-blur-xs md:hidden animate-in fade-in duration-150"
          dir={dir}
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            className="flex max-h-[85vh] flex-col overflow-y-auto overscroll-contain rounded-t-2xl border-t border-border-default bg-surface-card p-4 pb-8 shadow-lg"
            onClick={e => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-border-strong" />

            <div className="mb-3 flex items-center justify-between gap-2 border-b border-border-default px-1 pb-3">
              <h3 className="text-sm font-bold text-text-heading">{t('nav.systemMenu')}</h3>
              <div className="flex items-center gap-2">
                <LanguageSwitcher variant="pill" />
                <button
                  type="button"
                  onClick={() => setIsMoreOpen(false)}
                  className="flex size-8 cursor-pointer items-center justify-center rounded-md bg-surface-muted text-text-body transition-colors hover:bg-border-default"
                  aria-label={t('common.close')}
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {moreGroups.map(group => (
                <div key={group.id}>
                  <p className="mb-2 px-1 text-xs font-medium text-text-muted">
                    {t(group.titleKey)}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-start">
                    {group.items.map(item => {
                      const active = isNavPathActive(path, item.route);
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavigate(item.route)}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 text-start transition-all ${
                            active
                              ? 'border-brand-600 bg-brand-50 font-bold text-brand-700'
                              : 'border-border-default bg-surface-card text-text-heading hover:bg-surface-muted'
                          }`}
                        >
                          <div
                            className={`flex size-8 shrink-0 items-center justify-center rounded-md ${
                              active
                                ? 'bg-brand-600 text-text-on-brand'
                                : 'bg-surface-muted text-text-muted'
                            }`}
                          >
                            <Icon className="size-4 stroke-[1.8]" />
                          </div>
                          <span className="truncate text-xs font-semibold">{t(item.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 border-t border-border-default pt-3">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-danger/25 bg-danger-bg px-4 py-2.5 text-xs font-bold text-danger-text transition-colors hover:bg-danger-bg/80"
              >
                <LogOut className="size-4 rtl-flip" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
