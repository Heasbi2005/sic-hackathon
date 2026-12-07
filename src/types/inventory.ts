/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type StockStatus = 'available' | 'low_stock' | 'out_of_stock';

export type PaymentStatus = 'paid' | 'credit' | 'partial' | 'overpaid';
export type PaymentMethod = 'cash' | 'wallet' | 'bank_transfer' | 'cheque' | 'credit';
export type PaymentDirection = 'IN' | 'OUT';
export type PartyType = 'supplier' | 'customer' | 'delegate' | 'other';
export type LinkedInvoiceType = 'purchase' | 'stock_out';

export type MovementType =
  | 'stock_in'
  | 'stock_out'
  | 'purchase'
  | 'sale'
  | 'initial'
  | 'adjustment'
  | 'customer_return'
  | 'supplier_return';

export type ReturnDirection = 'customer' | 'supplier';

export type ReturnDisposition = 'resaleable' | 'damaged' | 'quarantine';

export type InvoiceReturnStatus = 'not_returned' | 'partially_returned' | 'fully_returned';

export interface InvoiceLineReturnStatus {
  itemId?: string;
  productId: string;
  productName?: string;
  barcode?: string;
  originalPieces: number;
  returnedQuantity: number;
  remainingPieces: number;
  isFullyReturned: boolean;
}

export interface InvoiceReturnEligibility {
  totalOriginalPieces: number;
  totalReturnedPieces: number;
  totalRemainingPieces: number;
  returnStatus: InvoiceReturnStatus;
  isFullyReturned: boolean;
  isEligibleForReturn: boolean;
  items: InvoiceLineReturnStatus[];
}

export interface ProductBatch {
  id: string; // BATCH-xxx
  productId: string;
  batchNumber: string; // رقم التشغيلة / الدفعة (10)
  productionDate?: string; // تاريخ الإنتاج (11)
  expiryDate?: string; // تاريخ الصلاحية (17)
  supplierId?: string;
  supplierName?: string;
  purchaseInvoiceId?: string;
  purchaseInvoiceNumber?: string;
  receivedQuantity: number; // الكمية المستلمة أصلاً
  remainingQuantity: number; // الرصيد المتبقي من هذه التشغيلة
  unitCost: number; // سعر التكلفة الصافي للقطعة
  status: 'active' | 'depleted' | 'expired' | 'quarantine';
  createdAt: string;
}

export interface Product {
  id: string;
  code: string; // SKU داخلي
  barcode: string; // باركود تجاري EAN-13 / UPC / QR
  additionalBarcodes?: string[]; // باركودات إضافية (باركود الكرتونة، الباكت، أو GTIN إضافي)
  name: string;
  brand: string; // الماركة مثل: إيديتا، كادبوري، بيبسيكو...
  category: string;
  unit: string; // وحدة المخزون الأساسية: قطعة، باكت، كرتونة
  inventoryBaseUnit?: string; // وحدة المخزون الأساسية (الكميات تُخزن بها دائماً)
  purchaseUnit?: string; // وحدة الشراء الافتراضية: كرتونة أو قطعة
  sellingUnit?: string; // وحدة البيع للعميل
  piecesPerCarton: number; // عدد القطع في الكرتونة عند الحاجة
  quantity: number; // الرصيد المتاح للبيع بالقطعة
  damagedQuantity?: number; // رصيد التوالف أو الهالك المنفصل
  minStockLimit: number; // حد الطلب (Reorder Point)
  reorderPoint?: number; // بديل مساوي لحد الطلب
  costPrice: number; // سعر الشراء
  purchaseCartonPrice?: number; // سعر شراء الكرتونة (مشتق من تكلفة القطعة ما لم يُدخل يدوياً)
  defaultDiscountPercent?: number; // نسبة الخصم التجاري للمورد أو الخصم الافتراضي للصنف %
  salePrice: number; // سعر البيع للجملة / التجزئة
  saleCartonPrice?: number; // سعر بيع الكرتونة، وقد يكون سعراً خاصاً للجملة
  wholesalePrice?: number; // سعر الجملة الخاص
  location: string;
  supplierId?: string;
  supplierName?: string;
  expiryDate?: string; // تاريخ الصلاحية
  batchNumber?: string; // رقم التشغيلة / الدفعة
  batches?: ProductBatch[]; // سجل تشغيلات الصنف المستلمة
  description?: string;
  isArchived?: boolean; // الصنف الموقوف يظل محفوظاً للتاريخ ولا يظهر في العمليات الجديدة
  archivedAt?: string;
  status: StockStatus;
  createdAt: string;
  updatedAt: string;
}

