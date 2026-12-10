/**
 * src/components/agent/ResultTable.tsx — organized read-result tables.
 *
 * Blueprint §12: stock / invoices / low-stock / stock-movement style results
 * render as sortable-ish, filterable tables with Arabic/RTL formatting and
 * row links to the ORIGINAL ERP record (never chat text as the only view).
 *
 * Display-only: numbers coming from SQL as decimal STRINGS are formatted
 * lexically (no float arithmetic, no client-side totals — the server is the
 * only source of truth for every figure).
 */

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Inbox } from 'lucide-react';
import { useRouter } from '../../router/Router';
import { useLocale } from '../../context/LocaleContext';
import {
  PURCHASE_INVOICES_ROUTE,
  SALES_INVOICES_ROUTE,
  STOCKTAKE_ROUTE,
  TREASURY_ROUTE,
  companyRoute,
  customerRoute,
  productRoute,
} from '../../config/routes';

/** Labels for the SQL result fields per locale (unknown keys fall through). */
const LABELS: Record<string, Record<string, string>> = {
  ar: {
    record_id: 'كود الصنف',
    item_record_id: 'كود الصنف',
    name: 'الاسم',
    code: 'الكود',
    barcode: 'الباركود',
    brand: 'البراند',
    category: 'التصنيف',
    unit: 'الوحدة',
    quantity: 'الكمية',
    balance: 'الرصيد',
    min_stock_limit: 'حدّ الطلب',
    cost_price: 'سعر التكلفة',
    sale_price: 'سعر البيع',
    location: 'الموقع',
    warehouse_id: 'المستودع',
    is_archived: 'مؤرشف',
    batch_number: 'رقم الدفعة',
    production_date: 'تاريخ الإنتاج',
    expiry_date: 'تاريخ الانتهاء',
    quantity_remaining: 'المتبقي',
    unit_cost: 'تكلفة الوحدة',
    supplier_record_id: 'كود المورد',
    total_products: 'إجمالي الأصناف',
    total_quantity: 'إجمالي الكميات',
    total_valuation: 'إجمالي التقييم',
    low_stock_count: 'أصناف تحت الحد',
    out_of_stock_count: 'أصناف نافدة',
    expiring_batches_30d: 'دفعات تنتهي خلال 30 يوم',
    parties: 'الأطراف',
    currency: 'العملة',
    generated_at: 'تم الإنشاء',
    product_name: 'الصنف',
    sku: 'كود الصنف',
    condition: 'الحالة',
    action_type: 'الإجراء المقترح',
    priority_class: 'الأولوية',
    current_price: 'السعر الحالي',
    proposed_price: 'السعر المقترح',
    discount_pct: 'نسبة الخصم %',
    inventory_value_at_risk: 'قيمة المخزون المعرض للخطر',
    data_quality: 'جودة البيانات',
    why: 'السبب',
  },
  en: {
    record_id: 'Item code',
    item_record_id: 'Item code',
    name: 'Name',
    code: 'Code',
    barcode: 'Barcode',
    brand: 'Brand',
    category: 'Category',
    unit: 'Unit',
    quantity: 'Quantity',
    balance: 'Balance',
    min_stock_limit: 'Reorder level',
    cost_price: 'Cost price',
    sale_price: 'Sale price',
    location: 'Location',
    warehouse_id: 'Warehouse',
    is_archived: 'Archived',
    batch_number: 'Batch no.',
    production_date: 'Production date',
    expiry_date: 'Expiry date',
    quantity_remaining: 'Remaining',
    unit_cost: 'Unit cost',
    supplier_record_id: 'Supplier code',
    total_products: 'Total items',
    total_quantity: 'Total quantity',
    total_valuation: 'Total valuation',
    low_stock_count: 'Low-stock items',
    out_of_stock_count: 'Out-of-stock items',
    expiring_batches_30d: 'Batches expiring in 30d',
    parties: 'Parties',
    currency: 'Currency',
    generated_at: 'Generated at',
    product_name: 'Product',
    sku: 'SKU',
    condition: 'Condition',
    action_type: 'Recommended action',
    priority_class: 'Priority',
    current_price: 'Current price',
    proposed_price: 'Proposed price',
    discount_pct: 'Discount %',
    inventory_value_at_risk: 'Value at risk',
    data_quality: 'Data quality',
    why: 'Reason',
  },
};

const SUMMARY_KEYS = [
  'total_products',
  'total_quantity',
  'total_valuation',
  'low_stock_count',
  'out_of_stock_count',
  'expiring_batches_30d',
  'parties',
];

/** Lexical decimal-string formatting: "100.000" → "100", "10.500" → "10.5".
 *  Pure string surgery — no Number(), no float math, ever. */
