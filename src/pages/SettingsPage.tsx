import React, { useEffect, useState } from 'react';
import {
  Building2,
  Download,
  Landmark,
  Plus,
  Printer,
  Save,
  Settings,
  SlidersHorizontal,
  Tags,
  Users,
  X,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { TeamPanel } from '../components/team/TeamPanel';
import { LanguageSwitcher } from '../components/common/LanguageSwitcher';
import {
  Button,
  Checkbox,
  Input,
  PageContainer,
  PageHeader,
  Select,
} from '../components/ui';

type SettingsTab = 'business' | 'users' | 'catalog' | 'opening' | 'printing' | 'preferences';

const DEFAULT_CATEGORIES = ['مقرمشات', 'مشروبات', 'ألبان', 'شوكولاتة وبسكويت', 'سلع غذائية'];
const DEFAULT_UNITS = ['قطعة', 'باكت', 'كرتونة', 'عبوة', 'كيلو'];

export const SettingsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { t } = useLocale();
  const { search, navigate } = useRouter();
  const {
    storeName,
    currency,
    expiryAlertDays,
    openingBalance,
    productCategories,
    productUnits,
    appSettings,
    isSoundEnabled,
    toggleSound,
    updateTenantSettings,
    getBackupJSON,
    showToast,
  } = useInventory();

  const isAdmin = currentUser?.role === 'admin';

  const readTab = (): SettingsTab => {
    const tab = new URLSearchParams(search).get('tab');
    if (
      tab === 'business' ||
      tab === 'users' ||
      tab === 'catalog' ||
      tab === 'opening' ||
      tab === 'printing' ||
      tab === 'preferences'
    ) {
      return tab;
    }
    if (tab === 'general') return 'business';
    return 'business';
  };

  const [activeTab, setActiveTab] = useState<SettingsTab>(readTab);
  useEffect(() => {
    setActiveTab(readTab());
  }, [search]);

  // 1. Business info
  const [nameDraft, setNameDraft] = useState(storeName);
  const [currencyDraft, setCurrencyDraft] = useState(currency);
  const [phoneDraft, setPhoneDraft] = useState(appSettings.phone || '');
  const [addressDraft, setAddressDraft] = useState(appSettings.address || '');
  const [regDraft, setRegDraft] = useState(appSettings.commercialReg || '');
  const [taxDraft, setTaxDraft] = useState(appSettings.taxId || '');
  const [saving, setSaving] = useState(false);

  // 3. Categories & Units
  const [categoriesDraft, setCategoriesDraft] = useState<string[]>(
    productCategories.length ? productCategories : DEFAULT_CATEGORIES
  );
  const [unitsDraft, setUnitsDraft] = useState<string[]>(
    productUnits.length ? productUnits : DEFAULT_UNITS
  );
  const [newCatInput, setNewCatInput] = useState('');
  const [newUnitInput, setNewUnitInput] = useState('');

  // 4. Opening balance
  const [openingAmountDraft, setOpeningAmountDraft] = useState(
    openingBalance ? String(openingBalance.amount) : ''
  );
  const [openingDateDraft, setOpeningDateDraft] = useState(
    openingBalance?.asOfDate || new Date().toISOString().slice(0, 10)
  );

  // 5. Printing
  const [printProfileDraft, setPrintProfileDraft] = useState<
    'A4' | 'THERMAL_80' | 'THERMAL_58' | 'STANDARD_WIDE'
  >(appSettings.defaultPrintProfile || 'A4');
  const [footerNoteDraft, setFooterNoteDraft] = useState(
    appSettings.invoiceFooterNote || 'البضاعة المباعة ترد وتستبدل طبقاً للشروط'
  );
  const [showTaxRegDraft, setShowTaxRegDraft] = useState(
    appSettings.showTaxAndRegOnInvoice !== false
  );

  // 6. Preferences
  const [expiryDaysDraft, setExpiryDaysDraft] = useState(String(expiryAlertDays || 60));

  useEffect(() => {
    setNameDraft(storeName);
    setCurrencyDraft(currency);
    setExpiryDaysDraft(String(expiryAlertDays || 60));
    setPhoneDraft(appSettings.phone || '');
    setAddressDraft(appSettings.address || '');
    setRegDraft(appSettings.commercialReg || '');
    setTaxDraft(appSettings.taxId || '');
    setPrintProfileDraft(appSettings.defaultPrintProfile || 'A4');
    setFooterNoteDraft(appSettings.invoiceFooterNote || 'البضاعة المباعة ترد وتستبدل طبقاً للشروط');
    setShowTaxRegDraft(appSettings.showTaxAndRegOnInvoice !== false);
    if (productCategories.length) setCategoriesDraft(productCategories);
    if (productUnits.length) setUnitsDraft(productUnits);
    if (openingBalance) {
      setOpeningAmountDraft(String(openingBalance.amount));
      setOpeningDateDraft(openingBalance.asOfDate);
    }
  }, [storeName, currency, expiryAlertDays, appSettings, productCategories, productUnits, openingBalance]);

  const selectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    navigate(tab === 'business' ? '/settings' : `/settings?tab=${tab}`, { replace: true });
  };

  const saveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving || !nameDraft.trim()) return;
    setSaving(true);
    try {
      const res = await updateTenantSettings({
        storeName: nameDraft.trim(),
        currency: currencyDraft.trim() || 'ج.م',
        appSettings: {
          phone: phoneDraft.trim(),
          address: addressDraft.trim(),
          commercialReg: regDraft.trim(),
          taxId: taxDraft.trim(),
        },
      });
      if (res.success) showToast('تم حفظ بيانات المنشأة');
    } finally {
      setSaving(false);
    }
  };

  const saveCatalog = async (nextCats: string[], nextUnits: string[]) => {
    if (!isAdmin || saving) return;
    setSaving(true);
    try {
      const res = await updateTenantSettings({
        productCategories: nextCats,
        productUnits: nextUnits,
      });
      if (res.success) showToast('تم حفظ التصنيفات والوحدات');
    } finally {
      setSaving(false);
    }
  };

  const saveOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const amt = Number(openingAmountDraft);
    if (!Number.isFinite(amt) || amt < 0 || !openingDateDraft) {
      showToast('أدخل مبلغاً غير سالب وتاريخاً صحيحاً', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await updateTenantSettings({
        openingBalance: { amount: amt, asOfDate: openingDateDraft },
      });
      if (res.success) showToast('تم تحديث الرصيد الافتتاحي للخزينة');
    } finally {
      setSaving(false);
    }
  };

  const savePrinting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    setSaving(true);
    try {
      const res = await updateTenantSettings({
        appSettings: {
          defaultPrintProfile: printProfileDraft,
          invoiceFooterNote: footerNoteDraft.trim(),
          showTaxAndRegOnInvoice: showTaxRegDraft,
        },
      });
      if (res.success) showToast('تم حفظ إعدادات الطباعة والفواتير');
    } finally {
      setSaving(false);
    }
  };

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const days = Math.max(60, Math.min(3650, Math.floor(Number(expiryDaysDraft) || 60)));
    setSaving(true);
    try {
      const res = await updateTenantSettings({ expiryAlertDays: days });
      if (res.success) showToast('تم حفظ التفضيلات');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([getBackupJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hesabi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('تم تنزيل النسخة الاحتياطية');
  };

  const navTabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'business', label: t('settings.tabBusiness'), icon: <Building2 className="size-4" /> },
    { id: 'users', label: t('settings.tabUsers'), icon: <Users className="size-4" /> },
    { id: 'catalog', label: t('settings.tabCategoriesUnits'), icon: <Tags className="size-4" /> },
    { id: 'opening', label: t('settings.tabOpeningBalance'), icon: <Landmark className="size-4" /> },
    { id: 'printing', label: t('settings.tabPrinting'), icon: <Printer className="size-4" /> },
    { id: 'preferences', label: t('settings.tabPreferences'), icon: <SlidersHorizontal className="size-4" /> },
  ];

  return (
    <PageContainer className="gap-3">
      <PageHeader title={t('settings.title')} icon={<Settings className="size-5" />} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[220px_1fr]">
        {/* Left/Start Tab List */}
        <nav
          role="tablist"
          aria-label={t('settings.tabsLabel')}
          className="flex flex-row gap-1 overflow-x-auto rounded-lg border border-border-default bg-surface-card p-1.5 md:flex-col md:self-start"
        >
          {navTabs.map(tab => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(tab.id)}
                className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-start text-xs font-medium transition-colors ${
                  active
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Section */}
        <section className="rounded-lg border border-border-default bg-surface-card p-5">
          {activeTab === 'business' && (
            <form onSubmit={saveBusiness} className="max-w-xl space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabBusiness')}</h2>
                <p className="text-xs text-text-muted">تظهر هذه البيانات على الفواتير والتقارير المطبوعة.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input label="اسم المنشأة" required disabled={!isAdmin} value={nameDraft} onChange={e => setNameDraft(e.target.value)} />
                <Input label="رمز العملة" required disabled={!isAdmin} value={currencyDraft} onChange={e => setCurrencyDraft(e.target.value)} />
                <Input label="رقم الهاتف" disabled={!isAdmin} value={phoneDraft} onChange={e => setPhoneDraft(e.target.value)} />
                <Input label="العنوان" disabled={!isAdmin} value={addressDraft} onChange={e => setAddressDraft(e.target.value)} />
                <Input label="السجل التجاري" disabled={!isAdmin} value={regDraft} onChange={e => setRegDraft(e.target.value)} />
                <Input label="البطاقة الضريبية" disabled={!isAdmin} value={taxDraft} onChange={e => setTaxDraft(e.target.value)} />
              </div>
              {isAdmin && (
                <Button type="submit" size="sm" isLoading={saving} icon={<Save className="size-3.5" />}>
                  {t('common.save')}
                </Button>
              )}
            </form>
          )}

          {activeTab === 'users' && (
            <div className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabUsers')}</h2>
                <p className="text-xs text-text-muted">إدارة أعضاء المتجر والدعوات وصلاحيات الوصول.</p>
              </div>
              {isAdmin ? (
                <TeamPanel />
              ) : (
                <p className="text-xs text-text-muted">إدارة المستخدمين متاحة لمدير النظام فقط.</p>
              )}
            </div>
          )}

          {activeTab === 'catalog' && (
            <div className="max-w-2xl space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabCategoriesUnits')}</h2>
                <p className="text-xs text-text-muted">التصنيفات والوحدات المتاحة عند إضافة وتعديل الأصناف.</p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-text-heading">تصنيفات الأصناف</h3>
                <div className="flex flex-wrap gap-1.5">
                  {categoriesDraft.map(cat => (
                    <span
                      key={cat}
                      className="inline-flex items-center gap-1 rounded-md border border-border-default bg-surface-muted px-2.5 py-1 text-xs"
                    >
                      <span>{cat}</span>
                      {isAdmin && (
                        <button
                          type="button"
                          aria-label={`حذف ${cat}`}
                          onClick={() => {
                            const next = categoriesDraft.filter(c => c !== cat);
                            setCategoriesDraft(next);
                            void saveCatalog(next, unitsDraft);
                          }}
                          className="cursor-pointer text-text-muted hover:text-danger-text"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      placeholder="تصنيف جديد..."
                      value={newCatInput}
                      onChange={e => setNewCatInput(e.target.value)}
                      className="h-8 max-w-xs text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      icon={<Plus className="size-3.5" />}
                      onClick={() => {
                        const val = newCatInput.trim();
                        if (!val || categoriesDraft.includes(val)) return;
                        const next = [...categoriesDraft, val];
                        setCategoriesDraft(next);
                        setNewCatInput('');
                        void saveCatalog(next, unitsDraft);
                      }}
                    >
                      إضافة
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-border-default pt-4">
                <h3 className="text-xs font-semibold text-text-heading">وحدات القياس</h3>
                <div className="flex flex-wrap gap-1.5">
                  {unitsDraft.map(unit => (
                    <span
                      key={unit}
                      className="inline-flex items-center gap-1 rounded-md border border-border-default bg-surface-muted px-2.5 py-1 text-xs"
                    >
                      <span>{unit}</span>
                      {isAdmin && (
                        <button
                          type="button"
                          aria-label={`حذف ${unit}`}
                          onClick={() => {
                            const next = unitsDraft.filter(u => u !== unit);
                            setUnitsDraft(next);
                            void saveCatalog(categoriesDraft, next);
                          }}
                          className="cursor-pointer text-text-muted hover:text-danger-text"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      placeholder="وحدة جديدة..."
                      value={newUnitInput}
                      onChange={e => setNewUnitInput(e.target.value)}
                      className="h-8 max-w-xs text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      icon={<Plus className="size-3.5" />}
                      onClick={() => {
                        const val = newUnitInput.trim();
                        if (!val || unitsDraft.includes(val)) return;
                        const next = [...unitsDraft, val];
                        setUnitsDraft(next);
                        setNewUnitInput('');
                        void saveCatalog(categoriesDraft, next);
                      }}
                    >
                      إضافة
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'opening' && (
            <form onSubmit={saveOpening} className="max-w-md space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabOpeningBalance')}</h2>
                <p className="text-xs text-text-muted">يُضاف هذا الرصيد كنقطة بداية لحساب رصيد الخزينة الفعلي.</p>
              </div>
              <Input
                label={`قيمة الرصيد الافتتاحي (${currency})`}
                type="number"
                min="0"
                step="0.01"
                required
                disabled={!isAdmin}
                value={openingAmountDraft}
                onChange={e => setOpeningAmountDraft(e.target.value)}
              />
              <Input
                label="بتاريخ"
                type="date"
                required
                disabled={!isAdmin}
                value={openingDateDraft}
                onChange={e => setOpeningDateDraft(e.target.value)}
              />
              {isAdmin && (
                <Button type="submit" size="sm" isLoading={saving} icon={<Save className="size-3.5" />}>
                  {t('common.save')}
                </Button>
              )}
            </form>
          )}

          {activeTab === 'printing' && (
            <form onSubmit={savePrinting} className="max-w-lg space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabPrinting')}</h2>
                <p className="text-xs text-text-muted">إعداد مقاس الطباعة الافتراضي وتذييل الفواتير والسندات.</p>
              </div>
              <Select
                label="مقاس الطباعة الافتراضي"
                disabled={!isAdmin}
                value={printProfileDraft}
                onChange={e => setPrintProfileDraft(e.target.value as typeof printProfileDraft)}
              >
                <option value="A4">A4 (مستند قياسي)</option>
                <option value="THERMAL_80">حراري 80mm (إيصال)</option>
                <option value="THERMAL_58">حراري 58mm (إيصال)</option>
                <option value="STANDARD_WIDE">عريض أفقي</option>
              </Select>
              <Input
                label="نص تذييل الفاتورة"
                disabled={!isAdmin}
                value={footerNoteDraft}
                onChange={e => setFooterNoteDraft(e.target.value)}
              />
              <Checkbox
                label="إظهار السجل التجاري والبطاقة الضريبية على الفاتورة"
                disabled={!isAdmin}
                checked={showTaxRegDraft}
                onChange={e => setShowTaxRegDraft(e.target.checked)}
              />
              {isAdmin && (
                <Button type="submit" size="sm" isLoading={saving} icon={<Save className="size-3.5" />}>
                  {t('common.save')}
                </Button>
              )}
            </form>
          )}

          {activeTab === 'preferences' && (
            <div className="max-w-xl space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-text-heading">{t('settings.tabPreferences')}</h2>
                <p className="text-xs text-text-muted">اللغة والتنبيهات والنسخ الاحتياطي السريع.</p>
              </div>

              <div className="flex items-center justify-between border-b border-border-default pb-4">
                <span className="text-xs font-medium text-text-heading">{t('settings.languageTitle')}</span>
                <LanguageSwitcher variant="pill" />
              </div>

              <div className="flex items-center justify-between border-b border-border-default pb-4">
                <span className="text-xs font-medium text-text-heading">التنبيهات الصوتية للنواقص</span>
                <Checkbox checked={isSoundEnabled} onChange={() => toggleSound()} label={isSoundEnabled ? 'مفعّل' : 'صامت'} />
              </div>

              <form onSubmit={savePreferences} className="flex flex-wrap items-end gap-3 border-b border-border-default pb-4">
                <div className="w-56">
                  <Input
                    label="بدء تنبيه الصلاحية قبل (يوم)"
                    type="number"
                    min="60"
                    max="3650"
                    disabled={!isAdmin}
                    value={expiryDaysDraft}
                    onChange={e => setExpiryDaysDraft(e.target.value)}
                  />
                </div>
                {isAdmin && (
                  <Button type="submit" size="sm" isLoading={saving} icon={<Save className="size-3.5" />}>
                    {t('common.save')}
                  </Button>
                )}
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-text-heading">النسخ الاحتياطي</span>
                <Button type="button" variant="outline" size="sm" icon={<Download className="size-3.5" />} onClick={handleDownloadBackup}>
                  تنزيل JSON
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PageContainer>
  );
};
