import fs from 'fs';
import * as XLSX from 'xlsx';

const db = JSON.parse(fs.readFileSync('data/inventory-database.json', 'utf8'));
const wb = XLSX.utils.book_new();

// 1. Products
const productHeaders = [
  'معرف الصنف (ID)', 'كود الصنف', 'الباركود الدولي', 'اسم الصنف', 'الماركة / الشركة المصنعة',
  'القسم والتصنيف', 'الوحدة', 'عدد القطع بالكرتونة', 'الرصيد المتاح (قطع)', 'رصيد التوالف (قطع)',
  'حد إعادة الطلب (قطع)', 'سعر التكلفة (ج.م)', 'سعر بيع التجزئة (ج.م)', 'سعر بيع الجملة (ج.م)',
  'موقع التخزين والرف', 'كود المورد', 'اسم المورد / الشركة', 'تاريخ الصلاحية', 'رقم التشغيلة (الباتش)',
  'حالة الصنف', 'تاريخ الإنشاء', 'تاريخ آخر تحديث'
];
const productRows: any[][] = [productHeaders];
for (const p of db.products || []) {
  productRows.push([
    p.id, p.code, p.barcode, p.name, p.brand, p.category, p.unit, p.piecesPerCarton || 1,
    p.quantity, p.damagedQuantity || 0, p.minStockLimit, p.costPrice, p.salePrice,
    p.wholesalePrice || p.salePrice, p.location || '', p.supplierId || '', p.supplierName || '',
    p.expiryDate || '', p.batchNumber || '', p.status, p.createdAt || '', p.updatedAt || ''
  ]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(productRows), 'Products');

// 2. Categories
const catHeaders = ['معرف القسم', 'اسم القسم', 'الوصف', 'تاريخ الإنشاء'];
const catRows: any[][] = [catHeaders];
const categories = Array.from(new Set((db.products || []).map((p: any) => p.category)));
categories.forEach((cat, i) => {
  catRows.push([`CAT-${String(i + 1).padStart(3, '0')}`, cat, `قسم ${cat}`, new Date().toISOString()]);
});
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(catRows), 'Categories');

// 3. Companies
const compHeaders = ['معرف الشركة', 'اسم الشركة / المصنع', 'كود الشركة', 'نوع النشاط', 'دولة المنشأ', 'ملاحظات', 'حالة النشاط', 'تاريخ التسجيل'];
const compRows: any[][] = [compHeaders];
for (const c of db.companies || []) {
  compRows.push([c.id, c.name, c.code || '', c.type || '', c.country || '', c.notes || '', c.active !== false ? 'نشط' : 'معطل', c.createdAt || '']);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(compRows), 'Companies');

// 4. Suppliers
const supHeaders = ['معرف المورد', 'اسم المورد / الشركة', 'مسؤول الاتصال', 'رقم الهاتف', 'المدينة / المحافظة', 'أقسام التوريد', 'إجمالي التوريدات', 'ملاحظات', 'تاريخ الإضافة'];
const supRows: any[][] = [supHeaders];
for (const s of db.suppliers || []) {
  supRows.push([s.id, s.name, s.contactPerson || '', s.phone || '', s.city || '', (s.categories || []).join('، '), s.totalSuppliedCount || 0, s.notes || '', new Date().toISOString()]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(supRows), 'Suppliers');

// 5. Customers
const custHeaders = ['معرف العميل', 'اسم العميل / الهايبرماركت', 'رقم الهاتف', 'المدينة / المنطقة', 'نوع العميل', 'ملاحظات التعامل', 'تاريخ التسجيل'];
const custRows: any[][] = [
  custHeaders,
  ['CUST-01', 'هايبر وان الشيخ زايد', '0100000001', 'الجيزة', 'سوبرماركت / هايبر', 'عميل جملة رئيسي', '2026-01-01T00:00:00.000Z'],
  ['CUST-02', 'سعودي ماركت المهندسين', '0100000002', 'القاهرة', 'سوبرماركت', 'حساب آجل 30 يوم', '2026-01-01T00:00:00.000Z'],
  ['CUST-03', 'كارفور المعادي سيتي سنتر', '0100000003', 'القاهرة', 'هايبرماركت', 'طلبيات أسبوعية', '2026-01-01T00:00:00.000Z'],
  ['CUST-04', 'أولاد رجب مدينة نصر', '0100000004', 'القاهرة', 'سلسلة تجزئة', 'عميل منتظم', '2026-01-01T00:00:00.000Z'],
  ['CUST-05', 'خير زمان الدقي', '0100000005', 'الجيزة', 'سوبرماركت', 'تسليم مباشر', '2026-01-01T00:00:00.000Z']
];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(custRows), 'Customers');