export type ReorderUrgency = 'out_of_stock' | 'critical' | 'warning';

export interface ReorderAlert {
  productId: string;
  productCode: string;
  productName: string;
  barcode?: string;
  category: string;
  brand: string;
  unit: string;
  currentQuantity: number;
  minStockLimit: number; // حد إعادة الطلب
  deficitPieces: number; // عجز الرصيد بالقطع
  deficitCartons: number; // عجز الرصيد بالكرتونة
  suggestedOrderPieces: number; // الكمية المقترحة لطلب الشراء بالقطع
  suggestedOrderCartons: number; // الكمية المقترحة لطلب الشراء بالكرتونة
  piecesPerCarton: number;
  urgency: ReorderUrgency;
  supplierName?: string;
  costPrice: number;
  estimatedReorderCost: number; // التكلفة المقدرة لإعادة التموين
}

export interface StockMovement {
  id: string;
  type: MovementType;
  productId: string;
  productCode: string;
  productName: string;
  barcode?: string;
  quantity: number; // الكمية بالقطعة
  /** Canonical quantity entering stock for reporting/reconciliation. */
  quantityIn?: number;
  /** Canonical quantity leaving stock for reporting/reconciliation. */
  quantityOut?: number;
  previousStock: number;
  newStock: number;
  unitCost?: number;
  totalCost?: number;
  documentType?: string;
  documentId?: string;
  documentNumber?: string;
  warehouseId?: string;
  baseQuantity?: number;
  reversalReference?: string;
  reference: string;
  party: string; // السوبرماركت أو العميل أو المورد
  batchNumber?: string;
  notes?: string;
  performedBy: string;
  timestamp: string;
}

export interface InventoryReturn {
  inventoryUnitCost?: number;
  id: string;
  batchAllocations?: Array<{batchId:string;quantity:number}>;
  direction: ReturnDirection; // 'customer' (مرتجع عميل) | 'supplier' (مرتجع لمورد)
  productId: string;
  productCode: string;
  productName: string;
  barcode?: string;
  quantity: number;
  piecesPerCarton?: number; // لقطة تاريخية لسعة الكرتونة وقت المرتجع
  cartons?: number;
  loosePieces?: number;
  unit: string;
  reason: string;
  disposition?: ReturnDisposition; // صالح لإعادة البيع | تالف | تحت الفحص
  party: string; // العميل أو السوبرماركت أو المورد
  originalReference?: string; // رقم الفاتورة أو إذن الاستلام الأصلي
  originalInvoiceId?: string; // معرّف فاتورة التوريد أو البيع الأصلية
  originalItemId?: string; // معرّف بند الصنف في الفاتورة الأصلية
  originalUnitPrice?: number; // سعر الوحدة الأصلي وقت الشراء/البيع
  originalDiscountPercent?: number; // نسبة الخصم الأصلية المحفوظة
  originalDiscountAmount?: number; // قيمة الخصم الأصلي المنسوب للكمية المرتجعة
  unitCostAtSale?: number;
  netRefundUnitRate?: number; // السعر الصافي المعتمد للوحدة في المرتجع
  totalRefundAmount?: number; // إجمالي قيمة المرتجع بالجنيه
  costUnitRate?: number; // تكلفة القطعة وقت الحركة لعكس الربح بدقة
  profitAdjustmentAmount?: number; // مقدار عكس الربح من الفاتورة الأصلية
  debtOffsetAmount?: number; // الجزء الذي خُصم من مديونية الطرف
  cashSettlementAmount?: number; // الجزء الذي صُرف/حُصل نقداً
  creditBalanceAmount?: number; // الجزء المرحل كرصد دائن للطرف
  transactionFingerprint?: string;
  batchNumber?: string;
  notes?: string;
  performedBy: string;
  timestamp: string;
  status: 'confirmed' | 'pending' | 'cancelled' | 'reversed';
  reversedAt?: string;
  reversedBy?: string;
  reversalReference?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  city: string;
  contactPerson: string;
  categories: string[];
  totalSuppliedCount: number;
  notes?: string;
}

