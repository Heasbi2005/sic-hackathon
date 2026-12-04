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

      {/* TAB 1: DELEGATES GRID */}
      {activeTab === 'delegates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDelegates.map(del => (
            <div
              key={del.id}
              className="bg-white border border-border-default rounded-2xl p-5 shadow-[0_1px_3px_rgba(21,29,59,0.02)] hover:border-info transition-colors flex flex-col justify-between space-y-4"
            >
              <div>
                {/* Header: Name & Company */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-info-bg border border-info/20 flex items-center justify-center text-info font-bold text-xs">
                      {del.name.slice(0, 2)}
                    </div>
                    <div>
                      <h3 className="font-bold text-text-heading text-sm">{del.name}</h3>
                      <span className="inline-block mt-0.5 px-2 py-0.5 bg-surface-muted text-text-muted text-[11px] font-medium rounded-md border border-border-default">
                        {del.companyName}
                      </span>
                    </div>
                  </div>

                  {currentUser?.role === 'admin' && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEditDelegate(del)}
                        title="تعديل بيانات المندوب"
                        className="p-1.5 text-text-muted hover:text-info hover:bg-info-bg rounded-lg transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDelegateToDelete(del)}
                        title="حذف المندوب نهائياً"
                        className="p-1.5 text-text-muted hover:text-danger-text hover:bg-danger-bg rounded-lg transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Details list */}
                <div className="mt-4 space-y-2 text-xs text-text-muted bg-surface-muted p-3 rounded-xl border border-border-default">
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">رقم الهاتف:</span>
                    <span className="font-mono font-bold text-text-heading" dir="ltr">{del.phone}</span>
                  </div>
                  {del.route && (
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted">خط السير:</span>
                      <span className="text-text-heading font-medium">{del.route}</span>
                    </div>
                  )}
                  {del.vehiclePlate && (
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted flex items-center gap-1">
                        <Car className="w-3 h-3" />
                        السيارة / اللوحة:
                      </span>
                      <span className="font-mono text-text-heading">{del.vehiclePlate}</span>
                    </div>
                  )}
                  {del.notes && (
                    <div className="pt-1 border-t border-border-default text-[11px] text-text-muted">
                      {del.notes}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons: Call, WhatsApp, Stock In */}
              <div className="pt-2 border-t border-border-default flex items-center gap-2">
                <a
                  href={`tel:${del.phone}`}
                  className="flex-1 py-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 px-2 bg-white hover:bg-surface-muted text-text-heading rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 border border-border-default shadow-2xs"
                >
                  <Phone className="w-3.5 h-3.5 text-text-muted" />
                  <span>اتصال</span>
                </a>

                <a
                  href={`https://wa.me/2${del.phone.replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 px-2 bg-white hover:bg-success-bg text-success-text rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 border border-border-default shadow-2xs"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-success-text" />
                  <span>واتساب</span>
                </a>

                <button
                  type="button"
                  onClick={() => navigate('/stock-in')}
                  title="تسجيل فاتورة وارد من هذا المندوب"
                  className="py-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 px-3 bg-info-bg hover:bg-info-bg text-info rounded-xl text-xs font-semibold transition flex items-center gap-1 border border-border-default cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 text-info" />
                  <span>فاتورة</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: COMPANIES & SUPPLIERS GRID */}
      {activeTab === 'companies' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {allCompaniesList.map((comp, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:border-indigo-300 transition space-y-3"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 font-bold">
                    <Building className="w-5 h-5 text-indigo-600" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">{comp.name}</h3>
                    <span className="text-[11px] text-slate-500">{comp.type}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-bold rounded-md border border-emerald-200">
                    معتمد
                  </span>
                  {currentUser?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setCompanyToDelete({ id: comp.id, name: comp.name, isSupplierOnly: comp.isSupplierOnly })}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                      title="حذف الشركة أو المورد"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50/70 p-3 rounded-xl border border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-400">المدينة / النطاق:</span>
                  <span className="font-medium text-slate-800">{comp.city}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">رقم الهاتف:</span>
                  <span className="font-mono text-slate-800" dir="ltr">{comp.phone}</span>
                </div>
                {comp.notes && (
                  <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/50">
                    {comp.notes}
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => navigate(`/stock-in?supplier=${encodeURIComponent(comp.id)}`)}
                  className="w-full py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 border border-slate-200 cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 text-indigo-600" />
                  تسجيل فاتورة وارد من هذه الشركة
                </button>
              </div>
            </div>
          ))}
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
