/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as XLSX from 'xlsx';
import {
  Product,
  StockMovement,
  InventoryAuditRecord,
  UnifiedInvoiceSummary,
} from '../types/inventory';
import { triggerPdfPrint } from './pdfExport';

/**
 * Generic Excel exporter from an array of JSON objects
 */
export function exportToExcel(
  data: Record<string, any>[],
  fileName = 'report.xlsx',
  sheetName = 'البيانات'
): void {
  if (!data || data.length === 0) {
    console.warn('No data to export');
    return;
  }

  const worksheet = XLSX.utils.json_to_sheet(data);

  // Set RTL direction for Excel sheet
  if (!worksheet['!views']) {
    worksheet['!views'] = [{ rightToLeft: true }];
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.substring(0, 31));

  const validFileName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(workbook, validFileName);
}

/**
 * Export unified invoices to Excel with professional Arabic headers
 */
export function exportInvoicesToExcel(
  invoices: UnifiedInvoiceSummary[],
  fileName = `سجل_الفواتير_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const formatted = invoices.map((inv, idx) => ({
    'م': idx + 1,
    'رقم الفاتورة': inv.invoiceNumber,
    'نوع الفاتورة': inv.type === 'purchase' ? 'فاتورة توريد ووارد' : inv.type === 'payment' ? 'فاتورة سداد / تحصيل IN-OUT' : 'فاتورة صرف ومبيعات',
    'التاريخ': inv.date ? new Date(inv.date).toLocaleDateString('ar-EG-u-nu-latn') : '-',
    'الطرف (العميل / المورد)': inv.partyName,
    'رقم الهاتف': inv.partyPhone || '-',
    'عدد الأصناف': inv.itemsCount,
    'إجمالي عدد القطع': inv.totalPieces,
    'المجموع قبل الخصم (ج.م)': inv.grossSubtotal.toLocaleString('ar-EG-u-nu-latn', { minimumFractionDigits: 2 }),
    'إجمالي الخصومات (ج.م)': inv.totalDiscount.toLocaleString('ar-EG-u-nu-latn', { minimumFractionDigits: 2 }),
    'الصافي النهائي (ج.م)': inv.finalTotal.toLocaleString('ar-EG-u-nu-latn', { minimumFractionDigits: 2 }),
    'حالة الدفع': inv.paymentStatus === 'paid' ? 'خالص / نقدي' : inv.paymentStatus === 'credit' ? 'آجل' : inv.paymentStatus === 'overpaid' ? 'دفعة زيادة' : 'سداد جزئي',
    'حالة الفاتورة': inv.status === 'confirmed' ? 'معتمدة' : 'معلقة',
    'المسؤول': inv.performedBy,
    'ملاحظات': inv.notes || '',
  }));

  exportToExcel(formatted, fileName, 'سجل الفواتير');
}

/**
 * Export inventory audit record to Excel with detailed discrepancy columns
 */
export function exportAuditToExcel(
  audit: InventoryAuditRecord,
  fileName = `محضر_جرد_${audit.auditNumber}_${audit.auditDate.slice(0, 10)}.xlsx`
): void {
  const formatted = audit.items.map((item, idx) => ({
    'م': idx + 1,
    'كود الصنف': item.productCode,
    'اسم المنتج': item.productName,
    'الباركود': item.barcode || '-',
    'الوحدة': item.unit,
    'عدد القطع بالكرتونة': item.piecesPerCarton || 1,
    'سعر التكلفة (ج.م)': item.costPrice.toFixed(2),
    'الرصيد الدفتري (المسجل)': item.expectedQuantity,
    'الرصيد الفعلي (العد)': item.countedQuantity,
    'العد الفعلي (كرتونة)': item.countedCartons ?? Math.floor(item.countedQuantity / Math.max(1, item.piecesPerCarton || 1)),
    'العد الفعلي (قطع فرط)': item.countedLoosePieces ?? item.countedQuantity % Math.max(1, item.piecesPerCarton || 1),
    'الفارق بالقطع': item.difference > 0 ? `+${item.difference}` : item.difference,
    'حالة المطابقة': item.status === 'matched' ? 'متطابق تماماً' : item.status === 'surplus' ? 'فائض (+)' : 'عجز (-)',
    'فارق القيمة المالية (ج.م)': item.valuationDifference > 0 ? `+${item.valuationDifference.toFixed(2)}` : item.valuationDifference.toFixed(2),
    'ملاحظات': item.notes || '',
  }));

  exportToExcel(formatted, fileName, `جرد ${audit.auditNumber}`);
}

/**
 * Export product catalog / inventory table to Excel
 */
export function exportInventoryToExcel(
  products: Product[],
  fileName = `مخزون_المنتجات_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const formatted = products.map((p, idx) => ({
    'م': idx + 1,
    'كود الصنف (SKU)': p.code,
    'اسم المنتج': p.name,
    'الشركة / الماركة': p.brand,
    'القسم': p.category,
    'الباركود التجاري': p.barcode,
    'الباركودات الإضافية': Array.isArray(p.additionalBarcodes) ? p.additionalBarcodes.join(', ') : '-',
    'الوحدة': p.unit,
    'القطع بالكرتونة': p.piecesPerCarton || 1,
    'الرصيد المتاح (قطعة)': p.quantity,
    'حد الطلب': p.minStockLimit,
    'سعر الشراء (ج.م)': p.costPrice.toFixed(2),
    'سعر البيع (ج.م)': p.salePrice.toFixed(2),
    'إجمالي قيمة المخزون (ج.م)': (p.quantity * p.costPrice).toFixed(2),
    'موقع التخزين': p.location,
    'الحالة': p.status === 'available' ? 'متوفر' : p.status === 'low_stock' ? 'منخفض' : 'نفد',
  }));

  exportToExcel(formatted, fileName, 'أرصدة الأصناف');
}

/**
 * Export stock movements to Excel
 */
export function exportMovementsToExcel(
  movements: StockMovement[],
  fileName = `حركات_المخزن_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const typeMap: Record<string, string> = {
    stock_in: 'توريد واستلام',
    stock_out: 'صرف وتوزيع',
    initial: 'رصيد افتتاحي',
    adjustment: 'تسوية جرد',
    customer_return: 'مرتجع عميل',
    supplier_return: 'مرتجع لمورد',
  };

  const formatted = movements.map((m, idx) => ({
    'م': idx + 1,
    'التاريخ والوقت': m.timestamp ? new Date(m.timestamp).toLocaleString('ar-EG-u-nu-latn') : '-',
    'نوع الحركة': typeMap[m.type] || m.type,
    'كود الصنف': m.productCode,
    'اسم المنتج': m.productName,
    'الكمية (قطعة)': m.quantity,
    'الرصيد السابق': m.previousStock,
    'الرصيد الجديد': m.newStock,
    'سعر التكلفة (ج.م)': m.unitCost ? m.unitCost.toFixed(2) : '-',
    'المرجع / رقم الفاتورة': m.reference,
    'الطرف (العميل / المورد)': m.party,
    'المسؤول': m.performedBy,
    'ملاحظات': m.notes || '',
  }));

  exportToExcel(formatted, fileName, 'حركات المخزن');
}

/**
 * Triggers standard browser print dialog for PDF saving or printing
 */
export function triggerPrint(): void {
  if (typeof window !== 'undefined') {
    triggerPdfPrint('V-Inventory', 'STANDARD_WIDE');
  }
}
