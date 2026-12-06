/**
 * Generates the demo seed dataset in seed/.
 *
 * The data is built programmatically so cross-entity references and money
 * totals stay consistent: stock movements chain from a product's opening
 * balance, invoice lines feed both invoice totals and movements, and returns
 * update the invoice line's returned quantity.
 *
 * Run: node scripts/generate-seed.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'seed');

const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const stamp = (date, time = '09:00:00') => `${date}T${time}.000Z`;

const ACTOR = 'الحاج مجدي سلامة - صاحب المنشأة';
const STORE = {
  storeName: 'مخازن Hesabi',
  currency: 'ج.م',
  expiryAlertDays: 60,
};

const suppliers = [
  {
    id: 'SUP-01',
    name: 'شركة إيديتا للصناعات الغذائية',
    phone: '0238202020',
    city: 'الجيزة - المنطقة الصناعية 6 أكتوبر',
    contactPerson: 'أ/ كريم الديب - مدير مبيعات الجملة',
    categories: ['بسكويت وكيك', 'حلويات ومخبوزات'],
    totalSuppliedCount: 64,
    notes: 'موزع معتمد لكيك هوهوز وتوينكيز ومولتو، التوريد أسبوعي',
  },
  {
    id: 'SUP-02',
    name: 'شركة بيبسيكو مصر (شيبسي ومشروبات)',
    phone: '0227981000',
    city: 'القاهرة - مدينة نصر',
    contactPerson: 'كابتن / هاني حسني',
    categories: ['مقرمشات وشيبسي', 'مشروبات وغازيات'],
    totalSuppliedCount: 92,
    notes: 'توريد مباشر لمصانع شيبسي وبيبسيكو دوريتوس وكانز',
  },
  {
    id: 'SUP-03',
    name: 'شركة نستله مصر للتوزيع والتجارة',
    phone: '0224619000',
    city: 'القاهرة - التجمع الخامس',
    contactPerson: 'م/ طارق منصور',
    categories: ['قهوة ومشروبات ساخنة', 'مياه وعصائر'],
    totalSuppliedCount: 48,
    notes: 'وكيل نسكافيه كلاسيك ومياه نستله بيور لايف وشوكولاتة كيت كات',
  },
  {
    id: 'SUP-04',
    name: 'شركة مونديليز وكادبوري مصر',
    phone: '015383838',
    city: 'العاشر من رمضان - المنطقة الصناعية B4',
    contactPerson: 'أ/ مصطفى رضوان',
    categories: ['شوكولاتة وحلويات', 'بسكويت وويفر'],
    totalSuppliedCount: 35,
    notes: 'منتجات كادبوري ديري ميلك وأوريو وبوريو وكليرز',
  },
  {
    id: 'SUP-05',
    name: 'شركة جهينة للصناعات الغذائية',
    phone: '0238350000',
    city: 'الجيزة - مدينة 6 أكتوبر',
    contactPerson: 'أ/ محمد علام',
    categories: ['ألبان وعصائر', 'معلبات ومواد غذائية'],
    totalSuppliedCount: 55,
    notes: 'عصائر جهينة بيور وحليب وألبان مبسترة',
  },
];

const companies = [
  { id: 'CMP-01', name: 'إيديتا للصناعات الغذائية', code: 'EDA', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ كريم الديب', phone: '0238202020', category: 'بسكويت وكيك', notes: 'هوهوز، توينكيز، بيك رولز، تودو', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-02', name: 'بيبسيكو مصر', code: 'PEP', type: 'manufacturer', country: 'مصر', contactPerson: 'كابتن / هاني حسني', phone: '0227981000', category: 'مقرمشات ومشروبات', notes: 'بيبسي، سفن آب، ميريندا، شيبسي', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-03', name: 'نستله مصر', code: 'NES', type: 'manufacturer', country: 'مصر', contactPerson: 'م/ طارق منصور', phone: '0224619000', category: 'قهوة ومياه', notes: 'نسكافيه، مياه نستله، كيت كات', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-04', name: 'كادبوري مصر (مونديليز)', code: 'CAD', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ مصطفى رضوان', phone: '015383838', category: 'شوكولاتة وبسكويت', notes: 'ديري ميلك، مورو، فليك، بورنفيتا', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-05', name: 'شركة جهينة للصناعات الغذائية', code: 'JUH', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ محمد علام', phone: '0238350000', category: 'ألبان وعصائر', notes: 'ألبان جهينة، عصائر بيور، زبادي', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CUS-01', name: 'سوبرماركت أولاد رجب - فرع فيصل', code: 'RAG-FSL', type: 'customer', country: 'مصر', contactPerson: 'أ/ عمرو رجب', phone: '01001234567', category: 'سوبرماركت', notes: 'عميل جملة أسبوعي، تحصيل نقدي', active: true, createdAt: stamp('2026-02-10', '10:00:00') },
  { id: 'CUS-02', name: 'هايبر كازيون - فرع المعادي', code: 'KAZ-MAD', type: 'customer', country: 'مصر', contactPerson: 'أ/ هشام كازيون', phone: '01112223334', category: 'هايبر ماركت', notes: 'عميل آجل ٣٠ يوماً، حدود ائتمانية 20 ألف', active: true, createdAt: stamp('2026-02-15', '10:30:00') },
  { id: 'CUS-03', name: 'ماركت الأمانة - شبرا', code: 'AMN-SHB', type: 'customer', country: 'مصر', contactPerson: 'أ/ سيد الأمانة', phone: '01223334445', category: 'بقالة', notes: 'عميل نقدي يومي', active: true, createdAt: stamp('2026-03-01', '09:15:00') },
  { id: 'CUS-04', name: 'سوق الفرجاني - مصر الجديدة', code: 'FRG-HLK', type: 'customer', country: 'مصر', contactPerson: 'أ/ وليد الفرجاني', phone: '01556667778', category: 'سوق تجاري', notes: 'عميل آجل أسبوعي', active: true, createdAt: stamp('2026-03-12', '11:00:00') },
  { id: 'CUS-05', name: 'ميني ماركت النور - المهندسين', code: 'NOR-MOH', type: 'customer', country: 'مصر', contactPerson: 'أ/ نورا سامي', phone: '01098887776', category: 'ميني ماركت', notes: 'عميل نقدي، طلبات صغيرة متكررة', active: true, createdAt: stamp('2026-04-02', '08:45:00') },
];

const delegates = [
  { id: 'DEL-01', name: 'كابتن إبراهيم دسوقي', phone: '01019882233', companyId: 'CMP-01', companyName: 'إيديتا للصناعات الغذائية', route: 'خط الهرم وفيصل وأكتوبر', vehiclePlate: 'س ط ق 456', notes: 'مندوب التوزيع المباشر، مواعيد الزيارة: السبت والثلاثاء', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-02', name: 'أ/ حسام البدري', phone: '01123445566', companyId: 'CMP-05', companyName: 'شركة جهينة للصناعات الغذائية', route: 'خط الجيزة والدقي والمهندسين', vehiclePlate: 'ب ن ج 123', notes: 'مندوب قطاع الألبان والعصائر، تسليم فوري', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-03', name: 'كابتن طارق عاشور', phone: '01278899001', companyId: 'CMP-02', companyName: 'بيبسيكو مصر', route: 'خط مدينة نصر ومصر الجديدة', vehiclePlate: 'ق د و 789', notes: 'مندوب تسليم المشروبات والمقرمشات، زيارة أسبوعية', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-04', name: 'أ/ محمود عبد الرحمن', phone: '01065544332', companyId: 'CMP-04', companyName: 'كادبوري مصر (مونديليز)', route: 'خط شبرا والساحل ووسط البلد', vehiclePlate: 'م ك ر 554', notes: 'مسؤول شوكولاتة وبسكويت، عروض ترويجية شهرية', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
];

const products = [
  { id: 'PRD-001', code: 'ED-HOH-24', barcode: '6221001010111', name: 'هوهوز كيك شوكولاتة مغلف بحشوة الكريمة', brand: 'إيديتا', category: 'بسكويت وكيك', unit: 'قطعة', piecesPerCarton: 24, opening: 48, minStockLimit: 48, costPrice: 6.25, salePrice: 8, wholesalePrice: 7.25, location: 'مخزن الجملة - عنبر الحلويات A1', supplierId: 'SUP-01', expiryDate: '2027-01-15', batchNumber: 'ED-HOH-882', description: 'كرتونة 24 قطعة كيك شوكولاتة محبوب في محلات السوبرماركت', createdAt: stamp('2026-09-01', '08:00:00') },
  { id: 'PRD-002', code: 'ED-TWN-24', barcode: '6221001010222', name: 'توينكيز كيك محشو بالكريمة الغنية', brand: 'إيديتا', category: 'بسكويت وكيك', unit: 'قطعة', piecesPerCarton: 24, opening: 24, minStockLimit: 48, costPrice: 6.5, salePrice: 8.5, wholesalePrice: 7.5, location: 'مخزن الجملة - عنبر الحلويات A2', supplierId: 'SUP-01', expiryDate: '2027-03-20', batchNumber: 'ED-TWN-741', description: 'كيك فانيليا بالكريمة سريع الدوران والطلب', createdAt: stamp('2026-09-05', '09:15:00') },
  { id: 'PRD-003', code: 'KIN-BUE-30', barcode: '8000500123456', name: 'كيندر بوينو وافل وشوكولاتة حليب وبندق', brand: 'كيندر', category: 'شوكولاتة وحلويات', unit: 'قطعة', piecesPerCarton: 30, opening: 30, minStockLimit: 30, costPrice: 32, salePrice: 38, wholesalePrice: 35, location: 'مخزن الجملة - ثلاجة الشوكولاتة B1', supplierId: 'SUP-04', expiryDate: '2027-06-30', batchNumber: 'KND-BU-109', description: 'أصابع كيندر بوينو الإيطالية عالية السحب في الماركت والمدارس', createdAt: stamp('2026-09-10', '11:00:00') },
  { id: 'PRD-004', code: 'NES-CLS-100G', barcode: '7613035123456', name: 'نسكافيه كلاسيك قهوة سريعة التحضير برطمان 100 جم', brand: 'نستله', category: 'قهوة ومشروبات ساخنة', unit: 'برطمان', piecesPerCarton: 12, opening: 12, minStockLimit: 48, costPrice: 110, salePrice: 130, wholesalePrice: 120, location: 'مخزن الجملة - قسم القهوة والمشروبات C1', supplierId: 'SUP-03', expiryDate: '2027-11-10', batchNumber: 'NES-CLS-904', description: 'برطمان زجاجي أصلي نكهة مركزة ومطلوبة دائماً', createdAt: stamp('2026-09-12', '13:30:00') },
  { id: 'PRD-005', code: 'NES-3IN1-24', barcode: '7613035654321', name: 'نسكافيه 3×1 ميكس قهوة ومبيض وسكر (علبة 24 كيس)', brand: 'نستله', category: 'قهوة ومشروبات ساخنة', unit: 'علبة', piecesPerCarton: 10, opening: 20, minStockLimit: 20, costPrice: 95, salePrice: 115, wholesalePrice: 105, location: 'مخزن الجملة - قسم القهوة C2', supplierId: 'SUP-03', expiryDate: '2027-10-01', batchNumber: 'NES-3X1-552', description: 'المنتج رقم واحد في مبيعات الكافيهات والأكشاك والسوبرماركت', createdAt: stamp('2026-09-15', '10:00:00') },
  { id: 'PRD-006', code: 'CHP-CHS-12', barcode: '6221004112233', name: 'شيبسي عائلي سوبر بالجبنة المتبلة', brand: 'شيبسي', category: 'مقرمشات وشيبسي', unit: 'كيس', piecesPerCarton: 12, opening: 36, minStockLimit: 36, costPrice: 9, salePrice: 12, wholesalePrice: 10.5, location: 'مخزن الجملة - رف المقرمشات D1', supplierId: 'SUP-02', expiryDate: '2027-05-01', batchNumber: 'CHP-CHS-771', description: 'أكياس عائلية جبنة متبلة، سرعة دوران عالية', createdAt: stamp('2026-09-18', '08:45:00') },
  { id: 'PRD-007', code: 'CHP-TOM-12', barcode: '6221004112240', name: 'شيبسي عائلي طماطم متبلة', brand: 'شيبسي', category: 'مقرمشات وشيبسي', unit: 'كيس', piecesPerCarton: 12, opening: 24, minStockLimit: 36, costPrice: 8.5, salePrice: 11, wholesalePrice: 9.75, location: 'مخزن الجملة - رف المقرمشات D1', supplierId: 'SUP-02', expiryDate: '2027-04-20', batchNumber: 'CHP-TOM-772', description: 'النكهة الكلاسيكية الأكثر طلباً في البقالات', createdAt: stamp('2026-09-18', '08:50:00') },
  { id: 'PRD-008', code: 'PEP-CAN-24', barcode: '6221002113344', name: 'بيبسي كانز 330 مل مشروب غازي مثلج', brand: 'بيبسي', category: 'مشروبات وغازيات', unit: 'كانز', piecesPerCarton: 24, opening: 48, minStockLimit: 48, costPrice: 9.75, salePrice: 13, wholesalePrice: 11.5, location: 'مخزن الجملة - ممر المشروبات E2', supplierId: 'SUP-02', expiryDate: '2027-07-15', batchNumber: 'PEP-CN-092', description: 'كانز 330 مل، يُباع بالكرتونة أو بالقطعة', createdAt: stamp('2026-09-20', '10:20:00') },
  { id: 'PRD-009', code: 'PEU-WTR-12', barcode: '6221003114455', name: 'مياه نستله بيور لايف 600 مل', brand: 'نستله', category: 'مياه وعصائر', unit: 'زجاجة', piecesPerCarton: 12, opening: 24, minStockLimit: 24, costPrice: 4.5, salePrice: 6, wholesalePrice: 5.25, location: 'مخزن الجملة - ممر المشروبات E3', supplierId: 'SUP-03', expiryDate: '2027-09-01', batchNumber: 'PEU-WTR-331', description: 'عبوة 600 مل مناسبة للكشك والسوبرماركت', createdAt: stamp('2026-09-22', '09:00:00') },
  { id: 'PRD-010', code: 'JUH-ORG-1L', barcode: '6221005116677', name: 'عصير جهينة برتقال 1 لتر', brand: 'جهينة', category: 'مياه وعصائر', unit: 'كرتونة', piecesPerCarton: 12, opening: 24, minStockLimit: 24, costPrice: 18, salePrice: 24, wholesalePrice: 21, location: 'مخزن الجملة - ثلاجة العصائر F1', supplierId: 'SUP-05', expiryDate: '2026-12-20', batchNumber: 'JUH-ORG-118', description: 'عصير برتقال طبيعي بتاريخ صلاحية قريب، يحتاج متابعة', createdAt: stamp('2026-09-25', '12:00:00') },
  { id: 'PRD-011', code: 'CAD-MLK-37G', barcode: '7622210987654', name: 'شوكولاتة كادبوري ديري ميلك حليب سادة 37 جم', brand: 'كادبوري', category: 'شوكولاتة وحلويات', unit: 'قطعة', piecesPerCarton: 24, opening: 48, minStockLimit: 48, costPrice: 14, salePrice: 19, wholesalePrice: 16.5, location: 'مخزن الجملة - ثلاجة الشوكولاتة B2', supplierId: 'SUP-04', expiryDate: '2027-08-10', batchNumber: 'CAD-MLK-553', description: 'البار الأصلي 37 جم، أعلى مبيعات الشوكولاتة', createdAt: stamp('2026-09-28', '09:40:00') },
  { id: 'PRD-012', code: 'JUH-MNG-1L', barcode: '6221005116684', name: 'عصير جهينة مانجو 1 لتر', brand: 'جهينة', category: 'مياه وعصائر', unit: 'كرتونة', piecesPerCarton: 12, opening: 16, minStockLimit: 72, costPrice: 26, salePrice: 34, wholesalePrice: 30, location: 'مخزن الجملة - ثلاجة العصائر F2', supplierId: 'SUP-05', expiryDate: '2027-02-01', batchNumber: 'JUH-MNG-119', description: 'عصير مانجو مركز، يباع بالكرتونة', createdAt: stamp('2026-09-30', '10:10:00') },
];

const productById = new Map(products.map((product) => [product.id, product]));

const purchases = [
  {
    id: 'PI-2026-001', supplierId: 'SUP-01', delegateId: 'DEL-01', date: '2026-11-02', time: '09:30:00',
    initialPaid: 400, paymentMethod: 'cash', notes: 'توريد كيك إيديتا الأسبوعي',
    lines: [{ productId: 'PRD-001', cartons: 5 }, { productId: 'PRD-002', cartons: 4 }],
  },
  {
    id: 'PI-2026-002', supplierId: 'SUP-02', delegateId: 'DEL-03', date: '2026-11-05', time: '10:15:00',
    initialPaid: 0, paymentMethod: 'credit', notes: 'توريد مقرمشات ومشروبات بيبسيكو',
    lines: [{ productId: 'PRD-006', cartons: 10 }, { productId: 'PRD-007', cartons: 8 }, { productId: 'PRD-008', cartons: 10 }],
  },
  {
    id: 'PI-2026-003', supplierId: 'SUP-03', delegateId: 'DEL-01', date: '2026-11-08', time: '11:00:00',
    initialPaid: 2000, paymentMethod: 'bank_transfer', notes: 'توريد قهوة ومياه نستله',
    lines: [{ productId: 'PRD-004', cartons: 3 }, { productId: 'PRD-005', cartons: 4 }, { productId: 'PRD-009', cartons: 10 }],
  },
  {
    id: 'PI-2026-004', supplierId: 'SUP-04', delegateId: 'DEL-04', date: '2026-11-10', time: '09:45:00',
    initialPaid: null, paymentMethod: 'cash', notes: 'توريد شوكولاتة كادبوري وكيندر',
    lines: [{ productId: 'PRD-003', cartons: 4 }, { productId: 'PRD-011', cartons: 6 }],
  },
  {
    id: 'PI-2026-005', supplierId: 'SUP-05', delegateId: 'DEL-02', date: '2026-11-12', time: '08:30:00',
    initialPaid: 1000, paymentMethod: 'cash', notes: 'توريد عصائر جهينة',
    lines: [{ productId: 'PRD-010', cartons: 6 }, { productId: 'PRD-012', cartons: 5 }],
  },
];

const sales = [
  {
    id: 'SI-2026-001', customerId: 'CUS-01', date: '2026-11-15', time: '10:00:00',
    initialPaid: 300, paymentMethod: 'cash', notes: 'طلبية أسبوعية',
    lines: [{ productId: 'PRD-001', pieces: 48 }, { productId: 'PRD-006', pieces: 36 }, { productId: 'PRD-008', pieces: 48 }],
  },
  {
    id: 'SI-2026-002', customerId: 'CUS-02', date: '2026-11-18', time: '11:30:00',
    initialPaid: 500, paymentMethod: 'credit', notes: 'توريد هايبر كازيون - آجل ٣٠ يوم',
    lines: [{ productId: 'PRD-002', pieces: 24 }, { productId: 'PRD-003', pieces: 30 }, { productId: 'PRD-004', pieces: 12 }],
  },
  {
    id: 'SI-2026-003', customerId: 'CUS-03', date: '2026-11-22', time: '09:15:00',
    initialPaid: null, paymentMethod: 'cash', notes: 'بيع نقدي',
    lines: [{ productId: 'PRD-005', pieces: 20 }, { productId: 'PRD-007', pieces: 24 }, { productId: 'PRD-009', pieces: 24 }],
  },
  {
    id: 'SI-2026-004', customerId: 'CUS-04', date: '2026-11-25', time: '12:00:00',
    initialPaid: 500, paymentMethod: 'cash', notes: 'طلبية سوق الفرجاني',
    lines: [{ productId: 'PRD-010', pieces: 24 }, { productId: 'PRD-011', pieces: 48 }, { productId: 'PRD-012', pieces: 16 }],
  },
];

const returnSeeds = [
  {
    id: 'RET-C-01', direction: 'customer', invoiceId: 'SI-2026-001', productId: 'PRD-001',
    quantity: 6, disposition: 'resaleable', reason: 'بضاعة زائدة عن حاجة المحل بالخطأ',
    party: 'سوبرماركت أولاد رجب - فرع فيصل', date: '2026-11-19', time: '10:30:00',
    notes: 'تم فحص الكراتين وإعادتها للمخزون الصالح للبيع',
  },
  {
    id: 'RET-C-02', direction: 'customer', invoiceId: 'SI-2026-002', productId: 'PRD-003',
    quantity: 3, disposition: 'damaged', reason: 'ذوبان جزئي أثناء النقل',
    party: 'هايبر كازيون - فرع المعادي', date: '2026-11-20', time: '12:00:00',
    notes: 'تم عزل القطع في مخزن التوالف والهالك',
  },
  {
    id: 'RET-S-01', direction: 'supplier', invoiceId: 'PI-2026-002', productId: 'PRD-007',
    quantity: 3, disposition: 'damaged', reason: 'عيب تصنيع في لحام الكيس وتسريب هواء من المصنع',
    party: 'شركة بيبسيكو مصر (شيبسي ومشروبات)', date: '2026-11-13', time: '09:00:00',
    notes: 'تم خصم قيمة القطع من مستحقات المورد',
  },
];

const payments = [
  { id: 'PV-IN-2026-001', direction: 'IN', partyType: 'customer', partyId: 'CUS-01', linkedInvoiceId: 'SI-2026-001', amount: 200, method: 'cash', date: '2026-11-20', time: '10:00:00', notes: 'تحصيل جزء من فاتورة البيع' },
  { id: 'PV-IN-2026-002', direction: 'IN', partyType: 'customer', partyId: 'CUS-02', linkedInvoiceId: 'SI-2026-002', allocate: 300, amount: 500, method: 'bank_transfer', date: '2026-11-23', time: '13:30:00', notes: 'دفعة من هايبر كازيون مع رصيد مقدم' },
  { id: 'PV-OUT-2026-001', direction: 'OUT', partyType: 'supplier', partyId: 'SUP-01', linkedInvoiceId: 'PI-2026-001', amount: 500, method: 'bank_transfer', date: '2026-11-21', time: '09:00:00', notes: 'سداد جزء من فاتورة التوريد' },
  { id: 'PV-OUT-2026-002', direction: 'OUT', partyType: 'supplier', partyId: 'SUP-02', linkedInvoiceId: 'PI-2026-002', amount: 800, method: 'cheque', date: '2026-11-24', time: '11:15:00', notes: 'سداد شيك من مستحقات بيبسيكو' },
];

const partyById = new Map([...companies, ...suppliers.map((supplier) => ({ ...supplier, type: 'supplier' }))].map((party) => [party.id, party]));

/** Purchase invoice line with canonical totals. */
function purchaseItem(invoiceId, index, line) {
  const product = productById.get(line.productId);
  const pieces = line.cartons * product.piecesPerCarton;
  const unitCost = product.costPrice;
  const gross = money(pieces * unitCost);
  return {
    id: `${invoiceId}-IT-${index}`,
    productId: product.id,
    productName: product.name,
    productCode: product.code,
    barcode: product.barcode,
    unit: product.unit,
    quantityMode: 'cartons',
    cartons: line.cartons,
    loosePieces: 0,
    pieces,
    quantity: pieces,
    piecesPerCarton: product.piecesPerCarton,
    cartonPrice: money(unitCost * product.piecesPerCarton),
    unitCost,
    originalUnitPrice: unitCost,
    subtotalGross: gross,
    discountType: 'percentage',
    discountValue: 0,
    discountPercentage: 0,
    discountAmount: 0,
    lineNetBeforeInvoiceDiscount: gross,
    distributedInvoiceDiscountAmount: 0,
    subtotalNet: gross,
    finalNetLineTotal: gross,
    netUnitPrice: unitCost,
    expiryDate: product.expiryDate,
    batchNumber: product.batchNumber,
    notes: '',
    returnedQuantity: 0,
    remainingPieces: pieces,
    isFullyReturned: false,
    supplierId: product.supplierId,
    supplierName: suppliers.find((supplier) => supplier.id === product.supplierId)?.name,
    purchaseInvoiceId: invoiceId,
    purchaseInvoiceNumber: invoiceId,
    purchaseDate: null,
  };
}

