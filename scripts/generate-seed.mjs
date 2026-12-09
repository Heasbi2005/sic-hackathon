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
  expiryAlertDays: 30,
  // Same labels the product form offers, so settings and the AI share one catalog.
  productCategories: [
    'بسكويت وكيك',
    'مقرمشات وشيبسي',
    'شوكولاتة وحلويات',
    'مشروبات وعصائر',
    'ألبان وجبن',
    'زيوت وسمن',
    'شاي وبن ومشروبات ساخنة',
    'بقوليات ومعلبات',
    'منظفات وعناية منزلية',
  ],
};
// Opening balances are dated far enough back that a product with no sales
// clears the 90-day dead-stock rule when the plan is run on 2026-12-09.
const OPENING_DATE = '2026-08-15';

const suppliers = [
  {
    id: 'SUP-01',
    name: 'شركة إيديتا للصناعات الغذائية',
    phone: '0238202020',
    city: 'الجيزة - المنطقة الصناعية 6 أكتوبر',
    contactPerson: 'أ/ كريم الديب - مدير مبيعات الجملة',
    categories: ['بسكويت وكيك'],
    totalSuppliedCount: 48,
    notes: 'موزع معتمد لكيك هوهوز، التوريد كل أسبوعين',
  },
  {
    id: 'SUP-02',
    name: 'شركة بيبسيكو مصر (شيبسي ومشروبات)',
    phone: '0227981000',
    city: 'القاهرة - مدينة نصر',
    contactPerson: 'كابتن / هاني حسني',
    categories: ['مقرمشات وشيبسي', 'مشروبات وعصائر'],
    totalSuppliedCount: 80,
    notes: 'توريد شيبسي وبيبسي كانز',
  },
  {
    id: 'SUP-03',
    name: 'شركة نستله مصر للتوزيع والتجارة',
    phone: '0224619000',
    city: 'القاهرة - التجمع الخامس',
    contactPerson: 'م/ طارق منصور',
    categories: ['شاي وبن ومشروبات ساخنة'],
    totalSuppliedCount: 24,
    notes: 'وكيل نسكافيه كلاسيك',
  },
  {
    id: 'SUP-04',
    name: 'شركة مونديليز وكادبوري مصر',
    phone: '015383838',
    city: 'العاشر من رمضان - المنطقة الصناعية B4',
    contactPerson: 'أ/ مصطفى رضوان',
    categories: ['شوكولاتة وحلويات'],
    totalSuppliedCount: 20,
    notes: 'كادبوري ديري ميلك وعلب الهدايا بطيئة الحركة',
  },
  {
    id: 'SUP-05',
    name: 'شركة جهينة للصناعات الغذائية',
    phone: '0238350000',
    city: 'الجيزة - مدينة 6 أكتوبر',
    contactPerson: 'أ/ محمد علام',
    categories: ['ألبان وجبن', 'مشروبات وعصائر'],
    totalSuppliedCount: 60,
    notes: 'لبن وعصير وزبادي، بعض التشغيلات صلاحيتها قصيرة',
  },
  {
    id: 'SUP-06',
    name: 'شركة عافية العالمية للزيوت',
    phone: '0238354400',
    city: 'السويس - المنطقة الصناعية',
    contactPerson: 'أ/ وائل فهمي',
    categories: ['زيوت وسمن'],
    totalSuppliedCount: 18,
    notes: 'زيت ذرة عافية، هامش الجملة ضيق هذا الموسم',
  },
  {
    id: 'SUP-07',
    name: 'شركة حلواني إخوان للأغذية',
    phone: '0222674400',
    city: 'القاهرة - مدينة العبور',
    contactPerson: 'أ/ سامح حلواني',
    categories: ['بقوليات ومعلبات'],
    totalSuppliedCount: 30,
    notes: 'فول مدمس معلب، الطلب اليومي أعلى من الرصيد',
  },
  {
    id: 'SUP-08',
    name: 'هنكل مصر للمنظفات',
    phone: '0238207700',
    city: 'الجيزة - 6 أكتوبر',
    contactPerson: 'أ/ منى عادل',
    categories: ['منظفات وعناية منزلية'],
    totalSuppliedCount: 12,
    notes: 'صابون برسيل، حركة بطيئة مقارنة بباقي الرف',
  },
];

