import { DriveAttachments } from '../components/common/DriveAttachments';
import { apiFetch } from '../services/api';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { ReconciliationReport } from '../utils/reconciliation';
import {
  Settings,
  Building2,
  Users,
  UserPlus,
  ShieldCheck,
  Download,
  Upload,
  AlertTriangle,
  Save,
  Database,
  FileSpreadsheet,
  CheckCircle2,
  Copy,
  Check,
  Trash2,
  Power,
  RefreshCw,
  ExternalLink,
  HardDrive,
  Cloud,
  MessageCircle,
  X,
} from 'lucide-react';

type SettingsTab = 'general' | 'users' | 'sheets' | 'integrity' | 'backup';

export const SettingsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    expiryAlertDays,
    setExpiryAlertDays,
    storeName,
    setStoreName,
    currency,
    setCurrency,
    users,
    fetchUsers,
    inviteUser,
    setUserStatus,
    deleteUser,
    workspaceStatus,
    fetchWorkspaceStatus,
    syncGoogleWorkspace,
    createDriveBackup,
    getBackupJSON,
    importBackupData,
    showToast,
  } = useInventory();

  const readTabFromUrl = (): SettingsTab => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab === 'sheets' || tab === 'users' || tab === 'integrity' || tab === 'backup') return tab;
    return 'general';
  };

  const [activeTab, setActiveTab] = useState<SettingsTab>(readTabFromUrl);

  useEffect(() => {
    const syncTabFromUrl = () => setActiveTab(readTabFromUrl());
    window.addEventListener('popstate', syncTabFromUrl);
    return () => window.removeEventListener('popstate', syncTabFromUrl);
  }, []);

  // General settings
  const [tempStoreName, setTempStoreName] = useState(storeName);
  const [tempExpiryDays,setTempExpiryDays]=useState(expiryAlertDays);
  const [tempCurrency, setTempCurrency] = useState(currency);
  const [isSavingGeneral, setIsSavingGeneral] = useState(false);

  useEffect(() => {
    setTempStoreName(storeName);
    setTempCurrency(currency);
    setTempExpiryDays(expiryAlertDays);
  }, [storeName, currency, expiryAlertDays]);

  // Invite viewer
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteFullName, setInviteFullName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);
  const [latestInviteLink, setLatestInviteLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Destructive actions
  const [userToDelete, setUserToDelete] = useState<{ id: string; fullName: string } | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ name: string; content: string } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isSyncingWorkspace, setIsSyncingWorkspace] = useState(false);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [isDriveBackupModalOpen, setIsDriveBackupModalOpen] = useState(false);
  const [isCreatingDriveBackup, setIsCreatingDriveBackup] = useState(false);
  const [backupNotes, setBackupNotes] = useState('');
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);
  const [isLoadingReconciliation, setIsLoadingReconciliation] = useState(false);
  const [reconciliationError, setReconciliationError] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      fetchUsers();
      fetchWorkspaceStatus();
    }
  }, [currentUser]);

  const fetchReconciliation = async () => {
    setIsLoadingReconciliation(true);
    setReconciliationError(null);
    try {
      const response = await apiFetch('/api/inventory/reconciliation', undefined, currentUser?.id);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'تعذر تشغيل المطابقة');
      setReconciliation(data);
    } catch (error) {
      setReconciliationError(error instanceof Error ? error.message : 'تعذر تشغيل المطابقة');
    } finally {
      setIsLoadingReconciliation(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'integrity' && !reconciliation && !reconciliationError && !isLoadingReconciliation) {
      void fetchReconciliation();
    }
  }, [activeTab, reconciliation, reconciliationError, isLoadingReconciliation]);

  const isAdmin = currentUser?.role === 'admin';
  const isStorageConnected = Boolean(workspaceStatus?.connected || workspaceStatus?.storageMode === 'supabase');
  const storageLabel =
    workspaceStatus?.storageMode === 'supabase'
      ? 'Supabase'
      : workspaceStatus?.storageMode === 'google_workspace'
        ? 'Google Workspace (قديم)'
        : workspaceStatus?.storageMode || 'غير معروف';

  const handleSyncWorkspace = async () => {
    setIsSyncingWorkspace(true);
    try {
      await syncGoogleWorkspace();
    } finally {
      setIsSyncingWorkspace(false);
    }
  };

  const handleRefreshWorkspace = async () => {
    setIsRefreshingWorkspace(true);
    try {
      const status = await fetchWorkspaceStatus();
      if (!status) showToast('تعذّر تحديث حالة التخزين. أعد المحاولة.', 'error');
    } finally {
      setIsRefreshingWorkspace(false);
    }
  };

  const handleConfirmDriveBackup = async () => {
    setIsCreatingDriveBackup(true);
    try {
      const result = await createDriveBackup(backupNotes.trim() || undefined);
      if (result.success) {
        setIsDriveBackupModalOpen(false);
        setBackupNotes('');
      }
    } finally {
      setIsCreatingDriveBackup(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      showToast('هذه العملية تتطلب صلاحيات مدير النظام.', 'error');
      return;
    }
    if (!tempStoreName.trim()) {
      showToast('اكتب اسم المنشأة أو المستودع.', 'error');
      return;
    }
    if (isSavingGeneral) return;
    setIsSavingGeneral(true);
    try {
      const expiryWindow = Math.max(60, tempExpiryDays);
      const response = await apiFetch('/api/inventory/settings', {method:'PUT', credentials:'include', headers:{'Content-Type':'application/json'},body:JSON.stringify({storeName:tempStoreName.trim(),currency:tempCurrency.trim(),expiryAlertDays:expiryWindow})});
      if (!response.ok) throw new Error('save');
      setStoreName(tempStoreName.trim()); setCurrency(tempCurrency.trim()); setExpiryAlertDays(expiryWindow); setTempExpiryDays(expiryWindow);
      showToast('تم حفظ إعدادات المنشأة بنجاح.');
    } catch { showToast('تعذر حفظ الإعدادات. يرجى المحاولة مرة أخرى.', 'error'); }
    finally { setIsSavingGeneral(false); }
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([getBackupJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `نسخة_احتياطية_مخازن_V_Inventory_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('تم تنزيل النسخة الاحتياطية بنجاح.');
  };

  const handleExcelBackup = async () => {
    const XLSX = await import('xlsx');
    const data = JSON.parse(getBackupJSON());
    const workbook = XLSX.utils.book_new();
    for (const [name,records] of Object.entries(data)) {
      if (!Array.isArray(records)) continue;
      const rows = records.map(record=>Object.fromEntries(Object.entries(record).map(([key,value])=>[key,value && typeof value === 'object' ? JSON.stringify(value) : value])));
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(rows),name.slice(0,31));
    }
    XLSX.writeFile(workbook,`V-Inventory-${new Date().toISOString().slice(0,10)}.xlsx`);
  };

  const supportMessage = [
    'مرحباً، أريد طلب مساعدة من الشركة المطورة لمسح بيانات التشغيل أو تجهيز نسخة نظيفة.',
    '',
    `اسم النظام: ${storeName || 'V-Inventory'}`,
    `اسم المدير: ${currentUser?.fullName || workspaceStatus?.userName || 'غير مسجل'}`,
    `بريد النظام: ${workspaceStatus?.userEmail || currentUser?.email || 'غير مسجل'}`,
    `معرف الحساب: ${currentUser?.id || 'غير متاح'}`,
    `معرف المتجر: ${workspaceStatus?.tenantId || 'غير متاح'}`,
    `رابط النظام: ${window.location.origin}`,
    `نوع التخزين: ${storageLabel}`,
    `وقت الطلب: ${new Date().toLocaleString('ar-EG-u-nu-latn')}`,
    '',
    'برجاء التواصل معي لتأكيد النطاق وأخذ نسخة احتياطية قبل تنفيذ أي حذف.',
  ].join('\n');
  const developerWhatsAppUrl = `https://wa.me/201023795107?text=${encodeURIComponent(supportMessage)}`;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) {
      showToast('استيراد البيانات متاح لمدير النظام فقط.', 'error');
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result as string;
      if (content) {
        setPendingImport({ name: file.name, content });
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setIsImporting(true);
    try {
      const ok = await importBackupData(pendingImport.content);
      if (ok) {
        setPendingImport(null);
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingInvite) return;
    setIsSubmittingInvite(true);
    try {
      const res = await inviteUser({
        fullName: inviteFullName.trim(),
        email: inviteEmail.trim(),
        username: inviteEmail.trim(),
      });
      if (res.success) {
        setLatestInviteLink('/login');
        setInviteFullName('');
        setInviteEmail('');
      }
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleCopyLink = async () => {
    if (!latestInviteLink) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${latestInviteLink}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
      showToast('تم نسخ رابط الدعوة.');
    } catch {
      showToast('تعذّر نسخ الرابط. انسخه يدوياً.', 'error');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    setIsDeletingUser(true);
    try {
      const res = await deleteUser(userToDelete.id);
      if (res.success) setUserToDelete(null);
    } finally {
      setIsDeletingUser(false);
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: 'بيانات المنشأة', icon: <Building2 className="w-4 h-4" /> },
    ...(isAdmin ? [{ id: 'users' as SettingsTab, label: 'المستخدمون والصلاحيات', icon: <Users className="w-4 h-4" /> }] : []),
    { id: 'sheets', label: 'التخزين والنسخ', icon: <Cloud className="w-4 h-4" /> },
    { id: 'integrity', label: 'سلامة البيانات', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'backup', label: 'النسخ الاحتياطي', icon: <Database className="w-4 h-4" /> },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="الإعدادات"
        description="بيانات المنشأة، المستخدمون والصلاحيات، التخزين السحابي عبر Supabase، والنسخ الاحتياطي."
        icon={<Settings className="w-5 h-5" />}
      />

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="أقسام الإعدادات"
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const current = tabs.findIndex(tab => tab.id === activeTab);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
            : (current + (event.key === 'ArrowLeft' ? 1 : -1) + tabs.length) % tabs.length;
          const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
          buttons[next]?.click();
          buttons[next]?.focus();
        }}
        className="flex items-center gap-1 overflow-x-auto rounded-xl border border-border-default bg-surface-muted p-1"
      >
        {tabs.map(tab => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => {
                setActiveTab(tab.id);
                const url = new URL(window.location.href);
                url.searchParams.set('tab', tab.id);
                window.history.replaceState({}, '', url);
              }}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs transition-colors cursor-pointer ${
                active
                  ? 'border border-border-default bg-white font-bold text-info shadow-xs'
                  : 'font-semibold text-text-muted hover:text-text-heading'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.id === 'sheets' && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${isStorageConnected ? 'bg-success' : 'bg-border-strong'}`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* General */}
      {activeTab === 'general' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <div className="mb-5">
              <h2 className="flex items-center gap-2 text-base font-bold text-text-heading">
                <Building2 className="h-5 w-5 text-info" />
                <span>بيانات المنشأة</span>
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                تظهر هذه البيانات في الفواتير والتقارير المطبوعة.
              </p>
            </div>

            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="store-name" className="mb-1.5 block text-xs font-semibold text-text-heading">
                    اسم المنشأة أو المستودع <span className="text-danger-text">*</span>
                  </label>
                  <input
                    id="store-name"
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={tempStoreName}
                    onChange={e => setTempStoreName(e.target.value)}
                    className="w-full rounded-xl border border-border-default bg-surface-muted px-3.5 py-2.5 text-base sm:text-sm min-h-[42px] sm:min-h-0 text-text-heading transition-colors focus:border-info focus:bg-white focus:outline-none focus:ring-1 focus:ring-info disabled:opacity-60"
                  />
                </div>

                <div>
                  <label htmlFor="store-currency" className="mb-1.5 block text-xs font-semibold text-text-heading">
                    رمز العملة
                  </label>
                  <input
                    id="store-currency"
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={tempCurrency}
                    onChange={e => setTempCurrency(e.target.value)}
                    className="w-full rounded-xl border border-border-default bg-surface-muted px-3.5 py-2.5 text-base sm:text-sm min-h-[42px] sm:min-h-0 font-bold text-text-heading transition-colors focus:border-info focus:bg-white focus:outline-none focus:ring-1 focus:ring-info disabled:opacity-60"
                  />
                </div>
                  <label className="block text-sm font-bold mt-4">بدء تنبيهات الصلاحية قبل (أيام)<input type="number" min="60" max="3650" step="1" disabled={!isAdmin} value={tempExpiryDays} onChange={event=>setTempExpiryDays(Math.max(60,Number(event.target.value) || 60))} className="block w-full border border-border-default rounded-xl p-3 mt-2" /><span className="mt-1 block text-xs font-normal text-slate-500">الحد الأدنى 60 يوماً، ثم تتصاعد التنبيهات عند 30، 14، 7، و3 أيام.</span></label>
              </div>

              {isAdmin ? (
                <div className="flex justify-end border-t border-border-default pt-4">
                  <Button type="submit" disabled={isSavingGeneral} isLoading={isSavingGeneral} icon={<Save className="w-4 h-4" />}>
                    حفظ التغييرات
                  </Button>
                </div>
              ) : (
                <p className="rounded-xl border border-border-default bg-surface-muted px-3 py-2 text-[11px] text-text-muted">
                  تعديل بيانات المنشأة متاح لمدير النظام فقط.
                </p>
              )}
            </form>
          </Card>

          <Card>
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-text-heading">
              <ShieldCheck className="h-5 w-5 text-success-text" />
              <span>الحساب الحالي</span>
            </h2>

            <dl className="space-y-3 text-xs">
              <div className="rounded-xl border border-border-default bg-surface-muted p-3">
                <dt className="text-text-muted">الاسم</dt>
                <dd className="mt-0.5 font-bold text-text-heading">{currentUser?.fullName}</dd>
              </div>
              <div className="rounded-xl border border-border-default bg-surface-muted p-3">
                <dt className="text-text-muted">اسم المستخدم</dt>
                <dd className="mt-0.5 font-bold text-text-heading">{currentUser?.username}</dd>
              </div>
              <div className="rounded-xl border border-border-default bg-surface-muted p-3">
                <dt className="text-text-muted">الصلاحية</dt>
                <dd className="mt-1">
                  <Badge variant={isAdmin ? 'brand' : 'success'}>
                    {isAdmin ? 'مدير النظام' : 'مشاهد — قراءة فقط'}
                  </Badge>
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      )}

      {/* Users */}
      {activeTab === 'users' && isAdmin && (
        <Card noPadding>
          <div className="flex flex-col gap-4 border-b border-border-default p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-text-heading">
                <Users className="h-5 w-5 text-info" />
                <span>المستخدمون والصلاحيات</span>
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                هذا النظام مخصص لحساب المالك المعتمد فقط. لا يمكن إضافة حسابات أخرى.
              </p>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[680px] text-start text-xs">
              <thead>
                <tr className="border-b border-border-default bg-surface-muted font-semibold text-text-muted">
                  <th className="px-4 py-3">المستخدم</th>
                  <th className="px-4 py-3">البريد الإلكتروني</th>
                  <th className="px-4 py-3">الصلاحية</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">آخر دخول</th>
                  <th className="px-4 py-3 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {users.map(user => (
                  <tr key={user.id} className="transition-colors hover:bg-surface-muted">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold ${
                          user.role === 'admin' ? 'bg-info-bg text-info' : 'bg-success-bg text-success-text'
                        }`}>
                          {user.fullName.split(' ').map(word => word[0]).slice(0, 2).join('')}
                        </div>
                        <div>
                          <p className="font-bold text-text-heading">{user.fullName}</p>
                          <p className="text-[11px] text-text-subtle">@{user.username}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[11px] text-text-muted" dir="ltr">{user.email}</td>
                    <td className="px-4 py-3.5">
                      <Badge variant={user.role === 'admin' ? 'brand' : 'success'}>
                        {user.role === 'admin' ? 'مدير النظام' : 'مشاهد'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={user.status === 'active' ? 'success' : 'error'}>
                        {user.status === 'active' ? 'نشط' : 'معطّل'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-[11px] text-text-muted">
                      {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString('ar-EG-u-nu-latn') : 'لم يدخل بعد'}
                    </td>
                    <td className="px-4 py-3.5">
                      {user.role === 'admin' ? (
                        <span className="block text-center text-[11px] text-text-subtle">—</span>
                      ) : (
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setUserStatus(user.id, user.status === 'active' ? 'deactivated' : 'active')}
                            aria-label={user.status === 'active' ? `تعطيل حساب ${user.fullName}` : `تنشيط حساب ${user.fullName}`}
                            title={user.status === 'active' ? 'تعطيل الحساب' : 'تنشيط الحساب'}
                            className={`rounded-lg border p-1.5 transition-colors cursor-pointer ${
                              user.status === 'active'
                                ? 'border-warning/40 bg-warning-bg text-warning-text hover:bg-warning-bg'
                                : 'border-success/30 bg-success-bg text-success-text hover:bg-success-bg'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setUserToDelete({ id: user.id, fullName: user.fullName })}
                            aria-label={`حذف حساب ${user.fullName}`}
                            title="حذف الحساب"
                            className="rounded-lg border border-danger/30 bg-danger-bg p-1.5 text-danger-text transition-colors hover:bg-danger-bg cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Users Cards View */}
          <div className="md:hidden divide-y divide-border-default">
            {users.map(user => (
              <div key={user.id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                      user.role === 'admin' ? 'bg-info-bg text-info' : 'bg-success-bg text-success-text'
                    }`}>
                      {user.fullName.split(' ').map(word => word[0]).slice(0, 2).join('')}
                    </div>
                    <div>
                      <p className="font-bold text-sm text-text-heading">{user.fullName}</p>
                      <p className="text-xs text-text-subtle">@{user.username}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant={user.role === 'admin' ? 'brand' : 'success'}>
                      {user.role === 'admin' ? 'مدير' : 'مشاهد'}
                    </Badge>
                    <Badge variant={user.status === 'active' ? 'success' : 'error'}>
                      {user.status === 'active' ? 'نشط' : 'معطّل'}
                    </Badge>
                  </div>
                </div>

                <div className="rounded-xl border border-border-default bg-surface-muted p-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">البريد:</span>
                    <span className="font-mono text-text-heading" dir="ltr">{user.email}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">آخر دخول:</span>
                    <span className="text-text-heading">
                      {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString('ar-EG-u-nu-latn') : 'لم يدخل بعد'}
                    </span>
                  </div>
                </div>

                {user.role !== 'admin' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setUserStatus(user.id, user.status === 'active' ? 'deactivated' : 'active')}
                      className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px] transition-colors ${
                        user.status === 'active'
                          ? 'border-warning/40 bg-warning-bg text-warning-text hover:bg-warning-bg'
                          : 'border-success/30 bg-success-bg text-success-text hover:bg-success-bg'
                      }`}
                    >
                      <Power className="h-4 w-4" />
                      <span>{user.status === 'active' ? 'تعطيل الحساب' : 'تنشيط الحساب'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUserToDelete({ id: user.id, fullName: user.fullName })}
                      className="py-2 px-3 rounded-xl border border-danger/30 bg-danger-bg text-danger-text hover:bg-danger-bg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px] transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>حذف</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Supabase storage */}
      {activeTab === 'sheets' && (
        <div className="space-y-6">
          <Card className="space-y-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-default bg-surface-muted">
                  <Database className="h-5 w-5 text-info" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-text-heading">التخزين السحابي (Supabase)</h2>
                    <Badge variant={isStorageConnected ? 'success' : 'neutral'} icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                      {isStorageConnected ? 'متصل' : 'غير متصل'}
                    </Badge>
                  </div>
                  <p className="mt-1 max-w-xl text-xs leading-relaxed text-text-muted">
                    البيانات التشغيلية في Postgres وملفات النسخ الاحتياطي والمرفقات في bucket التخزين السحابي — بدون Google Sheets أو Drive.
                  </p>
                </div>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={handleSyncWorkspace}
                    isLoading={isSyncingWorkspace}
                    icon={<RefreshCw className="w-4 h-4" />}
                  >
                    {isSyncingWorkspace ? 'جارٍ التحديث...' : 'تحديث الحالة'}
                  </Button>
                  <Button onClick={() => setIsDriveBackupModalOpen(true)} icon={<HardDrive className="w-4 h-4" />}>
                    نسخة احتياطية JSON
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleRefreshWorkspace}
                    isLoading={isRefreshingWorkspace}
                    aria-label="تحديث حالة الاتصال"
                    title="تحديث حالة الاتصال"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </div>

            {!isAdmin && (
              <div className="rounded-xl border border-border-default bg-surface-muted px-3.5 py-2.5 text-xs text-text-muted">
                يمكنك الاطلاع على حالة التخزين فقط. إنشاء النسخ الاحتياطية متاح لمدير النظام.
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-border-default bg-surface-muted p-3.5">
                <p className="text-[11px] text-text-muted">حساب المتجر</p>
                <p className="mt-1 truncate text-xs font-bold text-text-heading" title={workspaceStatus?.userEmail || currentUser?.email || ''}>
                  {workspaceStatus?.userEmail || currentUser?.email || '—'}
                </p>
              </div>
              <div className="rounded-xl border border-border-default bg-surface-muted p-3.5">
                <p className="text-[11px] text-text-muted">آخر حفظ / تحديث</p>
                <p className="mt-1 text-xs font-bold text-text-heading">
                  {workspaceStatus?.lastSyncTimestamp
                    ? new Date(workspaceStatus.lastSyncTimestamp).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' })
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-border-default bg-surface-muted p-3.5">
                <p className="text-[11px] text-text-muted">آخر نسخة احتياطية</p>
                <p className="mt-1 text-xs font-bold text-text-heading">
                  {workspaceStatus?.lastBackupTimestamp
                    ? new Date(workspaceStatus.lastBackupTimestamp).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' })
                    : 'لا توجد بعد'}
                </p>
              </div>
              <div className="rounded-xl border border-border-default bg-surface-muted p-3.5">
                <p className="text-[11px] text-text-muted">نمط التخزين</p>
                <p className="mt-1 text-xs font-bold text-text-heading">{storageLabel}</p>
              </div>
            </div>

            <div className="rounded-xl border border-border-default p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-text-heading">
                <Cloud className="h-4 w-4 text-info" />
                <span>مكونات التخزين</span>
              </h3>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { label: 'قاعدة البيانات', description: 'Postgres — بيانات المخزون والفواتير', ready: true },
                  { label: 'ملفات المستندات', description: 'bucket documents — نسخ JSON ومرفقات', ready: workspaceStatus?.backupsFolderReady !== false },
                ].map(item => (
                  <li key={item.label} className="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-surface-muted px-3 py-2.5">
                    <div>
                      <p className="text-xs font-bold text-text-heading">{item.label}</p>
                      <p className="text-[10px] text-text-muted">{item.description}</p>
                    </div>
                    <Badge variant={item.ready ? 'success' : 'warning'}>{item.ready ? 'جاهز' : 'غير مهيأ'}</Badge>
                  </li>
                ))}
              </ul>
            </div>

            {workspaceStatus?.lastBackupUrl && (
              <a
                href={workspaceStatus.lastBackupUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-info hover:text-info"
              >
                <HardDrive className="h-4 w-4" />
                <span>آخر نسخة: {workspaceStatus.lastBackupName}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </Card>

          <DriveAttachments />
        </div>
      )}

      {/* Read-only reconciliation: detects discrepancies and never rewrites history. */}
      {activeTab === 'integrity' && (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-text-heading">
                    <ShieldCheck className="h-5 w-5 text-info" />
                    <span>مطابقة مصادر الحقيقة</span>
                  </h2>
                  {reconciliation && (
                    <Badge variant={reconciliation.healthy ? 'success' : 'error'}>
                      {reconciliation.healthy ? 'متطابق' : 'توجد فروق تحتاج مراجعة'}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-muted">
                  فحص للقراءة فقط يطابق رصيد الصنف مع سجل حركة المخزون، ويراجع أثر الفواتير والمرتجعات وتوزيعات السداد والجرد. لا يغيّر أي سجل تلقائياً.
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={fetchReconciliation}
                isLoading={isLoadingReconciliation}
                icon={<RefreshCw className="h-4 w-4" />}
              >
                إعادة الفحص
              </Button>
            </div>

            {reconciliationError && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-bg p-3 text-xs text-danger-text">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{reconciliationError}</span>
              </div>
            )}

            {reconciliation && (
              <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
                {[
                  ['الأصناف المفحوصة', reconciliation.summary.productsChecked],
                  ['حركات المخزون', reconciliation.summary.movementsChecked],
                  ['المستندات', reconciliation.summary.documentsChecked],
                  ['أخطاء', reconciliation.summary.errors],
                  ['تحذيرات', reconciliation.summary.warnings],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-border-default bg-surface-muted p-3">
                    <p className="text-[11px] text-text-muted">{label}</p>
                    <p className={`mt-1 font-mono text-xl font-bold ${label === 'أخطاء' && Number(value) > 0 ? 'text-danger-text' : label === 'تحذيرات' && Number(value) > 0 ? 'text-warning-text' : 'text-text-heading'}`}>{value}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {reconciliation && reconciliation.issues.length === 0 && (
            <Card className="border-success/30 bg-success-bg">
              <div className="flex items-start gap-3 text-success-text">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold">لم تُكتشف فروق</h3>
                  <p className="mt-1 text-xs leading-relaxed">الأرصدة الحالية متوافقة مع السجلات التي يمكن للنظام مطابقتها آلياً. هذا الفحص لا يغني عن الجرد الفعلي أو مراجعة القيود المحاسبية الخارجية.</p>
                </div>
              </div>
            </Card>
          )}

          {reconciliation && reconciliation.issues.length > 0 && (
            <Card noPadding>
              <div className="border-b border-border-default p-4">
                <h3 className="text-sm font-bold text-text-heading">الفروق المكتشفة ({reconciliation.issues.length})</h3>
                <p className="mt-1 text-[11px] text-text-muted">راجع المستند الأصلي ونفّذ مسار التصحيح المقترح. لا تعدّل سجل حركة المخزون أو السداد يدوياً.</p>
              </div>
              <div className="divide-y divide-border-default">
                {reconciliation.issues.map(issue => (
                  <article key={issue.id} className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={issue.severity === 'error' ? 'error' : 'warning'}>
                            {issue.severity === 'error' ? 'خطأ' : 'تحذير'}
                          </Badge>
                          <span className="font-mono text-[10px] text-text-subtle" dir="ltr">{issue.entityType} · {issue.entityId}</span>
                        </div>
                        <p className="mt-2 text-xs font-bold leading-relaxed text-text-heading">{issue.message}</p>
                        {(issue.expected !== undefined || issue.actual !== undefined) && (
                          <p className="mt-1 font-mono text-[11px] text-text-muted" dir="ltr">expected: {String(issue.expected ?? '—')} · actual: {String(issue.actual ?? '—')}</p>
                        )}
                      </div>
                      <div className="max-w-xl rounded-xl border border-border-default bg-surface-muted p-3 text-[11px] leading-relaxed text-text-muted sm:w-1/2">
                        <strong className="mb-1 block text-text-heading">مسار التصحيح الآمن</strong>
                        {issue.safeAction}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Backup */}
      {activeTab === 'backup' && (
        <div className="space-y-6">
          <Card>
            <div className="mb-5">
              <h2 className="flex items-center gap-2 text-base font-bold text-text-heading">
                <Database className="h-5 w-5 text-info" />
                <span>النسخ الاحتياطي والاستعادة</span>
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                نزّل نسخة كاملة من بيانات النظام أو استعد نسخة سابقة.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex h-full flex-col justify-between rounded-xl border border-border-default bg-surface-muted p-4">
                <div>
                  <h3 className="text-sm font-bold text-text-heading">نسخة JSON كاملة</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
                    الأصناف والحركات والمرتجعات والموردون والشركات في ملف واحد.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="mt-4 w-full"
                  onClick={handleDownloadBackup}
                  icon={<Download className="w-4 h-4" />}
                >
                  تنزيل نسخة JSON
                </Button>
              </div>

              <div className="flex h-full flex-col justify-between rounded-xl border border-border-default bg-surface-muted p-4">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-text-heading">
                    <FileSpreadsheet className="h-4 w-4 text-success-text" />
                    <span>ملف Excel</span>
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
                    نسخة من قاعدة البيانات موزعة على أوراق العمل الرسمية.
                  </p>
                </div>
                <Button variant="secondary" className="mt-4 w-full" onClick={handleExcelBackup} icon={<Download className="h-4 w-4" />}>تنزيل ملف Excel</Button>
              </div>

              <div className="flex h-full flex-col justify-between rounded-xl border border-border-default bg-surface-muted p-4">
                <div>
                  <h3 className="text-sm font-bold text-text-heading">استيراد البيانات القديمة</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
                    استورد ملف JSON مرة واحدة إلى مخزن بيانات فارغ للحفاظ على السجلات الحالية.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  disabled={!isAdmin}
                  onChange={handleFileUpload}
                  className="hidden"
                  id="backup-file-input"
                />
                <label
                  htmlFor={isAdmin ? 'backup-file-input' : undefined}
                  className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-default bg-white px-4 py-2 text-sm font-medium text-text-heading shadow-xs transition-colors ${
                    isAdmin ? 'cursor-pointer hover:bg-surface-muted' : 'cursor-not-allowed opacity-60'
                  }`}
                >
                  <Upload className="h-4 w-4 text-info" />
                  <span>اختيار ملف JSON</span>
                </label>
              </div>
            </div>
          </Card>
          {isAdmin && (
            <Card className="border-amber-200 bg-amber-50/50">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-amber-900">
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                    <span>طلب مسح البيانات أو تجهيز نسخة نظيفة</span>
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-amber-800">
                    حفاظاً على بياناتك، لا يمكن للمدير تنفيذ المسح النهائي بنفسه. تواصل مع الشركة المطورة لمراجعة المطلوب وأخذ نسخة احتياطية قبل أي حذف.
                  </p>
                </div>
                <a
                  href={developerWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-success/30 bg-success px-4 py-2.5 text-sm font-bold text-text-on-brand shadow-sm transition-colors hover:bg-success-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success focus-visible:ring-offset-2"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  تواصل مع الشركة المطورة
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Invite modal */}
      {isInviteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-xs"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-title"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isSubmittingInvite) setIsInviteModalOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border-default bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-border-default p-5">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-info" />
                <h2 id="invite-title" className="text-base font-bold text-text-heading">
                  دعوة مستخدم جديد
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                disabled={isSubmittingInvite}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-text-muted hover:bg-surface-muted cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {latestInviteLink ? (
              <div className="space-y-4 p-5">
                <div className="rounded-xl border border-success/30 bg-success-bg p-3.5 text-xs text-success-text">
                  <p className="font-bold">تم إنشاء الحساب بنجاح.</p>
                  <p className="mt-1 text-text-muted">
                    شارك رابط الدعوة مع المستخدم ليتمكن من الدخول بصلاحية قراءة فقط.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-surface-muted p-2.5 text-xs">
                  <span className="truncate" dir="ltr">{window.location.origin}{latestInviteLink}</span>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    aria-label="نسخ رابط الدعوة"
                    className="shrink-0 rounded-lg border border-border-default bg-white p-1.5 text-info hover:bg-surface-muted cursor-pointer"
                  >
                    {copiedLink ? <Check className="h-4 w-4 text-success-text" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>

                <div className="flex justify-end border-t border-border-default pt-4">

                </div>
              </div>
            ) : (
              <form onSubmit={handleInviteSubmit} className="space-y-3.5 p-5">
                <div>
                  <label htmlFor="invite-name" className="mb-1 block text-xs font-semibold text-text-heading">
                    الاسم الكامل <span className="text-danger-text">*</span>
                  </label>
                  <input
                    id="invite-name"
                    type="text"
                    required
                    value={inviteFullName}
                    onChange={e => setInviteFullName(e.target.value)}
                    className="w-full rounded-xl border border-border-default bg-surface-muted px-3 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-info focus:bg-white focus:outline-none focus:ring-1 focus:ring-info"
                  />
                </div>

                <div>
                  <label htmlFor="invite-email" className="mb-1 block text-xs font-semibold text-text-heading">
                    البريد الإلكتروني <span className="text-danger-text">*</span>
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={e => setInviteEmail(e.target.value)}
                    className="w-full rounded-xl border border-border-default bg-surface-muted px-3 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-info focus:bg-white focus:outline-none focus:ring-1 focus:ring-info"
                    dir="ltr"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-border-default pt-3.5">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setIsInviteModalOpen(false)}
                    disabled={isSubmittingInvite}
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="submit"
                    isLoading={isSubmittingInvite}
                    disabled={isSubmittingInvite}
                  >
                    {isSubmittingInvite ? 'جارٍ الإنشاء...' : 'إنشاء الحساب'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Drive backup modal */}
      {isDriveBackupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4 backdrop-blur-xs"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-backup-title"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isCreatingDriveBackup) setIsDriveBackupModalOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border-default bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5">
              <div className="mb-3 flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-info/20 bg-info-bg text-info">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="drive-backup-title" className="text-base font-bold text-text-heading">
                    نسخة احتياطية JSON
                  </h2>
                  <p className="text-[11px] text-text-muted">
                    تُحفظ في التخزين السحابي للمتجر (Supabase Storage).
                  </p>
                </div>
              </div>

              <label htmlFor="backup-notes" className="mb-1.5 block text-xs font-semibold text-text-heading">
                ملاحظات اختيارية
              </label>
              <input
                id="backup-notes"
                type="text"
                value={backupNotes}
                onChange={e => setBackupNotes(e.target.value)}
                placeholder="مثال: جرد نهاية الأسبوع"
                disabled={isCreatingDriveBackup}
                className="w-full rounded-xl border border-border-default bg-surface-muted px-3.5 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-info focus:bg-white focus:outline-none focus:ring-1 focus:ring-info disabled:opacity-60"
              />

              <div className="mt-3 rounded-xl border border-border-default bg-surface-muted p-3 text-[11px] text-text-muted">
                يتضمن الملف لقطة كاملة من بيانات المخزون الحالية بصيغة JSON.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border-default bg-surface-muted p-3.5">
              <Button
                variant="secondary"
                onClick={() => {
                  setIsDriveBackupModalOpen(false);
                  setBackupNotes('');
                }}
                disabled={isCreatingDriveBackup}
              >
                إلغاء
              </Button>
              <Button
                onClick={handleConfirmDriveBackup}
                isLoading={isCreatingDriveBackup}
                disabled={isCreatingDriveBackup}
                icon={<HardDrive className="w-4 h-4" />}
              >
                {isCreatingDriveBackup ? 'جارٍ إنشاء النسخة...' : 'إنشاء النسخة'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(userToDelete)}
        onClose={() => setUserToDelete(null)}
        onConfirm={handleConfirmDeleteUser}
        title="حذف حساب المستخدم"
        description={
          <>
            سيتم حذف حساب <strong className="font-bold text-text-heading">«{userToDelete?.fullName}»</strong> وإلغاء جلساته.
            لا يمكن التراجع عن هذا الإجراء.
          </>
        }
        confirmText="حذف الحساب"
        loadingText="جارٍ الحذف..."
        isLoading={isDeletingUser}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingImport)}
        onClose={() => setPendingImport(null)}
        onConfirm={handleConfirmImport}
        title="استيراد البيانات القديمة"
        description={
          <>
            سيتم استيراد السجلات إلى مخزن البيانات الفارغ من الملف
            {' '}
            <strong className="font-bold text-text-heading">«{pendingImport?.name}»</strong>.
            ننصح بتنزيل نسخة احتياطية قبل المتابعة.
          </>
        }
        confirmText="استيراد البيانات"
        loadingText="جارٍ الاستعادة..."
        tone="warning"
        isLoading={isImporting}
      />

    </PageContainer>
  );
};
