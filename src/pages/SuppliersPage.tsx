/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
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
} from 'lucide-react';
import { SalesDelegate } from '../types/inventory';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';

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
  const { navigate } = useRouter();

  // Active Tab: 'delegates' (المناديب) or 'companies' (الشركات والمصانع)
  const [activeTab, setActiveTab] = useState<'delegates' | 'companies'>('delegates');

  // Search filter
  const [searchTerm, setSearchTerm] = useState('');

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

  return (
    <PageContainer>
      {/* Top Header */}
      <PageHeader
        title="الشركات والمناديب"
        description="دليل المصانع المورّدة ومناديب التوزيع والاتصال المباشر"
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={handleExportDelegatesCSV}
              icon={<Download className="w-4 h-4 text-success-text" />}
            >
              تصدير Excel
            </Button>

            {activeTab === 'delegates' ? (
              <Button
                variant="primary"
                size="md"
                onClick={handleOpenAddDelegate}
                icon={<Plus className="w-4 h-4 stroke-[2.5]" />}
              >
                إضافة مندوب جديد
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsCompanyModalOpen(prev => !prev)}
                icon={<Plus className="w-4 h-4 stroke-[2.5]" />}
              >
                إضافة شركة / مورد
              </Button>
            )}
          </>
        }
      />

      {/* Quick-Add Company Inline Card (بديل الـ Popup Modal القديم) */}
      <QuickAddCompanyCard
        isOpen={isCompanyModalOpen}
        onClose={() => setIsCompanyModalOpen(false)}
        title="إضافة شركة توريد أو مصنع جديد"
      />

      {/* Tabs Switcher & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-border-default shadow-[0_1px_3px_rgba(21,29,59,0.02)]">
        <div className="flex items-center gap-1.5 bg-surface-muted p-1 rounded-xl border border-border-default overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('delegates')}
            className={`px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0 flex-1 sm:flex-none ${
              activeTab === 'delegates'
                ? 'bg-info text-white shadow-xs'
                : 'text-text-muted hover:text-text-heading'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="truncate">مناديب الشركات والتوزيع ({delegates.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('companies')}
            className={`px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0 flex-1 sm:flex-none ${
              activeTab === 'companies'
                ? 'bg-info text-white shadow-xs'
                : 'text-text-muted hover:text-text-heading'
            }`}
          >
            <Building className="w-4 h-4 shrink-0" />
            <span className="truncate">الشركات والمصانع ({allCompaniesList.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder={activeTab === 'delegates' ? 'ابحث باسم المندوب، الشركة، الهاتف...' : 'ابحث باسم الشركة أو المدينة...'}
            className="w-full ps-9 pe-3 py-2.5 sm:py-2 text-base sm:text-xs min-h-[42px] sm:min-h-0 bg-surface-card border border-border-default rounded-xl text-text-heading placeholder:text-text-subtle focus:outline-none focus:border-info focus:ring-1 focus:ring-info"
          />
          <Search className="w-4 h-4 text-text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* TAB 1: DELEGATES TABLE */}
      {activeTab === 'delegates' && (
        <div className="bg-surface-card rounded-xl border border-border-default shadow-xs overflow-hidden">
          <div className="data-grid-wrap">
            <table className="data-grid">
              <thead>
                <tr>
                  <th>المندوب</th>
                  <th>الشركة</th>
                  <th>الهاتف</th>
                  <th>خط السير</th>
                  <th>السيارة</th>
                  <th>ملاحظات</th>
                  <th className="actions">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredDelegates.map(del => (
                  <tr key={del.id}>
                    <td className="font-bold text-text-heading whitespace-nowrap">{del.name}</td>
                    <td className="whitespace-nowrap">{del.companyName}</td>
                    <td className="font-mono whitespace-nowrap" dir="ltr">{del.phone}</td>
                    <td>{del.route || '—'}</td>
                    <td className="font-mono whitespace-nowrap">{del.vehiclePlate || '—'}</td>
                    <td className="text-text-muted text-xs max-w-64">{del.notes || '—'}</td>
                    <td className="actions">
                      <div className="inline-flex items-center gap-1">
                        <a href={`tel:${del.phone}`} className="grid-action" title="اتصال"><Phone className="w-4 h-4" /></a>
                        <a href={`https://wa.me/2${del.phone.replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer" className="grid-action" title="واتساب"><MessageCircle className="w-4 h-4" /></a>
                        <button type="button" onClick={() => navigate('/stock-in')} className="grid-action" title="تسجيل فاتورة وارد من هذا المندوب"><ArrowDownLeft className="w-4 h-4" /></button>
                        {currentUser?.role === 'admin' && (
                          <>
                            <button type="button" onClick={() => handleOpenEditDelegate(del)} className="grid-action" title="تعديل بيانات المندوب"><Edit2 className="w-4 h-4" /></button>
                            <button type="button" onClick={() => setDelegateToDelete(del)} className="grid-action grid-action-danger" title="حذف المندوب نهائياً"><Trash2 className="w-4 h-4" /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: COMPANIES & SUPPLIERS TABLE */}
      {activeTab === 'companies' && (
        <div className="bg-surface-card rounded-xl border border-border-default shadow-xs overflow-hidden">
          <div className="data-grid-wrap">
            <table className="data-grid">
              <thead>
                <tr>
                  <th>الشركة / المورد</th>
                  <th>النوع</th>
                  <th>المدينة</th>
                  <th>الهاتف</th>
                  <th>ملاحظات</th>
                  <th className="actions">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {allCompaniesList.map((comp, idx) => (
                  <tr key={comp.id || idx}>
                    <td className="font-bold text-text-heading whitespace-nowrap">{comp.name}</td>
                    <td className="whitespace-nowrap text-text-muted">{comp.type}</td>
                    <td className="whitespace-nowrap">{comp.city}</td>
                    <td className="font-mono whitespace-nowrap" dir="ltr">{comp.phone}</td>
                    <td className="text-text-muted text-xs max-w-64">{comp.notes || '—'}</td>
                    <td className="actions">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => navigate(`/stock-in?supplier=${encodeURIComponent(comp.id)}`)} className="grid-action" title="تسجيل فاتورة وارد من هذه الشركة"><ArrowDownLeft className="w-4 h-4" /></button>
                        {currentUser?.role === 'admin' && (
                          <button type="button" onClick={() => setCompanyToDelete({ id: comp.id, name: comp.name, isSupplierOnly: comp.isSupplierOnly })} className="grid-action grid-action-danger" title="حذف الشركة أو المورد"><Trash2 className="w-4 h-4" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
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
    </PageContainer>
  );
};
