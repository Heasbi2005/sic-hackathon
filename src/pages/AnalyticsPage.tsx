/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import {
  TrendingUp,
  BarChart3,
  Calendar,
  Filter,
  RotateCcw,
  Boxes,
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  Layers,
  ChevronLeft,
  PieChart,
  ShoppingBag,
  ExternalLink,
  Info,
} from 'lucide-react';
import { formatEGP } from '../utils/inventory';

interface AnalyticsData {
  summary: {
    totalProducts: number;
    totalQuantity: number;
    lowStockCount: number;
    totalRevenue: number;
    totalSalesQty: number;
    totalInboundQty: number;
    totalInboundCost: number;
    netUnitsFlow: number;
    totalValuation: number;
  };
  salesOverTime: Array<{
    date: string;
    label: string;
    salesQty: number;
    salesRevenue: number;
    inboundQty: number;
  }>;
  topSellingProducts: Array<{
    productId: string;
    name: string;
    category: string;
    code: string;
    qty: number;
    revenue: number;
    percentageOfTotal: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    count: number;
    totalQty: number;
    totalValuation: number;
    percentage: number;
  }>;
  lowStockItems: Array<{
    id: string;
    name: string;
    code: string;
    category: string;
    quantity: number;
    minStockLimit: number;
    piecesPerCarton: number;
    deficit: number;
    suggestedCartons: number;
    unit: string;
    costPrice: number;
  }>;
  filteredMovementsCount: number;
}

