/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import {
  Truck,
  Plus,
  Phone,
  MapPin,
  User,
  ArrowDownLeft,
  X,
  Save,
  Download,
  AlertCircle,
  Building,
  CheckCircle2,
  Users,
  MessageCircle,
  Car,
  Briefcase,
  Search,
  Trash2,
  Edit2,
  FileText,
} from 'lucide-react';
import { PartyStatementDrawer, type StatementTarget } from '../components/payments/PartyStatementDrawer';
import { SalesDelegate } from '../types/inventory';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { DataGrid, DataGridColumn } from '../components/ui/DataGrid';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { normalizeRole } from '../config/navigation';
import { useLocale } from '../context/LocaleContext';
import { financePagesCopy } from '../i18n/financePagesCopy';

export const SuppliersPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    suppliers,
    addSupplier,
    deleteSupplier,
    companies,
    addCompany,
    deleteCompany,
    delegates,
    addDelegate,
    updateDelegate,
    deleteDelegate,
    showToast,
  } = useInventory();
  const { navigate, search } = useRouter();
  const { t, locale } = useLocale();
  const copy = useMemo(() => financePagesCopy(locale), [locale]);

  // Active Tab: 'delegates' (المناديب) or 'companies' (الشركات والمصانع)
  const [activeTab, setActiveTab] = useState<'delegates' | 'companies'>(() => {
    const tab = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('tab');
    return tab === 'companies' ? 'companies' : 'delegates';
  });

  // Search filter
  const [searchTerm, setSearchTerm] = useState(() => {
    return new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('q') || '';
  });

  useEffect(() => {
    const p = new URLSearchParams(search);
    const tab = p.get('tab');
    if (tab === 'companies' || tab === 'delegates') setActiveTab(tab);
    const q = p.get('q');
    if (q !== null) setSearchTerm(q);
  }, [search]);

  // Add/Edit Delegate Modal
  const [isDelegateModalOpen, setIsDelegateModalOpen] = useState(false);
  const [editingDelegateId, setEditingDelegateId] = useState<string | null>(null);
  const [delName, setDelName] = useState('');
  const [delPhone, setDelPhone] = useState('');
  const [delCompanyName, setDelCompanyName] = useState('');
  const [delRoute, setDelRoute] = useState('');
  const [delVehicle, setDelVehicle] = useState('');
  const [delNotes, setDelNotes] = useState('');
  const [isSubmittingDelegate, setIsSubmittingDelegate] = useState(false);
  const [delegateError, setDelegateError] = useState('');
  const [statementTarget, setStatementTarget] = useState<StatementTarget | null>(null);

  // Add Company / Supplier Modal
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [companyType, setCompanyType] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyCity, setCompanyCity] = useState('');
  const [companyCategory, setCompanyCategory] = useState('');
  const [companyNotes, setCompanyNotes] = useState('');
  const [isSubmittingCompany, setIsSubmittingCompany] = useState(false);

  // Open Delegate Add Modal
  const handleOpenAddDelegate = () => {
    setEditingDelegateId(null);
    setDelName('');
    setDelPhone('');
    setDelCompanyName(
      companies[0]?.name || suppliers[0]?.name || copy.suppliers.defaultDelegateCompany
    );
    setDelRoute(copy.suppliers.defaultDelegateRoute);
    setDelVehicle('');
    setDelNotes('');
    setDelegateError('');
    setIsDelegateModalOpen(true);
  };

  // Open Delegate Edit Modal
  const handleOpenEditDelegate = (del: SalesDelegate) => {
    setEditingDelegateId(del.id);
    setDelName(del.name);
    setDelPhone(del.phone);
    setDelCompanyName(del.companyName);
    setDelRoute(del.route || '');
    setDelVehicle(del.vehiclePlate || '');
    setDelNotes(del.notes || '');
    setDelegateError('');
    setIsDelegateModalOpen(true);
  };

  // Save Delegate
  const handleSaveDelegate = async (e: React.FormEvent) => {
    e.preventDefault();
    setDelegateError('');

    if (!delName.trim()) {
      setDelegateError(copy.suppliers.errNameRequired);
      return;
    }
    if (!delPhone.trim()) {
      setDelegateError(copy.suppliers.errPhoneRequired);
      return;
    }

    setIsSubmittingDelegate(true);
    try {
      if (editingDelegateId) {
        const res = await updateDelegate(editingDelegateId, {
          name: delName.trim(),
          phone: delPhone.trim(),
          companyName: delCompanyName.trim(),
          route: delRoute.trim() || undefined,
          vehiclePlate: delVehicle.trim() || undefined,
          notes: delNotes.trim() || undefined,
        });
        if (res.success) {
          setIsDelegateModalOpen(false);
        } else {
          setDelegateError(res.error || copy.suppliers.errUpdateFailed);
        }
      } else {
        const res = await addDelegate({
          name: delName.trim(),
          phone: delPhone.trim(),
          companyName: delCompanyName.trim(),
          route: delRoute.trim() || undefined,
          vehiclePlate: delVehicle.trim() || undefined,
          notes: delNotes.trim() || undefined,
          active: true,
        });
        if (res.success) {
          setIsDelegateModalOpen(false);
        } else {
          setDelegateError(res.error || copy.suppliers.errRegisterFailed);
        }
      }
    } finally {
      setIsSubmittingDelegate(false);
    }
  };

  // Delete states
  const [delegateToDelete, setDelegateToDelete] = useState<SalesDelegate | null>(null);
  const [isDeletingDelegate, setIsDeletingDelegate] = useState(false);
  const [companyToDelete, setCompanyToDelete] = useState<{ id?: string; name: string; isSupplierOnly?: boolean } | null>(null);
  const [isDeletingCompany, setIsDeletingCompany] = useState(false);

  // Confirm Delete Delegate
  const handleConfirmDeleteDelegate = async () => {
    if (!delegateToDelete) return;
    setIsDeletingDelegate(true);
    await deleteDelegate(delegateToDelete.id);
    setIsDeletingDelegate(false);
    setDelegateToDelete(null);
  };

  // Confirm Delete Company / Supplier
  const handleConfirmDeleteCompany = async () => {
    if (!companyToDelete) return;
    setIsDeletingCompany(true);
    if (companyToDelete.isSupplierOnly && companyToDelete.id) {
      await deleteSupplier(companyToDelete.id);
    } else if (companyToDelete.id) {
      await deleteCompany(companyToDelete.id);
    } else {
      const comp = companies.find(c => c.name === companyToDelete.name);
      if (comp) {
        await deleteCompany(comp.id);
      } else {
        const sup = suppliers.find(s => s.name === companyToDelete.name);
        if (sup) await deleteSupplier(sup.id);
      }
    }
    setIsDeletingCompany(false);
    setCompanyToDelete(null);
  };

  // Filtered Delegates
  const filteredDelegates = useMemo(() => {
    if (!searchTerm.trim()) return delegates;
    const term = searchTerm.toLowerCase();
    return delegates.filter(
      d =>
        d.name.toLowerCase().includes(term) ||
        d.companyName.toLowerCase().includes(term) ||
        d.phone.includes(term) ||
        (d.route && d.route.toLowerCase().includes(term))
    );
  }, [delegates, searchTerm]);

  // Filtered Companies
  const allCompaniesList = useMemo(() => {
    const list: Array<{ id: string; name: string; type: string; phone: string; city: string; notes?: string; isSupplierOnly?: boolean }> = [];
    companies.forEach(c => {
      list.push({
        id: c.id,
        name: c.name,
        type: c.type || copy.suppliers.fallbackRegisteredBrand,
        phone: copy.suppliers.fallbackHeadOffice,
        city: c.country || copy.suppliers.fallbackCountry,
        notes: c.notes,
        isSupplierOnly: false,
      });
    });
    suppliers.forEach(s => {
      if (!list.some(l => l.name.toLowerCase() === s.name.toLowerCase())) {
        list.push({
          id: s.id,
          name: s.name,
          type: copy.suppliers.fallbackApprovedSupplier,
          phone: s.phone,
          city: s.city,
          notes: s.notes,
          isSupplierOnly: true,
        });
      }
    });
    if (!searchTerm.trim()) return list;
    const term = searchTerm.toLowerCase();
    return list.filter(l => l.name.toLowerCase().includes(term) || l.city.toLowerCase().includes(term));
  }, [companies, suppliers, searchTerm, copy]);

  // Export Delegates CSV
  const handleExportDelegatesCSV = () => {
    const headers = copy.suppliers.csvHeaders;
    const rows = delegates.map(d => [
      `"${d.id}"`,
      `"${d.name.replace(/"/g, '""')}"`,
      `"${d.phone}"`,
      `"${d.companyName.replace(/"/g, '""')}"`,
      `"${(d.route || '').replace(/"/g, '""')}"`,
      `"${(d.vehiclePlate || '').replace(/"/g, '""')}"`,
      `"${(d.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      copy.suppliers.csvFilename(new Date().toISOString().slice(0, 10))
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(copy.suppliers.exportDelegatesOk);
  };

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';
  const isAdmin = currentUser?.role === 'admin';

  const delegateColumns = useMemo<Array<DataGridColumn<SalesDelegate>>>(
    () => [
      {
        id: 'name',
        header: copy.suppliers.colDelegate,
        width: 170,
        stickyStart: true,
        accessorFn: d => d.name,
        cell: d => <span className="font-semibold text-text-heading">{d.name}</span>,
      },
      {
        id: 'company',
        header: copy.suppliers.colCompany,
        width: 150,
        accessorFn: d => d.companyName,
      },
      {
        id: 'phone',
        header: copy.suppliers.colPhone,
        width: 130,
        accessorFn: d => d.phone,
        cell: d => <span className="ltr-isolate">{d.phone}</span>,
      },
      {
        id: 'route',
        header: copy.suppliers.colRoute,
        width: 150,
        accessorFn: d => d.route || '—',
      },
      {
        id: 'vehicle',
        header: copy.suppliers.colVehicle,
        width: 115,
        accessorFn: d => d.vehiclePlate || '—',
        cell: d => <span className="ltr-isolate">{d.vehiclePlate || '—'}</span>,
      },
      {
        id: 'notes',
        header: copy.suppliers.colNotes,
        width: 180,
        defaultHidden: true,
        accessorFn: d => d.notes || '—',
        cell: d => <span className="truncate text-text-muted">{d.notes || '—'}</span>,
      },
    ],
    [copy]
  );

  const companyColumns = useMemo<
    Array<
      DataGridColumn<{
        id: string;
        name: string;
        type: string;
        phone: string;
        city: string;
        notes?: string;
        isSupplierOnly?: boolean;
      }>
    >
  >(
    () => [
      {
        id: 'name',
        header: copy.suppliers.colCompanySupplier,
        width: 200,
        stickyStart: true,
        accessorFn: c => c.name,
        cell: c => <span className="font-semibold text-text-heading">{c.name}</span>,
      },
      {
        id: 'type',
        header: copy.suppliers.colType,
        width: 130,
        accessorFn: c => c.type,
      },
      {
        id: 'city',
        header: copy.suppliers.colCity,
        width: 140,
        accessorFn: c => c.city,
      },
      {
        id: 'phone',
        header: copy.suppliers.colPhone,
        width: 130,
        accessorFn: c => c.phone,
        cell: c => <span className="ltr-isolate">{c.phone}</span>,
      },
      {
        id: 'notes',
        header: copy.suppliers.colNotes,
        width: 200,
        accessorFn: c => c.notes || '—',
        cell: c => <span className="truncate text-text-muted">{c.notes || '—'}</span>,
      },
    ],
    [copy]
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('nav.suppliersAndReps')}
        tabs={[
          { id: 'delegates', label: t('suppliers.tabReps'), count: delegates.length },
          { id: 'companies', label: t('suppliers.tabCompanies'), count: allCompaniesList.length },
        ]}
        activeTab={activeTab}
        onTabChange={next => setActiveTab(next === 'companies' ? 'companies' : 'delegates')}
        primaryAction={
          canWrite ? (
            activeTab === 'delegates' ? (
              <Button
                variant="primary"
                size="md"
                onClick={handleOpenAddDelegate}
                icon={<Plus className="size-4" />}
              >
                {copy.suppliers.newDelegate}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsCompanyModalOpen(prev => !prev)}
                icon={<Plus className="size-4" />}
              >
                {copy.suppliers.newCompany}
              </Button>
            )
          ) : undefined
        }
        secondaryActions={[
          {
            id: 'excel',
            label: 'Excel',
            icon: <Download className="size-4 text-success-text" />,
            onClick: handleExportDelegatesCSV,
          },
        ]}
      />

      <QuickAddCompanyCard
        isOpen={isCompanyModalOpen}
        onClose={() => setIsCompanyModalOpen(false)}
        title={copy.suppliers.addCompanyTitle}
      />

      {activeTab === 'delegates' ? (
        <DataGrid
          gridId="suppliers-delegates"
          rows={filteredDelegates}
          columns={delegateColumns}
          getRowId={d => d.id}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={copy.suppliers.searchDelegates}
          summaryText={copy.suppliers.delegateCount(
            filteredDelegates.length.toLocaleString('en-US')
          )}
          rowActions={del => (
            <RowActionsMenu
              actions={[
                { label: copy.suppliers.actionCall, icon: <Phone />, onSelect: () => { window.location.href = `tel:${del.phone}`; } },
                { label: copy.suppliers.actionWhatsApp, icon: <MessageCircle />, onSelect: () => { window.open(`https://wa.me/2${del.phone.replace(/[^0-9]/g, '')}`, '_blank', 'noopener'); } },
                { label: copy.suppliers.actionReceiveGoods, icon: <ArrowDownLeft />, onSelect: () => navigate('/purchases/new'), hidden: !canWrite },
                { label: copy.suppliers.actionEdit, icon: <Edit2 />, onSelect: () => handleOpenEditDelegate(del), hidden: !isAdmin },
                { label: copy.suppliers.actionDeleteDelegate, icon: <Trash2 />, onSelect: () => setDelegateToDelete(del), danger: true, hidden: !isAdmin },
              ]}
            />
          )}
        />
      ) : (
        <DataGrid
          gridId="suppliers-companies"
          rows={allCompaniesList}
          columns={companyColumns}
          getRowId={(c, i) => c.id || String(i)}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={copy.suppliers.searchCompanies}
          summaryText={copy.suppliers.companyCount(allCompaniesList.length.toLocaleString('en-US'))}
          rowActions={comp => (
            <RowActionsMenu
              actions={[
                { label: t('treasury.statement'), icon: <FileText />, onSelect: () => setStatementTarget({ partyKind: 'supplier', partyId: comp.id, partyName: comp.name }) },
                { label: copy.suppliers.actionReceiveGoods, icon: <ArrowDownLeft />, onSelect: () => navigate(`/purchases/new?supplier=${encodeURIComponent(comp.id)}`), hidden: !canWrite },
                { label: copy.suppliers.actionDelete, icon: <Trash2 />, onSelect: () => setCompanyToDelete({ id: comp.id, name: comp.name, isSupplierOnly: comp.isSupplierOnly }), danger: true, hidden: !isAdmin },
              ]}
            />
          )}
        />
      )}

      {/* MODAL: ADD / EDIT DELEGATE */}
      <Dialog
        isOpen={isDelegateModalOpen}
        onClose={() => setIsDelegateModalOpen(false)}
        title={editingDelegateId ? copy.suppliers.editDelegate : copy.suppliers.registerDelegate}
        size="md"
      >
        <form onSubmit={handleSaveDelegate} className="space-y-4">
          {delegateError && (
            <div className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm font-medium text-danger-text">
              <AlertCircle className="size-4 shrink-0" />
              <span>{delegateError}</span>
            </div>
          )}

          <Input
            label={copy.suppliers.labelDelegateName}
            type="text"
            required
            value={delName}
            onChange={e => setDelName(e.target.value)}
          />

          <Input
            label={copy.suppliers.labelPhone}
            type="text"
            required
            value={delPhone}
            onChange={e => setDelPhone(e.target.value)}
            dir="ltr"
          />

          <div>
            <Input
              label={copy.suppliers.labelCompany}
              type="text"
              required
              list="companies-datalist"
              value={delCompanyName}
              onChange={e => setDelCompanyName(e.target.value)}
            />
            <datalist id="companies-datalist">
              {companies.map(c => (
                <option key={c.id} value={c.name} />
              ))}
              {suppliers.map(s => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={copy.suppliers.labelRoute}
              type="text"
              value={delRoute}
              onChange={e => setDelRoute(e.target.value)}
            />
            <Input
              label={copy.suppliers.labelVehicle}
              type="text"
              value={delVehicle}
              onChange={e => setDelVehicle(e.target.value)}
            />
          </div>

          <Input
            label={copy.suppliers.colNotes}
            type="text"
            value={delNotes}
            onChange={e => setDelNotes(e.target.value)}
          />

          <div className="flex flex-col-reverse items-stretch justify-end gap-2 border-t border-border-default pt-4 sm:flex-row sm:items-center">
            <Button type="button" variant="ghost" size="md" onClick={() => setIsDelegateModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" size="md" isLoading={isSubmittingDelegate} icon={<Save className="size-4" />}>
              {isSubmittingDelegate ? copy.suppliers.saving : t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Confirm Delete Delegate Modal */}
      {delegateToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(delegateToDelete)}
          onClose={() => setDelegateToDelete(null)}
          onConfirm={handleConfirmDeleteDelegate}
          title={copy.suppliers.confirmDeleteDelegate}
          itemName={`${delegateToDelete.name} (${delegateToDelete.companyName})`}
          itemTypeLabel={copy.suppliers.delegateTypeLabel}
          description={copy.suppliers.deleteDelegateDesc(
            delegateToDelete.name,
            delegateToDelete.companyName
          )}
          isLoading={isDeletingDelegate}
        />
      )}

      {/* Confirm Delete Company Modal */}
      {companyToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(companyToDelete)}
          onClose={() => setCompanyToDelete(null)}
          onConfirm={handleConfirmDeleteCompany}
          title={copy.suppliers.confirmDeleteCompany}
          itemName={companyToDelete.name}
          itemTypeLabel={copy.suppliers.companyTypeLabel}
          description={copy.suppliers.deleteCompanyDesc(companyToDelete.name)}
          isLoading={isDeletingCompany}
        />
      )}

      <PartyStatementDrawer
        target={statementTarget}
        onClose={() => setStatementTarget(null)}
      />
    </PageContainer>
  );
};