function saleItem(invoiceId, index, line) {
  const product = productById.get(line.productId);
  const pieces = line.pieces;
  const price = product.salePrice;
  const total = money(pieces * price);
  const unitProfit = money(price - product.costPrice);
  return {
    id: `${invoiceId}-IT-${index}`,
    productId: product.id,
    productName: product.name,
    productCode: product.code,
    barcode: product.barcode,
    unit: product.unit,
    quantityMode: 'pieces',
    cartons: 0,
    loosePieces: pieces,
    pieces,
    quantity: pieces,
    piecesPerCarton: product.piecesPerCarton,
    cartonPrice: money(price * product.piecesPerCarton),
    originalUnitPrice: price,
    discountType: 'percentage',
    discountValue: 0,
    discountPercentage: 0,
    discountAmount: 0,
    lineNetBeforeInvoiceDiscount: total,
    distributedInvoiceDiscountAmount: 0,
    netUnitPrice: price,
    lineSubtotal: total,
    lineDiscount: 0,
    lineNetTotal: total,
    finalNetLineTotal: total,
    batchAllocations: [],
    unitCostAtSale: product.costPrice,
    unitProfit,
    lineProfit: money(unitProfit * pieces),
    availableStockAtIssue: 0,
    batchNumber: product.batchNumber,
    notes: '',
    returnedQuantity: 0,
    remainingPieces: pieces,
    isFullyReturned: false,
  };
}

