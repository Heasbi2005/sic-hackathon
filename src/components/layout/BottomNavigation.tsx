/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { LogOut, Menu, Sparkles, X } from 'lucide-react';
import { useRouter } from '../../router/Router';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import {
  ALL_NAV_ITEMS,
  MOBILE_PRIMARY_TAB_PATHS,
  NAV_GROUPS,
  isNavItemActiveForPath,
  isNavItemVisible,
  isNavPathActive,
  navItemHref,
} from '../../config/navigation';
import { computeNavBadge } from '../../utils/navBadges';
import { LanguageSwitcher } from '../common/LanguageSwitcher';

interface BottomNavigationProps {
  onOpenSidebar?: () => void;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = () => {
  const { path, search, navigate } = useRouter();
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
        className="fixed bottom-0 inset-x-0 z-40 h-16 border-t border-border-default bg-surface-card px-2 md:hidden"
        dir={dir}
      >
        <div className="relative mx-auto flex h-full max-w-lg items-center justify-around gap-1">
          {primaryItems.map(item => {
            const Icon = item.icon;
            const active = isNavItemActiveForPath(path, item, search);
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
                onClick={() => handleNavigate(navItemHref(item))}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-12 min-w-11 flex-1 cursor-pointer select-none flex-col items-center justify-center rounded-md px-1 py-1.5 transition-colors duration-150 ${
                  active
                    ? 'bg-brand-50 font-semibold text-brand-700'
                    : 'font-medium text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <div className="relative">
                  <Icon className="size-5 stroke-[1.9]" aria-hidden="true" />
                  {badge && (
                    <span
                      className={`absolute -top-1.5 -end-2 flex h-4 min-w-4 items-center justify-center rounded-full border border-surface-card px-1 text-[10px] font-bold ltr-isolate ${
                        badge.severity === 'danger'
                          ? 'bg-danger text-text-on-brand'
                          : 'bg-warning-bg text-warning-text'
                      }`}
                    >
                      {badge.label}
                    </span>
                  )}
                </div>

                <span className="mt-1 max-w-[68px] truncate text-[11px] leading-tight">
                  {t(item.labelKey)}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsMoreOpen(true)}
            aria-current={isMenuActive ? 'page' : undefined}
            className={`relative flex min-h-12 min-w-11 flex-1 cursor-pointer select-none flex-col items-center justify-center rounded-md px-1 py-1.5 transition-colors duration-150 ${
              isMenuActive
                ? 'bg-brand-50 font-semibold text-brand-700'
                : 'font-medium text-text-muted hover:bg-surface-muted hover:text-text-heading'
            }`}
          >
            <Menu className="size-5 stroke-[1.9]" aria-hidden="true" />
            <span className="mt-1 max-w-[68px] truncate text-[11px] leading-tight">
              {t('pageHeader.moreActions')}
            </span>
          </button>
        </div>
      </nav>

      {isMoreOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45 md:hidden"
          dir={dir}
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            className="flex max-h-[85vh] flex-col overflow-y-auto overscroll-contain rounded-t-2xl border-t border-border-default bg-surface-card p-4 pb-8 shadow-lg"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-border-default pb-3">
              <h3 className="text-lg font-bold text-text-heading">{t('pageHeader.moreActions')}</h3>
              <div className="flex items-center gap-2">
                <LanguageSwitcher variant="pill" />
                <button
                  type="button"
                  onClick={() => setIsMoreOpen(false)}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-md bg-surface-muted text-text-body transition-colors duration-150 hover:bg-border-default"
                  aria-label={t('common.close')}
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <button
                type="button"
                onClick={() => handleNavigate('/intelligence')}
                className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border-default px-3 py-2.5 text-start text-text-heading transition-colors duration-150 hover:bg-surface-muted"
              >
                <Sparkles className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
                <span className="truncate text-sm font-semibold">{t('nav.agent')}</span>
              </button>
              {moreGroups.map(group => (
                <div key={group.id}>
                  <p className="mb-2 text-sm font-medium text-text-muted">
                    {t(group.titleKey)}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-start">
                    {group.items.map(item => {
                      const active = isNavItemActiveForPath(path, item, search);
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavigate(navItemHref(item))}
                          className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-start transition-colors duration-150 ${
                            active
                              ? 'border-brand-600 bg-brand-50 font-bold text-brand-700'
                              : 'border-border-default bg-surface-card text-text-heading hover:bg-surface-muted'
                          }`}
                        >
                          <Icon className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
                          <span className="truncate text-sm font-semibold">{t(item.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 border-t border-border-default pt-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-danger/25 bg-danger-bg px-4 py-2.5 text-base font-bold text-danger-text transition-colors duration-150 hover:bg-danger-bg/80"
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
