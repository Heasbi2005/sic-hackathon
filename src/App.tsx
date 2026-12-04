/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, lazy, Suspense } from 'react';
import { InventoryProvider, useInventory } from './context/InventoryContext';
import { LocaleProvider, useLocale } from './context/LocaleContext';
import { RouterProvider, useRouter } from './router/Router';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { BottomNavigation } from './components/layout/BottomNavigation';
import { NotificationToast } from './components/common/NotificationToast';

// Dedicated Pages
const LoginPage = lazy(() => import('./pages/LoginPage').then(module => ({default: module.LoginPage})));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(module => ({default: module.DashboardPage})));
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(module => ({default: module.InventoryPage})));
const ProductNewPage = lazy(() => import('./pages/ProductNewPage').then(module => ({default: module.ProductNewPage})));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage').then(module => ({default: module.ProductDetailPage})));
const ProductEditPage = lazy(() => import('./pages/ProductEditPage').then(module => ({default: module.ProductEditPage})));
const StockInPage = lazy(() => import('./pages/StockInPage').then(module => ({default: module.StockInPage})));
const UnifiedInvoicePage = lazy(() => import('./pages/UnifiedInvoicePage').then(module => ({default: module.UnifiedInvoicePage})));
const InvoicesPage = lazy(() => import('./pages/InvoicesPage').then(module => ({default: module.InvoicesPage})));
const MovementsPage = lazy(() => import('./pages/MovementsPage').then(module => ({default: module.MovementsPage})));
const SuppliersPage = lazy(() => import('./pages/SuppliersPage').then(module => ({default: module.SuppliersPage})));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(module => ({default: module.SettingsPage})));
const CompaniesHubPage = lazy(() => import('./pages/CompaniesHubPage').then(module => ({default: module.CompaniesHubPage})));
const QuickSellPage = lazy(() => import('./pages/QuickSellPage').then(module => ({default: module.QuickSellPage})));
const SmartReturnsPage = lazy(() => import('./pages/SmartReturnsPage').then(module => ({default: module.SmartReturnsPage})));
const ProfitLossPage = lazy(() => import('./pages/ProfitLossPage').then(module => ({default: module.ProfitLossPage})));
const InventoryAuditPage = lazy(() => import('./pages/InventoryAuditPage').then(module => ({default: module.InventoryAuditPage})));
const AccountsPage = lazy(() => import('./pages/AccountsPage').then(module => ({default: module.AccountsPage})));
const MaintenancePage = lazy(() => import('./pages/MaintenancePage').then(module => ({default: module.MaintenancePage})));
const AgentPage = lazy(() => import('./pages/AgentPage').then(module => ({default: module.AgentPage})));
import { FloatingQuickCalculator } from './components/calculator/FloatingQuickCalculator';
import { BrandLogo } from './components/brand/BrandLogo';
import { Button, Skeleton, Spinner } from './components/ui';
import { brandConfig } from './config/brand';
import { ShieldAlert } from 'lucide-react';

