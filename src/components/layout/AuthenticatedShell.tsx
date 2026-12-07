import React, { lazy, Suspense, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { InventoryProvider } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { BrandLogo } from '../brand/BrandLogo';
import { Button, Skeleton } from '../ui';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { BottomNavigation } from './BottomNavigation';
import { FloatingQuickCalculator } from '../calculator/FloatingQuickCalculator';

const DashboardPage = lazy(() => import('../../pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const InventoryPage = lazy(() => import('../../pages/InventoryPage').then(m => ({ default: m.InventoryPage })));
const ProductNewPage = lazy(() => import('../../pages/ProductNewPage').then(m => ({ default: m.ProductNewPage })));
const ProductDetailPage = lazy(() => import('../../pages/ProductDetailPage').then(m => ({ default: m.ProductDetailPage })));
const ProductEditPage = lazy(() => import('../../pages/ProductEditPage').then(m => ({ default: m.ProductEditPage })));
const StockInPage = lazy(() => import('../../pages/StockInPage').then(m => ({ default: m.StockInPage })));
const UnifiedInvoicePage = lazy(() => import('../../pages/UnifiedInvoicePage').then(m => ({ default: m.UnifiedInvoicePage })));
const InvoicesPage = lazy(() => import('../../pages/InvoicesPage').then(m => ({ default: m.InvoicesPage })));
const MovementsPage = lazy(() => import('../../pages/MovementsPage').then(m => ({ default: m.MovementsPage })));
const SuppliersPage = lazy(() => import('../../pages/SuppliersPage').then(m => ({ default: m.SuppliersPage })));
const SettingsPage = lazy(() => import('../../pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const CompaniesHubPage = lazy(() => import('../../pages/CompaniesHubPage').then(m => ({ default: m.CompaniesHubPage })));
const QuickSellPage = lazy(() => import('../../pages/QuickSellPage').then(m => ({ default: m.QuickSellPage })));
const SmartReturnsPage = lazy(() => import('../../pages/SmartReturnsPage').then(m => ({ default: m.SmartReturnsPage })));
const ProfitLossPage = lazy(() => import('../../pages/ProfitLossPage').then(m => ({ default: m.ProfitLossPage })));
const InventoryAuditPage = lazy(() => import('../../pages/InventoryAuditPage').then(m => ({ default: m.InventoryAuditPage })));
const AccountsPage = lazy(() => import('../../pages/AccountsPage').then(m => ({ default: m.AccountsPage })));
const MaintenancePage = lazy(() => import('../../pages/MaintenancePage').then(m => ({ default: m.MaintenancePage })));
const AgentPage = lazy(() => import('../../pages/AgentPage').then(m => ({ default: m.AgentPage })));
const IntelligencePage = lazy(() => import('../../pages/IntelligencePage').then(m => ({ default: m.IntelligencePage })));
const PartiesPage = lazy(() => import('../../pages/PartiesPage').then(m => ({ default: m.PartiesPage })));
const TeamPage = lazy(() => import('../../pages/TeamPage').then(m => ({ default: m.TeamPage })));

const AuthenticatedShellInner: React.FC = () => {
  const { path, navigate } = useRouter();
  const { currentUser } = useAuth();
  const { dir, t } = useLocale();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const renderPage = () => {
    if (currentUser?.role === 'viewer') {
      if (
        path === '/products/new' ||
        (path.startsWith('/products/') && path.endsWith('/edit')) ||
        path.startsWith('/stock-in') ||
        path.startsWith('/stock-out') ||
        path.startsWith('/quick-sell') ||
        path.startsWith('/smart-returns') ||
        path.startsWith('/returns')
      ) {
        return (
          <div className="bg-surface-card rounded-xl p-8 border border-border-default text-center max-w-lg mx-auto mt-12 shadow-sm animate-in fade-in">
            <div className="size-14 rounded-xl bg-warning-bg text-warning-text flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="size-7" />
            </div>
            <h2 className="text-xl font-bold text-text-heading mb-2">
              {t('shell.readOnlyTitle')}
            </h2>
            <p className="text-xs text-text-muted leading-relaxed mb-6">
              {t('shell.readOnlyDesc')}
            </p>
            <Button variant="primary" size="md" onClick={() => navigate('/inventory')}>
              {t('shell.backToInventory')}
            </Button>
          </div>
        );
      }
    }

    if (path === '/' || path === '/dashboard') {
      return <DashboardPage />;
    }

    if (path === '/parties' || path.startsWith('/parties/')) {
      return <PartiesPage />;
    }

    if (path === '/team') {
      return <TeamPage />;
    }

    if (path === '/agent' || path.startsWith('/agent/')) {
      return <AgentPage initialApprovals={path.startsWith('/agent/approvals')} />;
    }

    if (path === '/intelligence' || path.startsWith('/intelligence')) {
      return <IntelligencePage />;
    }

    if (path.startsWith('/companies') || path.startsWith('/company')) {
      return <CompaniesHubPage />;
    }

    if (path.startsWith('/invoices/new') || path.startsWith('/invoices/create')) {
      return <UnifiedInvoicePage />;
    }
    if (path.startsWith('/stock-out')) {
      return <UnifiedInvoicePage />;
    }
    if (path.startsWith('/quick-sell')) {
      return <QuickSellPage />;
    }

    if (path.startsWith('/smart-returns') || path.startsWith('/returns')) {
      return <SmartReturnsPage />;
    }

    if (path.startsWith('/profit-loss') || path.startsWith('/reports') || path.startsWith('/analytics')) {
      return <ProfitLossPage />;
    }
    if (path.startsWith('/accounts') || path.startsWith('/payments')) {
      return <AccountsPage />;
    }

    if (path === '/invoices') return <InvoicesPage onNavigate={navigate} />;
    if (path === '/inventory') {
      return <InventoryPage />;
    }
    if (path === '/products/new' || path === '/inventory/new') {
      return <ProductNewPage />;
    }
    if (path.startsWith('/products/') && path.endsWith('/edit')) {
      return <ProductEditPage />;
    }
    if (path.startsWith('/products/')) {
      return <ProductDetailPage />;
    }
    if (path.startsWith('/stock-in')) {
      return <StockInPage />;
    }
    if (path.startsWith('/inventory-audit') || path.startsWith('/audit')) {
      return <InventoryAuditPage />;
    }
    if (path.startsWith('/movements')) {
      return <MovementsPage />;
    }
    if (path.startsWith('/suppliers')) {
      return <SuppliersPage />;
    }
    if (path.startsWith('/settings')) {
      return <SettingsPage />;
    }
    if (path === '/owner/production-maintenance') {
      return currentUser?.role === 'admin' ? <MaintenancePage /> : (
        <div className="mx-auto mt-12 max-w-lg rounded-xl border border-danger/25 bg-surface-card p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto mb-4 size-10 text-danger" />
          <h2 className="text-lg font-bold text-text-heading">{t('shell.maintenanceDeniedTitle')}</h2>
          <p className="mt-2 text-sm text-text-muted">{t('shell.maintenanceDeniedDesc')}</p>
        </div>
      );
    }
    return <CompaniesHubPage />;
  };

  return (
    <div className="min-h-screen bg-surface-page flex flex-row overflow-x-hidden font-sans" dir={dir}>
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <Header onToggleSidebar={() => setIsSidebarOpen(prev => !prev)} />

        <main className="flex-1 p-3 md:p-5 lg:p-6 pb-24 md:pb-8 max-w-7xl w-full mx-auto">
          <Suspense
            fallback={
              <div role="status" aria-label={t('shell.pageLoading')} className="space-y-4">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-52 w-full" />
              </div>
            }
          >
            {renderPage()}
          </Suspense>
        </main>

        <footer className="mt-auto mb-16 md:mb-0 border-t border-border-default bg-surface-card px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 text-xs text-text-muted sm:flex-row">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <BrandLogo variant="light-bg" size="sm" showTagline={false} />
            </div>

            <div className="flex items-center gap-2">
              <span className="ltr-isolate">© 2026 Hesabi</span>
            </div>
          </div>
        </footer>
      </div>

      <BottomNavigation onOpenSidebar={() => setIsSidebarOpen(true)} />
      <FloatingQuickCalculator />
    </div>
  );
};

export const AuthenticatedShell: React.FC = () => (
  <InventoryProvider>
    <AuthenticatedShellInner />
  </InventoryProvider>
);

export default AuthenticatedShell;