const purchaseInvoices = purchases.map((purchase) => {
  const supplier = suppliers.find((entry) => entry.id === purchase.supplierId);
  const delegate = delegates.find((entry) => entry.id === purchase.delegateId);
  const items = purchase.lines.map((line, index) => purchaseItem(purchase.id, index + 1, line));
  const totalGross = money(items.reduce((sum, item) => sum + item.subtotalGross, 0));
  const totalItemsDiscount = money(items.reduce((sum, item) => sum + item.discountAmount, 0));
  const netTotal = money(totalGross - totalItemsDiscount);
  const initialPaid = purchase.initialPaid === null ? netTotal : purchase.initialPaid;
  for (const item of items) item.purchaseDate = purchase.date;
  return {
    id: purchase.id,
    invoiceNumber: purchase.id,
    supplierName: supplier.name,
    supplierId: supplier.id,
    delegateName: delegate?.name,
    delegatePhone: delegate?.phone,
    delegateId: delegate?.id,
    date: purchase.date,
    items,
    itemsCount: items.length,
    totalPieces: items.reduce((sum, item) => sum + item.pieces, 0),
    totalGross,
    totalItemsDiscount,
    invoiceDiscountType: 'fixed',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    totalDiscounts: totalItemsDiscount,
    netTotal,
    status: 'confirmed',
    paymentStatus: initialPaid >= netTotal ? 'paid' : initialPaid > 0 ? 'partial' : 'credit',
    paymentMethod: purchase.paymentMethod,
    initialPaidAmount: initialPaid,
    amountPaid: initialPaid,
    remainingAmount: money(netTotal - initialPaid),
    returnedAmount: 0,
    adjustedNetTotal: netTotal,
    returnStatus: 'not_returned',
    isFullyReturned: false,
    remainingReturnablePieces: items.reduce((sum, item) => sum + item.pieces, 0),
    linkedPaymentVoucherIds: [],
    notes: purchase.notes,
    performedBy: ACTOR,
    createdAt: stamp(purchase.date, purchase.time),
    _events: items.map((item) => ({ productId: item.productId, quantity: item.pieces, itemId: item.id, invoiceId: purchase.id })),
  };
});