export interface CompanyRecord {
  id: string;
  name: string;
  code?: string;
  type?: 'brand' | 'manufacturer' | 'distributor' | string;
  country?: string;
  contactPerson?: string;
  phone?: string;
  notes?: string;
  category?: string;
  active?: boolean;
  createdAt: string;
}

export interface SalesDelegate {
  id: string;
  name: string;
  phone: string;
  companyName: string;
  companyId?: string;
  route?: string;
  vehiclePlate?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export interface PurchaseInvoiceItem {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  barcode?: string;
  unit: string;
  quantityMode: 'cartons' | 'pieces';
  cartons: number;
  loosePieces?: number;
  pieces: number;
  quantity: number; // الكمية بالقطعة (وحدة المخزون الأساسية)
  piecesPerCarton: number; // سعة الكرتونة وقت الشراء (لقطة تاريخية)
  cartonPrice?: number; // سعر الكرتونة وقت الشراء قبل الخصم (لقطة تاريخية)
  unitCost: number; // سعر التكلفة الأصلي للقطعة قبل الخصم
  originalUnitPrice: number; // سعر الشراء الأصلي للقطعة
  subtotalGross: number; // الإجمالي قبل الخصم (pieces * unitCost)
  discountType: 'percentage' | 'fixed'; // نوع الخصم
  discountValue: number; // قيمة الخصم المدخلة
  discountPercentage: number; // نسبة الخصم المئوية المحسوبة
  discountCode?: string; // كود الخصم الترويجي
  discountAmount: number; // إجمالي قيمة الخصم بالجنيه
  lineNetBeforeInvoiceDiscount?: number; // الصافي بعد خصم الصنف وقبل خصم الفاتورة
  distributedInvoiceDiscountAmount?: number; // نصيب السطر النسبي من خصم الفاتورة
  subtotalNet: number; // الإجمالي الصافي النهائي بعد كل الخصومات
  finalNetLineTotal?: number; // alias صريح للإجمالي الصافي المقفول
  netUnitPrice: number; // صافي سعر القطعة بعد كل الخصومات (subtotalNet / pieces)
  expiryDate?: string;
  batchNumber?: string;
  notes?: string;
  returnedQuantity?: number; // الكمية المرتجعة للمورد حتى الآن
  remainingPieces?: number; // الكمية المتبقية القابلة للإرجاع
  isFullyReturned?: boolean;
  supplierName?: string;
  supplierId?: string;
  purchaseInvoiceId?: string;
  purchaseInvoiceNumber?: string;
  purchaseDate?: string;
}

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  supplierId?: string;
  delegateName?: string;
  delegatePhone?: string;
  delegateId?: string;
  date: string;
  items: PurchaseInvoiceItem[];
  itemsCount: number;
  totalPieces: number;
  totalGross: number; // إجمالي الأصناف قبل الخصم
  totalItemsDiscount: number; // إجمالي خصومات الأصناف
  invoiceDiscountType: 'percentage' | 'fixed';
  invoiceDiscountValue: number;
  invoiceDiscountAmount: number; // خصم إضافي على إجمالي الفاتورة
  totalDiscounts: number; // مجموع كل الخصومات
  netTotal: number; // الصافي النهائي للفاتورة
  status: 'confirmed' | 'pending' | 'cancelled' | 'reversed';
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  initialPaidAmount?: number; // الدفعة المسجلة لحظة إنشاء الفاتورة
  amountPaid?: number; // المدفوع المحدث شاملاً فواتير السداد المرتبطة
  remainingAmount?: number; // adjustedNetTotal - amountPaid (السالب = دفعة مقدمة)
  returnedAmount?: number; // إجمالي مرتجعات المورد المرتبطة
  adjustedNetTotal?: number; // صافي الفاتورة بعد المرتجعات
  returnStatus?: InvoiceReturnStatus; // حالة الإرجاع (غير مرتجعة / مرتجع جزئياً / مرتجع بالكامل)
  isFullyReturned?: boolean; // هل تم إرجاع جميع البنود بالكامل
  remainingReturnablePieces?: number; // إجمالي القطع المتبقية المؤهلة للإرجاع
  linkedPaymentVoucherIds?: string[];
  transactionFingerprint?: string;
  notes?: string;
  performedBy: string;
  createdAt: string;
  reversedAt?: string;
  reversedBy?: string;
  reversalReference?: string;
}