export const AnalyticsPage: React.FC = () => {
  const { products } = useInventory();
  const { currentUser } = useAuth();
  const { navigate } = useRouter();

  // Filters state
  const [dateRange, setDateRange] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [hoveredColumn, setHoveredColumn] = useState<number | null>(null);

  // Extract unique categories
  const categories = useMemo(() => {
    const set = new Set(products.map(p => p.category).filter(Boolean));
    return Array.from(set);
  }, [products]);

  // Fetch analytics from server
  const fetchAnalytics = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (dateRange && dateRange !== 'custom') params.append('dateRange', dateRange);
      if (startDate) params.append('startDate', startDate);
      if (endDate) params.append('endDate', endDate);
      if (selectedProductId) params.append('productId', selectedProductId);
      if (selectedCategory) params.append('category', selectedCategory);

      const res = await fetch(`/api/inventory/analytics?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Failed to fetch analytics:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    fetchAnalytics();
  };

  const handleResetFilters = () => {
    setDateRange('all');
    setStartDate('');
    setEndDate('');
    setSelectedProductId('');
    setSelectedCategory('');
    setTimeout(() => {
      fetch(`/api/inventory/analytics`)
        .then(res => res.json())
        .then(json => setData(json));
    }, 10);
  };

  // Safe Fallback if data is null
  const summary = data?.summary || {
    totalProducts: products.length,
    totalQuantity: 0,
    lowStockCount: 0,
    totalRevenue: 0,
    totalSalesQty: 0,
    totalInboundQty: 0,
    totalInboundCost: 0,
    netUnitsFlow: 0,
    totalValuation: 0,
  };

  const salesOverTime = data?.salesOverTime || [];
  const topSelling = data?.topSellingProducts || [];
  const categoriesData = data?.categoryBreakdown || [];
  const lowStock = data?.lowStockItems || [];

  // Maximum value for column chart scaling
  const maxSalesQty = Math.max(1, ...salesOverTime.map(d => Math.max(d.salesQty, d.inboundQty)));

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12" dir="rtl">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
              <TrendingUp className="w-6 h-6" />
            </span>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              التحليلات والرسوم البيانية
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            متابعة حركة المبيعات الفعلية، دوران المخزون، وتحليل الأصناف الأكثر طلباً وتوزيعاً
          </p>
        </div>

        {currentUser?.role === 'viewer' && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-xs font-semibold">
            <Info className="w-3.5 h-3.5" />
            <span>عرض تحليلي بصلاحية مشاهد (قراءة فقط)</span>
          </div>
        )}
      </div>

      {/* 2. Top Interactive Filters Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
        <form onSubmit={handleApplyFilters} className="space-y-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
            <Filter className="w-4 h-4 text-indigo-600" />
            <span>فلاتر التحليل والمطابقة</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Period selector */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                الفترة الزمنية
              </label>
              <select
                value={dateRange}
                onChange={e => {
                  setDateRange(e.target.value);
                  if (e.target.value !== 'custom') {
                    setStartDate('');
                    setEndDate('');
                  }
                }}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
              >
                <option value="all">كل الفترات المسجلة</option>
                <option value="today">اليوم فقط</option>
                <option value="7days">آخر 7 أيام</option>
                <option value="30days">آخر 30 يوماً</option>
                <option value="month">هذا الشهر الحالي</option>
                <option value="year">هذا العام</option>
                <option value="custom">فترة مخصصة (تحديد تواريخ)</option>
              </select>
            </div>

            {/* Date From */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                من تاريخ
              </label>
              <input
                type="date"
                value={startDate}
                onChange={e => {
                  setStartDate(e.target.value);
                  setDateRange('custom');
                }}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Date To */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                إلى تاريخ
              </label>
              <input
                type="date"
                value={endDate}
                onChange={e => {
                  setEndDate(e.target.value);
                  setDateRange('custom');
                }}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Category Filter */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                التصنيف الغذائي
              </label>
              <select
                value={selectedCategory}
                onChange={e => setSelectedCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">جميع التصنيفات</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Specific Product */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                صنف محدد
              </label>
              <select
                value={selectedProductId}
                onChange={e => setSelectedProductId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 truncate"
              >
                <option value="">كافة الأصناف</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة ضبط</span>
            </button>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>تحديث...</span>
                </>
              ) : (
                <>
                  <Filter className="w-3.5 h-3.5" />
                  <span>تطبيق الفلاتر</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* 3. Summary Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Total Revenue */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">إجمالي قيمة المبيعات</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {formatEGP(summary.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            من صرف {summary.totalSalesQty.toLocaleString('ar-EG-u-nu-latn')} قطعة بضاعة
          </p>
        </div>

        {/* Total Available Quantity */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">الرصيد المتاح بالمخزن</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-indigo-600 tracking-tight">
            {summary.totalQuantity.toLocaleString('ar-EG-u-nu-latn')}{' '}
            <span className="text-xs font-bold text-slate-500">قطعة</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            موزعة على {summary.totalProducts} صنف مسجل
          </p>
        </div>

        {/* Total Inbound Purchases */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">إجمالي التوريدات (الوارد)</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {summary.totalInboundQty.toLocaleString('ar-EG-u-nu-latn')}{' '}
            <span className="text-xs font-bold text-slate-500">قطعة</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            تكلفة توريد: {formatEGP(summary.totalInboundCost)}
          </p>
        </div>

        {/* Low Stock Alerts */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">نواقص تحتاج إعادة طلب</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-black text-amber-600 tracking-tight">
            {summary.lowStockCount}{' '}
            <span className="text-xs font-bold text-slate-500">أصناف</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            أقل من حد الأمان المحدد
          </p>
        </div>
      </div>

      {/* 4. Chart 1 & Chart 2: Column Chart (Sales Activity) & Line Chart (Inbound vs Outbound Trend) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Column Chart — حركة المبيعات وصرف البضاعة */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-indigo-600" />
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  حركة المبيعات وصرف البضاعة (Column Chart)
                </h3>
              </div>
              <span className="text-[11px] text-slate-400 font-medium">
                باليوم والكمية
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2 mb-4">
              مخطط بياني يوضح كميات السلع المنصرفة لمحلات السوبرماركت وقيمة المبيعات المحققة.
            </p>
          </div>

          {salesOverTime.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center bg-slate-50/60 rounded-xl border border-dashed border-slate-200 p-6 text-center">
              <ShoppingBag className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-700">لا توجد حركات مبيعات في الفترة المختارة</p>
              <p className="text-[11px] text-slate-400 mt-1">جرب تغيير الفترة الزمنية أو اختيار صنف آخر</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Interactive SVG / Bar Visualizer */}
              <div className="h-56 flex items-end gap-2 pt-6 pb-2 px-2 border-b border-slate-200 relative">
                {salesOverTime.map((item, idx) => {
                  const heightPercent = Math.max(8, Math.round((item.salesQty / maxSalesQty) * 100));
                  const isHovered = hoveredColumn === idx;
                  return (
                    <div
                      key={item.date}
                      onMouseEnter={() => setHoveredColumn(idx)}
                      onMouseLeave={() => setHoveredColumn(null)}
                      className="flex-1 flex flex-col items-center justify-end h-full relative group cursor-pointer"
                    >
                      {/* Tooltip */}
                      {isHovered && (
                        <div className="absolute -top-14 z-20 bg-slate-900 text-white text-[11px] rounded-lg py-1 px-2.5 shadow-xl whitespace-nowrap animate-in fade-in duration-100">
                          <p className="font-bold text-amber-300">{item.label}</p>
                          <p>صرف: {item.salesQty.toLocaleString('ar-EG-u-nu-latn')} قطعة ({formatEGP(item.salesRevenue)})</p>
                        </div>
                      )}

                      {/* Bar */}
                      <div
                        style={{ height: `${heightPercent}%` }}
                        className={`w-full max-w-[36px] rounded-t-lg transition-all duration-200 ${
                          isHovered ? 'bg-indigo-700 shadow-md scale-y-105' : 'bg-indigo-600 hover:bg-indigo-500'
                        }`}
                      />
                      <span className="text-[10px] text-slate-500 mt-2 truncate max-w-[40px] text-center font-medium">
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Chart Legend */}
              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-indigo-600 inline-block" />
                  <span>كميات الصرف (قطع)</span>
                </span>
                <span className="font-bold text-slate-700">
                  إجمالي الفترة: {summary.totalSalesQty.toLocaleString('ar-EG-u-nu-latn')} قطعة
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Chart 2: Line / Comparison Chart — حركة المخزون عبر الزمن (الوارد مقابل المنصرف) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-emerald-600" />
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  مقارنة الوارد والمنصرف (Inventory Flow)
                </h3>
              </div>
              <span className="text-[11px] text-slate-400 font-medium">
                توريد vs صرف
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-2 mb-4">
              مقارنة ديناميكية بين بضاعة الشحن المستلمة من المصانع والبضاعة المنصرفة للسوبرماركت.
            </p>
          </div>

          {salesOverTime.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center bg-slate-50/60 rounded-xl border border-dashed border-slate-200 p-6 text-center">
              <Boxes className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-xs font-bold text-slate-700">لا توجد سجلات كافية لرسم المقارنة</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Dual bar comparison representation */}
              <div className="h-56 flex items-end gap-3 pt-6 pb-2 px-2 border-b border-slate-200 relative">
                {salesOverTime.map(item => {
                  const inHeight = Math.max(6, Math.round((item.inboundQty / maxSalesQty) * 100));
                  const outHeight = Math.max(6, Math.round((item.salesQty / maxSalesQty) * 100));
                  return (
                    <div key={item.date} className="flex-1 flex items-end justify-center gap-1 h-full group">
                      {/* Inbound Bar (Emerald) */}
                      <div
                        style={{ height: `${inHeight}%` }}
                        className="w-1/2 max-w-[16px] bg-emerald-500 rounded-t-md hover:bg-emerald-600 transition-all"
                        title={`توريد (${item.label}): ${item.inboundQty} قطعة`}
                      />
                      {/* Outbound Bar (Rose) */}
                      <div
                        style={{ height: `${outHeight}%` }}
                        className="w-1/2 max-w-[16px] bg-rose-500 rounded-t-md hover:bg-rose-600 transition-all"
                        title={`صرف (${item.label}): ${item.salesQty} قطعة`}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Chart Legend */}
              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
                    <span>شحنات واردة (استلام)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-rose-500 inline-block" />
                    <span>مبيعات منصرفة (صرف)</span>
                  </span>
                </div>
                <span className="font-bold text-slate-800">
                  صافي الحركة: {(summary.totalInboundQty - summary.totalSalesQty).toLocaleString('ar-EG-u-nu-latn')} قطعة
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 5. Chart 3 & Chart 4: Horizontal Bar Chart (Top Selling) & Donut Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 3: Horizontal Bar Chart — أكثر الأصناف مبيعاً وسحباً */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-indigo-600" />
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                أكثر الأصناف مبيعاً وسحباً (Top Products)
              </h3>
            </div>
            <span className="text-xs bg-indigo-50 text-indigo-700 font-bold px-2.5 py-0.5 rounded-full border border-indigo-100">
              ترتيب الفاعلية
            </span>
          </div>

          {topSelling.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              لا توجد مبيعات مسجلة في هذه الفترة
            </div>
          ) : (
            <div className="space-y-4">
              {topSelling.map((prod, idx) => (
                <div key={prod.productId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-[10px]">
                        {idx + 1}
                      </span>
                      <button
                        onClick={() => navigate(`/products/${prod.productId}`)}
                        className="font-bold text-slate-900 hover:text-indigo-600 transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <span>{prod.name}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </button>
                    </div>
                    <span className="font-bold text-indigo-700 font-mono">
                      {prod.qty.toLocaleString('ar-EG-u-nu-latn')} قطعة ({formatEGP(prod.revenue)})
                    </span>
                  </div>

                  {/* Horizontal Bar */}
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    <div
                      style={{ width: `${Math.min(100, prod.percentageOfTotal)}%` }}
                      className="bg-indigo-600 rounded-full transition-all duration-300"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>التصنيف: {prod.category}</span>
                    <span>يمثل {prod.percentageOfTotal}% من مبيعات الفترة</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Chart 4: Category Distribution (توزيع المخزون حسب التصنيف) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <PieChart className="w-5 h-5 text-indigo-600" />
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                توزيع المخزون وقيمته حسب التصنيف
              </h3>
            </div>
            <span className="text-xs bg-slate-100 text-slate-700 font-bold px-2 py-0.5 rounded-full">
              {categoriesData.length} تصنيفات
            </span>
          </div>

          <div className="space-y-3.5">
            {categoriesData.map(cat => (
              <div key={cat.category} className="p-3 rounded-xl bg-slate-50 border border-slate-100 hover:bg-slate-100/80 transition-colors">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{cat.category}</span>
                    <span className="text-[11px] text-slate-500 font-medium">({cat.count} أصناف)</span>
                  </div>
                  <div className="text-right">
                    <span className="font-extrabold text-slate-900 font-mono">
                      {formatEGP(cat.totalValuation)}
                    </span>
                    <span className="text-slate-400 text-[10px] mr-1">({cat.percentage}%)</span>
                  </div>
                </div>

                {/* Progress Line */}
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, cat.percentage)}%` }}
                    className="h-full bg-gradient-to-l from-indigo-500 to-indigo-700 rounded-full"
                  />
                </div>

                <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                  <span>الكمية بالمخزن: {cat.totalQty.toLocaleString('ar-EG-u-nu-latn')} قطعة</span>
                  <span>متوسط التكلفة: {formatEGP(cat.totalValuation / (cat.totalQty || 1))} / قطعة</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6. Chart 5: Low-Stock Visualization & Critical Reorder Thresholds */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                مؤشر النواقص وحد إعادة الطلب (Reorder Alert Monitor)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                أصناف قاربت على النفاد أو تجاوزت الحد الأدنى للأمان وتحتاج لأوامر توريد عاجلة
              </p>
            </div>
          </div>
          <span className="text-xs bg-amber-50 text-amber-800 font-bold px-3 py-1 rounded-full border border-amber-200">
            {lowStock.length} أصناف حرجة
          </span>
        </div>

        {lowStock.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs bg-emerald-50/50 rounded-xl border border-emerald-100">
            جميع أصناف المستودع رصيدها آمن وفي مستوى الأمان المطلوب 👍
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {lowStock.map(item => {
              const safeRatio = Math.min(100, Math.round((item.quantity / (item.minStockLimit || 1)) * 100));
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-amber-200/80 bg-gradient-to-b from-white to-amber-50/30 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-xs text-slate-900 line-clamp-1">
                        {item.name}
                      </h4>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 shrink-0">
                        عاجل
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                      كود: {item.code} • {item.category}
                    </p>

                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="text-slate-500 text-[11px]">الرصيد المتبقي:</span>
                      <span className="font-extrabold text-rose-600 font-mono">
                        {item.quantity} {item.unit}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs mt-0.5">
                      <span className="text-slate-500 text-[11px]">حد الأمان المطلوب:</span>
                      <span className="font-semibold text-slate-700 font-mono">
                        {item.minStockLimit} {item.unit}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full h-2 bg-slate-100 rounded-full mt-2 overflow-hidden">
                      <div
                        style={{ width: `${safeRatio}%` }}
                        className="h-full bg-rose-500 rounded-full transition-all"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      المتبقي يمثل {safeRatio}% من حد الأمان
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-amber-100 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-slate-500 block">العجز المقترح:</span>
                      <span className="text-xs font-bold text-amber-900">
                        {item.suggestedCartons} كرتونة ({item.deficit} قطعة)
                      </span>
                    </div>

                    {currentUser?.role === 'admin' ? (
                      <button
                        onClick={() => navigate(`/stock-in?productId=${item.id}`)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shadow-2xs transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        <span>طلب توريد</span>
                      </button>
                    ) : (
                      <span className="text-[10px] font-semibold text-slate-400">
                        مطلوب إشعار الإدارة
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
