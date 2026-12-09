import React, { lazy, Suspense, useEffect, useState } from 'react';
import { InventoryProvider } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { getBreadcrumbsForPath, isRouteAllowedForRole, resolveLegacyRedirect } from '../../config/navigation';
import { BrandLogo } from '../brand/BrandLogo';
import { Skeleton } from '../ui';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { BottomNavigation } from './BottomNavigation';
import { FloatingIntelligence } from './FloatingIntelligence';
import { AiMentionProvider } from '../../context/AiMentionContext';

const DashboardPage = lazy(() => import('../../pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const InventoryPage = lazy(() => import('../../pages/InventoryPage').then(m => ({ default: m.InventoryPage })));
const ProductNewPage = lazy(() => import('../../pages/ProductNewPage').then(m => ({ default: m.ProductNewPage })));
const ProductDetailPage = lazy(() => import('../../pages/ProductDetailPage').then(m => ({ default: m.ProductDetailPage })));
const ProductEditPage = lazy(() => import('../../pages/ProductEditPage').then(m => ({ default: m.ProductEditPage })));
const StockInPage = lazy(() => import('../../pages/StockInPage').then(m => ({ default: m.StockInPage })));
const InvoicesPage = lazy(() => import('../../pages/InvoicesPage').then(m => ({ default: m.InvoicesPage })));
const InvoiceIntakePage = lazy(() => import('../../pages/InvoiceIntakePage').then(m => ({ default: m.InvoiceIntakePage })));
const RecipesPage = lazy(() => import('../../pages/RecipesPage').then(m => ({ default: m.RecipesPage })));
const MovementsPage = lazy(() => import('../../pages/MovementsPage').then(m => ({ default: m.MovementsPage })));
const SuppliersPage = lazy(() => import('../../pages/SuppliersPage').then(m => ({ default: m.SuppliersPage })));
const CustomersPage = lazy(() => import('../../pages/CustomersPage').then(m => ({ default: m.CustomersPage })));
const SettingsPage = lazy(() => import('../../pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const QuickSellPage = lazy(() => import('../../pages/QuickSellPage').then(m => ({ default: m.QuickSellPage })));
const SmartReturnsPage = lazy(() => import('../../pages/SmartReturnsPage').then(m => ({ default: m.SmartReturnsPage })));
const ProfitLossPage = lazy(() => import('../../pages/ProfitLossPage').then(m => ({ default: m.ProfitLossPage })));
const TreasuryPage = lazy(() => import('../../pages/TreasuryPage').then(m => ({ default: m.TreasuryPage })));
const ExpensesPage = lazy(() => import('../../pages/ExpensesPage').then(m => ({ default: m.ExpensesPage })));
const ReportsPage = lazy(() => import('../../pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const InventoryAuditPage = lazy(() => import('../../pages/InventoryAuditPage').then(m => ({ default: m.InventoryAuditPage })));
const MaintenancePage = lazy(() => import('../../pages/MaintenancePage').then(m => ({ default: m.MaintenancePage })));
const IntelligencePage = lazy(() => import('../../pages/IntelligencePage').then(m => ({ default: m.IntelligencePage })));

const AuthenticatedShellInner: React.FC = () => {
  const { path, search, navigate } = useRouter();
  const { currentUser } = useAuth();
  const { dir, t } = useLocale();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const legacyTarget = resolveLegacyRedirect(path, search);
  const roleAllowed = isRouteAllowedForRole(path, currentUser?.role);

  useEffect(() => {
    if (legacyTarget && legacyTarget !== `${path}${search}`) {
      navigate(legacyTarget, { replace: true });
      return;
    }
    if (!roleAllowed) {
      navigate('/dashboard', { replace: true });
    }
  }, [legacyTarget, roleAllowed, path, search, navigate]);

  const renderPage = () => {
    if (legacyTarget || !roleAllowed) {
      return (
        <div role="status" aria-label={t('shell.pageLoading')} className="space-y-6">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-56 w-full" />
        </div>
      );
    }

    if (path === '/' || path === '/dashboard') {
      return <DashboardPage />;
    }
    if (path === '/sales/new') {
      return <QuickSellPage />;
    }
    if (path === '/sales/invoices') {
      return <InvoicesPage presetType="stock_out" onNavigate={navigate} />;
    }
    if (path === '/sales/returns') {
      return <SmartReturnsPage />;
    }
    if (path === '/purchases/new') {
      return <StockInPage />;
    }
    if (path === '/purchases/invoices') {
      return <InvoicesPage presetType="purchase" onNavigate={navigate} />;
    }
    if (path === '/purchases/intake') {
      return <InvoiceIntakePage />;
    }
    if (path === '/recipes') {
      return <RecipesPage />;
    }
    if (path === '/inventory/items') {
      return <InventoryPage />;
    }
    if (path === '/inventory/items/new') {
      return <ProductNewPage />;
    }
    if (path.startsWith('/inventory/items/') && path.endsWith('/edit')) {
      return <ProductEditPage />;
    }
    if (path.startsWith('/inventory/items/')) {
      return <ProductDetailPage />;
    }
    if (path === '/inventory/movements') {
      return <MovementsPage />;
    }
    if (path === '/inventory/stocktake') {
      return <InventoryAuditPage />;
    }
    if (path === '/customers') {
      return <CustomersPage />;
    }
    if (path === '/suppliers') {
      return <SuppliersPage />;
    }
    if (path === '/finance/treasury') {
      return <TreasuryPage />;
    }
    if (path === '/finance/profit-loss') {
      return <ProfitLossPage />;
    }
    if (path === '/finance/expenses') {
      return <ExpensesPage />;
    }
    if (path === '/finance/reports' || path === '/reports' || path.startsWith('/reports/')) {
      return <ReportsPage />;
    }
    if (path === '/intelligence' || path.startsWith('/intelligence/')) {
      return <IntelligencePage />;
    }
    if (path === '/settings' || path.startsWith('/settings/')) {
      return <SettingsPage />;
    }
    if (path === '/owner/production-maintenance') {
      return <MaintenancePage />;
    }

    return <DashboardPage />;
  };

  return (
    <div className="min-h-screen bg-surface-page flex flex-row overflow-x-clip font-sans" dir={dir}>
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <Header onToggleSidebar={() => setIsSidebarOpen(prev => !prev)} />

        <main
          className="flex-1 p-4 md:p-8 pb-24 md:pb-12 max-w-7xl w-full mx-auto"
          data-ai-page="true"
          data-ai-title={t(getBreadcrumbsForPath(path).at(-1)?.labelKey || 'nav.dashboard')}
        >
          <Suspense
            fallback={
              <div role="status" aria-label={t('shell.pageLoading')} className="space-y-6">
                <Skeleton className="h-10 w-56" />
                <Skeleton className="h-56 w-full" />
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
      <FloatingIntelligence />
    </div>
  );
};

export const AuthenticatedShell: React.FC = () => (
  <InventoryProvider>
    <AiMentionProvider>
      <AuthenticatedShellInner />
    </AiMentionProvider>
  </InventoryProvider>
);

export default AuthenticatedShell;