export interface StockOutInvoiceItem {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  barcode?: string;
  unit: string;
  quantityMode: 'cartons' | 'pieces';
  cartons: number;
  loosePieces?: number;
  pieces: number;
  quantity: number; // الكمية بالقطعة
  piecesPerCarton: number;
  cartonPrice?: number;
  originalUnitPrice: number; // سعر البيع الأصلي قبل الخصم
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  discountPercentage: number;
  discountAmount: number;
  lineNetBeforeInvoiceDiscount?: number;
  distributedInvoiceDiscountAmount?: number;
  netUnitPrice: number; // صافي سعر بيع القطعة بعد الخصم
  lineSubtotal: number; // pieces * originalUnitPrice
  lineDiscount: number; // discountAmount
  lineNetTotal: number; // lineSubtotal - lineDiscount
  finalNetLineTotal?: number;
  batchAllocations?: Array<{batchId: string; quantity: number}>;
  unitCostAtSale?: number; // لقطة WAC/التشغيلة وقت البيع
  unitProfit?: number;
  lineProfit?: number;
  availableStockAtIssue?: number;
  batchNumber?: string;
  notes?: string;
  returnedQuantity?: number; // إجمالي الكمية المرتجعة من العميل لاحقاً
  remainingPieces?: number; // الكمية المتبقية القابلة للإرجاع
  isFullyReturned?: boolean;
}

export interface StockOutInvoice {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerId?: string;
  customerPhone?: string;
  date: string;
  items: StockOutInvoiceItem[];
  itemsCount: number;
  totalPieces: number;
  subtotal: number; // الإجمالي قبل الخصم
  totalDiscount: number; // مجموع الخصومات
  invoiceDiscountType?: 'percentage' | 'fixed';
  invoiceDiscountValue?: number;
  invoiceDiscountAmount?: number;
  additionalCharges?: number; // مصاريف إضافية (شحن/نقل/تعتيق)
  finalTotal: number; // subtotal - totalDiscount + additionalCharges
  netTotal?: number; // alias for finalTotal
  status: 'confirmed' | 'pending' | 'cancelled' | 'reversed';
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  initialPaidAmount?: number;
  amountPaid?: number;
  remainingAmount?: number;
  returnedAmount?: number;
  adjustedNetTotal?: number;
  returnStatus?: InvoiceReturnStatus; // حالة الإرجاع (غير مرتجعة / مرتجع جزئياً / مرتجع بالكامل)
  isFullyReturned?: boolean; // هل تم إرجاع جميع البنود بالكامل
  remainingReturnablePieces?: number; // إجمالي القطع المتبقية المؤهلة للإرجاع
  grossProfit?: number; // الربح المسجل وقت البيع قبل المرتجعات
  profitAdjustmentAmount?: number; // عكس أرباح المرتجعات
  adjustedProfit?: number;
  linkedPaymentVoucherIds?: string[];
  transactionFingerprint?: string;
  notes?: string;
  performedBy: string;
  createdAt: string;
  reversedAt?: string;
  reversedBy?: string;
  reversalReference?: string;
}

// Backward-compatible alias
export type SalesDispatchItem = StockOutInvoiceItem;
export type SalesDispatch = StockOutInvoice;

