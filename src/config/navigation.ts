import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  Boxes,
  BrainCircuit,
  Building2,
  ClipboardCheck,
  FileText,
  History,
  LayoutDashboard,
  PackagePlus,
  RotateCcw,
  Settings,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  WalletCards,
} from 'lucide-react';
import type { MessageKey } from '../i18n/dictionary';

export interface NavItemConfig {
  id: string;
  path: string;
  labelKey: MessageKey;
  icon: LucideIcon;
  adminOnly?: boolean;
  hideForViewer?: boolean;
  badgeKey?: 'lowStock' | 'returns';
  badgeTone?: 'warning' | 'danger';
}

export interface NavGroupConfig {
  id: string;
  titleKey: MessageKey;
  collapsible?: boolean;
  items: NavItemConfig[];
}

export const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'core',
    titleKey: 'nav.groupCore',
    collapsible: false,
    items: [
      {
        id: 'dashboard',
        path: '/dashboard',
        labelKey: 'nav.dashboard',
        icon: LayoutDashboard,
      },
      {
        id: 'agent',
        path: '/agent',
        labelKey: 'nav.agent',
        icon: Bot,
      },
      {
        id: 'intelligence',
        path: '/intelligence',
        labelKey: 'nav.intelligence',
        icon: BrainCircuit,
      },
    ],
  },
  {
    id: 'sales',
    titleKey: 'nav.groupSales',
    collapsible: true,
    items: [
      {
        id: 'quick-sell',
        path: '/quick-sell',
        labelKey: 'nav.quickSell',
        icon: ShoppingCart,
        hideForViewer: true,
      },
      {
        id: 'invoices',
        path: '/invoices',
        labelKey: 'nav.invoices',
        icon: FileText,
      },
      {
        id: 'smart-returns',
        path: '/smart-returns',
        labelKey: 'nav.returns',
        icon: RotateCcw,
        hideForViewer: true,
        badgeKey: 'returns',
        badgeTone: 'warning',
      },
    ],
  },
  {
    id: 'inventory',
    titleKey: 'nav.groupInventory',
    collapsible: true,
    items: [
      {
        id: 'inventory',
        path: '/inventory',
        labelKey: 'nav.inventory',
        icon: Boxes,
        badgeKey: 'lowStock',
        badgeTone: 'danger',
      },
      {
        id: 'stock-in',
        path: '/stock-in',
        labelKey: 'nav.stockIn',
        icon: PackagePlus,
        hideForViewer: true,
      },
      {
        id: 'inventory-audit',
        path: '/inventory-audit',
        labelKey: 'nav.stockCount',
        icon: ClipboardCheck,
      },
      {
        id: 'movements',
        path: '/movements',
        labelKey: 'nav.movements',
        icon: History,
      },
      {
        id: 'companies',
        path: '/companies',
        labelKey: 'nav.companies',
        icon: Building2,
      },
      {
        id: 'suppliers',
        path: '/suppliers',
        labelKey: 'nav.suppliers',
        icon: Truck,
      },
    ],
  },
  {
    id: 'finance',
    titleKey: 'nav.groupFinance',
    collapsible: true,
    items: [
      {
        id: 'accounts',
        path: '/accounts',
        labelKey: 'nav.accounts',
        icon: WalletCards,
      },
      {
        id: 'profit-loss',
        path: '/profit-loss',
        labelKey: 'nav.profitLoss',
        icon: TrendingUp,
      },
    ],
  },
  {
    id: 'admin',
    titleKey: 'nav.groupAdmin',
    collapsible: true,
    items: [
      {
        id: 'team',
        path: '/team',
        labelKey: 'nav.team',
        icon: Users,
        adminOnly: true,
      },
      {
        id: 'settings',
        path: '/settings',
        labelKey: 'nav.settings',
        icon: Settings,
      },
    ],
  },
];

export const MOBILE_PRIMARY_TAB_PATHS = [
  '/dashboard',
  '/quick-sell',
  '/stock-in',
  '/inventory',
] as const;

export function isNavItemVisible(
  item: NavItemConfig,
  role?: string | null
): boolean {
  if (item.adminOnly && role !== 'admin') return false;
  if (item.hideForViewer && role === 'viewer') return false;
  return true;
}

export function isNavPathActive(currentPath: string, itemPath: string): boolean {
  if (itemPath === '/dashboard') {
    return currentPath === '/' || currentPath === '/dashboard';
  }
  return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}
