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
  /** Render without a heading; groups are separated by a thin divider. */
  hideTitle?: boolean;
  items: NavItemConfig[];
}

export const NAV_GROUPS: NavGroupConfig[] = [
  // Daily work, ordered by how often a store owner uses it.
  {
    id: 'daily',
    titleKey: 'nav.groupCore',
    collapsible: false,
    hideTitle: true,
    items: [
      { id: 'dashboard', path: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
      { id: 'quick-sell', path: '/quick-sell', labelKey: 'nav.quickSell', icon: ShoppingCart, hideForViewer: true },
      { id: 'stock-in', path: '/stock-in', labelKey: 'nav.stockIn', icon: PackagePlus, hideForViewer: true },
      { id: 'inventory', path: '/inventory', labelKey: 'nav.inventory', icon: Boxes, badgeKey: 'lowStock', badgeTone: 'danger' },
      { id: 'invoices', path: '/invoices', labelKey: 'nav.invoices', icon: FileText, badgeKey: 'returns', badgeTone: 'warning' },
    ],
  },
  {
    id: 'finance',
    titleKey: 'nav.groupFinance',
    collapsible: false,
    hideTitle: true,
    items: [
      { id: 'parties', path: '/parties', labelKey: 'nav.parties', icon: Users },
      { id: 'profit-loss', path: '/profit-loss', labelKey: 'nav.profitLoss', icon: TrendingUp },
    ],
  },
  {
    id: 'system',
    titleKey: 'nav.groupAdmin',
    collapsible: false,
    hideTitle: true,
    items: [
      { id: 'agent', path: '/agent', labelKey: 'nav.agent', icon: Bot },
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