export type UserRole = 'admin' | 'viewer';
export type UserStatus = 'active' | 'deactivated' | 'invited';

export interface AppUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  locale?: 'ar' | 'en';
  authProvider?: 'google' | 'email';
  tenantRole?: 'owner' | 'admin' | 'staff' | 'viewer';
  invitationToken?: string;
  invitationExpiresAt?: number;
  createdAt: string;
  lastLoginAt?: string;
}

export interface SheetsHealthStatus {
  connected: boolean;
  status: 'connected' | 'not_configured' | 'error';
  currentSource: string;
  readStatus: string;
  writeStatus: string;
  lastCheck: string;
  spreadsheetId?: string;
  message?: string;
  details?: string[];
}

export interface WorkspaceFolderInfo {
  id: string;
  name: string;
  url: string;
}

export interface WorkspaceSheetInfo {
  name: string;
  rowCount: number;
  columnsCount?: number;
  status: 'synced' | 'pending' | 'error';
  lastUpdated?: string;
}

export interface StorageStatus {
  lastSyncError?: string;
  syncInProgress?: boolean;
  /** Drive is configured AND the current Google session can still call the API. */
  connected: boolean;
  /** Drive folders/spreadsheet were initialized at least once and are persisted. */
  configured?: boolean;
  /** Configuration exists but Google authorization must be renewed. */
  needsReauth?: boolean;
  backupsFolderReady?: boolean;
  attachmentsFolderReady?: boolean;
  authenticatedWithGoogle: boolean;
  userEmail?: string;
  userName?: string;
  userPhotoUrl?: string;
  spreadsheetId?: string;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
  subfolders?: Record<string, WorkspaceFolderInfo>;
  sheets?: WorkspaceSheetInfo[];
  lastSyncTimestamp?: string;
  lastBackupTimestamp?: string;
  lastBackupId?: string;
  lastBackupName?: string;
  lastBackupUrl?: string;
  storageMode: 'supabase' | 'google_workspace' | 'local_json' | 'hybrid';
  message?: string;
  details?: string[];
  tenantId?: string;
  tenantName?: string;
}

/** @deprecated Use StorageStatus */
export type GoogleWorkspaceStatus = StorageStatus;

export interface InventoryStats {
  totalProducts: number;
  totalQuantity: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalValuation: number;
  expiringSoonCount?: number;
  totalDamagedCount?: number;
}

export type ViewTab =
  | 'dashboard'
  | 'inventory'
  | 'analytics'
  | 'product_new'
  | 'product_detail'
  | 'product_edit'
  | 'stock_in'
  | 'stock_out'
  | 'returns'
  | 'movements'
  | 'suppliers'
  | 'reports'
  | 'invoices'
  | 'audit'
  | 'settings'
  | 'login';

export type AuditPeriodType = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface InventoryAuditItem {
  productId: string;
  productCode: string;
  productName: string;
  barcode?: string;
  unit: string;
  piecesPerCarton?: number;
  costPrice: number;
  salePrice: number;
  expectedQuantity: number; // الرصيد الدفتري المسجل في النظام
  countedQuantity: number; // الرصيد الفعلي بعد العد
  countedCartons?: number;
  countedLoosePieces?: number;
  difference: number; // countedQuantity - expectedQuantity (موجب = فائض، سالب = عجز)
  valuationDifference: number; // difference * costPrice
  notes?: string;
  status: 'matched' | 'surplus' | 'shortage'; // متطابق | فائض | عجز
}

export interface InventoryAuditRecord {
  id: string; // AUD-xxx
  auditNumber: string; // رقم محضر الجرد (مثال: AUD-2026-001)
  periodType: AuditPeriodType; // نوع دورة الجرد (يومي، أسبوعي، شهري، مخصص)
  startDate: string;
  endDate: string;
  auditDate: string; // تاريخ تنفيذ الجرد
  title: string;
  items: InventoryAuditItem[];
  totalExpectedPieces: number;
  totalCountedPieces: number;
  totalSurplusPieces: number;
  totalShortagePieces: number;
  netPiecesDifference: number;
  totalSurplusValuation: number;
  totalShortageValuation: number;
  netValuationDifference: number;
  status: 'draft' | 'confirmed' | 'cancelled'; // مسودة جرد | معتمد ومطبق في الأرصدة | ملغي
  notes?: string;
  conductedBy: string; // القائم بالجرد
  confirmedBy?: string; // المعتمد
  confirmedAt?: string;
  createdAt: string;
}