export function formatDecimalText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const s = String(value);
  if (!/^-?\d+\.\d+$/.test(s)) return s;
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [int, frac] = body.split('.');
  const trimmed = frac.replace(/0+$/, '');
  const out = trimmed ? `${int}.${trimmed}` : int;
  return (neg ? '-' : '') + out;
}

/** Groups thousands for display (string-based; input is already canonical). */
function groupDigits(s: string): string {
  if (!/^-?\d+$/.test(s)) return s;
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  return (neg ? '-' : '') + body.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatCell(key: string, value: unknown, locale: 'ar' | 'en'): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? (locale === 'ar' ? 'نعم' : 'Yes') : (locale === 'ar' ? 'لا' : 'No');
  if (Array.isArray(value)) {
    const primitives = value.filter(v => v !== null && v !== undefined && typeof v !== 'object');
    return primitives.length > 0 ? primitives.map(String).join(' · ') : '—';
  }
  if (typeof value === 'object') return '—';
  const s = String(value);
  if (/^-?\d+\.\d+$/.test(s) || /^-?\d+$/.test(s)) {
    const dec = formatDecimalText(s);
    const [int, frac] = dec.split('.');
    const grouped = groupDigits(int);
    return frac ? `${grouped}.${frac}` : grouped;
  }
  // ISO dates → short locale date (display formatting only).
  const loc = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric' });
    }
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' });
    }
  }
  return s;
}

/**
 * Link back to the ORIGINAL record for a result row.
 *
 * Previously every row was assumed to be a product, so customer / supplier /
 * invoice tables rendered an "open" link that navigated to
 * `/products/<a customer id>` — a 404 in the router, which fell back to the
 * dashboard. The link now follows the row's own identity.
 */
function rowLink(row: Record<string, unknown>, tool: string): string | null {
  const id = row.record_id ?? row.item_record_id;
  const recordId = typeof id === 'string' && id ? id : null;

  if (tool.startsWith('customers.')) return recordId ? customerRoute(recordId) : null;
  if (tool.startsWith('suppliers.') || tool.startsWith('companies.')) {
    return companyRoute(recordId);
  }
  if (tool.startsWith('purchase_invoices.')) return PURCHASE_INVOICES_ROUTE;
  if (tool.startsWith('sales_invoices.')) return SALES_INVOICES_ROUTE;
  if (tool.startsWith('payment_vouchers.')) return TREASURY_ROUTE;
  if (tool.startsWith('inventory_audits.')) return STOCKTAKE_ROUTE;
  // Products and stock rows carry a real product id.
  if (recordId && (row.barcode !== undefined || row.code !== undefined || row.balance !== undefined || tool.startsWith('inventory.'))) {
    return productRoute(recordId);
  }
  return recordId ? productRoute(recordId) : null;
}

const ROW_CONTAINER_KEYS = [
  'rows',
  'items',
  'products',
  'batches',
  'data',
  'records',
  'results',
  'documents',
  'invoices',
  'actions',
  'proposals',
  'entitlements',
  'gaps',
  'blockers',
  'warnings',
  'lines',
  'runs',
] as const;

export function extractReadRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result !== null && typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    for (const key of ROW_CONTAINER_KEYS) {
      if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
    }
  }
  return [];
}

/**
 * Scalar fields of an object envelope that no row list covers.
 *
 * Some tools answer with facts, not tables (`intake.get_document` returns the
 * header it read, `intelligence.get_plan` returns a hash and a count). Those
 * results used to be dropped entirely by `hasDisplayableReadData`, so the user
 * saw a prose answer with the actual evidence invisible.
 */
function envelopeFacts(result: unknown): Array<{ key: string; value: string }> {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return [];
  const obj = result as Record<string, unknown>;
  const out: Array<{ key: string; value: string }> = [];
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'ok' || key === 'rows' || key === 'items') continue;
    if (Array.isArray(value) || (value !== null && typeof value === 'object')) continue;
    if (value === null || value === undefined || value === '') continue;
    out.push({ key, value: String(value) });
    if (out.length >= 12) break;
  }
  return out;
}

/** Whether a read envelope carries summary stats or non-empty rows to display as a table/grid. */
export function hasDisplayableReadData(tool: string, result: unknown): boolean {
  if (tool === 'reports.stock_summary' && result !== null && typeof result === 'object' && !Array.isArray(result)) {
    const obj = result as Record<string, unknown>;
    if (SUMMARY_KEYS.some((k) => obj[k] !== undefined)) return true;
  }
  if (extractReadRows(result).length > 0) return true;
  // A tool that answered with facts still has something to show.
  return envelopeFacts(result).length > 0;
}

/** Envelope keys that are noise in a fact list (identity plumbing). */
const FACT_HIDDEN_KEYS = new Set(['tenant_id']);

