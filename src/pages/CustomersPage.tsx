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
  StatusDot,
} from '../components/ui';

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
  } = useInventory();
  const { t } = useLocale();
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
        header: 'العميل / المندوب',
        width: 220,
        stickyStart: true,
        accessorFn: a => a.partyName,
        cell: a => <span className="font-semibold text-text-heading">{a.partyName}</span>,
      },
      {
        id: 'type',
        header: 'النوع',
        width: 110,
        accessorFn: a => (a.partyType === 'delegate' ? 'مندوب' : 'عميل'),
      },
      {
        id: 'openInvoices',
        header: 'الفواتير المفتوحة',
        width: 120,
        numeric: true,
        accessorFn: a => a.openInvoicesCount,
        footerAggregate: 'sum',
      },
      {
        id: 'balance',
        header: 'صافي الرصيد · ج.م',
        width: 145,
        numeric: true,
        accessorFn: a => (a.paymentDataIncomplete ? 0 : a.netBalance),
        footerAggregate: 'sum',
        cell: a =>
          a.paymentDataIncomplete ? (
            <span className="text-text-muted">غير متاح</span>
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
        header: 'الحالة',
        width: 130,
        accessorFn: a =>
          a.netBalance > 0 ? 'مدين (لنا)' : a.netBalance < 0 ? 'دائن (له)' : 'خالص',
        cell: a => {
          if (a.netBalance > 0) return <StatusDot tone="warning" label="مدين (لنا)" />;
          if (a.netBalance < 0) return <StatusDot tone="info" label="دائن (له)" />;
          return <StatusDot tone="success" label="خالص" />;
        },
      },
    ],
    []
  );

  const tabs: Array<{ id: ClassificationFilter; label: string; count: number }> = [
    { id: 'all', label: 'الكل', count: counts.all },
    { id: 'owed_to_us', label: 'لنا عنده', count: counts.owed_to_us },
    { id: 'owed_by_us', label: 'له عندنا', count: counts.owed_by_us },
    { id: 'settled', label: 'خالص', count: counts.settled },
  ];

  const totalReceivables = useMemo(
    () => filtered.reduce((sum, a) => sum + (a.netBalance > 0 ? a.netBalance : 0), 0),
    [filtered]
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('customers.title')}
        subtitle={t('customers.subtitle')}
        icon={<Users className="size-5" />}
      />

      <DataGrid
        gridId="customers-list"
        rows={filtered}
        columns={columns}
        getRowId={a => a.key}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder="ابحث باسم العميل أو المندوب..."
        summaryText={`${filtered.length.toLocaleString('en-US')} حساب · مستحقات ${totalReceivables.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`}
        toolbarTabs={
          <>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClassification(tab.id)}
                className={`inline-flex h-[var(--density-control-height)] cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  classification === tab.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] tabular-nums opacity-80 ltr-isolate">{tab.count}</span>
              </button>
            ))}
          </>
        }
        rowActions={a => (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setStatementTarget({
                  partyKind: 'customer',
                  partyId: a.partyId,
                  partyName: a.partyName,
                })
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs font-medium text-text-body hover:bg-surface-muted"
            >
              <FileText className="size-3.5" />
              <span>{t('treasury.statement')}</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={() =>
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
                  })
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
              >
                <Receipt className="size-3.5" />
                <span>{getDocumentLabel('payment_receipt')}</span>
              </button>
            )}
          </div>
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