const stockOutInvoices = sales.map((sale) => {
  const customer = companies.find((entry) => entry.id === sale.customerId);
  const items = sale.lines.map((line, index) => saleItem(sale.id, index + 1, line));
  const subtotal = money(items.reduce((sum, item) => sum + item.lineSubtotal, 0));
  const grossProfit = money(items.reduce((sum, item) => sum + item.lineProfit, 0));
  const initialPaid = sale.initialPaid === null ? subtotal : sale.initialPaid;
  return {
    id: sale.id,
    invoiceNumber: sale.id,
    customerName: customer.name,
    customerId: customer.id,
    customerPhone: customer.phone,
    date: sale.date,
    items,
    itemsCount: items.length,
    totalPieces: items.reduce((sum, item) => sum + item.pieces, 0),
    subtotal,
    totalDiscount: 0,
    invoiceDiscountType: 'fixed',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    additionalCharges: 0,
    finalTotal: subtotal,
    netTotal: subtotal,
    status: 'confirmed',
    paymentStatus: initialPaid >= subtotal ? 'paid' : initialPaid > 0 ? 'partial' : 'credit',
    paymentMethod: sale.paymentMethod,
    initialPaidAmount: initialPaid,
    amountPaid: initialPaid,
    remainingAmount: money(subtotal - initialPaid),
    returnedAmount: 0,
    adjustedNetTotal: subtotal,
    returnStatus: 'not_returned',
    isFullyReturned: false,
    remainingReturnablePieces: items.reduce((sum, item) => sum + item.pieces, 0),
    grossProfit,
    profitAdjustmentAmount: 0,
    adjustedProfit: grossProfit,
    linkedPaymentVoucherIds: [],
    notes: sale.notes,
    performedBy: ACTOR,
    createdAt: stamp(sale.date, sale.time),
    _events: items.map((item) => ({ productId: item.productId, quantity: item.pieces, itemId: item.id, invoiceId: sale.id })),
  };
});