const AppRouter: React.FC = () => {
  const { path, navigate, params } = useRouter();
  const { currentUser, isLoading } = useInventory();
  const { locale, dir, t } = useLocale();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Auth Protection: If user not logged in and not on /login, redirect to /login
  useEffect(() => {
    if (!isLoading && !currentUser && path !== '/login') {
      navigate('/login');
    }
    if (!isLoading && currentUser && path === '/login') {
      navigate('/dashboard');
    }
  }, [currentUser, isLoading, path]);

  // Loading state
  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface-page flex items-center justify-center" dir={dir}>
        <div className="text-center p-6 flex flex-col items-center gap-4">
          <Spinner size="lg" tone="brand" label={t('app.loading', 'جاري تحميل منصة المخازن...')} />
          <p className="text-sm font-bold text-text-heading">
            {t('app.loading', 'جاري تحميل منصة المخازن...')}
          </p>
        </div>
      </div>
    );
  }

  // Login Page View (Full Screen, no sidebar/header)
  if (path === '/login' || (!currentUser && !isLoading)) {
    return (
      <>
        <Suspense fallback={<div role="status" className="p-6 text-center">جارٍ تحميل صفحة الدخول...</div>}><LoginPage /></Suspense>
        <NotificationToast />
      </>
    );
  }

  // Route Resolver
  const renderPage = () => {
    // Restrict write routes for viewers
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
              صلاحية قراءة فقط
            </h2>
            <p className="text-xs text-text-muted leading-relaxed mb-6">
              حسابك الحالي مسجل بصلاحية «مشاهد»، ولا يملك صلاحية إضافة أصناف جديدة أو استلام أو صرف شحنات أو تعديل بيانات المستودع.
            </p>
            <Button variant="primary" size="md" onClick={() => navigate('/inventory')}>
              الرجوع إلى استعراض المخزون
            </Button>
          </div>
        );
      }
    }

    // 1. Core Dashboard
    if (path === '/' || path === '/dashboard') {
      return <DashboardPage />;
    }

    // 1.5 AI Agent (read-only for viewers; writes gated server-side)
    if (path === '/agent' || path.startsWith('/agent/')) {
      return <AgentPage initialApprovals={path.startsWith('/agent/approvals')} />;
    }

    // 2. Core Pillar 1: 🏢 Companies & Stock Hub
    if (path.startsWith('/companies') || path.startsWith('/company')) {
      return <CompaniesHubPage />;
    }

    // 2. Core Pillar 2: 🛒 Quick Sell & Stock Out Invoices
    if (path.startsWith('/invoices/new') || path.startsWith('/invoices/create')) {
      return <UnifiedInvoicePage />;
    }
    if (path.startsWith('/stock-out')) {
      return <UnifiedInvoicePage />;
    }
    if (path.startsWith('/quick-sell')) {
      return <QuickSellPage />;
    }

    // 3. Core Pillar 3: 🔄 Smart Returns
    if (path.startsWith('/smart-returns') || path.startsWith('/returns')) {
      return <SmartReturnsPage />;
    }

    // 4. Core Pillar 4: 💰 Profit & Loss Ledger
    if (path.startsWith('/profit-loss') || path.startsWith('/reports') || path.startsWith('/analytics')) {
      return <ProfitLossPage />;
    }
    if (path.startsWith('/accounts') || path.startsWith('/payments')) {
      return <AccountsPage />;
    }

    // General Catalog & Inventory Pages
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
          <h2 className="text-lg font-bold text-text-heading">غير مصرح بفتح صفحة الصيانة</h2>
          <p className="mt-2 text-sm text-text-muted">الصفحة متاحة لحساب المالك المدير فقط.</p>
        </div>
      );
    }
    return <CompaniesHubPage />;
  };

  return (
    <div className="min-h-screen bg-surface-page flex flex-row overflow-x-hidden font-sans" dir={dir}>
      {/* 1. Sidebar on Right (RTL) */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* 2. Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        <Header onToggleSidebar={() => setIsSidebarOpen(prev => !prev)} />

        <main className="flex-1 p-3 md:p-4 lg:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Suspense
            fallback={
              <div role="status" aria-label="جارٍ تحميل الصفحة" className="space-y-4">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-52 w-full" />
              </div>
            }
          >
            {renderPage()}
          </Suspense>
        </main>

        {/* Compact global footer */}
        <footer className="mt-auto mb-16 lg:mb-0 border-t border-border-default bg-surface-card px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 text-xs text-text-muted sm:flex-row">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <BrandLogo variant="light-bg" size="sm" showTagline={false} />
              <span className="text-border-strong">•</span>
              <span>{brandConfig.owner[locale]}</span>
            </div>

            <div className="flex items-center gap-2">
              <span>{brandConfig.vendor[locale]}</span>
              <span className="text-border-strong">•</span>
              <span className="ltr-isolate">© 2026</span>
            </div>
          </div>
        </footer>
      </div>

      {/* 3. Mobile Bottom Navigation */}
      <BottomNavigation onOpenSidebar={() => setIsSidebarOpen(true)} />

      {/* 4. Global Quick Calculator Widget */}
      <FloatingQuickCalculator />

      {/* 5. Global Notification Toast */}
      <NotificationToast />
    </div>
  );
};

export default function App() {
  return (
    <LocaleProvider>
      <RouterProvider>
        <InventoryProvider>
          <AppRouter />
        </InventoryProvider>
      </RouterProvider>
    </LocaleProvider>
  );
}
