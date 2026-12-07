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
import { Button } from '../components/ui/Button';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { normalizeRole } from '../config/navigation';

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
  const [companyType, setCompanyType] = useState('مصنع وموزع رئيسي');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyCity, setCompanyCity] = useState('القاهرة (المنطقة الصناعية)');
  const [companyCategory, setCompanyCategory] = useState('سلع استهلاكية ومقرمشات');
  const [companyNotes, setCompanyNotes] = useState('شركة معتمدة لتوريد المنتجات الغذائية');
  const [isSubmittingCompany, setIsSubmittingCompany] = useState(false);

  // Open Delegate Add Modal
  const handleOpenAddDelegate = () => {
    setEditingDelegateId(null);
    setDelName('');
    setDelPhone('');
    setDelCompanyName(companies[0]?.name || suppliers[0]?.name || 'شركة إيديتا للصناعات الغذائية');
    setDelRoute('خط توزيع مخازن التجزئة والجملة');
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
      setDelegateError('اسم المندوب مطلوب');
      return;
    }
    if (!delPhone.trim()) {
      setDelegateError('رقم هاتف المندوب مطلوب للتواصل');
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
          setDelegateError(res.error || 'فشل تحديث بيانات المندوب');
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
          setDelegateError(res.error || 'فشل تسجيل المندوب');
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
        type: c.type || 'ماركة مسجلة',
        phone: 'المركز الرئيسي',
        city: c.country || 'مصر',
        notes: c.notes,
        isSupplierOnly: false,
      });
    });
    suppliers.forEach(s => {
      if (!list.some(l => l.name.toLowerCase() === s.name.toLowerCase())) {
        list.push({
          id: s.id,
          name: s.name,
          type: 'مورد معتمد',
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
  }, [companies, suppliers, searchTerm]);

  // Export Delegates CSV
  const handleExportDelegatesCSV = () => {
    const headers = ['معرف المندوب', 'اسم المندوب', 'رقم الهاتف', 'الشركة التابع لها', 'خط السير / المنطقة', 'رقم السيارة', 'ملاحظات'];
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
    link.setAttribute('download', `دليل_المناديب_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('تم تصدير دليل المناديب بنجاح');
  };

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';
  const isAdmin = currentUser?.role === 'admin';

  const delegateColumns = useMemo<Array<DataGridColumn<SalesDelegate>>>(
    () => [
      {
        id: 'name',
        header: 'المندوب',
        width: 170,
        stickyStart: true,
        accessorFn: d => d.name,
        cell: d => <span className="font-semibold text-text-heading">{d.name}</span>,
      },
      {
        id: 'company',
        header: 'الشركة',
        width: 150,
        accessorFn: d => d.companyName,
      },
      {
        id: 'phone',
        header: 'الهاتف',
        width: 130,
        accessorFn: d => d.phone,
        cell: d => <span className="ltr-isolate">{d.phone}</span>,
      },
      {
        id: 'route',
        header: 'خط السير',
        width: 150,
        accessorFn: d => d.route || '—',
      },
      {
        id: 'vehicle',
        header: 'السيارة',
        width: 115,
        accessorFn: d => d.vehiclePlate || '—',
        cell: d => <span className="ltr-isolate">{d.vehiclePlate || '—'}</span>,
      },
      {
        id: 'notes',
        header: 'ملاحظات',
        width: 180,
        accessorFn: d => d.notes || '—',
        cell: d => <span className="truncate text-text-muted">{d.notes || '—'}</span>,
      },
    ],
    []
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
        header: 'الشركة / المورد',
        width: 200,
        stickyStart: true,
        accessorFn: c => c.name,
        cell: c => <span className="font-semibold text-text-heading">{c.name}</span>,
      },
      {
        id: 'type',
        header: 'النوع',
        width: 130,
        accessorFn: c => c.type,
      },
      {
        id: 'city',
        header: 'المدينة',
        width: 140,
        accessorFn: c => c.city,
      },
      {
        id: 'phone',
        header: 'الهاتف',
        width: 130,
        accessorFn: c => c.phone,
        cell: c => <span className="ltr-isolate">{c.phone}</span>,
      },
      {
        id: 'notes',
        header: 'ملاحظات',
        width: 200,
        accessorFn: c => c.notes || '—',
        cell: c => <span className="truncate text-text-muted">{c.notes || '—'}</span>,
      },
    ],
    []
  );

  return (
    <PageContainer>
      <PageHeader
        title="الموردين والمناديب"
        icon={<Truck className="size-5" />}
        tabs={[
          { id: 'delegates', label: 'المناديب', count: delegates.length },
          { id: 'companies', label: 'الشركات والمصانع', count: allCompaniesList.length },
        ]}
        activeTab={activeTab}
        onTabChange={next => setActiveTab(next === 'companies' ? 'companies' : 'delegates')}
        primaryAction={
          canWrite ? (
            activeTab === 'delegates' ? (
              <Button
                variant="primary"
                size="sm"
                onClick={handleOpenAddDelegate}
                icon={<Plus className="size-4" />}
              >
                مندوب جديد
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsCompanyModalOpen(prev => !prev)}
                icon={<Plus className="size-4" />}
              >
                شركة / مورد جديد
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
        title="إضافة شركة توريد أو مصنع جديد"
      />

      {activeTab === 'delegates' ? (
        <DataGrid
          gridId="suppliers-delegates"
          rows={filteredDelegates}
          columns={delegateColumns}
          getRowId={d => d.id}
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="ابحث باسم المندوب، الشركة، الهاتف..."
          summaryText={`${filteredDelegates.length.toLocaleString('en-US')} مندوب`}
          rowActions={del => (
            <RowActionsMenu
              actions={[
                { label: 'اتصال', icon: <Phone />, onSelect: () => { window.location.href = `tel:${del.phone}`; } },
                { label: 'واتساب', icon: <MessageCircle />, onSelect: () => { window.open(`https://wa.me/2${del.phone.replace(/[^0-9]/g, '')}`, '_blank', 'noopener'); } },
                { label: 'استلام بضاعة', icon: <ArrowDownLeft />, onSelect: () => navigate('/purchases/new'), hidden: !canWrite },
                { label: 'تعديل البيانات', icon: <Edit2 />, onSelect: () => handleOpenEditDelegate(del), hidden: !isAdmin },
                { label: 'حذف المندوب', icon: <Trash2 />, onSelect: () => setDelegateToDelete(del), danger: true, hidden: !isAdmin },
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
          searchPlaceholder="ابحث باسم الشركة أو المدينة..."
          summaryText={`${allCompaniesList.length.toLocaleString('en-US')} شركة / مورد`}
          rowActions={comp => (
            <RowActionsMenu
              actions={[
                { label: 'كشف حساب', icon: <FileText />, onSelect: () => setStatementTarget({ partyKind: 'supplier', partyId: comp.id, partyName: comp.name }) },
                { label: 'استلام بضاعة', icon: <ArrowDownLeft />, onSelect: () => navigate(`/purchases/new?supplier=${encodeURIComponent(comp.id)}`), hidden: !canWrite },
                { label: 'حذف', icon: <Trash2 />, onSelect: () => setCompanyToDelete({ id: comp.id, name: comp.name, isSupplierOnly: comp.isSupplierOnly }), danger: true, hidden: !isAdmin },
              ]}
            />
          )}
        />
      )}

      {/* MODAL: ADD / EDIT DELEGATE */}
      {isDelegateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="p-4 bg-indigo-900 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-300" />
                {editingDelegateId ? 'تعديل بيانات المندوب' : 'تسجيل مندوب شركة / توزيع جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setIsDelegateModalOpen(false)}
                className="text-indigo-200 hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDelegate} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {delegateError && (
                <div className="p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{delegateError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  اسم المندوب كاملاً *
                </label>
                <input
                  type="text"
                  required
                  value={delName}
                  onChange={e => setDelName(e.target.value)}
                  placeholder="مثال: كابتن أحمد فؤاد"
                  className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  رقم الهاتف للتواصل والواتساب *
                </label>
                <input
                  type="text"
                  required
                  value={delPhone}
                  onChange={e => setDelPhone(e.target.value)}
                  placeholder="010XXXXXXXX"
                  className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 font-mono text-end"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  الشركة التابع لها المندوب *
                </label>
                <input
                  type="text"
                  required
                  list="companies-datalist"
                  value={delCompanyName}
                  onChange={e => setDelCompanyName(e.target.value)}
                  placeholder="اختر أو اكتب اسم الشركة..."
                  className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500"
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    خط السير أو المنطقة
                  </label>
                  <input
                    type="text"
                    value={delRoute}
                    onChange={e => setDelRoute(e.target.value)}
                    placeholder="مثال: خط مخازن الجيزة"
                    className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    رقم السيارة / اللوحة
                  </label>
                  <input
                    type="text"
                    value={delVehicle}
                    onChange={e => setDelVehicle(e.target.value)}
                    placeholder="مثال: ب د ج 5621"
                    className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  ملاحظات إضافية
                </label>
                <textarea
                  rows={2}
                  value={delNotes}
                  onChange={e => setDelNotes(e.target.value)}
                  placeholder="ملاحظات حول مواعيد تسليم البضاعة أو أيام التوريد..."
                  className="w-full px-3 py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDelegateModalOpen(false)}
                  className="px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDelegate}
                  className="px-5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isSubmittingDelegate ? 'جارٍ الحفظ...' : 'حفظ بيانات المندوب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Delegate Modal */}
      {delegateToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(delegateToDelete)}
          onClose={() => setDelegateToDelete(null)}
          onConfirm={handleConfirmDeleteDelegate}
          title="تأكيد حذف المندوب"
          itemName={`${delegateToDelete.name} (${delegateToDelete.companyName})`}
          itemTypeLabel="المندوب"
          description={`هل أنت متأكد من حذف المندوب «${delegateToDelete.name}» التابع لـ «${delegateToDelete.companyName}» نهائياً من سجلات الموزعين؟`}
          isLoading={isDeletingDelegate}
        />
      )}

      {/* Confirm Delete Company Modal */}
      {companyToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(companyToDelete)}
          onClose={() => setCompanyToDelete(null)}
          onConfirm={handleConfirmDeleteCompany}
          title="تأكيد حذف الشركة / المورد"
          itemName={companyToDelete.name}
          itemTypeLabel="الشركة"
          description={`هل أنت متأكد من حذف «${companyToDelete.name}» نهائياً من قائمة الشركات والموردين؟`}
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
