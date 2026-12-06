import React, { lazy, Suspense } from 'react';
import { Building2, Truck, WalletCards } from 'lucide-react';
import { useRouter } from '../router/Router';
import { useLocale } from '../context/LocaleContext';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Skeleton } from '../components/ui';

const SuppliersPage = lazy(() => import('./SuppliersPage').then(m => ({ default: m.SuppliersPage })));
const CompaniesHubPage = lazy(() => import('./CompaniesHubPage').then(m => ({ default: m.CompaniesHubPage })));
const AccountsPage = lazy(() => import('./AccountsPage').then(m => ({ default: m.AccountsPage })));

type PartiesTab = 'suppliers' | 'companies' | 'accounts';
const TABS: PartiesTab[] = ['suppliers', 'companies', 'accounts'];

/**
 * One menu entry for everyone the store deals with money-wise:
 * suppliers, companies, and the treasury / customer balances.
 */
export const PartiesPage: React.FC = () => {
  const { search, navigate } = useRouter();
  const { isRtl } = useLocale();
  const requested = new URLSearchParams(search).get('tab') as PartiesTab | null;
  const tab: PartiesTab = requested && TABS.includes(requested) ? requested : 'suppliers';

  const labels: Record<PartiesTab, string> = isRtl
    ? { suppliers: 'الموردين', companies: 'الشركات', accounts: 'الخزينة وأرصدة العملاء' }
    : { suppliers: 'Suppliers', companies: 'Companies', accounts: 'Treasury & balances' };

  return (
    <div className="space-y-4">
      <SegmentedControl<PartiesTab>
        ariaLabel={isRtl ? 'العملاء والموردين' : 'Customers & suppliers'}
        value={tab}
        onChange={next => navigate(`/parties?tab=${next}`)}
        className="max-w-2xl"
        options={[
          { value: 'suppliers', label: labels.suppliers, icon: <Truck className="size-4" /> },
          { value: 'companies', label: labels.companies, icon: <Building2 className="size-4" /> },
          { value: 'accounts', label: labels.accounts, icon: <WalletCards className="size-4" /> },
        ]}
      />
      <Suspense fallback={<Skeleton className="h-52 w-full" />}>
        {tab === 'suppliers' && <SuppliersPage />}
        {tab === 'companies' && <CompaniesHubPage />}
        {tab === 'accounts' && <AccountsPage />}
      </Suspense>
    </div>
  );
};
