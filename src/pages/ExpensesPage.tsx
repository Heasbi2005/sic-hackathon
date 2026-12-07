import React, { useMemo, useState } from 'react';
import { Download, Plus, Receipt, Tag, Trash2 } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { normalizeRole } from '../config/navigation';
import { exportToExcel } from '../utils/exportUtils';
import type { ExpenseCategory, ExpenseRecord } from '../types/inventory';
import {
  Button,
  ConfirmDialog,
  DataGrid,
  type DataGridColumn,
  Input,
  PageContainer,
  PageHeader,
  Select,
} from '../components/ui';
import { EntityDrawer } from '../components/patterns';

const DEFAULT_EXPENSE_CATEGORIES = ['إيجار', 'رواتب', 'كهرباء ومياه', 'نقل وشحن', 'صيانة', 'مصروفات عامة'];

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const ExpensesPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    expenses,
    expenseCategories,
    currency,
    createExpense,
    deleteExpense,
    createExpenseCategory,
    updateExpenseCategory,
    showToast,
  } = useInventory();
  const { t } = useLocale();

  const canWrite = normalizeRole(currentUser?.role) !== 'viewer';
  const isAdmin = normalizeRole(currentUser?.role) === 'admin';

  // Quick-add row state
  const [quickDate, setQuickDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [quickCategory, setQuickCategory] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [adding, setAdding] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Category manager drawer
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCat, setEditingCat] = useState<{ id: string; name: string } | null>(null);
  const [catBusy, setCatBusy] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeCategoryNames = useMemo(() => {
    const customActive = expenseCategories.filter(c => c.isActive).map(c => c.name);
    const merged = [...customActive];
    for (const def of DEFAULT_EXPENSE_CATEGORIES) {
      const disabled = expenseCategories.some(
        c => !c.isActive && c.name.trim().toLowerCase() === def.toLowerCase()
      );
      if (!disabled && !merged.some(m => m.toLowerCase() === def.toLowerCase())) {
        merged.push(def);
      }
    }
    return merged;
  }, [expenseCategories]);

  const filterCategoryOptions = useMemo(() => {
    const names = new Set<string>(activeCategoryNames);
    for (const exp of expenses) {
      if (exp.categoryName) names.add(exp.categoryName);
    }
    return [...names];
  }, [activeCategoryNames, expenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter(exp => {
      if (categoryFilter !== 'all' && exp.categoryName !== categoryFilter) return false;
      const day = (exp.date || '').slice(0, 10);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (!q) return true;
      return (
        exp.categoryName.toLowerCase().includes(q) ||
        (exp.note && exp.note.toLowerCase().includes(q)) ||
        exp.createdBy.toLowerCase().includes(q)
      );
    });
  }, [expenses, categoryFilter, fromDate, toDate, search]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || adding) return;
    const amt = Number(quickAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('أدخل مبلغاً أكبر من الصفر', 'error');
      return;
    }
    const chosenName = quickCategory || activeCategoryNames[0] || 'مصروفات عامة';
    const matchedCat = expenseCategories.find(
      c => c.name.trim().toLowerCase() === chosenName.trim().toLowerCase()
    );
    setAdding(true);
    try {
      const res = await createExpense({
        date: quickDate,
        categoryId: matchedCat?.id,
        categoryName: chosenName,
        amount: amt,
        note: quickNote.trim(),
      });
      if (res.success) {
        setQuickAmount('');
        setQuickNote('');
      }
    } finally {
      setAdding(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim() || catBusy) return;
    setCatBusy(true);
    try {
      const res = await createExpenseCategory(newCategoryName.trim());
      if (res.success) {
        setNewCategoryName('');
      }
    } finally {
      setCatBusy(false);
    }
  };

  const handleRenameCategory = async (cat: ExpenseCategory) => {
    if (!editingCat || !editingCat.name.trim() || catBusy) return;
    setCatBusy(true);
    try {
      const res = await updateExpenseCategory(cat.id, { name: editingCat.name.trim() });
      if (res.success) setEditingCat(null);
    } finally {
      setCatBusy(false);
    }
  };

  const handleToggleCategory = async (cat: ExpenseCategory) => {
    if (catBusy) return;
    setCatBusy(true);
    try {
      await updateExpenseCategory(cat.id, { isActive: !cat.isActive });
    } finally {
      setCatBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteExpense(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    if (filteredExpenses.length === 0) {
      showToast('لا توجد بيانات للتصدير', 'info');
      return;
    }
    exportToExcel(
      filteredExpenses.map(e => ({
        التاريخ: e.date,
        التصنيف: e.categoryName,
        المبلغ: e.amount,
        المصدر: t('expenses.sourceTreasury'),
        ملاحظة: e.note || '',
        بواسطة: e.createdBy,
      })),
      `المصروفات_${new Date().toISOString().slice(0, 10)}`
    );
  };

  const columns = useMemo<Array<DataGridColumn<ExpenseRecord>>>(
    () => [
      {
        id: 'date',
        header: t('expenses.date'),
        width: 115,
        stickyStart: true,
        accessorFn: r => r.date,
        cell: r => <span className="tabular-nums ltr-isolate">{r.date.slice(0, 10)}</span>,
      },
      {
        id: 'categoryName',
        header: t('expenses.category'),
        width: 160,
        accessorFn: r => r.categoryName,
        cell: r => <span className="font-semibold text-text-heading">{r.categoryName}</span>,
      },
      {
        id: 'amount',
        header: `${t('expenses.amount')} · ${currency}`,
        width: 130,
        numeric: true,
        accessorFn: r => r.amount,
        footerAggregate: 'sum',
        cell: r => <span className="font-semibold text-danger-text">{fmt(r.amount)}</span>,
      },
      {
        id: 'note',
        header: t('expenses.note'),
        width: 260,
        accessorFn: r => r.note || '—',
        cell: r => <span className="text-text-body">{r.note || '—'}</span>,
      },
      {
        id: 'createdBy',
        header: t('expenses.createdBy'),
        width: 140,
        accessorFn: r => r.createdBy,
        cell: r => <span className="text-text-muted">{r.createdBy}</span>,
      },
    ],
    [currency, t]
  );

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={t('expenses.title')}
        icon={<Receipt className="size-5" />}
        actions={
          <div className="flex items-center gap-2">
            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                icon={<Tag className="size-3.5" />}
                onClick={() => setCategoriesOpen(true)}
              >
                {t('expenses.manageCategories')}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="size-3.5" />}
              onClick={handleExport}
            >
              Excel
            </Button>
          </div>
        }
      />

      {/* EntryGrid-style inline quick-add bar */}
      {canWrite && (
        <form
          onSubmit={handleQuickAdd}
          className="grid grid-cols-1 items-end gap-2 rounded-lg border border-border-default bg-surface-card p-2.5 sm:grid-cols-12"
        >
          <div className="sm:col-span-2">
            <Input
              label={t('expenses.date')}
              type="date"
              required
              value={quickDate}
              onChange={e => setQuickDate(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="sm:col-span-3">
            <Select
              label={t('expenses.category')}
              value={quickCategory || activeCategoryNames[0] || ''}
              onChange={e => setQuickCategory(e.target.value)}
              className="h-8 text-xs"
            >
              {activeCategoryNames.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Input
              label={`${t('expenses.amount')} (${currency})`}
              type="number"
              min="0.01"
              step="0.01"
              required
              placeholder="0.00"
              value={quickAmount}
              onChange={e => setQuickAmount(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="sm:col-span-3">
            <Input
              label={t('expenses.note')}
              type="text"
              placeholder="بيان المصروف..."
              value={quickNote}
              onChange={e => setQuickNote(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={adding}
              icon={<Plus className="size-3.5" />}
              className="w-full"
            >
              {t('expenses.addExpense')}
            </Button>
          </div>
        </form>
      )}

      <DataGrid
        gridId="expenses-grid"
        rows={filteredExpenses}
        columns={columns}
        getRowId={r => r.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="ابحث في المصروفات..."
        emptyMessage={t('expenses.empty')}
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t('expenses.category')}
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs text-text-heading"
            >
              <option value="all">كل التصنيفات</option>
              {filterCategoryOptions.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="من تاريخ"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
            />
            <input
              type="date"
              aria-label="إلى تاريخ"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
            />
          </div>
        }
        rowActions={
          isAdmin
            ? row => (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(row)}
                  title="حذف المصروف"
                  aria-label="حذف المصروف"
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded text-text-muted transition-colors hover:bg-danger-bg hover:text-danger-text"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )
            : undefined
        }
      />

      <EntityDrawer
        open={categoriesOpen}
        onClose={() => {
          setCategoriesOpen(false);
          setEditingCat(null);
        }}
        title={t('expenses.manageCategories')}
      >
        <div className="space-y-4">
          <form onSubmit={handleAddCategory} className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label="تصنيف جديد"
                placeholder="مثال: تغليف، تسويق..."
                value={newCategoryName}
                onChange={e => setNewCategoryName(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" isLoading={catBusy} disabled={!newCategoryName.trim()}>
              إضافة
            </Button>
          </form>

          <div className="divide-y divide-border-default rounded-lg border border-border-default">
            {expenseCategories.length === 0 ? (
              <p className="p-4 text-center text-xs text-text-muted">
                تُستخدم التصنيفات الافتراضية حالياً؛ أضف تصنيفاً مخصصاً لتعديله أو تعطيله.
              </p>
            ) : (
              expenseCategories.map(cat => (
                <div key={cat.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  {editingCat?.id === cat.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editingCat.name}
                        onChange={e => setEditingCat({ id: cat.id, name: e.target.value })}
                        className="h-7 flex-1 rounded border border-border-input px-2 text-xs"
                      />
                      <Button size="sm" variant="primary" onClick={() => void handleRenameCategory(cat)}>
                        حفظ
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingCat(null)}>
                        إلغاء
                      </Button>
                    </div>
                  ) : (
                    <>
                      <span
                        className={`font-medium ${
                          cat.isActive ? 'text-text-heading' : 'text-text-muted line-through'
                        }`}
                      >
                        {cat.name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingCat({ id: cat.id, name: cat.name })}
                        >
                          تعديل
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleToggleCategory(cat)}
                        >
                          {cat.isActive ? 'تعطيل' : 'تفعيل'}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </EntityDrawer>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="حذف المصروف"
        description={
          deleteTarget
            ? `سيتم حذف مصروف «${deleteTarget.categoryName}» بقيمة ${fmt(deleteTarget.amount)} ${currency} وإعادة المبلغ لرصيد الخزينة.`
            : ''
        }
        confirmText="حذف"
        tone="danger"
        isLoading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </PageContainer>
  );
};