const allInvoices = [...purchaseInvoices, ...stockOutInvoices];
const invoiceById = new Map(allInvoices.map((invoice) => [invoice.id, invoice]));

const returns = returnSeeds.map((seed) => {
  const product = productById.get(seed.productId);
  const invoice = invoiceById.get(seed.invoiceId);
  const invoiceItem = invoice.items.find((item) => item.productId === seed.productId);
  const supplier = suppliers.find((entry) => entry.id === product.supplierId);
  const unitPrice = seed.direction === 'customer' ? product.salePrice : product.costPrice;
  const totalRefund = money(unitPrice * seed.quantity);
  invoiceItem.returnedQuantity = (invoiceItem.returnedQuantity || 0) + seed.quantity;
  invoice.returnedAmount = money((invoice.returnedAmount || 0) + totalRefund);
  invoice.adjustedNetTotal = money(invoice.netTotal - invoice.returnedAmount);
  return {
    id: seed.id,
    direction: seed.direction,
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    barcode: product.barcode,
    quantity: seed.quantity,
    piecesPerCarton: product.piecesPerCarton,
    cartons: Math.floor(seed.quantity / product.piecesPerCarton),
    loosePieces: seed.quantity % product.piecesPerCarton,
    unit: product.unit,
    reason: seed.reason,
    disposition: seed.disposition,
    party: seed.party,
    originalReference: `فاتورة #${invoice.invoiceNumber}`,
    originalInvoiceId: invoice.id,
    originalItemId: invoiceItem.id,
    originalUnitPrice: unitPrice,
    originalDiscountPercent: 0,
    originalDiscountAmount: 0,
    unitCostAtSale: product.costPrice,
    netRefundUnitRate: unitPrice,
    totalRefundAmount: totalRefund,
    costUnitRate: product.costPrice,
    profitAdjustmentAmount: seed.direction === 'customer' ? money((product.salePrice - product.costPrice) * seed.quantity) : 0,
    debtOffsetAmount: seed.direction === 'customer' ? totalRefund : 0,
    cashSettlementAmount: 0,
    creditBalanceAmount: 0,
    inventoryUnitCost: product.costPrice,
    batchNumber: product.batchNumber,
    notes: seed.notes,
    performedBy: ACTOR,
    timestamp: stamp(seed.date, seed.time),
    status: 'confirmed',
    _meta: { supplierId: supplier?.id, date: seed.date, time: seed.time, disposition: seed.disposition },
  };
});

