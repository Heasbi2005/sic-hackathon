import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  Boxes,
  FileText,
  LayoutDashboard,
  PackagePlus,
  Settings,
  ShoppingCart,
  TrendingUp,
  Users,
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
      { id: 'dashboard', path: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
      { id: 'agent', path: '/agent', labelKey: 'nav.agent', icon: Bot },
    ],
  },
  {
    id: 'sales',
    titleKey: 'nav.groupSales',
    collapsible: false,
    items: [
      { id: 'quick-sell', path: '/quick-sell', labelKey: 'nav.quickSell', icon: ShoppingCart, hideForViewer: true },
      { id: 'invoices', path: '/invoices', labelKey: 'nav.invoices', icon: FileText, badgeKey: 'returns', badgeTone: 'warning' },
    ],
  },
  {
    id: 'inventory',
    titleKey: 'nav.groupInventory',
    collapsible: false,
    items: [
      { id: 'inventory', path: '/inventory', labelKey: 'nav.inventory', icon: Boxes, badgeKey: 'lowStock', badgeTone: 'danger' },
      { id: 'stock-in', path: '/stock-in', labelKey: 'nav.stockIn', icon: PackagePlus, hideForViewer: true },
    ],
  },
  {
    id: 'finance',
    titleKey: 'nav.groupFinance',
    collapsible: false,
    items: [
      { id: 'parties', path: '/parties', labelKey: 'nav.parties', icon: Users },
      { id: 'profit-loss', path: '/profit-loss', labelKey: 'nav.profitLoss', icon: TrendingUp },
    ],
  },
  {
    id: 'admin',
    titleKey: 'nav.groupAdmin',
    collapsible: false,
    items: [
      { id: 'settings', path: '/settings', labelKey: 'nav.settings', icon: Settings },
    ],
  },
];

/**
 * Pages removed from the main menu to keep it simple for store owners.
 * They stay reachable from buttons inside related pages:
 * - /intelligence      → Dashboard header
 * - /smart-returns     → Invoices header
 * - /inventory-audit   → Inventory header
 * - /movements         → Inventory header
 * - /suppliers, /companies, /accounts → tabs inside /parties
 * - /team              → Settings header
 */
export const PARENT_NAV_PATH: Record<string, string> = {
  '/intelligence': '/dashboard',
  '/smart-returns': '/invoices',
  '/returns': '/invoices',
  '/inventory-audit': '/inventory',
  '/audit': '/inventory',
  '/movements': '/inventory',
  '/products': '/inventory',
  '/suppliers': '/parties',
  '/companies': '/parties',
  '/company': '/parties',
  '/accounts': '/parties',
  '/payments': '/parties',
  '/team': '/settings',
};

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
  if (currentPath === itemPath || currentPath.startsWith(`${itemPath}/`)) return true;
  const parent = Object.entries(PARENT_NAV_PATH).find(
    ([child]) => currentPath === child || currentPath.startsWith(`${child}/`)
  )?.[1];
  return parent === itemPath;
}