export interface PaymentAllocation {
  invoiceId: string;
  invoiceNumber: string;
  invoiceType: LinkedInvoiceType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
}

export interface PaymentVoucher {
  operationId?: string;
  operationFingerprint?: string;
  isRefund?: boolean;
  creditAllocations?: Array<{voucherId:string;amount:number}>;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  id: string;
  voucherNumber: string; // PAY-IN-XXXX / PAY-OUT-XXXX
  direction: PaymentDirection;
  partyType: PartyType;
  partyId?: string;
  partyName: string;
  linkedInvoiceId?: string;
  linkedInvoiceNumber?: string;
  linkedInvoiceType?: LinkedInvoiceType;
  isGeneralPayment: boolean;
  amount: number;
  allocatedAmount: number;
  unallocatedAmount: number; // رصيد دائن/دفعة مقدمة إن كان أكبر من المفتوح
  balanceBefore: number;
  balanceAfter: number;
  allocations: PaymentAllocation[];
  paymentMethod: PaymentMethod;
  notes?: string;
  status: 'confirmed' | 'void';
  transactionFingerprint?: string;
  performedBy: string;
  date: string;
  createdAt: string;
}

export interface PartyAccountSummary {
  paymentDataIncomplete?: boolean;
  key: string;
  partyId?: string;
  partyName: string;
  partyType: PartyType;
  netBalance: number; // موجب: عليه لنا، سالب: له علينا
  classification: 'owed_to_us' | 'owed_by_us' | 'settled';
  openInvoicesCount: number;
  receivables: number;
  payables: number;
  creditsOwedToParty: number;
  creditsOwedByParty: number;
}

export type UnifiedInvoiceType = 'purchase' | 'stock_out' | 'payment';

export interface UnifiedInvoiceSummary {
  isVoid?: boolean;
  id: string;
  invoiceNumber: string;
  type: UnifiedInvoiceType;
  date: string;
  partyName: string; // Supplier name or Customer name
  partyPhone?: string;
  itemsCount: number;
  totalPieces: number;
  grossSubtotal: number;
  totalDiscount: number;
  finalTotal: number;
  paymentStatus: PaymentStatus;
  status: 'confirmed' | 'pending' | 'cancelled' | 'reversed';
  performedBy: string;
  notes?: string;
  rawInvoice: PurchaseInvoice | StockOutInvoice | PaymentVoucher;
}

export interface FinancialEntry {
  id: string;
  operationId: string;
  kind: 'payment' | 'payment_history' | 'refund' | 'expense' | 'opening_balance' | 'expense_confirmation';
  amount: number;
  date: string;
  notes: string;
  invoiceId?: string;
  direction?: 'customer' | 'supplier';
  performedBy: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ExpenseRecord {
  id: string;
  operationId?: string;
  date: string; // YYYY-MM-DD or ISO timestamp
  categoryId?: string;
  categoryName: string;
  amount: number;
  paymentSource: 'treasury';
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface OpeningBalanceConfig {
  amount: number;
  asOfDate: string; // YYYY-MM-DD
  updatedAt?: string;
  updatedBy?: string;
}

export interface AppPreferencesSettings {
  defaultPrintProfile?: 'A4' | 'THERMAL_80' | 'THERMAL_58' | 'STANDARD_WIDE';
  invoiceFooterNote?: string;
  showTaxAndRegOnInvoice?: boolean;
  commercialReg?: string;
  taxId?: string;
  phone?: string;
  address?: string;
  lowStockDefaultLimit?: number;
  soundAlerts?: boolean;
}