// Recompute invoice return fields now that every return has been applied.
for (const invoice of allInvoices) {
  const original = invoice.items.reduce((sum, item) => sum + item.pieces, 0);
  const returned = invoice.items.reduce((sum, item) => sum + (item.returnedQuantity || 0), 0);
  for (const item of invoice.items) {
    item.remainingPieces = Math.max(0, item.pieces - (item.returnedQuantity || 0));
    item.isFullyReturned = item.remainingPieces === 0;
  }
  invoice.returnStatus = returned === 0 ? 'not_returned' : returned >= original ? 'fully_returned' : 'partially_returned';
  invoice.isFullyReturned = original > 0 && returned >= original;
  invoice.remainingReturnablePieces = Math.max(0, original - returned);
}

const paymentVouchers = payments.map((payment) => {
  const party = partyById.get(payment.partyId);
  const invoice = payment.linkedInvoiceId ? invoiceById.get(payment.linkedInvoiceId) : null;
  const linkedType = invoice ? (invoice.supplierName ? 'purchase' : 'stock_out') : undefined;
  const allocated = invoice
    ? Math.min(payment.allocate ?? payment.amount, money((invoice.adjustedNetTotal || invoice.netTotal) - (invoice.initialPaidAmount || 0)))
    : 0;
  const unallocated = money(payment.amount - allocated);
  const balanceBefore = invoice ? money((invoice.adjustedNetTotal || invoice.netTotal) - (invoice.initialPaidAmount || 0)) : money(payment.amount * 2);
  const allocations = invoice && allocated > 0
    ? [{
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceType: linkedType,
        amount: allocated,
        balanceBefore,
        balanceAfter: money(balanceBefore - allocated),
      }]
    : [];
  if (invoice) {
    invoice.linkedPaymentVoucherIds = [...(invoice.linkedPaymentVoucherIds || []), payment.id];
  }
  return {
    id: payment.id,
    voucherNumber: payment.id,
    direction: payment.direction,
    partyType: payment.partyType,
    partyId: party.id,
    partyName: party.name,
    linkedInvoiceId: invoice?.id,
    linkedInvoiceNumber: invoice?.invoiceNumber,
    linkedInvoiceType: linkedType,
    isGeneralPayment: !invoice,
    amount: payment.amount,
    allocatedAmount: allocated,
    unallocatedAmount: unallocated,
    balanceBefore,
    balanceAfter: money(balanceBefore - allocated),
    allocations,
    paymentMethod: payment.method,
    notes: payment.notes,
    status: 'confirmed',
    performedBy: ACTOR,
    date: payment.date,
    createdAt: stamp(payment.date, payment.time),
  };
});

// Final invoice payment snapshots after vouchers.
for (const invoice of allInvoices) {
  const confirmed = paymentVouchers
    .filter((voucher) => voucher.status === 'confirmed')
    .flatMap((voucher) => voucher.allocations)
    .filter((allocation) => allocation.invoiceId === invoice.id)
    .reduce((sum, allocation) => sum + allocation.amount, 0);
  invoice.amountPaid = money((invoice.initialPaidAmount || 0) + confirmed);
  invoice.remainingAmount = money((invoice.adjustedNetTotal || invoice.netTotal) - invoice.amountPaid);
  invoice.paymentStatus = invoice.amountPaid <= 0
    ? 'credit'
    : invoice.amountPaid >= (invoice.adjustedNetTotal || invoice.netTotal)
      ? 'paid'
      : 'partial';
}