interface ResultTableProps {
  readonly tool: string;
  readonly result: unknown;
}

export const ResultTable: React.FC<ResultTableProps> = ({ tool, result }) => {
  const { navigate } = useRouter();
  const { locale, t } = useLocale();
  const labels = LABELS[locale] ?? LABELS.ar;
  const [filter, setFilter] = useState('');

  // reports.stock_summary → object of stats.
  const summary = useMemo(() => {
    if (tool !== 'reports.stock_summary' || result === null || typeof result !== 'object' || Array.isArray(result)) {
      return null;
    }
    const obj = result as Record<string, unknown>;
    return SUMMARY_KEYS.filter((k) => obj[k] !== undefined).map((k) => ({
      key: k,
      label: labels[k] ?? k,
      value: formatCell(k, obj[k], locale),
    }));
  }, [tool, result, labels, locale]);

  // Everything else → array of rows.
  const rows = useMemo<Array<Record<string, unknown>>>(() => extractReadRows(result), [result]);

  const columns = useMemo(() => {
    const hidden = new Set([
      'tenant_id',
      'name_norm',
      'action_id',
      'product_id',
      'evidence',
      'calculation_trace',
      'calculation_steps',
      'source_state',
      'batch',
      'assumptions',
      'benefit_basis',
      'demand_impact',
      'approval_required',
      'execution_supported',
      'execution_note',
      'formula',
      'required_units_to_recover_cost',
      'potential_recovery',
      'net_benefit',
    ]);
    const keys: string[] = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (keys.length >= 8) break;
        if (hidden.has(key) || keys.includes(key)) continue;
        const val = row[key];
        if (val !== null && typeof val === 'object') continue;
        keys.push(key);
      }
      if (keys.length >= 8) break;
    }
    return keys;
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (!filter.trim()) return rows;
    const q = filter.trim().toLowerCase();
    return rows.filter((row) =>
      columns.some((c) => String(row[c] ?? '').toLowerCase().includes(q)),
    );
  }, [rows, columns, filter]);

  if (summary) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {summary.map((s) => (
          <div key={s.key} className="rounded-2xl border border-slate-200 bg-white p-3 text-center shadow-xs">
            <div className="text-[11px] font-medium text-slate-500">{s.label}</div>
            <div className="mt-1 text-lg font-bold text-slate-900">{s.value}</div>
          </div>
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    const facts = envelopeFacts(result).filter(f => !FACT_HIDDEN_KEYS.has(f.key));
    if (facts.length > 0) {
      return (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-lg border border-border-default bg-surface-card p-3 text-xs sm:grid-cols-2">
          {facts.map(f => (
            <div key={f.key} className="flex items-baseline justify-between gap-3 border-b border-border-default py-1 last:border-b-0">
              <dt className="shrink-0 font-medium text-text-muted">{labels[f.key] ?? f.key}</dt>
              <dd className="truncate text-end font-semibold text-text-heading">{formatCell(f.key, f.value, locale)}</dd>
            </div>
          ))}
        </dl>
      );
    }
    const isHealthyCheck = tool === 'reports.low_stock' || tool === 'reports.expiring_batches';
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs">
        {isHealthyCheck ? (
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
        ) : (
          <Inbox className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
        )}
        <span>{t('agent.noResults')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t('agent.filterResults')}
        aria-label={t('agent.filterResultsAria')}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
      />
      <div className="overflow-x-auto rounded-lg border border-border-default bg-surface-card shadow-xs">
        <table className="min-w-full text-start text-xs">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {columns.map((c) => (
                <th key={c} className="whitespace-nowrap px-3 py-2 font-semibold">
                  {labels[c] ?? c}
                </th>
              ))}
              <th className="whitespace-nowrap px-3 py-2 font-semibold">{t('agent.recordCol')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.slice(0, 50).map((row, i) => {
              const link = rowLink(row, tool);
              return (
                <tr key={String(row.record_id ?? row.item_record_id ?? row.batch_number ?? i)} className="hover:bg-slate-50">
                  {columns.map((c) => (
                    <td key={c} className="whitespace-nowrap px-3 py-2 text-slate-800">
                      {formatCell(c, row[c], locale)}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2">
                    {link ? (
                      <button
                        type="button"
                        onClick={() => navigate(link)}
                        className="cursor-pointer font-semibold text-info hover:text-info-text hover:underline"
                      >
                        {t('agent.openRecord')}
                      </button>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {visibleRows.length > 50 && (
        <div className="text-center text-[11px] text-slate-400">
          {t('agent.showingFirst')} 50 {t('agent.of')} {visibleRows.length} — {t('agent.refineFilter')}
        </div>
      )}
    </div>
  );
};