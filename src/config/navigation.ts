import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  FileScan,
  FileSpreadsheet,
  LayoutDashboard,
  PackagePlus,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import type { MessageKey } from '../i18n/dictionary';

export type UserRole = 'admin' | 'staff' | 'viewer';
export type BadgeSource = 'inventoryAlerts' | 'unpaidInvoices';

export interface NavItemConfig {
  id: string;
  labelKey: MessageKey;
  icon: LucideIcon;
  route: string;
  allowedRoles: readonly UserRole[];
  badgeSource?: BadgeSource;
  shortcut?: string;
  planned?: boolean;
  pinnedBottom?: boolean;
}

export interface NavGroupConfig {
  id: string;
  titleKey: MessageKey;
  collapsible: boolean;
  hideTitle?: boolean;
  pinnedBottom?: boolean;
  items: NavItemConfig[];
}

export const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'overview',
    titleKey: 'nav.groupOverview',
    collapsible: false,
    hideTitle: true,
    items: [
      {
        id: 'dashboard',
        labelKey: 'nav.dashboard',
        icon: LayoutDashboard,
        route: '/dashboard',
        allowedRoles: ['admin', 'staff', 'viewer'],
        shortcut: 'G D',
      },
    ],
  },
  {
    id: 'sales',
    titleKey: 'nav.groupSales',
    collapsible: true,
    items: [
      {
        id: 'sales-new',
        labelKey: 'nav.newSale',
        icon: ShoppingCart,
        route: '/sales/new',
        allowedRoles: ['admin', 'staff'],
        shortcut: 'G S',
      },
      {
        id: 'sales-invoices',
        labelKey: 'nav.salesInvoices',
        icon: FileSpreadsheet,
        route: '/sales/invoices',
        allowedRoles: ['admin', 'staff', 'viewer'],
        badgeSource: 'unpaidInvoices',
      },
      {
        id: 'sales-returns',
        labelKey: 'nav.salesReturns',
        icon: RotateCcw,
        route: '/sales/returns',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'purchases',
    titleKey: 'nav.groupPurchases',
    collapsible: true,
    items: [
      {
        id: 'purchases-new',
        labelKey: 'nav.receiveGoods',
        icon: PackagePlus,
        route: '/purchases/new',
        allowedRoles: ['admin', 'staff'],
        shortcut: 'G P',
      },
      {
        id: 'purchases-invoices',
        labelKey: 'nav.purchaseInvoices',
        icon: Receipt,
        route: '/purchases/invoices',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'purchases-intake',
        labelKey: 'nav.invoiceIntake',
        icon: FileScan,
        route: '/purchases/intake',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'inventory',
    titleKey: 'nav.groupInventory',
    collapsible: true,
    items: [
      {
        id: 'inventory-items',
        labelKey: 'nav.items',
        icon: Boxes,
        route: '/inventory/items',
        allowedRoles: ['admin', 'staff', 'viewer'],
        badgeSource: 'inventoryAlerts',
        shortcut: 'G I',
      },
      {
        id: 'inventory-movements',
        labelKey: 'nav.inventoryMovements',
        icon: ArrowLeftRight,
        route: '/inventory/movements',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'inventory-stocktake',
        labelKey: 'nav.stocktake',
        icon: ClipboardCheck,
        route: '/inventory/stocktake',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'parties',
    titleKey: 'nav.groupParties',
    collapsible: true,
    items: [
      {
        id: 'customers',
        labelKey: 'nav.customers',
        icon: Users,
        route: '/customers',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'suppliers',
        labelKey: 'nav.suppliersAndReps',
        icon: Truck,
        route: '/suppliers',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'finance',
    titleKey: 'nav.groupFinance',
    collapsible: true,
    items: [
      {
        id: 'finance-treasury',
        labelKey: 'nav.treasury',
        icon: Wallet,
        route: '/finance/treasury',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'finance-profit-loss',
        labelKey: 'nav.profitLoss',
        icon: TrendingUp,
        route: '/finance/profit-loss',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'finance-expenses',
        labelKey: 'nav.expenses',
        icon: Receipt,
        route: '/finance/expenses',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
      {
        id: 'finance-reports',
        labelKey: 'nav.reports',
        icon: BarChart3,
        route: '/finance/reports',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'intelligence',
    titleKey: 'nav.groupIntelligence',
    collapsible: true,
    items: [
      {
        id: 'intelligence-plan',
        labelKey: 'nav.smartInventory',
        icon: Sparkles,
        route: '/intelligence',
        allowedRoles: ['admin', 'staff', 'viewer'],
        shortcut: 'G A',
      },
      {
        id: 'intelligence-approvals',
        labelKey: 'nav.approvals',
        icon: ShieldCheck,
        route: '/intelligence/approvals',
        allowedRoles: ['admin', 'staff', 'viewer'],
      },
    ],
  },
  {
    id: 'system',
    titleKey: 'nav.groupSystem',
    collapsible: false,
    hideTitle: true,
    pinnedBottom: true,
    items: [
      {
        id: 'settings',
        labelKey: 'nav.settings',
        icon: Settings,
        route: '/settings',
        allowedRoles: ['admin', 'staff', 'viewer'],
        pinnedBottom: true,
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItemConfig[] = NAV_GROUPS.flatMap(g => g.items).filter(
  item => !item.planned
);

export const MOBILE_PRIMARY_TAB_PATHS = [
  '/dashboard',
  '/sales/new',
  '/purchases/new',
  '/inventory/items',
] as const;

const ROUTE_ROLE_OVERRIDES: Array<{ match: (path: string) => boolean; allowedRoles: readonly UserRole[] }> = [
  {
    match: p => p === '/inventory/items/new' || (p.startsWith('/inventory/items/') && p.endsWith('/edit')),
    allowedRoles: ['admin', 'staff'],
  },
  {
    match: p => p === '/owner/production-maintenance',
    allowedRoles: ['admin'],
  },
];

export function normalizeRole(role?: string | null): UserRole {
  if (role === 'admin' || role === 'staff' || role === 'viewer') return role;
  return 'viewer';
}

export function isNavItemVisible(item: NavItemConfig, role?: string | null): boolean {
  if (item.planned) return false;
  return item.allowedRoles.includes(normalizeRole(role));
}

export function isNavPathActive(currentPath: string, itemRoute: string): boolean {
  if (itemRoute === '/dashboard') {
    return currentPath === '/' || currentPath === '/dashboard';
  }
  return currentPath === itemRoute || currentPath.startsWith(`${itemRoute}/`);
}

export function getNavItemByRoute(currentPath: string): NavItemConfig | undefined {
  return ALL_NAV_ITEMS.find(item => isNavPathActive(currentPath, item.route));
}

export function getNavGroupForRoute(currentPath: string): NavGroupConfig | undefined {
  return NAV_GROUPS.find(group =>
    group.items.some(item => !item.planned && isNavPathActive(currentPath, item.route))
  );
}

export function isRouteAllowedForRole(currentPath: string, role?: string | null): boolean {
  const userRole = normalizeRole(role);
  const override = ROUTE_ROLE_OVERRIDES.find(rule => rule.match(currentPath));
  if (override) {
    return override.allowedRoles.includes(userRole);
  }
  const navItem = getNavItemByRoute(currentPath);
  if (navItem) {
    return navItem.allowedRoles.includes(userRole);
  }
  return true;
}

export interface BreadcrumbSegment {
  labelKey: MessageKey;
  route?: string;
}

/**
 * Canonical destination for a nav item.
 *
 * Approvals lives on the Intelligence page as a tab, so its nav entry carries a
 * friendly `/intelligence/approvals` path that the router rewrites to
 * `?tab=approvals`. Every link (sidebar, bottom sheet, command palette) goes
 * through here so there is one definition of "where approvals are".
 */
export function navItemHref(item: NavItemConfig): string {
  return item.route === '/intelligence/approvals' ? resolveLegacyRedirect(item.route) || item.route : item.route;
}

/** Canonical href for any known route string (falls back to the input). */
export function navItemHrefForRoute(route: string): string {
  const item = ALL_NAV_ITEMS.find(entry => entry.route === route);
  return item ? navItemHref(item) : route;
}

/** Whether a nav item should look selected for the current path. */
export function isNavItemActiveForPath(currentPath: string, item: NavItemConfig, search: string = ''): boolean {
  if (item.route === '/intelligence/approvals') {
    return isNavPathActive(currentPath, '/intelligence') && new URLSearchParams(search).get('tab') === 'approvals';
  }
  if (item.route === '/intelligence') {
    // The plan tab is the default: do not highlight "planning" while the
    // approvals tab is the one on screen.
    return isNavPathActive(currentPath, '/intelligence') && new URLSearchParams(search).get('tab') !== 'approvals';
  }
  return isNavPathActive(currentPath, item.route);
}

export function getBreadcrumbsForPath(currentPath: string): BreadcrumbSegment[] {
  if (currentPath === '/sales/new') {
    return [
      { labelKey: 'nav.groupSales' },
      { labelKey: 'nav.salesInvoices', route: '/sales/invoices' },
      { labelKey: 'topbar.newInvoiceAction' },
    ];
  }

  // /intelligence/approvals is a first-class destination but shares the
  // Intelligence page; without this it fell through to a bare "Dashboard" crumb.
  if (currentPath === '/intelligence/approvals') {
    return [
      { labelKey: 'nav.groupIntelligence' },
      { labelKey: 'nav.smartInventory', route: '/intelligence' },
      { labelKey: 'nav.approvals' },
    ];
  }

  const group = getNavGroupForRoute(currentPath);
  const item = getNavItemByRoute(currentPath);
  if (!item) {
    return [{ labelKey: 'nav.dashboard', route: '/dashboard' }];
  }
  const crumbs: BreadcrumbSegment[] = [];
  if (group && !group.hideTitle) {
    crumbs.push({ labelKey: group.titleKey });
  }
  crumbs.push({ labelKey: item.labelKey, route: item.route });

  if (currentPath === '/inventory/items/new') {
    crumbs.push({ labelKey: 'topbar.addProductAction' });
  }
  return crumbs;
}

/**
 * Permanent legacy URL redirects preserving query parameters.
 */
export function resolveLegacyRedirect(path: string, search: string = ''): string | null {
  const params = new URLSearchParams(search);
  const appendRemainingSearch = (targetBase: string, extra?: Record<string, string>) => {
    const nextParams = new URLSearchParams(params.toString());
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (!nextParams.has(k)) nextParams.set(k, v);
      }
    }
    const qs = nextParams.toString();
    return qs ? `${targetBase}?${qs}` : targetBase;
  };

  if (path === '/quick-sell' || path === '/stock-out' || path === '/invoices/new' || path === '/invoices/create') {
    return appendRemainingSearch('/sales/new');
  }
  if (path === '/stock-in') {
    return appendRemainingSearch('/purchases/new');
  }
  if (path === '/invoices') {
    const type = params.get('type');
    params.delete('type');
    if (type === 'purchase') return appendRemainingSearch('/purchases/invoices');
    if (type === 'payment') return appendRemainingSearch('/finance/treasury');
    return appendRemainingSearch('/sales/invoices');
  }
  if (path === '/smart-returns' || path === '/returns') {
    return appendRemainingSearch('/sales/returns');
  }
  if (path === '/inventory') {
    return appendRemainingSearch('/inventory/items');
  }
  if (path === '/inventory/new' || path === '/products/new') {
    return appendRemainingSearch('/inventory/items/new');
  }
  if (path.startsWith('/products/')) {
    const rest = path.slice('/products/'.length);
    return appendRemainingSearch(`/inventory/items/${rest}`);
  }
  if (path === '/movements') {
    return appendRemainingSearch('/inventory/movements');
  }
  if (path === '/inventory-audit' || path === '/audit') {
    return appendRemainingSearch('/inventory/stocktake');
  }
  if (path === '/parties') {
    const tab = params.get('tab');
    params.delete('tab');
    if (tab === 'suppliers') return appendRemainingSearch('/suppliers');
    if (tab === 'companies') return appendRemainingSearch('/suppliers', { tab: 'companies' });
    if (tab === 'accounts') return appendRemainingSearch('/finance/treasury');
    return appendRemainingSearch('/customers');
  }
  if (path === '/companies' || path === '/company' || path.startsWith('/companies/') || path.startsWith('/company/')) {
    const segments = path.split('/').filter(Boolean);
    const extra: Record<string, string> = { tab: 'companies' };
    if (segments[1]) extra.companyId = segments[1];
    return appendRemainingSearch('/suppliers', extra);
  }
  if (path === '/accounts' || path === '/payments') {
    return appendRemainingSearch('/finance/treasury');
  }
  if (path === '/profit-loss' || path === '/analytics') {
    return appendRemainingSearch('/finance/profit-loss');
  }
  if (path === '/agent') {
    return appendRemainingSearch('/intelligence', { tab: 'assistant' });
  }
  if (path === '/agent/approvals' || path === '/intelligence/approvals') {
    return appendRemainingSearch('/intelligence', { tab: 'approvals' });
  }
  if (path === '/team') {
    return appendRemainingSearch('/settings', { tab: 'users' });
  }

  return null;
}
