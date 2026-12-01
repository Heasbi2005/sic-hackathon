/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import { useRouter } from '../../router/Router';
import { useInventory } from '../../context/InventoryContext';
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
  const { stats, reorderAlerts, currentUser, logout } = useInventory();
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
    {
      path: '/accounts',
      label: 'الخزينة والأطراف',
      icon: WalletCards,
    },
    {
      path: '/companies',
      label: 'الشركات والمخازن',
      icon: Building2,
    },
    {
      path: '/invoices',
      label: 'سجل الفواتير',
      icon: FileText,
    },
    {
      path: '/inventory-audit',
      label: 'الجرد الفعلي',
      icon: ClipboardCheck,
    },
    {
      path: '/smart-returns',
      label: 'المرتجعات الذكية',
      icon: RotateCcw,
      roleRestricted: currentUser.role === 'viewer',
    },
    {
      path: '/profit-loss',
      label: 'الخلاصة المالية',
      icon: TrendingUp,
    },
    {
      path: '/movements',
      label: 'سجل الحركات',
      icon: History,
    },
    {
      path: '/settings',
      label: 'الإعدادات',
      icon: Settings,
    },
  ];

  const isMenuSubpageActive = morePages.some(page => isItemActive(page.path));
  const isMenuActive = isMoreOpen || isMenuSubpageActive;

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

  const handleNavigate = (targetPath: string) => {
    setIsMoreOpen(false);
    navigate(targetPath);
  };

  const handleLogout = async () => {
    setIsMoreOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <>
      {/* 5-Item Mobile Bottom Bar */}
      <nav
        aria-label="شريط التنقل السريع للهواتف"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 lg:hidden shadow-[0_-2px_10px_rgba(15,23,42,0.06)] px-2 h-16"
        dir="rtl"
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
                  className="relative flex flex-col items-center justify-center flex-1 h-full min-h-[48px] py-1 cursor-pointer select-none focus:outline-hidden transition-transform duration-150 active:scale-95 group"
                >
                  {/* Fluid Active-State Background Pill */}
                  {active && (
                    <motion.div
                      layoutId="nav-active-bg"
                      className="absolute inset-x-1.5 inset-y-1.5 rounded-2xl bg-indigo-600 shadow-lg shadow-indigo-200/50 -translate-y-1 pointer-events-none"
                      transition={{
                        type: 'spring',
                        stiffness: 500,
                        damping: 30,
                      }}
                    />
                  )}

                  {/* Foreground Content: Icon & Label */}
                  <div
                    className={`relative z-10 flex flex-col items-center justify-center transition-all duration-200 ${
                      active
                        ? 'text-white -translate-y-1 font-bold'
                        : 'text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    <div className="relative">
                      <Icon
                        className={`w-5 h-5 transition-transform duration-200 ${
                          active ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8]'
                        }`}
                      />

                      {/* Badges stay high in z-index (z-20) */}
                      {tab.badge !== undefined && tab.badge > 0 && (
                        <span className="absolute -top-1.5 -right-2 z-20 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-600 text-[9px] font-bold text-white border-2 border-white shadow-xs">
                          {tab.badge}
                        </span>
                      )}
                      {tab.hasDot && (
                        <span className="absolute -top-1 -right-1 z-20 flex h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />
                      )}
                    </div>

                    <span className="text-[10px] tracking-tight leading-tight mt-0.5 truncate max-w-[62px]">
                      {tab.label}
                    </span>
                  </div>
                </button>
              );
            })}
        </div>
      </nav>

      {/* Modern Bottom Sheet Drawer for "القائمة" */}
      {isMoreOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex flex-col justify-end lg:hidden animate-in fade-in duration-200"
          dir="rtl"
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            className="bg-white rounded-t-3xl border-t border-slate-200 p-4 pb-8 shadow-2xl max-h-[85vh] overflow-y-auto overscroll-contain animate-in slide-in-from-bottom duration-250 flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Grab Handle */}
            <div className="w-12 h-1 bg-slate-300 rounded-full mx-auto mb-3" />

            {/* Sheet Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3 px-1">
              <h3 className="font-bold text-sm text-slate-900">
                قائمة أقسام النظام
              </h3>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                aria-label="إغلاق القائمة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Menu Grid: Compact High-Density Cards */}
            <div className="grid grid-cols-2 gap-2 text-right">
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
                      className={`flex items-center gap-3 p-3 rounded-xl border text-right transition-all cursor-pointer ${
                        active
                          ? 'bg-indigo-50/80 border-indigo-200 text-indigo-700 font-bold'
                          : 'bg-white border-slate-200/90 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Icon className="w-4.5 h-4.5 stroke-[1.8]" />
                      </div>
                      <span className="font-bold text-xs truncate">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
            </div>

            {/* Logout Footer in Sheet */}
            <div className="mt-4 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج من النظام</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
