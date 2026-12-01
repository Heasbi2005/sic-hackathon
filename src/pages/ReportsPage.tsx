/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import {
  BarChart3,
  Download,
  AlertTriangle,
  Boxes,
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldAlert,
  RotateCcw,
  Layers,
  ChevronLeft,
  FileSpreadsheet,
  Printer,
  History,
  Search,
  Filter,
  CheckCircle2,
  Cloud,
} from 'lucide-react';
import { formatEGP, formatDateArabic, getMovementLabel, exportToCSV } from '../utils/inventory';
import { VisualReportModal, ReportType } from '../components/reports/VisualReportModal';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';

export const ReportsPage: React.FC = () => {
  const { products, movements, returns, stats, uploadReportToDrive, workspaceStatus } = useInventory();
  const { navigate } = useRouter();

  const [activeTab, setActiveTab] = useState<'movements' | 'inventory' | 'valuation' | 'reorder' | 'damaged'>('movements');
  const [movementSearch, setMovementSearch] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all');
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);

  // Visual PDF Modal State
  const [isVisualModalOpen, setIsVisualModalOpen] = useState(false);
  const [visualModalReportType, setVisualModalReportType] = useState<ReportType>('movements');

  // Valuation by category
  const categoryValuations = useMemo(() => {
    const map = new Map<string, { count: number; totalQty: number; totalCost: number; totalWholesale: number }>();

    products.forEach(p => {
      const cat = p.category || 'عام';
      const existing = map.get(cat) || { count: 0, totalQty: 0, totalCost: 0, totalWholesale: 0 };
      existing.count += 1;
      existing.totalQty += p.quantity;
      existing.totalCost += p.quantity * p.costPrice;
      existing.totalWholesale += p.quantity * (p.wholesalePrice || p.salePrice);
      map.set(cat, existing);
    });

    const totalVal = stats.totalValuation || 1;
    return Array.from(map.entries()).map(([category, val]) => ({
      category,
      ...val,
      percentage: Math.min(100, Math.round((val.totalWholesale / totalVal) * 100)),
    })).sort((a, b) => b.totalWholesale - a.totalWholesale);
  }, [products, stats.totalValuation]);

  // Reorder analysis
  const reorderList = useMemo(() => {
    return products
      .filter(p => p.quantity <= p.minStockLimit)
      .map(p => {
        const piecesPerCarton = p.piecesPerCarton || 24;
        const targetPieces = p.minStockLimit * 2;
        const deficitPieces = Math.max(0, targetPieces - p.quantity);
        const suggestedCartons = Math.ceil(deficitPieces / piecesPerCarton);
        const estimatedCost = deficitPieces * p.costPrice;
        return {
          ...p,
          piecesPerCarton,
          deficitPieces,
          suggestedCartons,
          estimatedCost,
        };
      })
      .sort((a, b) => b.estimatedCost - a.estimatedCost);
  }, [products]);

  const totalReorderBudget = reorderList.reduce((sum, item) => sum + item.estimatedCost, 0);

  // Damaged goods report
  const damagedProducts = useMemo(() => {
    return products.filter(p => p.damagedQuantity && p.damagedQuantity > 0);
  }, [products]);

  const totalDamagedPieces = damagedProducts.reduce((acc, p) => acc + (p.damagedQuantity || 0), 0);
  const totalDamagedCost = damagedProducts.reduce((acc, p) => acc + ((p.damagedQuantity || 0) * p.costPrice), 0);

  // Filtered movements for tab
  const filteredMovements = useMemo(() => {
    return movements.filter(m => {
      const matchSearch =
        m.productName.toLowerCase().includes(movementSearch.toLowerCase()) ||
        m.productCode.toLowerCase().includes(movementSearch.toLowerCase()) ||
        (m.party && m.party.toLowerCase().includes(movementSearch.toLowerCase())) ||
        (m.reference && m.reference.toLowerCase().includes(movementSearch.toLowerCase()));
      const matchType = movementTypeFilter === 'all' || m.type === movementTypeFilter;
      return matchSearch && matchType;
    });
  }, [movements, movementSearch, movementTypeFilter]);

  // Export functions (CSV / Excel UTF-8 with BOM)
  const handleExportMovements = () => {
    const timeStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'التاريخ والوقت',
      'نوع الحركة',
      'كود الصنف (SKU)',
      'اسم الصنف',
      'الباركود',
      'الكمية بالقطعة',
      'الرصيد السابق',
      'الرصيد بعد الحركة',
      'رقم الإذن / المرجع',
      'الطرف المتعامل (الماركت/المورد)',
      'تكلفة الوحدة (ج.م)',
      'رقم التشغيلة',
      'القائم بالعملية',
      'ملاحظات',
    ];
    const rows = movements.map(m => {
      const label = getMovementLabel(m.type);
      return [
        formatDateArabic(m.timestamp),
        label.title,
        m.productCode,
        m.productName,
        m.barcode || '—',
        `${label.sign}${m.quantity}`,
        m.previousStock,
        m.newStock,
        m.reference || '—',
        m.party || '—',
        m.unitCost || 0,
        m.batchNumber || '—',
        m.performedBy || '—',
        m.notes || '—',
      ];
    });
    exportToCSV(headers, rows, `تقرير_حركة_المخزون_${timeStamp}`);
  };

  const handleExportInventory = () => {
    const timeStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'كود SKU',
      'الباركود الدولي',
      'اسم الصنف',
      'الماركة',
      'التصنيف الغذائي',
      'وحدة القياس',
      'سعة الكرتونة',
      'الرصيد المتاح (قطعة)',
      'الرصيد بالكرتونة',
      'رصيد التوالف',
      'حد الأمان',
      'سعر التكلفة (ج.م)',
      'سعر الجملة (ج.م)',
      'إجمالي التقييم (ج.م)',
      'موقع التخزين',
      'تاريخ الصلاحية',
      'المورد المعتمد',
    ];
    const rows = products.map(p => [
      p.code,
      p.barcode || '—',
      p.name,
      p.brand || '—',
      p.category || '—',
      p.unit || 'قطعة',
      p.piecesPerCarton || 1,
      p.quantity,
      Math.floor(p.quantity / (p.piecesPerCarton || 1)),
      p.damagedQuantity || 0,
      p.minStockLimit,
      p.costPrice,
      p.wholesalePrice || p.salePrice,
      p.quantity * (p.wholesalePrice || p.salePrice),
      p.location || '—',
      p.expiryDate || '—',
      p.supplierName || '—',
    ]);
    exportToCSV(headers, rows, `تقرير_أصناف_المخزون_الحالي_${timeStamp}`);
  };

  const handleExportValuation = () => {
    const timeStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'التصنيف الغذائي',
      'عدد الأصناف',
      'إجمالي الكمية (قطعة)',
      'قيمة التكلفة (ج.م)',
      'قيمة الجملة (ج.م)',
      'النسبة من المخزون',
    ];
    const rows = categoryValuations.map(c => [
      c.category,
      c.count,
      c.totalQty,
      c.totalCost,
      c.totalWholesale,
      `${c.percentage}%`,
    ]);
    exportToCSV(headers, rows, `تقرير_تقييم_مخزون_السلع_${timeStamp}`);
  };

  const handleExportReorder = () => {
    const timeStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'اسم الصنف',
      'كود SKU',
      'الماركة',
      'الرصيد الحالي',
      'حد الأمان',
      'القطع المقترحة',
      'الكراتين المقترحة',
      'التكلفة التقديرية (ج.م)',
      'المورد المعتمد',
    ];
    const rows = reorderList.map(item => [
      item.name,
      item.code,
      item.brand || '—',
      item.quantity,
      item.minStockLimit,
      item.deficitPieces,
      item.suggestedCartons,
      item.estimatedCost,
      item.supplierName || '—',
    ]);
    exportToCSV(headers, rows, `تقرير_نواقص_المخزون_وإعادة_الطلب_${timeStamp}`);
  };

  const handleSaveToDrive = async () => {
    setIsSavingToDrive(true);
    const timeStamp = new Date().toISOString().slice(0, 10);
    let fileName = `تقرير_المخزون_${timeStamp}.csv`;
    let headers: string[] = [];
    let rows: any[][] = [];

    if (activeTab === 'movements') {
      fileName = `تقرير_حركات_المخزون_${timeStamp}.csv`;
      headers = [
        'تاريخ الحركة',
        'نوع الحركة',
        'كود SKU',
        'اسم الصنف',
        'الباركود',
        'الكمية',
        'الرصيد السابق',
        'الرصيد الحالي',
        'المرجع',
        'الطرف المتعامل',
        'تكلفة الوحدة',
        'القائم بالعملية'
      ];
      rows = movements.map(m => {
        const label = getMovementLabel(m.type);
        return [
          formatDateArabic(m.timestamp),
          label.title,
          m.productCode,
          m.productName,
          m.barcode || '—',
          `${label.sign}${m.quantity}`,
          m.previousStock,
          m.newStock,
          m.reference || '—',
          m.party || '—',
          m.unitCost || 0,
          m.performedBy || '—'
        ];
      });
    } else {
      fileName = `تقرير_ارصدة_المخزون_${timeStamp}.csv`;
      headers = ['كود SKU', 'الباركود', 'اسم الصنف', 'الماركة', 'القسم', 'الرصيد', 'حد الطلب', 'سعر التكلفة', 'سعر الجملة', 'الموقع'];
      rows = products.map(p => [p.code, p.barcode || '—', p.name, p.brand || '—', p.category || '—', p.quantity, p.minStockLimit, p.costPrice, p.wholesalePrice || p.salePrice, p.location || '—']);
    }

    const csvContent = '\uFEFF' + [
      headers.join(','),
      ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    try {
      await uploadReportToDrive(fileName, 'text/csv; charset=UTF-8', csvContent, 'Reports');
    } finally {
      setIsSavingToDrive(false);
    }
  };

  const openVisualModal = (type: ReportType) => {
    setVisualModalReportType(type);
    setIsVisualModalOpen(true);
  };

  return (
    <PageContainer>
      {/* Top Header & Export Center */}
      <PageHeader
        title="تقارير الجرد وحركة المخزون"
        description="أرشفة حركة البضائع والأرصدة والتقارير المالية والرقابية"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={handleExportMovements}
              title="تصدير سجل حركات البضاعة كملف Excel / CSV"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#159B62]" />
              <span>حركات البضاعة (Excel)</span>
            </Button>

            <Button
              variant="secondary"
              onClick={handleExportInventory}
              title="تصدير رصيد المخزون الحالي كملف Excel / CSV"
            >
              <Download className="w-4 h-4 text-[#5148D8]" />
              <span>المخزون الحالي (Excel)</span>
            </Button>

            <Button
              variant="secondary"
              onClick={handleSaveToDrive}
              disabled={isSavingToDrive}
              title="حفظ نسخة أرشيفية من التقرير الحالي داخل مجلد Reports على Google Drive"
            >
              <Cloud className={`w-4 h-4 text-[#D99A35] ${isSavingToDrive ? 'animate-bounce' : ''}`} />
              <span>{isSavingToDrive ? 'جاري الحفظ...' : 'حفظ في Google Drive'}</span>
            </Button>

            <Button
              variant="primary"
              onClick={() => openVisualModal(activeTab === 'inventory' ? 'inventory' : activeTab === 'reorder' ? 'reorder' : activeTab === 'valuation' ? 'valuation' : 'movements')}
              title="فتح المعاينة المصورة والطباعة كملف PDF رسمي"
            >
              <Printer className="w-4 h-4" />
              <span>معاينة وتصدير PDF مصور</span>
            </Button>
          </div>
        }
      />

      {/* Tab Switcher */}
      <div className="flex items-center gap-1.5 bg-[#F5F6FA] p-1.5 rounded-xl border border-[#DDE3F0] overflow-x-auto text-xs font-semibold">
        <button
          onClick={() => setActiveTab('movements')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'movements'
              ? 'bg-white text-[#5148D8] shadow-xs font-bold border border-[#DDE3F0]'
              : 'text-[#69738D] hover:text-[#151D3B]'
          }`}
        >
          <History className="w-4 h-4 stroke-[2]" />
          <span>حركة الأصناف ({movements.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('inventory')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'inventory'
              ? 'bg-white text-[#5148D8] shadow-xs font-bold border border-[#DDE3F0]'
              : 'text-[#69738D] hover:text-[#151D3B]'
          }`}
        >
          <Boxes className="w-4 h-4 stroke-[2]" />
          <span>أرصدة المخزون ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('valuation')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'valuation'
              ? 'bg-white text-[#5148D8] shadow-xs font-bold border border-[#DDE3F0]'
              : 'text-[#69738D] hover:text-[#151D3B]'
          }`}
        >
          <Coins className="w-4 h-4 stroke-[2]" />
          <span>تقييم رأس المال</span>
        </button>

        <button
          onClick={() => setActiveTab('reorder')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'reorder'
              ? 'bg-white text-[#D99A35] shadow-xs font-bold border border-[#DDE3F0]'
              : 'text-[#69738D] hover:text-[#151D3B]'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-[#D99A35] stroke-[2]" />
          <span>النواقص وإعادة الطلب ({reorderList.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('damaged')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'damaged'
              ? 'bg-white text-[#DC5252] shadow-xs font-bold border border-[#DDE3F0]'
              : 'text-[#69738D] hover:text-[#151D3B]'
          }`}
        >
          <ShieldAlert className="w-4 h-4 text-[#DC5252] stroke-[2]" />
          <span>التوالف والمعزل ({damagedProducts.length})</span>
        </button>
      </div>

      {/* TAB 1: Stock Movements (حركة الأصناف والتوريد والصرف) */}
      {activeTab === 'movements' && (
        <div className="space-y-6">
          {/* Quick Metrics Header for Movements */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">إجمالي الحركات المسجلة</span>
              <div className="text-2xl font-black text-slate-900 font-mono">
                {movements.length}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">عمليات استلام، صرف، وتسويات</p>
            </div>

            <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">إجمالي الوارد (توريد واستلام)</span>
              <div className="text-2xl font-black text-emerald-600 font-mono">
                +{movements.filter(m => m.type === 'stock_in' || m.type === 'initial').reduce((sum, m) => sum + m.quantity, 0).toLocaleString('ar-EG-u-nu-latn')}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">قطعة تم إدخالها المستودع</p>
            </div>

            <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">إجمالي المنصرف للمحلات</span>
              <div className="text-2xl font-black text-rose-600 font-mono">
                -{movements.filter(m => m.type === 'stock_out').reduce((sum, m) => sum + m.quantity, 0).toLocaleString('ar-EG-u-nu-latn')}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">قطعة تم توزيعها للماركت والعملاء</p>
            </div>

            <div className="bg-white p-4.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">المرتجعات والتسويات</span>
              <div className="text-2xl font-black text-indigo-600 font-mono">
                {movements.filter(m => m.type === 'customer_return' || m.type === 'supplier_return' || m.type === 'adjustment').length}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">حركات فحص ومعالجة رصيد</p>
            </div>
          </div>

          {/* Movements Filter & Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Filter and Search Bar */}
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex flex-1 items-center gap-2.5 w-full md:w-auto">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={movementSearch}
                    onChange={e => setMovementSearch(e.target.value)}
                    placeholder="ابحث باسم الصنف، الكود، العميل، أو المرجع..."
                    className="w-full pl-3 pr-9 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="relative">
                  <select
                    value={movementTypeFilter}
                    onChange={e => setMovementTypeFilter(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
                  >
                    <option value="all">كل أنواع الحركات</option>
                    <option value="stock_in">استلام وتوريد</option>
                    <option value="stock_out">صرف لماركت</option>
                    <option value="customer_return">مرتجع عميل</option>
                    <option value="supplier_return">مرتجع لمورد</option>
                    <option value="adjustment">تسوية جردية</option>
                    <option value="initial">رصيد افتتاحي</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                <span className="text-xs text-slate-500">
                  عرض {filteredMovements.length} من {movements.length} حركة
                </span>
                <button
                  onClick={handleExportMovements}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>تصدير Excel/CSV</span>
                </button>
                <button
                  onClick={() => openVisualModal('movements')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>تقرير PDF مصور</span>
                </button>
              </div>
            </div>

            {/* Movements Data Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">التاريخ والوقت</th>
                    <th className="py-3 px-4 font-bold">نوع العملية</th>
                    <th className="py-3 px-4 font-bold">اسم الصنف وكوده</th>
                    <th className="py-3 px-4 font-bold">الكمية</th>
                    <th className="py-3 px-4 font-bold">الرصيد بعد الحركة</th>
                    <th className="py-3 px-4 font-bold">الطرف / العميل</th>
                    <th className="py-3 px-4 font-bold">رقم الإذن / المرجع</th>
                    <th className="py-3 px-4 font-bold">القائم بالعملية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        لا توجد حركات مطابقة لمعايير البحث المحددة
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map(m => {
                      const label = getMovementLabel(m.type);
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {formatDateArabic(m.timestamp)}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border ${label.badgeClass}`}>
                              <span>{label.title}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-slate-900 leading-tight">{m.productName}</p>
                            <span className="font-mono text-[11px] text-slate-400">{m.productCode}</span>
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                            {label.sign}{m.quantity}
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-indigo-700">
                            {m.newStock}
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-medium">
                            {m.party || '—'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500">
                            {m.reference || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-500 text-[11px]">
                            {m.performedBy || 'مدير المخزن'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Inventory Status (أرصدة المخزون الحالية) */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  جدول جرد الأصناف ورصيد المخزون الفعلي المتاح
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  بيانات تفصيلية للأصناف بالقطع والكراتين، أسعار الشراء والبيع، ومواقع التخزين
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportInventory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>تصدير Excel/CSV</span>
                </button>
                <button
                  onClick={() => openVisualModal('inventory')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>تقرير PDF مصور</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">اسم الصنف</th>
                    <th className="py-3 px-4 font-bold">الباركود الدولي</th>
                    <th className="py-3 px-4 font-bold">الماركة / الفئة</th>
                    <th className="py-3 px-4 font-bold">الرصيد المتاح</th>
                    <th className="py-3 px-4 font-bold">سعر الشراء</th>
                    <th className="py-3 px-4 font-bold">سعر الجملة</th>
                    <th className="py-3 px-4 font-bold">إجمالي التقييم</th>
                    <th className="py-3 px-4 font-bold">الموقع</th>
                    <th className="py-3 px-4 font-bold text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {products.map(p => (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 leading-tight">{p.name}</p>
                        <span className="font-mono text-[11px] text-slate-400">{p.code}</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500">
                        {p.barcode || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <span className="font-semibold">{p.brand || '—'}</span>
                        <span className="text-[10px] text-slate-400 block">{p.category}</span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 text-sm">
                          {p.quantity} {p.unit}
                        </div>
                        {p.piecesPerCarton && p.piecesPerCarton > 1 && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            (يعادل {Math.floor(p.quantity / p.piecesPerCarton)} كرتونة)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {formatEGP(p.costPrice)}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">
                        {formatEGP(p.wholesalePrice || p.salePrice)}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-emerald-700">
                        {formatEGP(p.quantity * (p.wholesalePrice || p.salePrice))}
                      </td>
                      <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                        {p.location || '—'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => navigate(`/products/${p.id}`)}
                          className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer"
                        >
                          تفاصيل الصنف
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Valuation (تقييم المخزون ورأس المال) */}
      {activeTab === 'valuation' && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">إجمالي قيمة المخزون بسعر الجملة</span>
              <div className="text-2xl font-black text-emerald-600 tabular-nums">
                {formatEGP(stats.totalValuation)}
              </div>
              <p className="text-xs text-slate-500 mt-2">القيمة البيعية المتوقعة لكافة الأصناف</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">إجمالي تكلفة الشراء الأساسية</span>
              <div className="text-2xl font-black text-slate-900 tabular-nums">
                {formatEGP(products.reduce((acc, p) => acc + (p.quantity * p.costPrice), 0))}
              </div>
              <p className="text-xs text-slate-500 mt-2">رأس المال الفعلي المجمد في البضاعة</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 block mb-1">هامش الربح الإجمالي المتوقع</span>
              <div className="text-2xl font-black text-indigo-600 tabular-nums">
                {formatEGP(
                  stats.totalValuation - products.reduce((acc, p) => acc + (p.quantity * p.costPrice), 0)
                )}
              </div>
              <p className="text-xs text-slate-500 mt-2">الفرق بين سعر الجملة وتكلفة المصنع</p>
            </div>
          </div>

          {/* Category Breakdown Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                توزيع رأس المال وقيمة المخزون حسب التصنيف الغذائي
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportValuation}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير إكسيل</span>
                </button>
                <button
                  onClick={() => openVisualModal('valuation')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>تقرير PDF مصور</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">التصنيف</th>
                    <th className="py-3 px-4 font-bold">عدد الأصناف</th>
                    <th className="py-3 px-4 font-bold">إجمالي القطع</th>
                    <th className="py-3 px-4 font-bold">قيمة التكلفة</th>
                    <th className="py-3 px-4 font-bold">قيمة الجملة</th>
                    <th className="py-3 px-4 font-bold">نسبة المشاركة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {categoryValuations.map((c, i) => (
                    <tr key={i} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-slate-900">{c.category}</td>
                      <td className="py-3 px-4 font-mono">{c.count} صنف</td>
                      <td className="py-3 px-4 font-mono font-bold text-indigo-600">{c.totalQty.toLocaleString('ar-EG-u-nu-latn')}</td>
                      <td className="py-3 px-4 font-mono">{formatEGP(c.totalCost)}</td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{formatEGP(c.totalWholesale)}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-24 bg-slate-100 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-indigo-600 h-2 rounded-full"
                              style={{ width: `${c.percentage}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-slate-700">{c.percentage}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Reorder (النواقص وإعادة الطلب) */}
      {activeTab === 'reorder' && (
        <div className="space-y-6">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-bold text-amber-900 text-base">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <span>ميزانية الشراء المقترحة لتغطية النواقص: {formatEGP(totalReorderBudget)}</span>
              </div>
              <p className="text-xs text-amber-700 mt-1">
                توصيات كميات التوريد المطلوبة للوصول إلى ضعف حد الأمان لجميع الأصناف المنخفضة
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleExportReorder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-xs cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تحميل أوامر الشراء (Excel)</span>
              </button>
              <button
                onClick={() => openVisualModal('reorder')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold rounded-xl text-xs shadow-xs cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>تقرير PDF مصور</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 font-bold">اسم الصنف</th>
                    <th className="py-3.5 px-4 font-bold">الرصيد المتبقي</th>
                    <th className="py-3.5 px-4 font-bold">حد الأمان</th>
                    <th className="py-3.5 px-4 font-bold">الكمية المقترحة بالكرتونة</th>
                    <th className="py-3.5 px-4 font-bold">التكلفة التقديرية</th>
                    <th className="py-3.5 px-4 font-bold">المورد المعتمد</th>
                    <th className="py-3.5 px-4 font-bold text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {reorderList.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{item.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">{item.code}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-rose-600">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-700">
                        {item.minStockLimit} {item.unit}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold font-mono">
                          +{item.suggestedCartons} كرتونة
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          ({item.deficitPieces} قطعة)
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                        {formatEGP(item.estimatedCost)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700">
                        {item.supplierName || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={() => navigate(`/stock-in?productId=${item.id}`)}
                          className="px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-xs cursor-pointer"
                        >
                          طلب توريد
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Damaged Quarantine (التوالف والمعزل) */}
      {activeTab === 'damaged' && (
        <div className="space-y-6">
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-bold text-rose-900 text-base">
                <ShieldAlert className="w-5 h-5 text-rose-600" />
                <span>إجمالي الخسائر في البضاعة التالفة: {formatEGP(totalDamagedCost)}</span>
              </div>
              <p className="text-xs text-rose-700 mt-1">
                إجمالي {totalDamagedPieces} قطعة تالفة معزولة تحت إجراءات المطالبة والتعويض من الموردين
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate('/returns')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs shadow-xs cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>فتح شاشة المرتجعات والتسوية</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 font-bold text-sm text-slate-900">
              قائمة الأصناف المحتوية على رصيد تالف معزول
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">اسم الصنف</th>
                    <th className="py-3 px-4 font-bold">كود SKU</th>
                    <th className="py-3 px-4 font-bold">الرصيد الصالح للبيع</th>
                    <th className="py-3 px-4 font-bold">الكمية التالفة المعزولة</th>
                    <th className="py-3 px-4 font-bold">تكلفة القطعة</th>
                    <th className="py-3 px-4 font-bold">إجمالي خسارة التالف</th>
                    <th className="py-3 px-4 font-bold">المورد المسؤول</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {damagedProducts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا توجد أي بضائع تالفة معزولة حالياً
                      </td>
                    </tr>
                  ) : (
                    damagedProducts.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-bold text-slate-900">{p.name}</td>
                        <td className="py-3 px-4 font-mono text-slate-500">{p.code}</td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">{p.quantity} {p.unit}</td>
                        <td className="py-3 px-4 font-mono font-bold text-rose-600">
                          {p.damagedQuantity} {p.unit}
                        </td>
                        <td className="py-3 px-4 font-mono">{formatEGP(p.costPrice)}</td>
                        <td className="py-3 px-4 font-mono font-bold text-rose-700">
                          {formatEGP((p.damagedQuantity || 0) * p.costPrice)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">{p.supplierName || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Visual Report & PDF Export Modal */}
      <VisualReportModal
        isOpen={isVisualModalOpen}
        onClose={() => setIsVisualModalOpen(false)}
        reportType={visualModalReportType}
        products={products}
        movements={movements}
        stats={stats}
        categoryValuations={categoryValuations}
        reorderList={reorderList}
        damagedProducts={damagedProducts}
      />
    </PageContainer>
  );
};