const companies = [
  { id: 'CMP-01', name: 'إيديتا للصناعات الغذائية', code: 'EDA', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ كريم الديب', phone: '0238202020', category: 'بسكويت وكيك', notes: 'هوهوز، توينكيز، بيك رولز، تودو', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-02', name: 'بيبسيكو مصر', code: 'PEP', type: 'manufacturer', country: 'مصر', contactPerson: 'كابتن / هاني حسني', phone: '0227981000', category: 'مقرمشات ومشروبات', notes: 'بيبسي، سفن آب، ميريندا، شيبسي', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-03', name: 'نستله مصر', code: 'NES', type: 'manufacturer', country: 'مصر', contactPerson: 'م/ طارق منصور', phone: '0224619000', category: 'قهوة ومياه', notes: 'نسكافيه، مياه نستله، كيت كات', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-04', name: 'كادبوري مصر (مونديليز)', code: 'CAD', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ مصطفى رضوان', phone: '015383838', category: 'شوكولاتة وبسكويت', notes: 'ديري ميلك، مورو، فليك، بورنفيتا', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-05', name: 'شركة جهينة للصناعات الغذائية', code: 'JUH', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ محمد علام', phone: '0238350000', category: 'ألبان وجبن', notes: 'لبن وعصير وزبادي', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-06', name: 'عافية العالمية للزيوت', code: 'AFI', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ وائل فهمي', phone: '0238354400', category: 'زيوت وسمن', notes: 'زيت ذرة عافية', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-07', name: 'حلواني إخوان', code: 'HAL', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ سامح حلواني', phone: '0222674400', category: 'بقوليات ومعلبات', notes: 'فول مدمس ومعلبات', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
  { id: 'CMP-08', name: 'هنكل مصر', code: 'HNK', type: 'manufacturer', country: 'مصر', contactPerson: 'أ/ منى عادل', phone: '0238207700', category: 'منظفات وعناية منزلية', notes: 'برسيل وصابون غسيل', active: true, createdAt: stamp('2026-01-01', '08:00:00') },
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
  { id: 'DEL-04', name: 'أ/ محمود عبد الرحمن', phone: '01065544332', companyId: 'CMP-04', companyName: 'كادبوري مصر (مونديليز)', route: 'خط شبرا والساحل ووسط البلد', vehiclePlate: 'م ك ر 554', notes: 'مسؤول الشوكولاتة وعلب الهدايا', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-05', name: 'أ/ وائل فهمي', phone: '01033445566', companyId: 'CMP-06', companyName: 'عافية العالمية للزيوت', route: 'خط أكتوبر والشيخ زايد', vehiclePlate: 'ع ف ي 210', notes: 'مندوب الزيوت، تسليم بالكرتونة', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-06', name: 'أ/ سامح حلواني', phone: '01144556677', companyId: 'CMP-07', companyName: 'حلواني إخوان', route: 'خط شبرا والخيمة', vehiclePlate: 'ح ل و 318', notes: 'مندوب المعلبات', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
  { id: 'DEL-07', name: 'أ/ منى عادل', phone: '01255667788', companyId: 'CMP-08', companyName: 'هنكل مصر', route: 'خط فيصل والهرم', vehiclePlate: 'ه ن ك 902', notes: 'مندوبة المنظفات', active: true, createdAt: stamp('2026-01-02', '08:00:00') },
];

// Quantities are chosen so a plan dated 2026-12-09 (30-day demand window)
// produces one clear recommendation per situation:
// healthy cover, reorder, overstock, slow mover, dead stock,
// critical expiry, warning expiry, already expired, and a price below the margin floor.
const products = [
  { id: 'PRD-001', code: 'ED-HOH-24', barcode: '6221001010111', name: 'هوهوز كيك شوكولاتة مغلف بحشوة الكريمة', brand: 'إيديتا', category: 'بسكويت وكيك', unit: 'قطعة', piecesPerCarton: 24, opening: 42, minStockLimit: 48, costPrice: 6.5, salePrice: 9, wholesalePrice: 8, location: 'مخزن الجملة - عنبر الحلويات A1', supplierId: 'SUP-01', expiryDate: '2027-06-15', batchNumber: 'ED-HOH-882', description: 'بيع يومي ثابت وتغطية قريبة من شهر، مرجع سليم بدون إجراء', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-002', code: 'CHP-CHS-12', barcode: '6221004112233', name: 'شيبسي عائلي سوبر بالجبنة المتبلة', brand: 'شيبسي', category: 'مقرمشات وشيبسي', unit: 'كيس', piecesPerCarton: 12, opening: 12, minStockLimit: 60, costPrice: 9, salePrice: 12.5, wholesalePrice: 11, location: 'مخزن الجملة - رف المقرمشات D1', supplierId: 'SUP-02', expiryDate: '2027-07-01', batchNumber: 'CHP-CHS-771', description: 'طلب يومي عالٍ والرصيد نزل تحت نقطة إعادة الطلب', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-003', code: 'PEP-CAN-24', barcode: '6221002113344', name: 'بيبسي كانز 330 مل مشروب غازي مثلج', brand: 'بيبسي', category: 'مشروبات وعصائر', unit: 'كانز', piecesPerCarton: 24, opening: 120, minStockLimit: 48, costPrice: 10, salePrice: 14, wholesalePrice: 12.5, location: 'مخزن الجملة - ممر المشروبات E2', supplierId: 'SUP-02', expiryDate: '2027-10-01', batchNumber: 'PEP-CN-092', description: 'يبيع كويس لكن الرصيد يغطي أشهراً أطول من المطلوب', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-004', code: 'CAD-MLK-37G', barcode: '7622210987654', name: 'شوكولاتة كادبوري ديري ميلك حليب سادة 37 جم', brand: 'كادبوري', category: 'شوكولاتة وحلويات', unit: 'قطعة', piecesPerCarton: 24, opening: 48, minStockLimit: 12, costPrice: 15, salePrice: 22, wholesalePrice: 19, location: 'مخزن الجملة - ثلاجة الشوكولاتة B2', supplierId: 'SUP-04', expiryDate: '2027-09-01', batchNumber: 'CAD-MLK-553', description: 'حركة بطيئة أقل من نصف قطعة في اليوم مع تغطية طويلة', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-005', code: 'GLX-GFT-250', barcode: '7622210444555', name: 'جالاكسي سيلبريشن علبة هدية شوكولاتة 250 جم', brand: 'جالاكسي', category: 'شوكولاتة وحلويات', unit: 'علبة', piecesPerCarton: 12, opening: 18, minStockLimit: 6, costPrice: 90, salePrice: 120, wholesalePrice: 105, location: 'مخزن الجملة - ثلاجة الشوكولاتة B3', supplierId: 'SUP-04', expiryDate: '2027-12-31', batchNumber: 'GLX-GFT-014', description: 'راكدة منذ الرصيد الافتتاحي في أغسطس بلا أي بيع', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-006', code: 'JUH-ORG-1L', barcode: '6221005116677', name: 'عصير جهينة برتقال 1 لتر', brand: 'جهينة', category: 'مشروبات وعصائر', unit: 'عبوة', piecesPerCarton: 12, opening: 16, minStockLimit: 24, costPrice: 16, salePrice: 22, wholesalePrice: 19, location: 'مخزن الجملة - ثلاجة العصائر F1', supplierId: 'SUP-05', expiryDate: '2026-12-24', batchNumber: 'JUH-ORG-118', description: 'صلاحية خلال أسبوعين والكمية أكبر من الطلب المتوقع قبل انتهائها', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-007', code: 'JUH-YGT-105', barcode: '6221005117788', name: 'زبادي جهينة سادة 105 جم', brand: 'جهينة', category: 'ألبان وجبن', unit: 'علبة', piecesPerCarton: 12, opening: 12, minStockLimit: 24, costPrice: 6.5, salePrice: 9, wholesalePrice: 8, location: 'مخزن الجملة - ثلاجة الألبان F2', supplierId: 'SUP-05', expiryDate: '2026-12-28', batchNumber: 'JUH-YGT-220', description: 'صلاحية خلال ثلاثة أسابيع والكمية لن تُباع كلها قبلها', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-008', code: 'JUH-MLK-1L', barcode: '6221005118899', name: 'لبن جهينة كامل الدسم 1 لتر', brand: 'جهينة', category: 'ألبان وجبن', unit: 'عبوة', piecesPerCarton: 12, opening: 24, minStockLimit: 24, costPrice: 14, salePrice: 18, wholesalePrice: 16, location: 'مخزن الجملة - ثلاجة الألبان F3', supplierId: 'SUP-05', expiryDate: '2026-12-01', batchNumber: 'JUH-MLK-090', description: 'التشغيلة انتهت صلاحيتها وما زال عليها رصيد', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-009', code: 'AFI-OIL-1L', barcode: '6221007110011', name: 'زيت ذرة عافية 1 لتر', brand: 'عافية', category: 'زيوت وسمن', unit: 'زجاجة', piecesPerCarton: 12, opening: 12, minStockLimit: 24, costPrice: 55, salePrice: 58, wholesalePrice: 56, location: 'مخزن الجملة - ممر الزيوت G1', supplierId: 'SUP-06', expiryDate: '2027-05-01', batchNumber: 'AFI-OIL-441', description: 'هامش البيع أقل من الحد الأدنى المسموح', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-010', code: 'NES-CLS-100G', barcode: '7613035123456', name: 'نسكافيه كلاسيك قهوة سريعة التحضير برطمان 100 جم', brand: 'نستله', category: 'شاي وبن ومشروبات ساخنة', unit: 'برطمان', piecesPerCarton: 12, opening: 8, minStockLimit: 12, costPrice: 95, salePrice: 125, wholesalePrice: 112, location: 'مخزن الجملة - قسم القهوة C1', supplierId: 'SUP-03', expiryDate: '2027-11-01', batchNumber: 'NES-CLS-904', description: 'هامش مريح وتغطية قريبة من الطلب الشهري', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-011', code: 'HAL-FUL-400', barcode: '6221008112233', name: 'فول مدمس حلواني 400 جم', brand: 'حلواني', category: 'بقوليات ومعلبات', unit: 'علبة', piecesPerCarton: 12, opening: 8, minStockLimit: 48, costPrice: 8, salePrice: 12, wholesalePrice: 10.5, location: 'مخزن الجملة - رف المعلبات H1', supplierId: 'SUP-07', expiryDate: '2027-04-01', batchNumber: 'HAL-FUL-330', description: 'قرب النفاد مع طلب يومي مستمر', createdAt: stamp('2026-08-15', '08:00:00') },
  { id: 'PRD-012', code: 'HNK-SOAP-125', barcode: '6221009113344', name: 'صابون برسيل للغسالات 125 جم', brand: 'برسيل', category: 'منظفات وعناية منزلية', unit: 'قطعة', piecesPerCarton: 12, opening: 24, minStockLimit: 6, costPrice: 16, salePrice: 24, wholesalePrice: 20, location: 'مخزن الجملة - رف المنظفات I1', supplierId: 'SUP-08', expiryDate: '2028-06-01', batchNumber: 'HNK-SOP-118', description: 'حركة بطيئة جداً وتغطية أطول من شهرين', createdAt: stamp('2026-08-15', '08:00:00') },
];

const productById = new Map(products.map((product) => [product.id, product]));

const purchases = [
  {
    id: 'PI-2026-001', supplierId: 'SUP-01', delegateId: 'DEL-01', date: '2026-10-18', time: '09:30:00',
    initialPaid: 2000, paymentMethod: 'cash', notes: 'توريد هوهوز قبل موسم المبيعات',
    lines: [{ productId: 'PRD-001', cartons: 16 }],
  },
  {
    id: 'PI-2026-002', supplierId: 'SUP-02', delegateId: 'DEL-03', date: '2026-10-22', time: '10:15:00',
    initialPaid: 0, paymentMethod: 'credit', notes: 'توريد شيبسي وبيبسي، كمية البيبسي أكبر من معدل البيع',
    lines: [{ productId: 'PRD-002', cartons: 16 }, { productId: 'PRD-003', cartons: 16 }],
  },
  {
    id: 'PI-2026-003', supplierId: 'SUP-03', delegateId: 'DEL-01', date: '2026-10-25', time: '11:00:00',
    initialPaid: 2000, paymentMethod: 'bank_transfer', notes: 'توريد نسكافيه',
    lines: [{ productId: 'PRD-010', cartons: 3 }],
  },
  {
    id: 'PI-2026-004', supplierId: 'SUP-04', delegateId: 'DEL-04', date: '2026-10-28', time: '09:45:00',
    initialPaid: null, paymentMethod: 'cash', notes: 'توريد كادبوري بطيء الحركة. علبة جالاكسي لم يُعد طلبها',
    lines: [{ productId: 'PRD-004', cartons: 2 }],
  },
  {
    id: 'PI-2026-005', supplierId: 'SUP-05', delegateId: 'DEL-02', date: '2026-11-02', time: '08:30:00',
    initialPaid: 1500, paymentMethod: 'cash', notes: 'توريد ألبان وعصير بتشغيلات قصيرة الصلاحية',
    lines: [{ productId: 'PRD-006', cartons: 6 }, { productId: 'PRD-007', cartons: 5 }, { productId: 'PRD-008', cartons: 4 }],
  },
  {
    id: 'PI-2026-006', supplierId: 'SUP-06', delegateId: 'DEL-05', date: '2026-11-03', time: '09:10:00',
    initialPaid: 1000, paymentMethod: 'bank_transfer', notes: 'توريد زيت ذرة بهامش ضيق',
    lines: [{ productId: 'PRD-009', cartons: 5 }],
  },
  {
    id: 'PI-2026-007', supplierId: 'SUP-07', delegateId: 'DEL-06', date: '2026-11-04', time: '10:00:00',
    initialPaid: 500, paymentMethod: 'cash', notes: 'توريد فول مدمس لا يغطي الطلب',
    lines: [{ productId: 'PRD-011', cartons: 10 }],
  },
  {
    id: 'PI-2026-008', supplierId: 'SUP-08', delegateId: 'DEL-07', date: '2026-11-05', time: '11:20:00',
    initialPaid: null, paymentMethod: 'cash', notes: 'توريد صابون برسيل',
    lines: [{ productId: 'PRD-012', cartons: 2 }],
  },
];

// Spread each product's units across the 30 days ending 2026-12-09 so demand
// variance stays low and the reorder math is not dominated by one-off spikes.
const DEMAND_WINDOW_START = '2026-11-10';
const DEMAND_WINDOW_DAYS = 30;
const saleTargets = {
  'PRD-001': 240,
  'PRD-002': 180,
  'PRD-003': 96,
  'PRD-004': 12,
  'PRD-006': 48,
  'PRD-007': 36,
  'PRD-008': 24,
  'PRD-009': 36,
  'PRD-010': 24,
  'PRD-011': 120,
  'PRD-012': 6,
};
const windowDates = Array.from({ length: DEMAND_WINDOW_DAYS }, (_, index) => {
  const date = new Date(`${DEMAND_WINDOW_START}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + index);
  return date.toISOString().slice(0, 10);
});
function piecesOnDay(total, dayIndex) {
  const base = Math.floor(total / DEMAND_WINDOW_DAYS);
  const extra = total % DEMAND_WINDOW_DAYS;
  return base + (dayIndex < extra ? 1 : 0);
}
const customers = ['CUS-01', 'CUS-02', 'CUS-03', 'CUS-04', 'CUS-05'];
const sales = windowDates.map((date, dayIndex) => {
  const lines = Object.entries(saleTargets)
    .map(([productId, total]) => ({ productId, pieces: piecesOnDay(total, dayIndex) }))
    .filter((line) => line.pieces > 0);
  const customerId = customers[dayIndex % customers.length];
  const cashCustomer = customerId === 'CUS-01' || customerId === 'CUS-03' || customerId === 'CUS-05';
  return {
    id: `SI-2026-${String(dayIndex + 1).padStart(3, '0')}`,
    customerId,
    date,
    time: '10:30:00',
    initialPaid: cashCustomer ? null : 0,
    paymentMethod: cashCustomer ? 'cash' : 'credit',
    notes: cashCustomer ? 'بيع يومي نقدي' : 'بيع يومي آجل',
    lines,
  };
});

const returnSeeds = [
  {
    id: 'RET-C-01', direction: 'customer', invoiceId: 'SI-2026-003', productId: 'PRD-001',
    quantity: 6, disposition: 'resaleable', reason: 'بضاعة زائدة عن حاجة المحل',
    party: 'ماركت الأمانة - شبرا', date: '2026-11-14', time: '10:30:00',
    notes: 'تم فحص القطع وإعادتها للمخزون الصالح للبيع',
  },
  {
    id: 'RET-S-01', direction: 'supplier', invoiceId: 'PI-2026-002', productId: 'PRD-002',
    quantity: 12, disposition: 'damaged', reason: 'أكياس مفتوحة من كرتونة الشيبسي',
    party: 'شركة بيبسيكو مصر (شيبسي ومشروبات)', date: '2026-11-08', time: '09:00:00',
    notes: 'خصم كرتونة واحدة من مستحقات المورد قبل بدء البيع',
  },
];

const payments = [
  { id: 'PV-IN-2026-001', direction: 'IN', partyType: 'customer', partyId: 'CUS-02', linkedInvoiceId: 'SI-2026-002', amount: 150, method: 'bank_transfer', date: '2026-11-20', time: '13:30:00', notes: 'تحصيل جزء من فاتورة كازيون الآجلة' },
  { id: 'PV-IN-2026-002', direction: 'IN', partyType: 'customer', partyId: 'CUS-04', linkedInvoiceId: 'SI-2026-004', amount: 200, method: 'cash', date: '2026-11-25', time: '11:00:00', notes: 'تحصيل جزء من فاتورة الفرجاني' },
  { id: 'PV-OUT-2026-001', direction: 'OUT', partyType: 'supplier', partyId: 'SUP-01', linkedInvoiceId: 'PI-2026-001', amount: 1500, method: 'bank_transfer', date: '2026-11-21', time: '09:00:00', notes: 'سداد جزء من توريد إيديتا' },
  { id: 'PV-OUT-2026-002', direction: 'OUT', partyType: 'supplier', partyId: 'SUP-02', linkedInvoiceId: 'PI-2026-002', amount: 2000, method: 'cheque', date: '2026-11-24', time: '11:15:00', notes: 'شيك من مستحقات بيبسيكو' },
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
    timestamp: stamp(OPENING_DATE, '08:00:00'), party: 'رصيد افتتاحي',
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
    { productId: 'PRD-001', productCode: 'ED-HOH-24', productName: productById.get('PRD-001').name, barcode: productById.get('PRD-001').barcode, unit: 'قطعة', piecesPerCarton: 24, costPrice: 6.5, salePrice: 9, expectedQuantity: productById.get('PRD-001').quantity, countedQuantity: productById.get('PRD-001').quantity, difference: 0, valuationDifference: 0, notes: '', status: 'matched' },
    { productId: 'PRD-002', productCode: 'CHP-CHS-12', productName: productById.get('PRD-002').name, barcode: productById.get('PRD-002').barcode, unit: 'كيس', piecesPerCarton: 12, costPrice: 9, salePrice: 12.5, expectedQuantity: productById.get('PRD-002').quantity, countedQuantity: productById.get('PRD-002').quantity - 2, difference: -2, valuationDifference: -18, notes: 'كيسان ناقصان لم يُسجَّلا', status: 'shortage' },
    { productId: 'PRD-003', productCode: 'PEP-CAN-24', productName: productById.get('PRD-003').name, barcode: productById.get('PRD-003').barcode, unit: 'كانز', piecesPerCarton: 24, costPrice: 10, salePrice: 14, expectedQuantity: productById.get('PRD-003').quantity, countedQuantity: productById.get('PRD-003').quantity + 2, difference: 2, valuationDifference: 20, notes: 'كانزان زائدان من توريد سابق', status: 'surplus' },
  ],
  totalExpectedPieces: 0,
  totalCountedPieces: 0,
  totalSurplusPieces: 2,
  totalShortagePieces: 2,
  netPiecesDifference: 0,
  totalSurplusValuation: 20,
  totalShortageValuation: 18,
  netValuationDifference: 2,
  status: 'draft',
  notes: 'محضر جرد تجريبي لعينة من الأصناف، بانتظار المراجعة والاعتماد',
  conductedBy: ACTOR,
  createdAt: stamp('2026-11-28', '18:00:00'),
}];
inventoryAudits[0].totalExpectedPieces = inventoryAudits[0].items.reduce((sum, item) => sum + item.expectedQuantity, 0);
inventoryAudits[0].totalCountedPieces = inventoryAudits[0].items.reduce((sum, item) => sum + item.countedQuantity, 0);

const financialEntries = [
  { id: 'FE-001', operationId: 'OB-2026-001', kind: 'opening_balance', amount: 5000, date: OPENING_DATE, notes: 'رصيد افتتاحي للخزينة', performedBy: ACTOR },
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
  { id: 'LOG-001', action: 'create', entity: 'product', entityId: 'PRD-001', performedBy: ACTOR, timestamp: stamp('2026-08-15', '08:05:00'), details: 'إضافة الصنف هوهوز كيك شوكولاتة' },
  { id: 'LOG-002', action: 'create', entity: 'purchase_invoice', entityId: 'PI-2026-001', performedBy: ACTOR, timestamp: stamp('2026-10-18', '09:35:00'), details: 'تسجيل فاتورة توريد من إيديتا' },
  { id: 'LOG-003', action: 'create', entity: 'stock_out_invoice', entityId: 'SI-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-10', '10:35:00'), details: 'تسجيل فاتورة بيع لأولاد رجب' },
  { id: 'LOG-004', action: 'create', entity: 'payment_voucher', entityId: 'PV-OUT-2026-001', performedBy: ACTOR, timestamp: stamp('2026-11-21', '09:05:00'), details: 'سداد جزء من مستحقات إيديتا' },
  { id: 'LOG-005', action: 'create', entity: 'return', entityId: 'RET-C-01', performedBy: ACTOR, timestamp: stamp('2026-11-14', '10:35:00'), details: 'تسجيل مرتجع عميل صالح لإعادة البيع' },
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