// 6. Purchases
const purHeaders = ['معرف أمر التوريد', 'رقم إذن الاستلام', 'كود المورد', 'اسم المورد', 'تاريخ الاستلام', 'إجمالي المبلغ (ج.م)', 'حالة الإذن', 'ملاحظات', 'المسؤول المستلم', 'تاريخ التسجيل'];
const purRows: any[][] = [purHeaders];
for (const m of (db.movements || []).filter((x: any) => x.type === 'stock_in')) {
  purRows.push([`PO-${m.id.slice(-6)}`, m.reference || m.id, '', m.party || 'مورد عام', m.timestamp, (m.quantity * (m.unitCost || 0)), 'مكتمل', m.notes || '', m.performedBy, m.timestamp]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(purRows), 'Purchases');

// 7. Sales
const saleHeaders = ['معرف الفاتورة', 'رقم إذن الصرف', 'اسم العميل / الماركت', 'تاريخ الصرف', 'إجمالي الفاتورة (ج.م)', 'حالة السداد', 'طريقة الدفع', 'المسؤول المنفذ', 'تاريخ الإصدار'];
const saleRows: any[][] = [saleHeaders];
for (const m of (db.movements || []).filter((x: any) => x.type === 'stock_out')) {
  saleRows.push([`INV-${m.id.slice(-6)}`, m.reference || m.id, m.party || 'عميل نقدي', m.timestamp, (m.quantity * (m.unitCost || 0)), 'مدفوع', 'آجل / نقدي', m.performedBy, m.timestamp]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(saleRows), 'Sales');

// 8. SaleItems
const siHeaders = ['معرف البند', 'معرف الفاتورة', 'كود الصنف', 'اسم الصنف', 'الكمية المصروفة', 'سعر بيع الوحدة (ج.م)', 'الإجمالي الفرعي (ج.م)', 'تاريخ الصرف'];
const siRows: any[][] = [siHeaders];
for (const m of (db.movements || []).filter((x: any) => x.type === 'stock_out')) {
  siRows.push([`ITEM-${m.id.slice(-6)}`, `INV-${m.id.slice(-6)}`, m.productId, m.productName, m.quantity, m.unitCost || 0, (m.quantity * (m.unitCost || 0)), m.timestamp]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(siRows), 'SaleItems');

// 9. Returns
const retHeaders = ['معرف إذن المرتجع', 'نوع المرتجع', 'كود الصنف', 'اسم الصنف', 'الباركود', 'الكمية المرتجعة', 'الوحدة', 'سبب الارتجاع', 'توجيه البضاعة (سليم/تالف)', 'الجهة (عميل/مورد)', 'رقم الإذن المرجعي', 'المسؤول المستلم', 'تاريخ ووقت المرتجع', 'حالة المرتجع'];
const retRows: any[][] = [retHeaders];
for (const r of db.returns || []) {
  retRows.push([r.id, r.direction, r.productId, r.productName, r.barcode || '', r.quantity, r.unit, r.reason, r.disposition || 'resaleable', r.party, r.originalReference || '', r.performedBy, r.timestamp, r.status]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(retRows), 'Returns');

// 10. ReturnItems
const riHeaders = ['معرف البند', 'معرف إذن المرتجع', 'كود الصنف', 'اسم الصنف', 'الكمية المرتجعة', 'تكلفة الوحدة (ج.م)', 'الإجمالي الفرعي (ج.م)', 'حالة البضاعة', 'سبب الإرجاع', 'تاريخ التسجيل'];
const riRows: any[][] = [riHeaders];
for (const r of db.returns || []) {
  riRows.push([`RET-ITEM-${r.id.slice(-6)}`, r.id, r.productId, r.productName, r.quantity, 0, 0, r.disposition || 'resaleable', r.reason, r.timestamp]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(riRows), 'ReturnItems');

// 11. StockMovements
const movHeaders = ['معرف الحركة', 'نوع الحركة المخزنية', 'معرف الصنف', 'كود الصنف', 'اسم الصنف', 'الباركود', 'الكمية المحركة', 'الرصيد السابق', 'الرصيد الجديد', 'تكلفة الوحدة (ج.م)', 'رقم المستند / الإذن', 'الطرف المتعامل', 'ملاحظات الحركة', 'المسؤول المنفذ', 'تاريخ ووقت الحركة'];
const movRows: any[][] = [movHeaders];
for (const m of db.movements || []) {
  movRows.push([m.id, m.type, m.productId, m.productCode, m.productName, m.barcode || '', m.quantity, m.previousStock, m.newStock, m.unitCost || 0, m.reference, m.party, m.notes || '', m.performedBy, m.timestamp]);
}
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(movRows), 'StockMovements');

// 12. Users
const userHeaders = ['معرف المستخدم', 'اسم المستخدم', 'البريد الإلكتروني', 'الاسم بالكامل', 'الدور والصلاحية', 'حالة الحساب', 'تاريخ الإنشاء', 'آخر تسجيل دخول'];
const userRows: any[][] = [
  userHeaders,
  ['USR-ADMIN-01', 'admin', 'vinventorywael@gmail.com', 'م/ وائل بهنسي (المدير المسؤول)', 'admin', 'active', '2026-01-01T00:00:00.000Z', new Date().toISOString()],
  ['USR-VIEWER-02', 'viewer', 'viewer@vinventory.com', 'المشاهد الميداني', 'viewer', 'active', '2026-01-01T00:00:00.000Z', '']
];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(userRows), 'Users');

// 13. Settings
const setHeaders = ['مفتاح الإعداد', 'القيمة', 'تاريخ التحديث'];
const setRows: any[][] = [
  setHeaders,
  ['storeName', 'مخازن V-Inventory — إدارة م/ وائل بهنسي', new Date().toISOString()],
  ['currency', 'ج.م', new Date().toISOString()],
  ['adminEmail', 'vinventorywael@gmail.com', new Date().toISOString()],
  ['storageMode', 'Google Workspace (Drive + Sheets)', new Date().toISOString()],
  ['version', '2.0.0-fmcg', new Date().toISOString()]
];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(setRows), 'Settings');

// 14. AuditLogs
const audHeaders = ['معرف السجل', 'نوع العملية', 'العنصر المستهدف', 'معرف العنصر', 'القائم بالعملية', 'تاريخ ووقت العملية', 'تفاصيل وبيانات العملية'];
const audRows: any[][] = [
  audHeaders,
  ['LOG-001', 'SYSTEM_INIT', 'DATABASE', 'V-INVENTORY-DB', 'vinventorywael@gmail.com', new Date().toISOString(), 'تم تهيئة وتوليد قاعدة بيانات V-Inventory المتكاملة 14 ورقة عمل بنجاح']
];
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(audRows), 'AuditLogs');

XLSX.writeFile(wb, 'data/Inventory Management System - Database.xlsx');
console.log('14 Sheets generated successfully in data/. Private inventory workbooks are not published as static assets.');