/** Chronological stock events that produce products.quantity and movements. */
const events = [];
for (const product of products) {
  events.push({
    kind: 'initial', productId: product.id, quantity: product.opening,
    timestamp: stamp('2026-11-01', '08:00:00'), party: 'رصيد افتتاحي',
    reference: 'رصيد افتتاحي', documentType: 'opening_stock', documentId: product.id,
    unitCost: product.costPrice, notes: 'الرصيد الافتتاحي للصنف عند بداية التشغيل',
  });
}
for (const invoice of purchaseInvoices) {
  for (const item of invoice.items) {
    events.push({
      kind: 'purchase', productId: item.productId, quantity: item.pieces,
      timestamp: invoice.createdAt, party: invoice.supplierName,
      reference: `فاتورة توريد #${invoice.invoiceNumber}`, documentType: 'purchase',
      documentId: invoice.id, documentNumber: invoice.invoiceNumber,
      unitCost: item.unitCost, notes: `استلام ${item.pieces} ${item.unit}`,
    });
  }
}
for (const invoice of stockOutInvoices) {
  for (const item of invoice.items) {
    events.push({
      kind: 'sale', productId: item.productId, quantity: item.pieces,
      timestamp: invoice.createdAt, party: invoice.customerName,
      reference: `فاتورة بيع #${invoice.invoiceNumber}`, documentType: 'stock_out',
      documentId: invoice.id, documentNumber: invoice.invoiceNumber,
      unitCost: item.unitCostAtSale, itemId: item.id,
      notes: `صرف ${item.pieces} ${item.unit}`,
    });
  }
}
for (const entry of returns) {
  events.push({
    kind: entry.direction === 'customer' ? 'customer_return' : 'supplier_return',
    productId: entry.productId,
    quantity: entry.quantity,
    disposition: entry._meta.disposition,
    timestamp: entry.timestamp,
    party: entry.party,
    reference: `إذن مرتجع #${entry.id}`,
    documentType: entry.direction === 'customer' ? 'sales_return' : 'purchase_return',
    documentId: entry.id,
    documentNumber: entry.id,
    unitCost: entry.unitCostAtSale,
    notes: entry.notes,
  });
}
events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

const running = new Map(products.map((product) => [product.id, 0]));
const movements = [];
let movementSeq = 100;
for (const event of events) {
  const product = productById.get(event.productId);
  const previous = running.get(product.id) || 0;
  let next = previous;
  if (event.kind === 'initial' || event.kind === 'purchase') next = previous + event.quantity;
  if (event.kind === 'sale' || event.kind === 'supplier_return') next = previous - event.quantity;
  if (event.kind === 'customer_return' && event.disposition !== 'damaged') next = previous + event.quantity;
  running.set(product.id, next);
  if (event.kind === 'sale' && event.itemId) {
    const invoice = stockOutInvoices.find((entry) => entry.items.some((item) => item.id === event.itemId));
    const item = invoice?.items.find((line) => line.id === event.itemId);
    if (item) item.availableStockAtIssue = previous;
  }
  movementSeq += 1;
  movements.push({
    id: `MOV-${movementSeq}`,
    type: event.kind === 'initial' ? 'initial' : event.kind,
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    barcode: product.barcode,
    quantity: event.quantity,
    quantityIn: event.kind === 'initial' || event.kind === 'purchase' || (event.kind === 'customer_return' && event.disposition !== 'damaged') ? event.quantity : 0,
    quantityOut: event.kind === 'sale' || event.kind === 'supplier_return' ? event.quantity : 0,
    previousStock: previous,
    newStock: next,
    unitCost: event.unitCost,
    totalCost: money(event.unitCost * event.quantity),
    documentType: event.documentType,
    documentId: event.documentId,
    documentNumber: event.documentNumber,
    baseQuantity: event.quantity,
    reference: event.reference,
    party: event.party,
    batchNumber: product.batchNumber,
    notes: event.notes,
    performedBy: ACTOR,
    timestamp: event.timestamp,
  });
}

// Apply the final running balance and build the batch ledger.
for (const product of products) {
  const finalQuantity = running.get(product.id) || 0;
  const damagedQuantity = returns
    .filter((entry) => entry.direction === 'customer' && entry._meta.disposition === 'damaged' && entry.productId === product.id)
    .reduce((sum, entry) => sum + entry.quantity, 0);
  const received = product.opening + purchaseInvoices
    .flatMap((invoice) => invoice.items)
    .filter((item) => item.productId === product.id)
    .reduce((sum, item) => sum + item.pieces, 0);
  product.quantity = finalQuantity;
  product.damagedQuantity = damagedQuantity;
  product.inventoryBaseUnit = product.unit;
  product.purchaseUnit = 'كرتونة';
  product.sellingUnit = product.unit;
  product.reorderPoint = product.minStockLimit;
  product.purchaseCartonPrice = money(product.costPrice * product.piecesPerCarton);
  product.saleCartonPrice = money(product.salePrice * product.piecesPerCarton);
  product.defaultDiscountPercent = 0;
  product.status = finalQuantity <= 0 ? 'out_of_stock' : finalQuantity <= product.minStockLimit ? 'low_stock' : 'available';
  product.supplierName = suppliers.find((entry) => entry.id === product.supplierId)?.name;
  product.isArchived = false;
  product.updatedAt = stamp('2026-11-26', '17:00:00');
  product.batches = [{
    id: `BATCH-${product.id}-001`,
    productId: product.id,
    batchNumber: product.batchNumber,
    productionDate: stamp(product.createdAt.slice(0, 10), '00:00:00'),
    expiryDate: product.expiryDate,
    supplierId: product.supplierId,
    supplierName: product.supplierName,
    receivedQuantity: received,
    remainingQuantity: Math.max(0, finalQuantity),
    unitCost: product.costPrice,
    status: finalQuantity > 0 ? 'active' : 'depleted',
    createdAt: product.createdAt,
  }];
  for (const key of ['opening']) delete product[key];
}

// Strip helper properties from generated records.
for (const invoice of allInvoices) delete invoice._events;
for (const entry of returns) delete entry._meta;

