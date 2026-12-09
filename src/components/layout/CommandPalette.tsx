import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Boxes, Clock, FileSpreadsheet, Search, Sparkles, Users, X } from 'lucide-react';
import { ALL_NAV_ITEMS, isNavItemVisible, navItemHrefForRoute, type NavItemConfig } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { useInventory } from '../../context/InventoryContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PaletteEntry {
  id: string;
  section: 'recent' | 'pages' | 'items' | 'invoices' | 'parties';
  label: string;
  subtitle?: string;
  shortcut?: string;
  route: string;
  icon: React.ReactNode;
}

const RECENT_STORAGE_PREFIX = 'hesabi_recent_routes_';

function readRecentRoutes(userId?: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${RECENT_STORAGE_PREFIX}${userId || 'anon'}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(v => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentRoute(route: string, userId?: string): void {
  if (typeof window === 'undefined' || !route.startsWith('/')) return;
  try {
    const key = `${RECENT_STORAGE_PREFIX}${userId || 'anon'}`;
    const existing = readRecentRoutes(userId).filter(r => r !== route);
    const next = [route, ...existing].slice(0, 6);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, onClose }) => {
  const { currentUser } = useAuth();
  const { products, stockOutInvoices, purchaseInvoices, companies, suppliers, delegates } =
    useInventory();
  const { dir, t } = useLocale();
  const { path, navigate } = useRouter();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    recordRecentRoute(path, currentUser?.id);
  }, [path, currentUser?.id]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const visibleNavItems = useMemo<NavItemConfig[]>(
    () => ALL_NAV_ITEMS.filter(item => isNavItemVisible(item, currentUser?.role)),
    [currentUser?.role]
  );

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const results: PaletteEntry[] = [];

    const assistantEntry: PaletteEntry = {
      id: 'page-assistant',
      section: 'pages',
      label: t('nav.agent'),
      shortcut: 'G A',
      route: '/intelligence',
      icon: <Sparkles className="size-4 text-text-muted" aria-hidden="true" />,
    };

    if (!q) {
      const recents = readRecentRoutes(currentUser?.id);
      for (const recentRoute of recents) {
        const navItem = visibleNavItems.find(item => item.route === recentRoute);
        if (navItem) {
          const Icon = navItem.icon;
          results.push({
            id: `recent-${navItem.id}`,
            section: 'recent',
            label: t(navItem.labelKey),
            shortcut: navItem.shortcut,
            route: navItem.route,
            icon: <Clock className="size-4 text-text-muted" aria-hidden="true" />,
          });
          void Icon;
        }
      }

      results.push(assistantEntry);
      for (const navItem of visibleNavItems) {
        const Icon = navItem.icon;
        results.push({
          id: `page-${navItem.id}`,
          section: 'pages',
          label: t(navItem.labelKey),
          shortcut: navItem.shortcut,
          route: navItem.route,
          icon: <Icon className="size-4 text-text-muted" aria-hidden="true" />,
        });
      }
      return results;
    }

    const assistantLabel = t('nav.agent');
    if (
      assistantLabel.toLowerCase().includes(q) ||
      'intelligence'.includes(q) ||
      'assistant'.includes(q)
    ) {
      results.push({ ...assistantEntry, icon: <Sparkles className="size-4 text-brand-600" aria-hidden="true" /> });
    }

    // Matching pages
    for (const navItem of visibleNavItems) {
      const label = t(navItem.labelKey);
      if (label.toLowerCase().includes(q) || navItem.route.toLowerCase().includes(q)) {
        const Icon = navItem.icon;
        results.push({
          id: `page-${navItem.id}`,
          section: 'pages',
          label,
          shortcut: navItem.shortcut,
          route: navItem.route,
          icon: <Icon className="size-4 text-brand-600" aria-hidden="true" />,
        });
      }
    }

    // Matching items
    let itemCount = 0;
    for (const prod of products) {
      if (itemCount >= 8) break;
      if (
        prod.name.toLowerCase().includes(q) ||
        prod.code?.toLowerCase().includes(q) ||
        prod.barcode?.toLowerCase().includes(q)
      ) {
        results.push({
          id: `item-${prod.id}`,
          section: 'items',
          label: prod.name,
          subtitle: `${prod.code || prod.barcode || ''} · ${prod.quantity} ${prod.unit || ''}`.trim(),
          route: `/inventory/items/${encodeURIComponent(prod.id)}`,
          icon: <Boxes className="size-4 text-text-muted" aria-hidden="true" />,
        });
        itemCount++;
      }
    }

    // Matching invoices
    let invCount = 0;
    for (const inv of stockOutInvoices) {
      if (invCount >= 5) break;
      if (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sinv-${inv.id}`,
          section: 'invoices',
          label: inv.invoiceNumber,
          subtitle: inv.customerName,
          route: `/sales/invoices?q=${encodeURIComponent(inv.invoiceNumber)}`,
          icon: <FileSpreadsheet className="size-4 text-text-muted" aria-hidden="true" />,
        });
        invCount++;
      }
    }
    for (const inv of purchaseInvoices) {
      if (invCount >= 8) break;
      if (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.supplierName.toLowerCase().includes(q)
      ) {
        results.push({
          id: `pinv-${inv.id}`,
          section: 'invoices',
          label: inv.invoiceNumber,
          subtitle: inv.supplierName,
          route: `/purchases/invoices?q=${encodeURIComponent(inv.invoiceNumber)}`,
          icon: <FileSpreadsheet className="size-4 text-text-muted" aria-hidden="true" />,
        });
        invCount++;
      }
    }

    // Matching parties
    let partyCount = 0;
    const customerNames = new Set<string>();
    for (const inv of stockOutInvoices) {
      if (partyCount >= 4) break;
      if (inv.customerName && !customerNames.has(inv.customerName) && inv.customerName.toLowerCase().includes(q)) {
        customerNames.add(inv.customerName);
        results.push({
          id: `cust-${inv.customerName}`,
          section: 'parties',
          label: inv.customerName,
          route: `/customers?q=${encodeURIComponent(inv.customerName)}`,
          icon: <Users className="size-4 text-text-muted" aria-hidden="true" />,
        });
        partyCount++;
      }
    }
    for (const comp of [...companies, ...suppliers, ...delegates]) {
      if (partyCount >= 8) break;
      if (comp.name.toLowerCase().includes(q)) {
        results.push({
          id: `sup-${comp.id}`,
          section: 'parties',
          label: comp.name,
          route: `/suppliers?q=${encodeURIComponent(comp.name)}`,
          icon: <Users className="size-4 text-text-muted" aria-hidden="true" />,
        });
        partyCount++;
      }
    }

    return results;
  }, [query, currentUser?.id, visibleNavItems, t, products, stockOutInvoices, purchaseInvoices, companies, suppliers, delegates]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (entry: PaletteEntry) => {
    onClose();
    // Go through the shared canonical href: an entry whose route is a friendly
    // alias (/intelligence/approvals) must land on the page it means, not on a
    // URL the shell then has to redirect.
    navigate(navItemHrefForRoute(entry.route));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (entries.length ? (prev + 1) % entries.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (entries.length ? (prev - 1 + entries.length) % entries.length : 0));
      return;
    }
    if (e.key === 'Enter' && entries[activeIndex]) {
      e.preventDefault();
      handleSelect(entries[activeIndex]);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const sectionTitle = (section: PaletteEntry['section']) => {
    if (section === 'recent') return t('palette.recent');
    if (section === 'pages') return t('palette.pages');
    if (section === 'items') return t('palette.items');
    if (section === 'invoices') return t('palette.invoices');
    return t('palette.parties');
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/40 p-4 pt-16"
      dir={dir}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('palette.title')}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-border-default bg-surface-card shadow-lg"
        onClick={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-border-default px-4 py-3">
          <Search className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            aria-label={t('palette.placeholder')}
            className="w-full bg-transparent text-base text-text-heading placeholder:text-text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
          >
            <X className="size-4" />
          </button>
        </div>

        <div ref={listRef} role="listbox" className="max-h-96 overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-text-muted">{t('palette.empty')}</div>
          ) : (
            entries.map((entry, idx) => {
              const prevSection = idx > 0 ? entries[idx - 1].section : null;
              const showHeader = entry.section !== prevSection;
              const active = idx === activeIndex;

              return (
                <React.Fragment key={entry.id}>
                  {showHeader && (
                    <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold text-text-muted first:pt-0.5">
                      {sectionTitle(entry.section)}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(entry)}
                    className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-[15px] transition-colors duration-150 ${
                      active
                        ? 'bg-brand-50 text-brand-700 font-semibold'
                        : 'text-text-body hover:bg-surface-muted'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="shrink-0">{entry.icon}</span>
                      <span className="truncate">{entry.label}</span>
                      {entry.subtitle && (
                        <span className="truncate text-xs font-normal text-text-muted">
                          {entry.subtitle}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-text-muted rtl-flip" aria-hidden="true" />
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
