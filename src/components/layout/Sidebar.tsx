/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { getDocumentLabel } from '../../domain/documentRegistry';
import { BrandLogo } from '../brand/BrandLogo';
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
  Users,
  WalletCards,
  Bot,
  ChevronRight,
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
  badgeTone?: 'warning' | 'danger';
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { stats, returns } = useInventory();
  const { logout, currentUser } = useAuth();
  const { showToast } = useToast();
  const { dir, locale, t } = useLocale();
  const { path, navigate } = useRouter();
  const asideRef = useRef<HTMLElement>(null);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 992px)').matches);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const media = window.matchMedia('(min-width: 992px)');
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

  const navGroups: Array<{ id: string; title: string; items: NavItem[] }> = [
    {
      id: 'overview',
      title: t('nav.overview', 'نظرة عامة'),
      items: [
        {
          path: '/dashboard',
          label: t('nav.dashboard', 'لوحة التحكم'),
          icon: <LayoutDashboard className="size-4.5" />,
        },
        {
          path: '/companies',
          label: t('nav.companies', 'الشركات والمخازن'),
          icon: <Building2 className="size-4.5" />,
        },
        {
          path: '/agent',
          label: t('nav.agent', 'المساعد الذكي'),
          icon: <Bot className="size-4.5" />,
        },
      ],
    },
    {
      id: 'daily-ops',
      title: t('nav.dailyOps', 'العمليات اليومية'),
      items: [
        {
          path: '/stock-in',
          label: t('nav.stockIn', 'استلام بضاعة'),
          icon: <PackagePlus className="size-4.5" />,
        },
        {
          path: '/quick-sell',
          label: t('nav.quickSell', 'بيع بضاعة'),
          icon: <ShoppingCart className="size-4.5" />,
        },
        {
          path: '/invoices',
          label: t('nav.invoices', 'الفواتير'),
          icon: <FileText className="size-4.5" />,
        },
        {
          path: '/inventory-audit',
          label: locale === 'en' ? t('nav.stockCount', 'Stock Count') : getDocumentLabel('stock_count'),
          icon: <ClipboardCheck className="size-4.5" />,
        },
        {
          path: '/smart-returns',
          label: t('nav.returns', 'مرتجعات المبيعات والمشتريات'),
          icon: <RotateCcw className="size-4.5" />,
          badge: returns.length > 0 ? returns.length : undefined,
          badgeTone: 'warning',
        },
      ],
    },
    {
      id: 'inventory-analytics',
      title: t('nav.inventoryAnalytics', 'المخزون والتحليل'),
      items: [
        {
          path: '/inventory',
          label: t('nav.inventory', 'الأصناف والمخزون'),
          icon: <Boxes className="size-4.5" />,
          badge: stats.lowStockCount > 0 ? stats.lowStockCount : undefined,
          badgeTone: 'danger',
        },
        {
          path: '/movements',
          label: locale === 'en' ? t('nav.movements', 'Stock Ledger') : getDocumentLabel('stock_ledger'),
          icon: <History className="size-4.5" />,
        },
        {
          path: '/profit-loss',
          label: t('nav.profitLoss', 'الخلاصة المالية'),
          icon: <TrendingUp className="size-4.5" />,
        },
        {
          path: '/accounts',
          label: t('nav.accounts', 'الخزينة وحسابات الأطراف'),
          icon: <WalletCards className="size-4.5" />,
        },
      ],
    },
    {
      id: 'admin',
      title: t('nav.admin', 'الإدارة'),
      items: [
        {
          path: '/team',
          label: t('nav.team', 'الفريق'),
          icon: <Users className="size-4.5" />,
        },
        {
          path: '/settings',
          label: t('nav.settings', 'الإعدادات'),
          icon: <Settings className="size-4.5" />,
        },
      ],
    },
  ];

  const handleNavClick = (itemPath: string) => {
    navigate(itemPath);
    if (window.innerWidth < 992) {
      onClose();
    }
  };

  const isItemActive = (itemPath: string) => {
    if (itemPath === '/dashboard') {
      return path === '/' || path === '/dashboard';
    }
    return path.startsWith(itemPath);
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups(prev => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) {
      showToast(t('auth.logoutSuccess', 'تم تسجيل الخروج بنجاح.'), 'info');
      navigate('/login');
    } else {
      showToast(t('auth.logoutError', 'تعذر تسجيل الخروج. يرجى المحاولة مرة أخرى.'), 'error');
    }
  };

  return (
    <>
      {/* Mobile drawer backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        ref={asideRef}
        dir={dir}
        inert={!isDesktop && !isOpen}
        aria-hidden={!isDesktop && !isOpen ? true : undefined}
        role={!isDesktop && isOpen ? 'dialog' : undefined}
        aria-modal={!isDesktop && isOpen ? true : undefined}
        onKeyDown={event => {
          if (isDesktop) return;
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
        className={`fixed inset-y-0 start-0 z-50 flex h-full w-[var(--sidebar-width)] shrink-0 flex-col border-e border-border-dark-subtle bg-surface-sidebar text-text-on-dark transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'rtl:translate-x-full ltr:-translate-x-full'
        }`}
        aria-label="القائمة الجانبية"
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between gap-2 border-b border-border-dark-subtle px-4 shrink-0">
          <button
            type="button"
            className="flex min-w-0 items-center text-start cursor-pointer"
            onClick={() => handleNavClick('/dashboard')}
          >
            <BrandLogo variant="dark-bg" size="sm" showTagline={false} />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 min-h-9 min-w-9 flex items-center justify-center text-text-on-dark-muted transition-colors hover:bg-surface-sidebar-hover hover:text-text-on-dark lg:hidden cursor-pointer"
            aria-label={t('common.close', 'إغلاق')}
          >
            <X className="size-4.5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 py-3" aria-label="التنقل الرئيسي">
          {navGroups.map(group => {
            const visibleItems = group.items.filter(item => {
              if (item.path === '/team' && currentUser?.role !== 'admin') return false;
              return currentUser?.role !== 'viewer' || !['/stock-in', '/quick-sell', '/smart-returns'].includes(item.path);
            });
            if (visibleItems.length === 0) return null;
            const isCollapsed = Boolean(collapsedGroups[group.id]);

            return (
              <div key={group.id}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isCollapsed}
                  className="mb-1 flex w-full items-center justify-between px-2.5 py-1 text-[11px] font-bold text-text-on-dark-muted/80 hover:text-text-on-dark transition-colors cursor-pointer"
                >
                  <span className="truncate">{group.title}</span>
                  <ChevronRight
                    className={`size-3.5 shrink-0 transition-transform duration-150 ${
                      isCollapsed ? 'rtl-flip' : 'rotate-90'
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {visibleItems.map(item => {
                      const active = isItemActive(item.path);
                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => handleNavClick(item.path)}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 min-h-10 text-sm transition-colors cursor-pointer text-start ${
                            active
                              ? 'bg-brand-600 font-semibold text-text-on-brand shadow-xs'
                              : 'font-medium text-text-on-dark-muted hover:bg-surface-sidebar-hover hover:text-text-on-dark'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`shrink-0 ${
                                active ? 'text-text-on-brand' : 'text-text-on-dark-muted'
                              }`}
                            >
                              {item.icon}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>

                          <span className="flex items-center gap-1.5 shrink-0">
                            {item.badge !== undefined && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ltr-isolate ${
                                  active
                                    ? 'bg-surface-card text-brand-600'
                                    : item.badgeTone === 'danger'
                                      ? 'bg-brand-600 text-text-on-brand'
                                      : 'bg-accent-yellow text-text-heading'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </span>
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
        <div className="space-y-2 border-t border-border-dark-subtle p-3 shrink-0">
          <div className="rounded-md border border-border-dark-subtle bg-surface-sidebar-hover/60 px-3 py-2">
            <div className="flex items-center justify-between text-xs text-text-on-dark-muted">
              <span>الأصناف المسجلة</span>
              <span className="font-bold tabular-nums ltr-isolate text-text-on-dark">
                {stats.totalProducts}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-text-on-dark-muted">
              <span>إجمالي الرصيد</span>
              <span className="font-bold tabular-nums ltr-isolate text-text-on-dark">
                {stats.totalQuantity.toLocaleString('en-US')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-border-dark-subtle bg-transparent px-3 py-2 text-xs font-semibold text-text-on-dark-muted transition-colors hover:bg-brand-600 hover:border-brand-600 hover:text-text-on-brand cursor-pointer"
          >
            <LogOut className="size-4 rtl-flip" aria-hidden="true" />
            <span>{t('nav.logout', 'تسجيل الخروج')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};
