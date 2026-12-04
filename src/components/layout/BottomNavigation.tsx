/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import { useRouter } from '../../router/Router';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import {
  LayoutDashboard,
  ShoppingCart,
  PackagePlus,
  Boxes,
  Menu,
  Building2,
  WalletCards,
  FileText,
  RotateCcw,
  TrendingUp,
  ClipboardCheck,
  History,
  Settings,
  LogOut,
  X,
} from 'lucide-react';

interface BottomNavigationProps {
  onOpenSidebar?: () => void;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = () => {
  const { path, navigate } = useRouter();
  const { stats, reorderAlerts } = useInventory();
  const { currentUser, logout } = useAuth();
  const { showToast } = useToast();
  const { dir, t } = useLocale();
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  if (path === '/login' || !currentUser) {
    return null;
  }

  const isItemActive = (itemPath: string) => {
    if (itemPath === '/dashboard') {
      return path === '/' || path === '/dashboard';
    }
    return path.startsWith(itemPath);
  };

  const morePages = [
    { path: '/accounts', label: t('nav.accounts', 'الخزينة والأطراف'), icon: WalletCards },
    { path: '/companies', label: t('nav.companies', 'الشركات والمخازن'), icon: Building2 },
    { path: '/invoices', label: t('nav.invoices', 'سجل الفواتير'), icon: FileText },
    { path: '/inventory-audit', label: t('nav.stockCount', 'الجرد الفعلي'), icon: ClipboardCheck },
    {
      path: '/smart-returns',
      label: t('nav.returns', 'المرتجعات الذكية'),
      icon: RotateCcw,
      roleRestricted: currentUser.role === 'viewer',
    },
    { path: '/profit-loss', label: t('nav.profitLoss', 'الخلاصة المالية'), icon: TrendingUp },
    { path: '/movements', label: t('nav.movements', 'سجل الحركات'), icon: History },
    { path: '/settings', label: t('nav.settings', 'الإعدادات'), icon: Settings },
  ];

  const isMenuSubpageActive = morePages.some(page => isItemActive(page.path));
  const isMenuActive = isMoreOpen || isMenuSubpageActive;

  const handleNavigate = (targetPath: string) => {
    setIsMoreOpen(false);
    navigate(targetPath);
  };

  const handleLogout = async () => {
    setIsMoreOpen(false);
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess', 'تم تسجيل الخروج بنجاح.'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError', 'تعذر تسجيل الخروج. يرجى المحاولة مرة أخرى.'), 'error');
    }
  };

  const navTabs = [
    {
      id: 'dashboard',
      path: '/dashboard',
      label: 'الرئيسية',
      icon: LayoutDashboard,
      isActive: isItemActive('/dashboard'),
      onClick: () => handleNavigate('/dashboard'),
    },
    {
      id: 'quick-sell',
      path: '/quick-sell',
      label: 'بيع سريع',
      icon: ShoppingCart,
      roleRestricted: currentUser.role === 'viewer',
      isActive: isItemActive('/quick-sell'),
      onClick: () => handleNavigate('/quick-sell'),
    },
    {
      id: 'stock-in',
      path: '/stock-in',
      label: 'توريد',
      icon: PackagePlus,
      roleRestricted: currentUser.role === 'viewer',
      isActive: isItemActive('/stock-in'),
      onClick: () => handleNavigate('/stock-in'),
    },
    {
      id: 'inventory',
      path: '/inventory',
      label: 'الأصناف',
      icon: Boxes,
      badge: stats.lowStockCount > 0 ? stats.lowStockCount : undefined,
      isActive: isItemActive('/inventory'),
      onClick: () => handleNavigate('/inventory'),
    },
    {
      id: 'menu',
      path: '#menu',
      label: 'القائمة',
      icon: Menu,
      hasDot: reorderAlerts.length > 0,
      isActive: isMenuActive,
      onClick: () => setIsMoreOpen(true),
    },
  ];

  return (
    <>
      <nav
        aria-label="شريط التنقل السريع للهواتف"
        className="fixed bottom-0 inset-x-0 z-40 bg-surface-card/95 backdrop-blur-md border-t border-border-default lg:hidden shadow-md px-2 h-16"
        dir={dir}
      >
        <div className="flex items-center justify-around max-w-lg mx-auto h-full relative">
          {navTabs
            .filter(tab => !tab.roleRestricted)
            .map(tab => {
              const Icon = tab.icon;
              const active = tab.isActive;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={tab.onClick}
                  aria-current={active ? 'page' : undefined}
                  className="relative flex flex-col items-center justify-center flex-1 h-full min-h-12 py-1 cursor-pointer select-none transition-transform duration-150 active:scale-95 group"
                >
                  {active && (
                    <motion.div
                      layoutId="nav-active-bg"
                      className="absolute inset-x-1.5 inset-y-1.5 rounded-xl bg-brand-600 shadow-xs -translate-y-1 pointer-events-none"
                      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                    />
                  )}

                  <div
                    className={`relative z-10 flex flex-col items-center justify-center transition-all duration-200 ${
                      active
                        ? 'text-text-on-brand -translate-y-1 font-bold'
                        : 'text-text-muted hover:text-text-heading font-medium'
                    }`}
                  >
                    <div className="relative">
                      <Icon
                        className={`size-5 transition-transform duration-200 ${
                          active ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8]'
                        }`}
                      />

                      {tab.badge !== undefined && tab.badge > 0 && (
                        <span className="absolute -top-1.5 -end-2 z-20 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-brand-500 text-[9px] font-bold text-text-on-brand border-2 border-surface-card ltr-isolate">
                          {tab.badge}
                        </span>
                      )}
                      {tab.hasDot && (
                        <span className="absolute -top-1 -end-1 z-20 flex size-2.5 rounded-full bg-accent-yellow ring-2 ring-surface-card" />
                      )}
                    </div>

                    <span className="text-[10px] leading-tight mt-0.5 truncate max-w-[62px]">
                      {tab.label}
                    </span>
                  </div>
                </button>
              );
            })}
        </div>
      </nav>

      {isMoreOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex flex-col justify-end lg:hidden animate-in fade-in duration-200"
          dir={dir}
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            className="bg-surface-card rounded-t-xl border-t border-border-default p-4 pb-8 shadow-lg max-h-[85vh] overflow-y-auto overscroll-contain flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-12 h-1 bg-border-strong rounded-full mx-auto mb-3" />

            <div className="flex items-center justify-between pb-3 border-b border-border-default mb-3 px-1">
              <h3 className="font-bold text-sm text-text-heading">قائمة أقسام النظام</h3>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                className="size-8 rounded-md bg-surface-muted hover:bg-border-default text-text-body flex items-center justify-center transition-colors cursor-pointer"
                aria-label="إغلاق القائمة"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-start">
              {morePages
                .filter(p => !p.roleRestricted)
                .map(item => {
                  const active = isItemActive(item.path);
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => handleNavigate(item.path)}
                      className={`flex items-center gap-2.5 p-3 rounded-lg border text-start transition-all cursor-pointer ${
                        active
                          ? 'bg-brand-50 border-brand-600 text-brand-700 font-bold'
                          : 'bg-surface-card border-border-default text-text-heading hover:bg-surface-muted'
                      }`}
                    >
                      <div
                        className={`size-8 rounded-md flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-brand-600 text-text-on-brand'
                            : 'bg-surface-muted text-text-muted'
                        }`}
                      >
                        <Icon className="size-4 stroke-[1.8]" />
                      </div>
                      <span className="font-semibold text-xs truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>

            <div className="mt-4 pt-3 border-t border-border-default">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-danger-bg hover:bg-danger-bg/80 text-danger-text border border-danger/25 rounded-md text-xs font-bold transition-colors cursor-pointer"
              >
                <LogOut className="size-4 rtl-flip" />
                <span>تسجيل الخروج من النظام</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
