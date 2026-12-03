/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useInventory } from '../../context/InventoryContext';
import { useRouter } from '../../router/Router';
import { getDocumentLabel } from '../../domain/documentRegistry';
import {
  LayoutDashboard,
  LogOut,
  Boxes,
  RotateCcw,
  History,
  Settings,
  X,
  TrendingUp,
  Building2,
  ShoppingCart,
  PackagePlus,
  ClipboardCheck,
  FileText,
  WalletCards,
  Bot,
} from 'lucide-react';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  badgeColor?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { stats, returns, logout, currentUser } = useInventory();
  const { path, navigate } = useRouter();
  const asideRef = useRef<HTMLElement>(null);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!isOpen || isDesktop) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    asideRef.current?.querySelector('button')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen, isDesktop]);

  const navGroups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: 'نظرة عامة',
      items: [
        {
          path: '/dashboard',
          label: 'لوحة التحكم',
          icon: <LayoutDashboard className="w-5 h-5" />,
        },
        {
          path: '/companies',
          label: 'الشركات والمخازن',
          icon: <Building2 className="w-5 h-5" />,
        },
        {
          path: '/agent',
          label: 'المساعد الذكي',
          icon: <Bot className="w-5 h-5" />,
        },
      ],
    },
    {
      title: 'العمليات اليومية',
      items: [
        {
          path: '/stock-in',
          label: 'استلام بضاعة',
          icon: <PackagePlus className="w-5 h-5" />,
        },
        {
          path: '/quick-sell',
          label: 'بيع بضاعة',
          icon: <ShoppingCart className="w-5 h-5" />,
        },
        {
          path: '/invoices',
          label: 'الفواتير',
          icon: <FileText className="w-5 h-5" />,
        },
        {
          path: '/inventory-audit',
          label: getDocumentLabel('stock_count'),
          icon: <ClipboardCheck className="w-5 h-5" />,
        },
        {
          path: '/smart-returns',
          label: 'مرتجعات المبيعات والمشتريات',
          icon: <RotateCcw className="w-5 h-5" />,
          badge: returns.length > 0 ? returns.length : undefined,
          badgeColor: 'bg-amber-100 text-amber-800',
        },
      ],
    },
    {
      title: 'المخزون والتحليل',
      items: [
        {
          path: '/inventory',
          label: 'الأصناف والمخزون',
          icon: <Boxes className="w-5 h-5" />,
          badge: stats.lowStockCount > 0 ? stats.lowStockCount : undefined,
          badgeColor: 'bg-amber-500 text-white',
        },
        {
          path: '/movements',
          label: getDocumentLabel('stock_ledger'),
          icon: <History className="w-5 h-5" />,
        },
        {
          path: '/profit-loss',
          label: 'الخلاصة المالية',
          icon: <TrendingUp className="w-5 h-5" />,
        },
        {
          path: '/accounts',
          label: 'الخزينة وحسابات الأطراف',
          icon: <WalletCards className="w-5 h-5" />,
        },
      ],
    },
    {
      title: 'الإدارة',
      items: [
        {
          path: '/settings',
          label: 'الإعدادات',
          icon: <Settings className="w-5 h-5" />,
        },
      ],
    },
  ];

  const handleNavClick = (itemPath: string) => {
    navigate(itemPath);
    if (window.innerWidth < 1024) {
      onClose();
    }
  };

  const isItemActive = (itemPath: string) => {
    if (itemPath === '/dashboard') {
      return path === '/' || path === '/dashboard';
    }
    return path.startsWith(itemPath);
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch (e) {
      console.error('Logout error:', e);
    }
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        ref={asideRef}
        inert={!isDesktop && !isOpen}
        aria-hidden={!isDesktop && !isOpen ? true : undefined}
        role={!isDesktop && isOpen ? 'dialog' : undefined}
        aria-modal={!isDesktop && isOpen ? true : undefined}
        onKeyDown={event => {
          if (isDesktop) return;
          if (event.key === 'Escape') onClose();
          if (event.key !== 'Tab') return;
          const buttons = Array.from(asideRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }}
        className={`fixed inset-y-0 right-0 z-50 flex h-full w-72 shrink-0 flex-col border-l border-[#DDE3F0] bg-white transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
        aria-label="القائمة الجانبية"
      >
        {/* Brand */}
        <div className="flex items-center justify-between gap-2 border-b border-[#DDE3F0] px-4 py-4">
          <button
            type="button"
            className="flex min-w-0 items-center gap-3 text-right cursor-pointer"
            onClick={() => handleNavClick('/dashboard')}
          >
            <img
              src="/assets/aistudio/vhublogoBG_7454c07d.png"
              alt=""
              className="h-10 w-10 shrink-0 rounded-xl border border-[#DDE3F0] bg-white object-contain p-0.5"
            />
            <span className="min-w-0">
              <span className="block text-base font-bold leading-tight text-[#151D3B]">
                V-Inventory
              </span>
              <span className="mt-0.5 block truncate text-[11px] font-medium text-[#69738D]">
                إدارة مخازن التوزيع
              </span>
            </span>
          </button>

          <button
            onClick={onClose}
            className="rounded-xl p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#69738D] transition-colors hover:bg-[#F5F6FA] hover:text-[#151D3B] lg:hidden cursor-pointer"
            aria-label="إغلاق القائمة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3" aria-label="التنقل الرئيسي">
          {navGroups.map(group => (
            <div key={group.title}>
              <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wide text-[#8690A8]">
                {group.title}
              </p>
              <div className="space-y-1">
                {group.items.filter(item => currentUser?.role !== 'viewer' || !['/stock-in', '/quick-sell', '/smart-returns'].includes(item.path)).map(item => {
                  const active = isItemActive(item.path);
                  return (
                    <button
                      key={item.path}
                      onClick={() => handleNavClick(item.path)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 min-h-[44px] text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EEF0FF] font-bold text-[#433BBF]'
                          : 'font-medium text-[#4F5873] hover:bg-[#F5F6FA] hover:text-[#151D3B]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className={active ? 'text-[#5148D8]' : 'text-[#8690A8]'}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>

                      {item.badge !== undefined && (
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                            active
                              ? 'bg-[#5148D8] text-white'
                              : item.badgeColor || 'bg-[#F5F6FA] text-[#69738D]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Footer: compact inventory summary + logout */}
        <div className="space-y-2 border-t border-[#DDE3F0] p-3">
          <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#69738D]">
              <span>الأصناف المسجلة</span>
              <span className="font-bold tabular-nums text-[#151D3B]">{stats.totalProducts}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#69738D]">
              <span>إجمالي الرصيد</span>
              <span className="font-bold tabular-nums text-[#151D3B]">
                {stats.totalQuantity.toLocaleString('ar-EG-u-nu-latn')}
              </span>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F9D6D6] bg-[#FDF0F0] px-3 py-2.5 text-sm font-semibold text-[#C94242] transition-colors hover:bg-[#FAE1E1] cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>
    </>
  );
};
