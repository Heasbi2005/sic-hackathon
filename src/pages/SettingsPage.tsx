import { DriveAttachments } from '../components/common/DriveAttachments';
import { apiFetch } from '../services/api';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { useInventory } from '../context/InventoryContext';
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
  Folder,
  FolderOpen,
  HardDrive,
  Cloud,
  MessageCircle,
  X,
} from 'lucide-react';

type SettingsTab = 'general' | 'users' | 'sheets' | 'integrity' | 'backup';
type GooglePhase = 'disconnected' | 'connecting' | 'connected' | 'reauth' | 'error';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
  </svg>
);

export const SettingsPage: React.FC = () => {
  const {
    expiryAlertDays,
    setExpiryAlertDays,
    storeName,
    setStoreName,
    currency,
    setCurrency,
    users,
    currentUser,
    fetchUsers,
    inviteUser,
    setUserStatus,
    deleteUser,
    workspaceStatus,
    googleConnectionError,
    connectGoogleWorkspace,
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

  // Google Workspace actions
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [isSyncingWorkspace, setIsSyncingWorkspace] = useState(false);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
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
  const isDriveConnected = Boolean(workspaceStatus?.connected);
  const needsReauth = Boolean(workspaceStatus?.needsReauth);
  const isConfigured = Boolean(workspaceStatus?.configured);

  const googlePhase: GooglePhase = isConnectingGoogle
    ? 'connecting'
    : isDriveConnected
      ? 'connected'
      : connectError
        ? 'error'
        : needsReauth
          ? 'reauth'
          : 'disconnected';

  const googleStatusBadge = {
    connected: { label: 'متصل', variant: 'success' as const, icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    connecting: { label: 'جارٍ الاتصال...', variant: 'brand' as const, icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" /> },
    reauth: { label: 'يحتاج إعادة ربط', variant: 'warning' as const, icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    error: { label: 'فشل الاتصال', variant: 'error' as const, icon: <AlertTriangle className="w-3.5 h-3.5" /> },
    disconnected: { label: 'غير متصل', variant: 'neutral' as const, icon: <Cloud className="w-3.5 h-3.5" /> },
  }[googlePhase];

  const backupsFolder = workspaceStatus?.subfolders?.['Backups'];
  const attachmentsFolder = workspaceStatus?.subfolders?.['Attachments'];
  const backupsReady = workspaceStatus?.backupsFolderReady ?? Boolean(backupsFolder?.id);
  const attachmentsReady = workspaceStatus?.attachmentsFolderReady ?? Boolean(attachmentsFolder?.id);

  const handleConnectGoogle = async () => {
    setConnectError(null);
    setIsConnectingGoogle(true);
    try {
      const connected = await connectGoogleWorkspace();
      if (!connected) {
        setConnectError('لم يكتمل ربط Google Drive. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.');
      }
      await fetchWorkspaceStatus();
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleSyncWorkspace = async () => {
    if (!isDriveConnected) {
      showToast('اربط Google Drive أولاً قبل المزامنة.', 'error');
      return;
    }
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
      if (!status) showToast('تعذّر تحديث حالة Google Drive. أعد المحاولة.', 'error');
      else setConnectError(null);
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
    `معرف ملف النظام: ${workspaceStatus?.spreadsheetId || 'غير متاح'}`,
    `رابط النظام: ${window.location.origin}`,
    `نوع التخزين: ${workspaceStatus?.storageMode === 'google_workspace' ? 'Google Workspace' : workspaceStatus?.storageMode || 'غير معروف'}`,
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
    { id: 'sheets', label: 'الربط السحابي', icon: <Cloud className="w-4 h-4" /> },
    { id: 'integrity', label: 'سلامة البيانات', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'backup', label: 'النسخ الاحتياطي', icon: <Database className="w-4 h-4" /> },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="الإعدادات"
        description="بيانات المنشأة، المستخدمون والصلاحيات، ربط Google Drive، والنسخ الاحتياطي."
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
        className="flex items-center gap-1 overflow-x-auto rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-1"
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
                  ? 'border border-[#DDE3F0] bg-white font-bold text-[#433BBF] shadow-xs'
                  : 'font-semibold text-[#69738D] hover:text-[#151D3B]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.id === 'sheets' && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isDriveConnected ? 'bg-[#159B62]' : needsReauth ? 'bg-[#D99A35]' : 'bg-[#C6CEE0]'
                  }`}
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
              <h2 className="flex items-center gap-2 text-base font-bold text-[#151D3B]">
                <Building2 className="h-5 w-5 text-[#5148D8]" />
                <span>بيانات المنشأة</span>
              </h2>
              <p className="mt-1 text-xs text-[#69738D]">
                تظهر هذه البيانات في الفواتير والتقارير المطبوعة.
              </p>
            </div>

            <form onSubmit={handleSaveGeneral} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="store-name" className="mb-1.5 block text-xs font-semibold text-[#151D3B]">
                    اسم المنشأة أو المستودع <span className="text-[#DC5252]">*</span>
                  </label>
                  <input
                    id="store-name"
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={tempStoreName}
                    onChange={e => setTempStoreName(e.target.value)}
                    className="w-full rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3.5 py-2.5 text-base sm:text-sm min-h-[42px] sm:min-h-0 text-[#151D3B] transition-colors focus:border-[#5148D8] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#5148D8] disabled:opacity-60"
                  />
                </div>

                <div>
                  <label htmlFor="store-currency" className="mb-1.5 block text-xs font-semibold text-[#151D3B]">
                    رمز العملة
                  </label>
                  <input
                    id="store-currency"
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={tempCurrency}
                    onChange={e => setTempCurrency(e.target.value)}
                    className="w-full rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3.5 py-2.5 text-base sm:text-sm min-h-[42px] sm:min-h-0 font-bold text-[#151D3B] transition-colors focus:border-[#5148D8] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#5148D8] disabled:opacity-60"
                  />
                </div>
                  <label className="block text-sm font-bold mt-4">بدء تنبيهات الصلاحية قبل (أيام)<input type="number" min="60" max="3650" step="1" disabled={!isAdmin} value={tempExpiryDays} onChange={event=>setTempExpiryDays(Math.max(60,Number(event.target.value) || 60))} className="block w-full border border-[#DDE3F0] rounded-xl p-3 mt-2" /><span className="mt-1 block text-xs font-normal text-slate-500">الحد الأدنى 60 يوماً، ثم تتصاعد التنبيهات عند 30، 14، 7، و3 أيام.</span></label>
              </div>

              {isAdmin ? (
                <div className="flex justify-end border-t border-[#DDE3F0] pt-4">
                  <Button type="submit" disabled={isSavingGeneral} isLoading={isSavingGeneral} icon={<Save className="w-4 h-4" />}>
                    حفظ التغييرات
                  </Button>
                </div>
              ) : (
                <p className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3 py-2 text-[11px] text-[#69738D]">
                  تعديل بيانات المنشأة متاح لمدير النظام فقط.
                </p>
              )}
            </form>
          </Card>

          <Card>
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-[#151D3B]">
              <ShieldCheck className="h-5 w-5 text-[#159B62]" />
              <span>الحساب الحالي</span>
            </h2>

            <dl className="space-y-3 text-xs">
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3">
                <dt className="text-[#69738D]">الاسم</dt>
                <dd className="mt-0.5 font-bold text-[#151D3B]">{currentUser?.fullName}</dd>
              </div>
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3">
                <dt className="text-[#69738D]">اسم المستخدم</dt>
                <dd className="mt-0.5 font-bold text-[#151D3B]">{currentUser?.username}</dd>
              </div>
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3">
                <dt className="text-[#69738D]">الصلاحية</dt>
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
          <div className="flex flex-col gap-4 border-b border-[#DDE3F0] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-[#151D3B]">
                <Users className="h-5 w-5 text-[#5148D8]" />
                <span>المستخدمون والصلاحيات</span>
              </h2>
              <p className="mt-1 text-xs text-[#69738D]">
                هذا النظام مخصص لحساب المالك المعتمد فقط. لا يمكن إضافة حسابات أخرى.
              </p>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[680px] text-right text-xs">
              <thead>
                <tr className="border-b border-[#DDE3F0] bg-[#F7F8FC] font-semibold text-[#69738D]">
                  <th className="px-4 py-3">المستخدم</th>
                  <th className="px-4 py-3">البريد الإلكتروني</th>
                  <th className="px-4 py-3">الصلاحية</th>
                  <th className="px-4 py-3">الحالة</th>
                  <th className="px-4 py-3">آخر دخول</th>
                  <th className="px-4 py-3 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE3F0]">
                {users.map(user => (
                  <tr key={user.id} className="transition-colors hover:bg-[#F7F8FC]">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold ${
                          user.role === 'admin' ? 'bg-[#EEF0FF] text-[#433BBF]' : 'bg-[#EAF7EE] text-[#0F7048]'
                        }`}>
                          {user.fullName.split(' ').map(word => word[0]).slice(0, 2).join('')}
                        </div>
                        <div>
                          <p className="font-bold text-[#151D3B]">{user.fullName}</p>
                          <p className="text-[11px] text-[#8690A8]">@{user.username}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[11px] text-[#4F5873]" dir="ltr">{user.email}</td>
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
                    <td className="px-4 py-3.5 text-[11px] text-[#69738D]">
                      {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString('ar-EG-u-nu-latn') : 'لم يدخل بعد'}
                    </td>
                    <td className="px-4 py-3.5">
                      {user.role === 'admin' ? (
                        <span className="block text-center text-[11px] text-[#8690A8]">—</span>
                      ) : (
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setUserStatus(user.id, user.status === 'active' ? 'deactivated' : 'active')}
                            aria-label={user.status === 'active' ? `تعطيل حساب ${user.fullName}` : `تنشيط حساب ${user.fullName}`}
                            title={user.status === 'active' ? 'تعطيل الحساب' : 'تنشيط الحساب'}
                            className={`rounded-lg border p-1.5 transition-colors cursor-pointer ${
                              user.status === 'active'
                                ? 'border-[#F8E5C4] bg-[#FDF6E9] text-[#946619] hover:bg-[#FAEACB]'
                                : 'border-[#D4EEDC] bg-[#EAF7EE] text-[#0F7048] hover:bg-[#D5EFDF]'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setUserToDelete({ id: user.id, fullName: user.fullName })}
                            aria-label={`حذف حساب ${user.fullName}`}
                            title="حذف الحساب"
                            className="rounded-lg border border-[#F9D6D6] bg-[#FDF0F0] p-1.5 text-[#C94242] transition-colors hover:bg-[#FAE1E1] cursor-pointer"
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
          <div className="md:hidden divide-y divide-[#DDE3F0]">
            {users.map(user => (
              <div key={user.id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                      user.role === 'admin' ? 'bg-[#EEF0FF] text-[#433BBF]' : 'bg-[#EAF7EE] text-[#0F7048]'
                    }`}>
                      {user.fullName.split(' ').map(word => word[0]).slice(0, 2).join('')}
                    </div>
                    <div>
                      <p className="font-bold text-sm text-[#151D3B]">{user.fullName}</p>
                      <p className="text-xs text-[#8690A8]">@{user.username}</p>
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

                <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#69738D]">البريد:</span>
                    <span className="font-mono text-[#151D3B]" dir="ltr">{user.email}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#69738D]">آخر دخول:</span>
                    <span className="text-[#151D3B]">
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
                          ? 'border-[#F8E5C4] bg-[#FDF6E9] text-[#946619] hover:bg-[#FAEACB]'
                          : 'border-[#D4EEDC] bg-[#EAF7EE] text-[#0F7048] hover:bg-[#D5EFDF]'
                      }`}
                    >
                      <Power className="h-4 w-4" />
                      <span>{user.status === 'active' ? 'تعطيل الحساب' : 'تنشيط الحساب'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUserToDelete({ id: user.id, fullName: user.fullName })}
                      className="py-2 px-3 rounded-xl border border-[#F9D6D6] bg-[#FDF0F0] text-[#C94242] hover:bg-[#FAE1E1] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px] transition-colors"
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

      {/* Google Workspace */}
      {activeTab === 'sheets' && (
        <div className="space-y-6">
          {workspaceStatus?.lastSyncError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">تعذّر مزامنة البيانات مع Google Drive. يرجى التحقق من الاتصال قبل متابعة العمل.</div>}
          <Card className="space-y-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DDE3F0] bg-[#F7F8FC]">
                  <GoogleMark className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#151D3B]">ربط Google Drive</h2>
                    <Badge variant={googleStatusBadge.variant} icon={googleStatusBadge.icon}>
                      {googleStatusBadge.label}
                    </Badge>
                  </div>
                  <p className="mt-1 max-w-xl text-xs leading-relaxed text-[#69738D]">
                    يُستخدم Drive لحفظ النسخ الاحتياطية والمرفقات، مع مزامنة قاعدة البيانات إلى Google Sheets.
                  </p>
                </div>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  {googlePhase !== 'connected' ? (
                    <Button
                      onClick={handleConnectGoogle}
                      isLoading={isConnectingGoogle}
                      disabled={isConnectingGoogle}
                      icon={isConnectingGoogle ? undefined : <GoogleMark className="w-4 h-4" />}
                    >
                      {isConnectingGoogle
                        ? 'جارٍ الاتصال...'
                        : googlePhase === 'reauth'
                          ? 'إعادة الربط'
                          : 'ربط Google Drive'}
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        onClick={handleSyncWorkspace}
                        isLoading={isSyncingWorkspace}
                        icon={<RefreshCw className="w-4 h-4" />}
                      >
                        {isSyncingWorkspace ? 'جارٍ المزامنة...' : 'مزامنة الآن'}
                      </Button>
                      <Button
                        onClick={() => setIsDriveBackupModalOpen(true)}
                        disabled={!backupsReady}
                        icon={<HardDrive className="w-4 h-4" />}
                      >
                        نسخة احتياطية
                      </Button>
                      {(!backupsReady || !attachmentsReady) && (
                        <Button variant="secondary" onClick={handleConnectGoogle} isLoading={isConnectingGoogle}>
                          إصلاح المجلدات
                        </Button>
                      )}

                    </>
                  )}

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
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3.5 py-2.5 text-xs text-[#69738D]">
                يمكنك الاطلاع على حالة الربط فقط. إدارة الاتصال متاحة لمدير النظام.
              </div>
            )}

            {connectError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#F9D6D6] bg-[#FDF0F0] px-3.5 py-2.5 text-xs text-[#A83535]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="flex-1">{googleConnectionError || connectError}</span>
                <button
                  type="button"
                  onClick={() => setConnectError(null)}
                  className="rounded p-0.5 hover:bg-[#FAE1E1] cursor-pointer"
                  aria-label="إغلاق رسالة الخطأ"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {googlePhase === 'reauth' && (
              <div className="flex items-start gap-2 rounded-xl border border-[#F8E5C4] bg-[#FDF6E9] px-3.5 py-2.5 text-xs text-[#946619]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  إعدادات Drive والمجلدات محفوظة، لكن جلسة Google انتهت. اضغط «إعادة الربط» لاستئناف المزامنة والنسخ الاحتياطي دون إنشاء مجلدات جديدة.
                </span>
              </div>
            )}

            {googlePhase === 'disconnected' && (
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3.5 py-2.5 text-xs leading-relaxed text-[#69738D]">
                لم يتم الربط بعد. سيُنشئ النظام مجلداً رئيسياً باسم «Inventory Management System» ويستخدمه دائماً، فلا تتكرر المجلدات عند إعادة الربط.
              </div>
            )}

            {/* Connection summary */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
                <p className="text-[11px] text-[#69738D]">حساب Google</p>
                <p className="mt-1 truncate text-xs font-bold text-[#151D3B]" title={workspaceStatus?.userEmail || currentUser?.email || ''}>
                  {workspaceStatus?.userEmail || currentUser?.email || 'لم يتم الربط'}
                </p>
              </div>
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
                <p className="text-[11px] text-[#69738D]">آخر مزامنة</p>
                <p className="mt-1 text-xs font-bold text-[#151D3B]">
                  {workspaceStatus?.lastSyncTimestamp
                    ? new Date(workspaceStatus.lastSyncTimestamp).toLocaleString('ar-EG-u-nu-latn', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })
                    : 'لا توجد مزامنة بعد'}
                </p>
              </div>
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
                <p className="text-[11px] text-[#69738D]">آخر نسخة احتياطية</p>
                <p className="mt-1 text-xs font-bold text-[#151D3B]">
                  {workspaceStatus?.lastBackupTimestamp
                    ? new Date(workspaceStatus.lastBackupTimestamp).toLocaleString('ar-EG-u-nu-latn', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })
                    : 'لا توجد نسخة سحابية بعد'}
                </p>
              </div>
              <div className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
                <p className="text-[11px] text-[#69738D]">نمط التخزين</p>
                <p className="mt-1 text-xs font-bold text-[#151D3B]">
                  {isConfigured ? 'محلي + Google Sheets' : 'محلي فقط'}
                </p>
              </div>
            </div>

            {/* Folder verification */}
            <div className="rounded-xl border border-[#DDE3F0] p-4">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#151D3B]">
                  <FolderOpen className="h-4 w-4 text-[#D99A35]" />
                  <span>مجلدات Google Drive</span>
                </h3>
                {workspaceStatus?.driveFolderUrl && (
                  <a
                    href={workspaceStatus.driveFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5148D8] hover:text-[#433BBF]"
                  >
                    <span>فتح المجلد الرئيسي</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { key: 'Backups', label: 'مجلد النسخ الاحتياطي', description: 'النسخ الاحتياطية السحابية', ready: backupsReady, url: backupsFolder?.url },
                  { key: 'Attachments', label: 'مجلد المرفقات', description: 'مرفقات الفواتير والمستندات', ready: attachmentsReady, url: attachmentsFolder?.url },
                ].map(folder => (
                  <li
                    key={folder.key}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Folder className="h-4 w-4 shrink-0 text-[#8690A8]" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#151D3B]">{folder.label}</p>
                        <p className="truncate text-[10px] text-[#69738D]">{folder.description}</p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant={folder.ready && isDriveConnected ? 'success' : 'warning'}>
                        {folder.ready ? (isDriveConnected ? 'متصل' : 'محفوظ') : 'غير مهيأ'}
                      </Badge>
                      {folder.url && (
                        <a
                          href={folder.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`فتح ${folder.label}`}
                          className="rounded p-1 text-[#69738D] transition-colors hover:bg-white hover:text-[#5148D8]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {workspaceStatus?.spreadsheetUrl && (
                <a
                  href={workspaceStatus.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#DDE3F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#151D3B] transition-colors hover:bg-[#F7F8FC]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#159B62]" />
                  <span>فتح قاعدة بيانات Google Sheets</span>
                  <ExternalLink className="h-3 w-3 text-[#69738D]" />
                </a>
              )}
            </div>

            {workspaceStatus?.lastBackupUrl && (
              <a
                href={workspaceStatus.lastBackupUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5148D8] hover:text-[#433BBF]"
              >
                <HardDrive className="h-4 w-4" />
                <span>فتح آخر نسخة احتياطية: {workspaceStatus.lastBackupName}</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </Card>
        </div>
      )}

      {/* Read-only reconciliation: detects discrepancies and never rewrites history. */}
      {activeTab === 'integrity' && (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#151D3B]">
                    <ShieldCheck className="h-5 w-5 text-[#5148D8]" />
                    <span>مطابقة مصادر الحقيقة</span>
                  </h2>
                  {reconciliation && (
                    <Badge variant={reconciliation.healthy ? 'success' : 'error'}>
                      {reconciliation.healthy ? 'متطابق' : 'توجد فروق تحتاج مراجعة'}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#69738D]">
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
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-[#F9D6D6] bg-[#FDF0F0] p-3 text-xs text-[#A83535]">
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
                  <div key={String(label)} className="rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3">
                    <p className="text-[11px] text-[#69738D]">{label}</p>
                    <p className={`mt-1 font-mono text-xl font-bold ${label === 'أخطاء' && Number(value) > 0 ? 'text-[#DC5252]' : label === 'تحذيرات' && Number(value) > 0 ? 'text-[#B97F22]' : 'text-[#151D3B]'}`}>{value}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {reconciliation && reconciliation.issues.length === 0 && (
            <Card className="border-[#D4EEDC] bg-[#EAF7EE]">
              <div className="flex items-start gap-3 text-[#0F7048]">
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
              <div className="border-b border-[#DDE3F0] p-4">
                <h3 className="text-sm font-bold text-[#151D3B]">الفروق المكتشفة ({reconciliation.issues.length})</h3>
                <p className="mt-1 text-[11px] text-[#69738D]">راجع المستند الأصلي ونفّذ مسار التصحيح المقترح. لا تعدّل سجل حركة المخزون أو السداد يدوياً.</p>
              </div>
              <div className="divide-y divide-[#DDE3F0]">
                {reconciliation.issues.map(issue => (
                  <article key={issue.id} className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={issue.severity === 'error' ? 'error' : 'warning'}>
                            {issue.severity === 'error' ? 'خطأ' : 'تحذير'}
                          </Badge>
                          <span className="font-mono text-[10px] text-[#8690A8]" dir="ltr">{issue.entityType} · {issue.entityId}</span>
                        </div>
                        <p className="mt-2 text-xs font-bold leading-relaxed text-[#151D3B]">{issue.message}</p>
                        {(issue.expected !== undefined || issue.actual !== undefined) && (
                          <p className="mt-1 font-mono text-[11px] text-[#69738D]" dir="ltr">expected: {String(issue.expected ?? '—')} · actual: {String(issue.actual ?? '—')}</p>
                        )}
                      </div>
                      <div className="max-w-xl rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3 text-[11px] leading-relaxed text-[#4F5873] sm:w-1/2">
                        <strong className="mb-1 block text-[#151D3B]">مسار التصحيح الآمن</strong>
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
              <h2 className="flex items-center gap-2 text-base font-bold text-[#151D3B]">
                <Database className="h-5 w-5 text-[#5148D8]" />
                <span>النسخ الاحتياطي والاستعادة</span>
              </h2>
              <p className="mt-1 text-xs text-[#69738D]">
                نزّل نسخة كاملة من بيانات النظام أو استعد نسخة سابقة.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex h-full flex-col justify-between rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-4">
                <div>
                  <h3 className="text-sm font-bold text-[#151D3B]">نسخة JSON كاملة</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#69738D]">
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

              <div className="flex h-full flex-col justify-between rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-4">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#151D3B]">
                    <FileSpreadsheet className="h-4 w-4 text-[#159B62]" />
                    <span>ملف Excel</span>
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#69738D]">
                    نسخة من قاعدة البيانات موزعة على أوراق العمل الرسمية.
                  </p>
                </div>
                <Button variant="secondary" className="mt-4 w-full" onClick={handleExcelBackup} icon={<Download className="h-4 w-4" />}>تنزيل ملف Excel</Button>
              </div>

              <div className="flex h-full flex-col justify-between rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-4">
                <div>
                  <h3 className="text-sm font-bold text-[#151D3B]">استيراد البيانات القديمة</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#69738D]">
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
                  className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#DDE3F0] bg-white px-4 py-2 text-sm font-medium text-[#151D3B] shadow-xs transition-colors ${
                    isAdmin ? 'cursor-pointer hover:bg-[#F7F8FC]' : 'cursor-not-allowed opacity-60'
                  }`}
                >
                  <Upload className="h-4 w-4 text-[#5148D8]" />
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
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-[#128C7E] bg-[#25D366] px-4 py-2.5 text-sm font-bold text-[#083B32] shadow-sm transition-colors hover:bg-[#20BD5A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#128C7E] focus-visible:ring-offset-2"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  تواصل مع الشركة المطورة
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </Card>
          )}
          <DriveAttachments />
        </div>
      )}

      {/* Invite modal */}
      {isInviteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#151D3B]/40 p-4 backdrop-blur-xs"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-title"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isSubmittingInvite) setIsInviteModalOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#DDE3F0] bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[#DDE3F0] p-5">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-[#5148D8]" />
                <h2 id="invite-title" className="text-base font-bold text-[#151D3B]">
                  دعوة مستخدم جديد
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                disabled={isSubmittingInvite}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-[#69738D] hover:bg-[#F5F6FA] cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {latestInviteLink ? (
              <div className="space-y-4 p-5">
                <div className="rounded-xl border border-[#D4EEDC] bg-[#EAF7EE] p-3.5 text-xs text-[#0F7048]">
                  <p className="font-bold">تم إنشاء الحساب بنجاح.</p>
                  <p className="mt-1 text-[#4F5873]">
                    شارك رابط الدعوة مع المستخدم ليتمكن من الدخول بصلاحية قراءة فقط.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-2.5 text-xs">
                  <span className="truncate" dir="ltr">{window.location.origin}{latestInviteLink}</span>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    aria-label="نسخ رابط الدعوة"
                    className="shrink-0 rounded-lg border border-[#DDE3F0] bg-white p-1.5 text-[#5148D8] hover:bg-[#F5F6FA] cursor-pointer"
                  >
                    {copiedLink ? <Check className="h-4 w-4 text-[#159B62]" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>

                <div className="flex justify-end border-t border-[#DDE3F0] pt-4">

                </div>
              </div>
            ) : (
              <form onSubmit={handleInviteSubmit} className="space-y-3.5 p-5">
                <div>
                  <label htmlFor="invite-name" className="mb-1 block text-xs font-semibold text-[#151D3B]">
                    الاسم الكامل <span className="text-[#DC5252]">*</span>
                  </label>
                  <input
                    id="invite-name"
                    type="text"
                    required
                    value={inviteFullName}
                    onChange={e => setInviteFullName(e.target.value)}
                    className="w-full rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-[#5148D8] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#5148D8]"
                  />
                </div>

                <div>
                  <label htmlFor="invite-email" className="mb-1 block text-xs font-semibold text-[#151D3B]">
                    البريد الإلكتروني <span className="text-[#DC5252]">*</span>
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={e => setInviteEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-[#5148D8] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#5148D8]"
                    dir="ltr"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[#DDE3F0] pt-3.5">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#151D3B]/40 p-4 backdrop-blur-xs"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-backup-title"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !isCreatingDriveBackup) setIsDriveBackupModalOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#DDE3F0] bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5">
              <div className="mb-3 flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE0FA] bg-[#EEF0FF] text-[#5148D8]">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="drive-backup-title" className="text-base font-bold text-[#151D3B]">
                    نسخة احتياطية على Google Drive
                  </h2>
                  <p className="text-[11px] text-[#69738D]">
                    داخل مجلد النسخ الاحتياطي المعتمد.
                  </p>
                </div>
              </div>

              <label htmlFor="backup-notes" className="mb-1.5 block text-xs font-semibold text-[#151D3B]">
                ملاحظات اختيارية
              </label>
              <input
                id="backup-notes"
                type="text"
                value={backupNotes}
                onChange={e => setBackupNotes(e.target.value)}
                placeholder="مثال: جرد نهاية الأسبوع"
                disabled={isCreatingDriveBackup}
                className="w-full rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] px-3.5 py-2 text-base sm:text-sm min-h-[42px] sm:min-h-0 focus:border-[#5148D8] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#5148D8] disabled:opacity-60"
              />

              <div className="mt-3 rounded-xl border border-[#DDE3F0] bg-[#F7F8FC] p-3 text-[11px] text-[#69738D]">
                <div className="flex items-center justify-between gap-2">
                  <span>المسار</span>
                  <span className="font-mono font-semibold text-[#151D3B]" dir="ltr">
                    Inventory Management System / Backups
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#DDE3F0] bg-[#F7F8FC] p-3.5">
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
            سيتم حذف حساب <strong className="font-bold text-[#151D3B]">«{userToDelete?.fullName}»</strong> وإلغاء جلساته.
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
            <strong className="font-bold text-[#151D3B]">«{pendingImport?.name}»</strong>.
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
