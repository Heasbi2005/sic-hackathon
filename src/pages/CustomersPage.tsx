import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Receipt, Users } from 'lucide-react';
import { PartyStatementDrawer, type StatementTarget } from '../components/payments/PartyStatementDrawer';
import { VoucherDrawer, type VoucherDrawerPreset } from '../components/payments/VoucherDrawer';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { normalizeRole } from '../config/navigation';
import { buildPartyAccounts } from '../utils/accounting';
import { getDocumentLabel } from '../domain/documentRegistry';
import { PartyAccountSummary } from '../types/inventory';
import {
  DataGrid,
  DataGridColumn,
  PageContainer,
  PageHeader,
  RowActionsMenu,
  StatusDot,
} from '../components/ui';
import { financePagesCopy } from '../i18n/financePagesCopy';

type ClassificationFilter = 'all' | 'owed_to_us' | 'owed_by_us' | 'settled';

export const CustomersPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    companies,
    suppliers,
    delegates,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    paymentVouchers,
    currency,
  } = useInventory();
  const { t, locale } = useLocale();
  const copy = useMemo(() => financePagesCopy(locale), [locale]);
  const { navigate, search } = useRouter();

  const [query, setQuery] = useState(
    () => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('q') || ''
  );
  const [classification, setClassification] = useState<ClassificationFilter>('all');
  const [statementTarget, setStatementTarget] = useState<StatementTarget | null>(null);
  const [voucherDrawer, setVoucherDrawer] = useState<{ open: boolean; preset: VoucherDrawerPreset | null }>({ open: false, preset: null });

  useEffect(() => {
    const q = new URLSearchParams(search).get('q');
    if (q !== null) setQuery(q);
  }, [search]);

  const customerAccounts = useMemo(() => {
    const all = buildPartyAccounts({
      companies,
      suppliers,
      delegates,
      purchaseInvoices,
      stockOutInvoices,
      returns,
      paymentVouchers,
    });
    return all.filter(a => a.partyType === 'customer' || a.partyType === 'delegate');
  }, [companies, suppliers, delegates, purchaseInvoices, stockOutInvoices, returns, paymentVouchers]);

  const counts = useMemo(
    () => ({
      all: customerAccounts.length,
      owed_to_us: customerAccounts.filter(a => a.classification === 'owed_to_us').length,
      owed_by_us: customerAccounts.filter(a => a.classification === 'owed_by_us').length,
      settled: customerAccounts.filter(a => a.classification === 'settled').length,
    }),
    [customerAccounts]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customerAccounts.filter(account => {
      if (classification !== 'all' && account.classification !== classification) return false;
      if (!q) return true;
      return (
        account.partyName.toLowerCase().includes(q) ||
        (account.partyId && account.partyId.toLowerCase().includes(q))
      );
    });
  }, [customerAccounts, classification, query]);

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';

  const columns = useMemo<Array<DataGridColumn<PartyAccountSummary>>>(
    () => [
      {
        id: 'name',
        header: copy.customers.colParty,
        width: 220,
        stickyStart: true,
        accessorFn: a => a.partyName,
        cell: a => <span className="font-semibold text-text-heading">{a.partyName}</span>,
      },
      {
        id: 'type',
        header: copy.customers.colType,
        width: 110,
        accessorFn: a =>
          a.partyType === 'delegate' ? copy.customers.typeDelegate : copy.customers.typeCustomer,
      },
      {
        id: 'openInvoices',
        header: copy.customers.colOpenInvoices,
        width: 120,
        numeric: true,
        accessorFn: a => a.openInvoicesCount,
        footerAggregate: 'sum',
      },
      {
        id: 'balance',
        header: copy.customers.colNetBalance(currency),
        width: 145,
        numeric: true,
        accessorFn: a => (a.paymentDataIncomplete ? 0 : a.netBalance),
        footerAggregate: 'sum',
        cell: a =>
          a.paymentDataIncomplete ? (
            <span className="text-text-muted">{copy.customers.notAvailable}</span>
          ) : (
            <span
              className={`font-semibold ${
                a.netBalance > 0
                  ? 'text-success-text'
                  : a.netBalance < 0
                    ? 'text-danger-text'
                    : 'text-text-muted'
              }`}
            >
              {Math.abs(a.netBalance).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          ),
      },
      {
        id: 'status',
        header: copy.customers.colStatus,
        width: 130,
        accessorFn: a =>
          a.netBalance > 0
            ? copy.customers.debtorUs
            : a.netBalance < 0
              ? copy.customers.creditorThem
              : copy.customers.settled,
        cell: a => {
          if (a.netBalance > 0) return <StatusDot tone="warning" label={copy.customers.debtorUs} />;
          if (a.netBalance < 0) return <StatusDot tone="info" label={copy.customers.creditorThem} />;
          return <StatusDot tone="success" label={copy.customers.settled} />;
        },
      },
    ],
    [copy, currency]
  );

  const tabs: Array<{ id: ClassificationFilter; label: string; count: number }> = [
    { id: 'all', label: copy.customers.tabAll, count: counts.all },
    { id: 'owed_to_us', label: copy.customers.tabOwedToUs, count: counts.owed_to_us },
    { id: 'owed_by_us', label: copy.customers.tabOwedByUs, count: counts.owed_by_us },
    { id: 'settled', label: copy.customers.settled, count: counts.settled },
  ];

  const totalReceivables = useMemo(
    () => filtered.reduce((sum, a) => sum + (a.netBalance > 0 ? a.netBalance : 0), 0),
    [filtered]
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('customers.title')}
      />

      <DataGrid
        gridId="customers-list"
        rows={filtered}
        columns={columns}
        getRowId={a => a.key}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={copy.customers.searchPlaceholder}
        summaryText={copy.customers.summary(
          filtered.length.toLocaleString('en-US'),
          totalReceivables.toLocaleString('en-US', { maximumFractionDigits: 2 }),
          currency
        )}
        toolbarTabs={
          <>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClassification(tab.id)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
                  classification === tab.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-xs tabular-nums opacity-80 ltr-isolate">{tab.count}</span>
              </button>
            ))}
          </>
        }
        rowActions={a => (
          <RowActionsMenu
            actions={[
              {
                label: t('treasury.statement'),
                icon: <FileText />,
                onSelect: () =>
                  setStatementTarget({
                    partyKind: 'customer',
                    partyId: a.partyId,
                    partyName: a.partyName,
                  }),
              },
              {
                label: getDocumentLabel('payment_receipt', locale),
                icon: <Receipt />,
                hidden: !canWrite,
                onSelect: () =>
                  setVoucherDrawer({
                    open: true,
                    preset: {
                      direction: a.netBalance >= 0 ? 'IN' : 'OUT',
                      partyKey: a.key,
                      partyType: a.partyType,
                      partyId: a.partyId,
                      partyName: a.partyName,
                      initialAmount: Math.abs(a.netBalance),
                    },
                  }),
              },
            ]}
          />
        )}
      />

      <PartyStatementDrawer
        target={statementTarget}
        onClose={() => setStatementTarget(null)}
      />
      <VoucherDrawer
        open={voucherDrawer.open}
        preset={voucherDrawer.preset}
        onClose={() => setVoucherDrawer({ open: false, preset: null })}
      />
    </PageContainer>
  );
};