const inventoryAudits = [{
  id: 'AUD-2026-001',
  auditNumber: 'AUD-2026-001',
  periodType: 'monthly',
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  auditDate: '2026-11-28',
  title: 'جرد شهري نوفمبر 2026 - عينة',
  items: [
    { productId: 'PRD-001', productCode: 'ED-HOH-24', productName: productById.get('PRD-001').name, barcode: productById.get('PRD-001').barcode, unit: 'قطعة', piecesPerCarton: 24, costPrice: 6.25, salePrice: 8, expectedQuantity: productById.get('PRD-001').quantity, countedQuantity: productById.get('PRD-001').quantity, difference: 0, valuationDifference: 0, notes: '', status: 'matched' },
    { productId: 'PRD-002', productCode: 'ED-TWN-24', productName: productById.get('PRD-002').name, barcode: productById.get('PRD-002').barcode, unit: 'قطعة', piecesPerCarton: 24, costPrice: 6.5, salePrice: 8.5, expectedQuantity: productById.get('PRD-002').quantity, countedQuantity: productById.get('PRD-002').quantity - 2, difference: -2, valuationDifference: -13, notes: 'قطعتان تالفتان لم يتم تسجيلهما', status: 'shortage' },
    { productId: 'PRD-006', productCode: 'CHP-CHS-12', productName: productById.get('PRD-006').name, barcode: productById.get('PRD-006').barcode, unit: 'كيس', piecesPerCarton: 12, costPrice: 9, salePrice: 12, expectedQuantity: productById.get('PRD-006').quantity, countedQuantity: productById.get('PRD-006').quantity + 2, difference: 2, valuationDifference: 18, notes: 'كيسان زائدان من توريد سابق', status: 'surplus' },
  ],
  totalExpectedPieces: 0,
  totalCountedPieces: 0,
  totalSurplusPieces: 2,
  totalShortagePieces: 2,
  netPiecesDifference: 0,
  totalSurplusValuation: 18,
  totalShortageValuation: 13,
  netValuationDifference: 5,
  status: 'draft',
  notes: 'محضر جرد تجريبي لعينة من الأصناف، بانتظار المراجعة والاعتماد',
  conductedBy: ACTOR,
  createdAt: stamp('2026-11-28', '18:00:00'),
}];
inventoryAudits[0].totalExpectedPieces = inventoryAudits[0].items.reduce((sum, item) => sum + item.expectedQuantity, 0);
inventoryAudits[0].totalCountedPieces = inventoryAudits[0].items.reduce((sum, item) => sum + item.countedQuantity, 0);

const financialEntries = [
  { id: 'FE-001', operationId: 'OB-2026-001', kind: 'opening_balance', amount: 5000, date: '2026-11-01', notes: 'رصيد افتتاحي للخزينة', performedBy: ACTOR },
  ...paymentVouchers.map((voucher, index) => ({
    id: `FE-PAY-${String(index + 1).padStart(3, '0')}`,
    operationId: voucher.id,
    kind: 'payment',
    amount: voucher.amount,
    date: voucher.date,
    notes: voucher.notes,
    invoiceId: voucher.linkedInvoiceId,
    direction: voucher.direction === 'IN' ? 'customer' : 'supplier',
    performedBy: ACTOR,
  })),
  { id: 'FE-EXP-001', operationId: 'EXP-2026-001', kind: 'expense', amount: 350, date: '2026-11-27', notes: 'فاتورة كهرباء المخزن', performedBy: ACTOR },
];

const auditLogs = [
  { id: 'LOG-001', action: 'create', entity: 'product', entityId: 'PRD-001', performedBy: ACTOR, timestamp: stamp('2026-09-01', '08:05:00'), details: 'إضافة الصنف هوهوز كيك شوكولاتة' },
  { id: 'LOG-002', action: 'create', entity: 'purchase_invoice', entityId: 'PI-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-02', '09:35:00'), details: 'تسجيل فاتورة توريد من إيديتا' },
  { id: 'LOG-003', action: 'create', entity: 'stock_out_invoice', entityId: 'SI-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-15', '10:05:00'), details: 'تسجيل فاتورة بيع لأولاد رجب' },
  { id: 'LOG-004', action: 'create', entity: 'payment_voucher', entityId: 'PV-OUT-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-21', '09:05:00'), details: 'سداد جزء من مستحقات إيديتا' },
  { id: 'LOG-005', action: 'create', entity: 'return', entityId: 'RET-C-01', performedBy: ACTOR, timestamp: stamp('2026-11-19', '10:35:00'), details: 'تسجيل مرتجع عميل صالح لإعادة البيع' },
  { id: 'LOG-006', action: 'create', entity: 'inventory_audit', entityId: 'AUD-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-28', '18:05:00'), details: 'إنشاء محضر جرد شهري (مسودة)' },
];

const backup = {
  products,
  movements,
  returns,
  suppliers,
  companies,
  delegates,
  purchaseInvoices,
  stockOutInvoices,
  paymentVouchers,
  inventoryAudits,
  auditLogs,
  financialEntries,
  storeName: STORE.storeName,
  currency: STORE.currency,
  expiryAlertDays: STORE.expiryAlertDays,
  updatedAt: stamp('2026-11-26', '17:00:00'),
};

const files = {
  'workspace.json': STORE,
  'suppliers.json': suppliers,
  'companies.json': companies,
  'delegates.json': delegates,
  'products.json': products,
  'movements.json': movements,
  'purchase-invoices.json': purchaseInvoices,
  'stock-out-invoices.json': stockOutInvoices,
  'returns.json': returns,
  'payment-vouchers.json': paymentVouchers,
  'inventory-audits.json': inventoryAudits,
  'financial-entries.json': financialEntries,
  'audit-logs.json': auditLogs,
  'hesabi-seed-backup.json': backup,
};

fs.mkdirSync(outDir, { recursive: true });
for (const [name, value] of Object.entries(files)) {
  fs.writeFileSync(path.join(outDir, name), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

console.log(`Wrote ${Object.keys(files).length} seed files to ${path.relative(root, outDir)}/`);
console.log(`Products: ${products.length} | Movements: ${movements.length} | Purchase invoices: ${purchaseInvoices.length} | Sales invoices: ${stockOutInvoices.length}`);
console.log(`Returns: ${returns.length} | Payment vouchers: ${paymentVouchers.length} | Audits: ${inventoryAudits.length} | Financial entries: ${financialEntries.length}`);
