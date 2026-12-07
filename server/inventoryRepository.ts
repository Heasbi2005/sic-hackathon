import { validExpiryDate, inventoryDay } from '../src/utils/expiry';
import { parseBarcode } from '../src/utils/barcodeParser';
import { accountingSummary } from '../src/utils/accounting';
import type {
  AppPreferencesSettings,
  ExpenseCategory,
  ExpenseRecord,
  FinancialEntry,
  OpeningBalanceConfig,
} from '../src/types/inventory';
import { isBatchSellable } from '../src/utils/financialEngine';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import {
  Product,
  StockMovement,
  Supplier,
  InventoryReturn,
  InventoryStats,
  CompanyRecord,
  SalesDelegate,
  PurchaseInvoice,
  PurchaseInvoiceItem,
  StockOutInvoice,
  StockOutInvoiceItem,
  InventoryAuditRecord,
  InventoryAuditItem,
  AuditPeriodType,
  PaymentVoucher,
  PaymentMethod,
  PartyType,
  LinkedInvoiceType,
  PaymentAllocation,
  InvoiceReturnStatus,
} from '../src/types/inventory';
import {
  INITIAL_PRODUCTS,
  INITIAL_MOVEMENTS,
  INITIAL_SUPPLIERS,
  INITIAL_RETURNS,
} from '../src/data/initialData';
import {
  determineStockStatus,
  calculateCustomerReturn,
  validateStockOut,
} from '../src/utils/inventory';
import {
  allocateNetAmounts,
  returnAmount,
  calculateInvoiceTotals,
  calculateLineItem,
  calculatePreservedReturn,
  calculateInvoiceReturnEligibility,
  round2,
  generateInvoiceNumber,
} from '../src/utils/invoice';
import {
  calculatePackagePurchase,
  calculateDiscountCents,
  decimalToCents,
  centsToMoney,
} from '../src/utils/financialEngine';
import {
  allocateDiscountProRata,
  calculatePaymentStatus,
  createTransactionFingerprint,
  getInvoicePaymentSnapshot,
} from '../src/utils/accounting';
import { reconcileInventorySystem } from '../src/utils/reconciliation';

// Initial pre-seeded FMCG Companies & Brands in Egypt
export const INITIAL_COMPANIES: CompanyRecord[] = [
  { id: 'CMP-01', name: 'إيديتا للصناعات الغذائية', type: 'manufacturer', country: 'مصر', notes: 'هوهوز، توينكيز، بيك رولز، تودو', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-02', name: 'بيبسيكو مصر', type: 'manufacturer', country: 'مصر', notes: 'بيبسي، سفن آب، ميريندا، أكوافينا', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-03', name: 'شركة شيبسي للصناعات الغذائية', type: 'manufacturer', country: 'مصر', notes: 'شيبسي، كرانشي، دوريتوس، شيتوس', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-04', name: 'كادبوري مصر (مونديليز)', type: 'manufacturer', country: 'مصر', notes: 'ديري ميلك، مورو، فليك، بورنفيتا', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-05', name: 'نستله مصر', type: 'manufacturer', country: 'مصر', notes: 'نسكافيه، مياه نستله، كيت كات', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-06', name: 'شركة جهينة للصناعات الغذائية', type: 'manufacturer', country: 'مصر', notes: 'ألبان جهينة، عصائر بيور، زبادي', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-07', name: 'شركة دومتي', type: 'manufacturer', country: 'مصر', notes: 'جبن دومتي، سندوتشات دومتي بلس', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-08', name: 'المراعي مصر', type: 'distributor', country: 'مصر', notes: 'ألبان وعصائر وزبادي المراعي', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-09', name: 'شركة فيتراك للأغذية', type: 'manufacturer', country: 'مصر', notes: 'مربى وعصائر فيتراك', createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'CMP-10', name: 'فيريرو (Ferrero)', type: 'brand', country: 'إيطاليا / مصر', notes: 'كيندر بوينو، نوتيلا، تيك تاك', createdAt: '2026-01-01T08:00:00.000Z' },
];

// Initial pre-seeded FMCG Delegates in Egypt
export const INITIAL_DELEGATES: SalesDelegate[] = [
  { id: 'DEL-01', name: 'كابتن إبراهيم دسوقي', phone: '01019882233', companyName: 'إيديتا للصناعات الغذائية', route: 'خط الهرم وفيصل وأكتوبر', vehiclePlate: 'س ط ق 456', notes: 'مندوب التوزيع المباشر، مواعيد الزيارة: السبت والثلاثاء', active: true, createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'DEL-02', name: 'أ/ حسام البدري', phone: '01123445566', companyName: 'شركة جهينة للصناعات الغذائية', route: 'خط الجيزة والدقي والمهندسين', vehiclePlate: 'ب ن ج 123', notes: 'مندوب قطاع الألبان والعصائر، تسليم فوري', active: true, createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'DEL-03', name: 'كابتن طارق عاشور', phone: '01278899001', companyName: 'بيبسيكو مصر', route: 'خط مدينة نصر ومصر الجديدة', vehiclePlate: 'ق د و 789', notes: 'مندوب تسليم المشروبات والمقرمشات، زيارة أسبوعية', active: true, createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'DEL-04', name: 'أ/ محمود عبد الرحمن', phone: '01065544332', companyName: 'كادبوري مصر (مونديليز)', route: 'خط شبرا والساحل ووسط البلد', vehiclePlate: 'م ك ر 554', notes: 'مسؤول شوكولاتة وبسكويت، عروض ترويجية شهرية', active: true, createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'DEL-05', name: 'أ/ سامح فؤاد', phone: '01551239988', companyName: 'شركة دومتي', route: 'خط المعادي وحلوان والمقطم', vehiclePlate: 'د هـ س 912', notes: 'مندوب الجبن والمخبوزات المعبأة', active: true, createdAt: '2026-01-01T08:00:00.000Z' },
];

export interface AuditLogRecord {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  performedBy: string;
  timestamp: string;
  details: string;
}

// Memory cache with atomic disk persistence
export interface DatabaseSchema {
  financialEntries?: FinancialEntry[];
  expenses?: ExpenseRecord[];
  expenseCategories?: ExpenseCategory[];
  productCategories?: string[];
  productUnits?: string[];
  openingBalance?: OpeningBalanceConfig | null;
  appSettings?: AppPreferencesSettings;
  localOperations?: Array<{id:string;signature:string;result:unknown}>;
  products: Product[];
  movements: StockMovement[];
  returns: InventoryReturn[];
  suppliers: Supplier[];
  companies: CompanyRecord[];
  delegates: SalesDelegate[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  paymentVouchers: PaymentVoucher[];
  inventoryAudits?: InventoryAuditRecord[];
  auditLogs?: AuditLogRecord[];
  expiryAlertDays?: number;
  storeName: string;
  currency: string;
  updatedAt: string;
}


export function emptyDatabase(): DatabaseSchema { return {financialEntries:[],expenses:[],expenseCategories:[],productCategories:[],productUnits:[],openingBalance:null,appSettings:{},products:[],movements:[],returns:[],suppliers:[],companies:[],delegates:[],purchaseInvoices:[],stockOutInvoices:[],paymentVouchers:[],inventoryAudits:[],auditLogs:[],expiryAlertDays:60,storeName:'Hesabi',currency:'ج.م',updatedAt:new Date().toISOString()}; }

export function createInventoryRepository(initial: DatabaseSchema, save: (data: DatabaseSchema) => void = () => {}) {
let dbCache = structuredClone(initial);
dbCache.paymentVouchers ||= [];
dbCache.inventoryAudits ||= [];
dbCache.auditLogs ||= [];
dbCache.financialEntries ||= [];
dbCache.expenses ||= [];
dbCache.expenseCategories ||= [];
dbCache.productCategories ||= [];
dbCache.productUnits ||= [];
dbCache.appSettings ||= {};
const loadDatabase = () => dbCache;
const saveDatabaseSync = (data: DatabaseSchema) => save(data);
let transactionDepth=0;
let pendingSave=false;
function persistDatabaseAsync(): void { if(transactionDepth)pendingSave=true;else save(dbCache); }
class PaymentValidationError extends Error {}

function generateUniqueEntityId(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; }
function normalizeEntityName(value: unknown): string {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
}

function transactionFingerprint(parts: unknown[]): string {
  return crypto.createHash('sha256').update(createTransactionFingerprint(parts)).digest('hex');
}

function normalizeMovementMetadata(movement: StockMovement): StockMovement {
  const delta = Number(movement.newStock || 0) - Number(movement.previousStock || 0);
  movement.quantityIn ??= delta > 0 ? delta : 0;
  movement.quantityOut ??= delta < 0 ? Math.abs(delta) : 0;
  movement.baseQuantity ??= Math.abs(delta) || Math.abs(Number(movement.quantity) || 0);
  movement.totalCost ??= round2((movement.unitCost || 0) * movement.baseQuantity);
  movement.documentType ??= movement.type === 'initial'
    ? 'opening_stock'
    : movement.type === 'adjustment'
      ? 'stock_adjustment'
      : movement.type === 'customer_return'
        ? 'sales_return'
        : movement.type === 'supplier_return'
          ? 'purchase_return'
          : movement.type;
  movement.documentNumber ??= movement.reference;
  return movement;
}

function resolveInitialPayment(
  netTotal: number,
  params: { paidAmount?: number; amountPaid?: number; initialPaidAmount?: number; paymentStatus?: string; paymentMethod?: PaymentMethod }
) {
  if(params.paymentMethod && !['cash','wallet','bank_transfer','cheque','credit'].includes(params.paymentMethod))throw new PaymentValidationError('طريقة الدفع غير صالحة');
  const requested = params.paidAmount ?? params.amountPaid ?? params.initialPaidAmount;
  if(requested!==undefined && (typeof requested!=='number' || !Number.isFinite(requested) || requested<0 || !Number.isSafeInteger(decimalToCents(requested))))throw new PaymentValidationError('المبلغ المدفوع يجب أن يكون مبلغاً فعلياً غير سالب');
  if(params.paymentStatus==='partial' && requested===undefined)throw new PaymentValidationError('أدخل المبلغ المدفوع فعلياً للسداد الجزئي');
  if(params.paymentStatus==='partial' && requested!==undefined && (requested<=0 || requested>=netTotal))throw new PaymentValidationError('الدفعة الجزئية يجب أن تكون أكبر من صفر وأقل من صافي الفاتورة');
  if(params.paymentMethod==='credit' && (requested || 0)>0)throw new PaymentValidationError('الفاتورة الآجلة لا تسجل نقداً؛ اختر طريقة الدفعة الفعلية');
  const paid = requested !== undefined
    ? toMoneyNumber(requested)
    : params.paymentStatus === 'paid'
      ? netTotal
      : 0;
  if(params.paymentMethod==='credit' && paid>0)throw new PaymentValidationError('الآجل لا يمثل دفعة مالية');
  return {
    initialPaidAmount: round2(paid),
    amountPaid: round2(paid),
    remainingAmount: round2(netTotal - paid),
    paymentStatus: calculatePaymentStatus(netTotal, paid),
    paymentMethod: params.paymentMethod || (paid > 0 ? 'cash' : 'credit') as PaymentMethod,
  };
}

function syncInvoicePaymentFields(invoice: PurchaseInvoice | StockOutInvoice): void {
  const snapshot = getInvoicePaymentSnapshot(invoice);
  invoice.initialPaidAmount = snapshot.initialPaidAmount;
  invoice.amountPaid = snapshot.amountPaid;
  invoice.remainingAmount = snapshot.remainingAmount;
  invoice.paymentStatus = snapshot.paymentStatus;
  invoice.adjustedNetTotal = snapshot.adjustedNetTotal;
  invoice.returnedAmount = snapshot.returnedAmount;
  invoice.linkedPaymentVoucherIds ||= [];
  invoice.paymentMethod ||= snapshot.amountPaid > 0 ? 'cash' : 'credit';
}

function syncInvoiceReturnFields(invoice: PurchaseInvoice | StockOutInvoice): void {
  const eligibility = calculateInvoiceReturnEligibility(invoice);
  invoice.returnStatus = eligibility.returnStatus;
  invoice.isFullyReturned = eligibility.isFullyReturned;
  invoice.remainingReturnablePieces = eligibility.totalRemainingPieces;
  for (const it of invoice.items || []) {
    const itemStatus = eligibility.items.find(candidate => candidate.itemId === it.id || candidate.productId === it.productId);
    if (itemStatus) {
      it.remainingPieces = itemStatus.remainingPieces;
      it.isFullyReturned = itemStatus.isFullyReturned;
    }
  }
}

for (const invoice of [...dbCache.purchaseInvoices, ...dbCache.stockOutInvoices]) {
  if(getInvoicePaymentSnapshot(invoice).paymentDataIncomplete)continue;
  // Initial receipts, confirmed voucher allocations and recorded cash refunds are
  // authoritative. Cached paid/status fields can never turn unpaid revenue into cash.
  if(invoice.initialPaidAmount!==undefined){
    const type='supplierName' in invoice?'purchase':'stock_out';
    const allocated=dbCache.paymentVouchers.filter(voucher=>voucher.status==='confirmed').reduce((sum,voucher)=>sum+(voucher.isRefund?-1:1)*(voucher.allocations || []).filter(allocation=>allocation.invoiceId===invoice.id && allocation.invoiceType===type).reduce((value,allocation)=>value+allocation.amount,0),0);
    const cashRefunded=dbCache.returns.filter(ret=>ret.status==='confirmed' && (ret.originalInvoiceId===invoice.id || ret.originalInvoiceId===invoice.invoiceNumber)).reduce((sum,ret)=>sum+(ret.cashSettlementAmount || 0),0);
    invoice.amountPaid=round2(Math.max(0,invoice.initialPaidAmount+allocated-cashRefunded));
  }
  const hasExplicitPaymentData = invoice.initialPaidAmount !== undefined || invoice.amountPaid !== undefined || invoice.remainingAmount !== undefined || Boolean(invoice.linkedPaymentVoucherIds?.length);
  if (hasExplicitPaymentData) syncInvoicePaymentFields(invoice);
  syncInvoiceReturnFields(invoice);
}
for (const invoice of dbCache.stockOutInvoices) {
  if (invoice.grossProfit === undefined) {
    invoice.grossProfit = round2(invoice.items.reduce(
      (sum, item) => sum + ((item.netUnitPrice - (item.unitCostAtSale || 0)) * item.pieces),
      0
    ));
  }
  invoice.profitAdjustmentAmount ||= 0;
  invoice.adjustedProfit = round2(invoice.grossProfit + invoice.profitAdjustmentAmount);
}
// Preserve stock received before batch tracking began; never change the product's quantity.
function reconcileOpeningBatch(product: Product, startTracking = false): void {
  if (!startTracking && !product.batches?.length) return;
  const tracked=(product.batches || []).reduce((sum,b)=>sum+Math.max(0,Number(b.remainingQuantity)||0),0);
  const unallocated=product.quantity-tracked;
  if (unallocated<=0) return;
  const id=`BATCH-OPENING-${product.id}`;
  product.batches ||= [];
  const opening=product.batches.find(b=>b.id===id);
  if (opening) { opening.remainingQuantity+=unallocated;opening.receivedQuantity+=unallocated;if(opening.status==='depleted')opening.status='active'; }
  else product.batches.push({id,productId:product.id,batchNumber:product.batchNumber || `OPENING-${product.code}`,expiryDate:product.expiryDate,supplierId:product.supplierId,supplierName:product.supplierName,receivedQuantity:unallocated,remainingQuantity:unallocated,unitCost:product.costPrice,status:'active',createdAt:product.createdAt});
}
function deductFromTrackedBatches(product: Product, quantity: number, preferredBatch?: string): void {
  if (!product.batches?.length || quantity <= 0) return;
  let remaining = quantity;
  const preferred = preferredBatch
    ? product.batches.find(batch => batch.id === preferredBatch || batch.batchNumber === preferredBatch)
    : undefined;
  const ordered = [
    ...(preferred ? [preferred] : []),
    ...product.batches
      .filter(batch => batch !== preferred && batch.remainingQuantity > 0)
      .sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999')),
  ];
  for (const batch of ordered) {
    if (remaining <= 0) break;
    const deduction = Math.min(batch.remainingQuantity, remaining);
    batch.remainingQuantity -= deduction;
    remaining -= deduction;
    if (batch.remainingQuantity <= 0) batch.status = 'depleted';
  }
}

function alignTrackedBatchesToProductQuantity(product: Product): void {
  if (!product.batches?.length) return;
  const tracked = product.batches.reduce((sum, batch) => sum + Math.max(0, batch.remainingQuantity), 0);
  if (tracked < product.quantity) {
    reconcileOpeningBatch(product, true);
  } else if (tracked > product.quantity) {
    deductFromTrackedBatches(product, tracked - product.quantity);
  }
}
for (const product of dbCache.products) reconcileOpeningBatch(product);
interface RawPurchaseItemInput {
  id?: string;
  productId?: string;
  productName?: string;
  barcode?: string;
  piecesPerCarton?: number;
  unitsPerCarton?: number;
  quantityMode?: 'cartons' | 'pieces';
  cartons?: number;
  pieces?: number;
  quantity?: number;
  cartonPrice?: number;
  salePrice?: number;
  catalogSalePrice?: number;
  unitCost?: number;
  originalUnitPrice?: number;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  discountPercentage?: number;
  discountCode?: string;
  expiryDate?: string;
  batchNumber?: string;
  notes?: string;
  returnedQuantity?: number;
}

function toWholeNumber(value: unknown, fallback: number = 0): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return Math.max(0, Math.floor(fallback) || 0);
  return Math.max(0, Math.floor(parsed));
}

function toMoneyNumber(value: unknown, fallback: number = 0): number {
  if (value === undefined || value === null || value === '') {
    return Math.max(0, Number(fallback) || 0);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : Math.max(0, Number(fallback) || 0);
}

/**
 * Resolves a purchase line in cartons or pieces, with decimal-safe totals.
 * Carton fields are snapshotted into the invoice so later product edits never
 * change historical invoices.
 */
function resolvePurchaseFigures(raw: RawPurchaseItemInput, fallback?: PurchaseInvoiceItem) {
  const canReuseSnapshot =
    !!fallback &&
    !!raw.id &&
    raw.id === fallback.id &&
    (!raw.productId || raw.productId === fallback.productId);

  const hasRequestedMode = raw.quantityMode === 'cartons' || raw.quantityMode === 'pieces';
  const cartons = toWholeNumber(raw.cartons, canReuseSnapshot ? fallback!.cartons : 0);
  const unitsPerCarton = toWholeNumber(
    raw.piecesPerCarton ?? raw.unitsPerCarton,
    canReuseSnapshot ? fallback!.piecesPerCarton : 0
  );
  const cartonPrice = toMoneyNumber(
    raw.cartonPrice,
    canReuseSnapshot ? fallback!.cartonPrice || 0 : 0
  );
  const pieces = toWholeNumber(
    raw.pieces ?? raw.quantity,
    canReuseSnapshot ? fallback!.quantity ?? fallback!.pieces : 0
  );
  const unitPrice = toMoneyNumber(
    raw.originalUnitPrice ?? raw.unitCost,
    canReuseSnapshot ? fallback!.originalUnitPrice ?? fallback!.netUnitPrice : 0
  );

  const purchase = calculatePackagePurchase({
    mode: hasRequestedMode ? raw.quantityMode : undefined,
    cartons,
    unitsPerCarton,
    cartonPrice,
    pieces,
    unitPrice,
  });

  const grossCents = Math.max(0, decimalToCents(purchase.totalPrice));
  const discountType: 'percentage' | 'fixed' =
    raw.discountType === 'fixed' ? 'fixed' : 'percentage';
  const discountValue = Math.max(
    0,
    Number(raw.discountValue) > 0
      ? Number(raw.discountValue)
      : Number(raw.discountPercentage) || 0
  );
  const discount = calculateDiscountCents(grossCents, discountType, discountValue);
  const netUnitPrice =
    purchase.totalUnits > 0
      ? discount.subtotalNet / purchase.totalUnits
      : purchase.unitCost;
  const discountPercentage =
    grossCents > 0 ? round2((discount.discountCents * 100) / grossCents) : 0;

  return {
    quantityMode: purchase.mode,
    cartons: purchase.mode === 'cartons' ? purchase.cartons : 0,
    piecesPerCarton:
      purchase.mode === 'cartons' ? purchase.unitsPerCarton : purchase.unitsPerCarton || 1,
    cartonPrice: purchase.mode === 'cartons' ? purchase.cartonPrice : 0,
    totalUnits: purchase.totalUnits,
    unitCost: purchase.unitCost,
    originalUnitPrice: purchase.unitCost,
    grossTotal: centsToMoney(grossCents),
    netUnitPrice,
    discountType,
    discountValue,
    discountPercentage,
    discountAmount: discount.discountAmount,
    subtotalNet: discount.subtotalNet,
    autoFellBackToPieces: purchase.autoFellBackToPieces,
  };
}

function alignBatchQuantity(product:Product,target:number):void {
 if(!product.batches?.length)return;
 const tracked=product.batches.reduce((sum,batch)=>sum+batch.remainingQuantity,0);
 if(target<tracked){let remove=tracked-target;for(const batch of [...product.batches].sort((a,b)=>(a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'))){const quantity=Math.min(remove,batch.remainingQuantity);batch.remainingQuantity-=quantity;remove-=quantity;if(batch.remainingQuantity===0)batch.status='depleted';if(remove===0)break;}}
 else if(target>tracked){const quantity=target-tracked;const id=generateUniqueEntityId('BATCH');product.batches.push({id,productId:product.id,batchNumber:`ADJUSTMENT-${id}`,receivedQuantity:quantity,remainingQuantity:quantity,unitCost:product.costPrice,status:'quarantine',createdAt:new Date().toISOString()});}
}
function barcodeIdentity(value:string):string {
 const code=parseBarcode(value).primaryCode.trim().toLowerCase();return /^\d{8,14}$/.test(code)?code.padStart(14,'0'):code;
}
function duplicateBarcode(db:DatabaseSchema,data:Partial<Product>,excludeId?:string):boolean {
 const candidates=[data.barcode,...(data.additionalBarcodes || [])].filter((value):value is string=>!!value?.trim()).map(barcodeIdentity);
 return db.products.some(product=>product.id!==excludeId && [product.barcode,product.code,...(product.additionalBarcodes || [])].some(code=>code && candidates.includes(barcodeIdentity(code))));
}
function validProductDates(data:Partial<Product>):boolean {
 return (!data.expiryDate || validExpiryDate(data.expiryDate)) && (!data.batches || data.batches.every(batch=>!batch.expiryDate || validExpiryDate(batch.expiryDate)));
}
function validPurchaseInputs(items: RawPurchaseItemInput[], discount?: number): boolean {
  if (discount !== undefined && (!Number.isFinite(discount) || discount < 0)) return false;
  return items.every(item => {
    if (item.expiryDate && !validExpiryDate(item.expiryDate))return false;
    const quantities = [item.pieces,item.quantity,item.cartons,item.piecesPerCarton];
    const amounts = [item.unitCost,item.originalUnitPrice,item.cartonPrice,item.salePrice,item.catalogSalePrice,item.discountValue,item.discountPercentage];
    return quantities.every(value=>value===undefined || (Number.isSafeInteger(value) && value>=0)) && amounts.every(value=>value===undefined || (Number.isFinite(value) && value>=0));
  });
}

function getInvoiceItemQuantity(item: PurchaseInvoiceItem): number {
  return Math.max(0, Math.floor(Number(item.quantity ?? item.pieces) || 0));
}

function getInvoiceItemValueCents(item: PurchaseInvoiceItem): number {
  return decimalToCents(item.finalNetLineTotal ?? item.subtotalNet ?? (item.netUnitPrice * getInvoiceItemQuantity(item)));
}

function snapshotDatabase(db: DatabaseSchema): string {
  return JSON.stringify(db);
}

function restoreDatabase(db: DatabaseSchema, snapshot: string): void {
  const restored = JSON.parse(snapshot) as DatabaseSchema;
  for (const key of Object.keys(db)) {
    delete (db as unknown as Record<string, unknown>)[key];
  }
  Object.assign(db, restored);
}

/**
 * Applies a quantity delta to one product, adjusting WAC by the removed/added
 * invoice value only. This is what prevents quantities from being added twice
 * when an old purchase invoice is edited.
 */
function applyPurchaseStockDelta(
  db: DatabaseSchema,
  params: {
    productId: string;
    deltaQty: number;
    removedValueCents: number;
    addedValueCents: number;
    newUnitCost: number;
    reference: string;
    party: string;
    performedBy: string;
    timestamp: string;
    notes: string;
  }
): StockMovement | undefined {
  const product = db.products.find(p => p.id === params.productId);
  if (!product) return undefined;

  const previousStock = Math.max(0, Number(product.quantity) || 0);
  const newStock = Math.max(0, previousStock + params.deltaQty);
  const currentValueCents = Math.round(product.costPrice * previousStock * 100);
  const updatedValueCents =
    currentValueCents - params.removedValueCents + params.addedValueCents;

  product.quantity = newStock;
  if (newStock > 0) {
    product.costPrice = Math.round(updatedValueCents / 100 / newStock * 10000) / 10000;
  } else if (params.newUnitCost > 0) {
    product.costPrice = round2(params.newUnitCost);
  }
  product.status = determineStockStatus(newStock, product.minStockLimit);
  product.updatedAt = new Date().toISOString();

  if (params.deltaQty === 0) return undefined;

  const movement: StockMovement = {
    id: generateUniqueEntityId('MOV'),
    type: 'adjustment',
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    barcode: product.barcode,
    quantity: Math.abs(params.deltaQty),
    previousStock,
    newStock,
    unitCost: params.newUnitCost > 0 ? params.newUnitCost : product.costPrice,
    reference: params.reference,
    party: params.party,
    notes: params.notes,
    performedBy: params.performedBy,
    timestamp: params.timestamp,
  };

  if (!Array.isArray(db.movements)) db.movements = [];
  db.movements.unshift(movement);
  return movement;
}

// -------------------------------------------------------------
// DOMAIN OPERATIONS (Authoritative Server Logic)
// -------------------------------------------------------------

const InventoryRepository = {
  updateSettings(data:{
    storeName?:string;
    currency?:string;
    expiryAlertDays?:number;
    openingBalance?: { amount: number; asOfDate: string } | null;
    productCategories?: string[];
    productUnits?: string[];
    appSettings?: AppPreferencesSettings;
    performedBy?: string;
  }) {
    if(data.expiryAlertDays!==undefined && (!Number.isSafeInteger(data.expiryAlertDays) || data.expiryAlertDays<60 || data.expiryAlertDays>3650))return {success:false,error:'مدة تنبيه الصلاحية يجب ألا تقل عن 60 يوماً'};
    const db=loadDatabase();
    if(data.storeName?.trim())db.storeName=data.storeName.trim();
    if(data.currency?.trim())db.currency=data.currency.trim();
    if(data.expiryAlertDays!==undefined)db.expiryAlertDays=data.expiryAlertDays;
    if (data.openingBalance !== undefined) {
      if (data.openingBalance === null) {
        db.openingBalance = null;
      } else {
        const amt = round2(Number(data.openingBalance.amount));
        const asOfDate = String(data.openingBalance.asOfDate || '').slice(0, 10);
        if (!Number.isFinite(amt) || amt < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
          return { success: false, error: 'أدخل رصيداً افتتاحياً غير سالب وتاريخاً صحيحاً (YYYY-MM-DD)' };
        }
        db.openingBalance = {
          amount: amt,
          asOfDate,
          updatedAt: new Date().toISOString(),
          updatedBy: data.performedBy || 'admin',
        };
      }
    }
    if (Array.isArray(data.productCategories)) {
      db.productCategories = [...new Set(data.productCategories.map(s => String(s || '').trim()).filter(Boolean))];
    }
    if (Array.isArray(data.productUnits)) {
      db.productUnits = [...new Set(data.productUnits.map(s => String(s || '').trim()).filter(Boolean))];
    }
    if (data.appSettings && typeof data.appSettings === 'object') {
      db.appSettings = { ...(db.appSettings || {}), ...data.appSettings };
    }
    db.updatedAt=new Date().toISOString();persistDatabaseAsync();return {success:true, settings: { storeName: db.storeName, currency: db.currency, expiryAlertDays: db.expiryAlertDays, openingBalance: db.openingBalance ?? null, productCategories: db.productCategories || [], productUnits: db.productUnits || [], appSettings: db.appSettings || {} }};
  },
  getExpenses(): ExpenseRecord[] {
    const db = loadDatabase();
    return [...(db.expenses || [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },
  getExpenseCategories(): ExpenseCategory[] {
    const db = loadDatabase();
    return db.expenseCategories || [];
  },
  createExpenseCategory(params: { name: string; performedBy?: string }): { success: boolean; category?: ExpenseCategory; error?: string } {
    const db = loadDatabase();
    const cleanName = String(params.name || '').trim();
    if (!cleanName) return { success: false, error: 'اسم تصنيف المصروف مطلوب' };
    db.expenseCategories ||= [];
    const exists = db.expenseCategories.find(c => normalizeEntityName(c.name) === normalizeEntityName(cleanName));
    if (exists) {
      if (!exists.isActive) {
        exists.isActive = true;
        exists.updatedAt = new Date().toISOString();
        db.updatedAt = exists.updatedAt;
        persistDatabaseAsync();
        return { success: true, category: exists };
      }
      return { success: false, error: 'تصنيف المصروف موجود بالفعل' };
    }
    const now = new Date().toISOString();
    const category: ExpenseCategory = {
      id: generateUniqueEntityId('EXPCAT'),
      name: cleanName.slice(0, 100),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    db.expenseCategories.push(category);
    db.updatedAt = now;
    this.recordAuditLog('EXPENSE_CATEGORY_CREATED', 'ExpenseCategory', category.id, params.performedBy || 'admin', cleanName);
    persistDatabaseAsync();
    return { success: true, category };
  },
  updateExpenseCategory(id: string, updates: { name?: string; isActive?: boolean; performedBy?: string }): { success: boolean; category?: ExpenseCategory; error?: string } {
    const db = loadDatabase();
    db.expenseCategories ||= [];
    const category = db.expenseCategories.find(c => c.id === id);
    if (!category) return { success: false, error: 'التصنيف غير موجود' };
    if (updates.name !== undefined) {
      const cleanName = String(updates.name).trim();
      if (!cleanName) return { success: false, error: 'اسم التصنيف مطلوب' };
      const dup = db.expenseCategories.find(c => c.id !== id && normalizeEntityName(c.name) === normalizeEntityName(cleanName));
      if (dup) return { success: false, error: 'يوجد تصنيف آخر بنفس الاسم' };
      const oldName = category.name;
      category.name = cleanName.slice(0, 100);
      for (const exp of db.expenses || []) {
        if (exp.categoryId === id || (!exp.categoryId && exp.categoryName === oldName)) {
          exp.categoryName = category.name;
        }
      }
    }
    if (typeof updates.isActive === 'boolean') {
      category.isActive = updates.isActive;
    }
    category.updatedAt = new Date().toISOString();
    db.updatedAt = category.updatedAt;
    this.recordAuditLog('EXPENSE_CATEGORY_UPDATED', 'ExpenseCategory', category.id, updates.performedBy || 'admin', category.name);
    persistDatabaseAsync();
    return { success: true, category };
  },
  createExpense(params: {
    operationId?: string;
    date: string;
    categoryId?: string;
    categoryName?: string;
    amount: number;
    note?: string;
    performedBy: string;
  }): { success: boolean; expense?: ExpenseRecord; error?: string } {
    const db = loadDatabase();
    db.expenses ||= [];
    db.expenseCategories ||= [];
    if (params.operationId) {
      const existing = db.expenses.find(e => e.operationId === params.operationId);
      if (existing) return { success: true, expense: existing };
    }
    const amount = round2(Number(params.amount));
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(decimalToCents(amount))) {
      return { success: false, error: 'أدخل مبلغ مصروف صحيح أكبر من الصفر' };
    }
    const rawDate = String(params.date || new Date().toISOString().slice(0, 10)).trim();
    const parsedTime = new Date(rawDate).getTime();
    if (!Number.isFinite(parsedTime)) {
      return { success: false, error: 'تاريخ المصروف غير صالح' };
    }
    const matchedCat = params.categoryId
      ? db.expenseCategories.find(c => c.id === params.categoryId)
      : params.categoryName
        ? db.expenseCategories.find(c => normalizeEntityName(c.name) === normalizeEntityName(params.categoryName))
        : undefined;
    let resolvedCategoryId = matchedCat?.id;
    let resolvedCategoryName = matchedCat?.name || String(params.categoryName || '').trim() || 'مصروفات عامة';
    if (!matchedCat && resolvedCategoryName) {
      const nowCat = new Date().toISOString();
      const autoCat: ExpenseCategory = {
        id: generateUniqueEntityId('EXPCAT'),
        name: resolvedCategoryName.slice(0, 100),
        isActive: true,
        createdAt: nowCat,
        updatedAt: nowCat,
      };
      db.expenseCategories.push(autoCat);
      resolvedCategoryId = autoCat.id;
      resolvedCategoryName = autoCat.name;
    }
    const now = new Date().toISOString();
    const expense: ExpenseRecord = {
      id: generateUniqueEntityId('EXP'),
      operationId: params.operationId,
      date: rawDate.length === 10 ? rawDate : new Date(parsedTime).toISOString().slice(0, 10),
      categoryId: resolvedCategoryId,
      categoryName: resolvedCategoryName,
      amount,
      paymentSource: 'treasury',
      note: String(params.note || '').trim().slice(0, 1000),
      createdBy: params.performedBy || 'admin',
      createdAt: now,
    };
    db.expenses.unshift(expense);
    db.updatedAt = now;
    this.recordAuditLog('EXPENSE_CREATED', 'Expense', expense.id, expense.createdBy, `${expense.categoryName}: ${expense.amount}`);
    persistDatabaseAsync();
    return { success: true, expense };
  },
  deleteExpense(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    db.expenses ||= [];
    const index = db.expenses.findIndex(e => e.id === id);
    if (index === -1) return { success: false, error: 'المصروف غير موجود' };
    const [removed] = db.expenses.splice(index, 1);
    db.updatedAt = new Date().toISOString();
    this.recordAuditLog('EXPENSE_DELETED', 'Expense', id, performedBy || 'admin', `${removed.categoryName}: ${removed.amount}`);
    persistDatabaseAsync();
    return { success: true };
  },
  getAccountingSummary() {
    const db = loadDatabase();
    const expenseEntries: FinancialEntry[] = (db.expenses || []).map(exp => ({
      id: exp.id,
      operationId: exp.operationId || exp.id,
      kind: 'expense',
      amount: exp.amount,
      date: exp.date.length === 10 ? `${exp.date}T00:00:00.000Z` : exp.date,
      notes: exp.note || exp.categoryName,
      performedBy: exp.createdBy,
    }));
    const openingEntries: FinancialEntry[] = db.openingBalance
      ? [{
          id: 'OPENING-BALANCE',
          operationId: 'opening-balance',
          kind: 'opening_balance',
          amount: db.openingBalance.amount,
          date: `${db.openingBalance.asOfDate}T00:00:00.000Z`,
          notes: 'الرصيد الافتتاحي للخزينة',
          performedBy: db.openingBalance.updatedBy || 'admin',
        }]
      : [];
    const legacyWithoutOpeningOverride = (db.financialEntries || []).filter(e => !(db.openingBalance && e.kind === 'opening_balance'));
    return accountingSummary(db.purchaseInvoices,db.stockOutInvoices,db.returns,[...openingEntries, ...legacyWithoutOpeningOverride, ...expenseEntries]);
  },

  recordFinancialEntry(params: Omit<FinancialEntry,'id'>): {success:boolean;entry?:FinancialEntry;error?:string} {
    const db = loadDatabase();
    const kinds = ['payment','payment_history','refund','expense','opening_balance','expense_confirmation'];
    if (!kinds.includes(params.kind) || !params.operationId?.trim() || params.operationId.length>150 || !params.notes?.trim() || params.notes.length>2000 || !Number.isFinite(new Date(params.date).getTime()) || !Number.isFinite(params.amount) || !Number.isSafeInteger(Math.round(params.amount*100)) || round2(params.amount)!==params.amount || new Date(params.date).getTime()>Date.now()+60000 || params.amount < 0 || (params.amount===0 && !['opening_balance','expense_confirmation'].includes(params.kind))) return {success:false,error:'أدخل نوع القيد والمبلغ الفعلي والتاريخ والوصف ومعرف العملية'};
    const existing = (db.financialEntries || []).find(entry=>entry.operationId===params.operationId);
    if (existing) {
      const same = ['kind','amount','date','notes','invoiceId','direction'].every(key=>key==='date' ? new Date(existing.date).getTime()===new Date(params.date).getTime() : (existing as any)[key]===(params as any)[key]);
      return same ? {success:true,entry:existing} : {success:false,error:'معرف العملية مستخدم لقيد مختلف'};
    }
    if (params.kind==='opening_balance' && db.financialEntries?.some(entry=>entry.kind==='opening_balance')) return {success:false,error:'تم تسجيل الرصيد الافتتاحي مسبقاً'};
    if (['payment','payment_history','refund'].includes(params.kind)) {
      if (!['customer','supplier'].includes(params.direction || '')) return {success:false,error:'حدد جهة الفاتورة'};
      const invoice = (params.direction==='customer'?db.stockOutInvoices:db.purchaseInvoices).find(invoice=>invoice.id===params.invoiceId);
      if (!invoice || invoice.status!=='confirmed') return {success:false,error:'الفاتورة غير موجودة أو غير معتمدة'};
      if (invoice.initialPaidAmount === undefined && invoice.paymentStatus==='partial') {
        if (params.kind!=='payment_history') return {success:false,error:'سجل الدفعات السابقة الفعلية أولاً لأن قيمتها التاريخية غير متاحة'};
        invoice.initialPaidAmount = 0;
      }
      const balance = this.getAccountingSummary().balances.find(balance=>balance.id===invoice.id && balance.direction===params.direction)!;
      if (balance.balance===null) return {success:false,error:'الرصيد غير مكتمل؛ راجع الدفعات والمرتجعات الأصلية'};
      const maximum = params.kind==='refund' ? Math.max(0,-balance.balance) : Math.max(0,balance.balance);
      if (params.amount>maximum) return {success:false,error:'المبلغ يتجاوز الرصيد المستحق أو قيمة الاسترداد المتاحة'};
      invoice.initialPaidAmount ??= invoice.paymentStatus==='paid' ? ('finalTotal' in invoice?invoice.finalTotal:invoice.netTotal) : 0;
    }
    const entry:FinancialEntry = {...params,amount:round2(params.amount),date:new Date(params.date).toISOString(),id:generateUniqueEntityId('FIN')};
    db.financialEntries ||= [];
    db.financialEntries.push(entry);
    if (params.invoiceId) {
      const invoice = (params.direction==='customer'?db.stockOutInvoices:db.purchaseInvoices).find(invoice=>invoice.id===params.invoiceId)!;
      const balance = this.getAccountingSummary().balances.find(balance=>balance.id===invoice.id && balance.direction===params.direction)!;
      invoice.paymentStatus = balance.balance!==null && balance.balance<=0 ? 'paid' : (balance.paid || 0)>0?'partial':'credit';
    }
    db.updatedAt = new Date().toISOString();
    this.recordAuditLog('FINANCIAL_ENTRY_CREATED','FinancialEntry',entry.id,params.performedBy,params.notes);
    persistDatabaseAsync();
    return {success:true,entry};
  },

  // Get all data
  getFullData() {
    const db = loadDatabase();
    db.movements.forEach(normalizeMovementMetadata);
    (db.purchaseInvoices || []).forEach(syncInvoiceReturnFields);
    (db.stockOutInvoices || []).forEach(syncInvoiceReturnFields);
    return db;
  },

  // Products
  getProducts(): Product[] {
    return loadDatabase().products;
  },

  getProductById(id: string): Product | undefined {
    return loadDatabase().products.find(p => p.id === id);
  },

  getProductByBarcode(barcode: string): Product | undefined {
    if (!barcode) return undefined;
    const clean = parseBarcode(barcode).primaryCode.trim().toLowerCase();
    const withoutZero = clean.startsWith('0') ? clean.replace(/^0+/, '') : clean;
    const padded14 = clean.padStart(14, '0');

    return loadDatabase().products.find(p => {
      const pBar = p.barcode?.toLowerCase().trim();
      const pCode = p.code?.toLowerCase().trim();
      if (!pBar && !pCode && (!p.additionalBarcodes || p.additionalBarcodes.length === 0)) return false;

      // Direct match
      if (pBar === clean || pCode === clean) return true;
      if (pBar && withoutZero && pBar.replace(/^0+/, '') === withoutZero) return true;
      if (pBar && pBar.padStart(14, '0') === padded14) return true;

      // Match against additional barcodes
      if (Array.isArray(p.additionalBarcodes)) {
        for (const addBar of p.additionalBarcodes) {
          const addClean = addBar.toLowerCase().trim();
          if (addClean === clean) return true;
          if (withoutZero && addClean.replace(/^0+/, '') === withoutZero) return true;
          if (addClean.padStart(14, '0') === padded14) return true;
        }
      }

      return false;
    });
  },

  searchProducts(query: string, options?: { limit?: number; companyId?: string }): Product[] {
    const db = loadDatabase();
    const limit = options?.limit && options.limit > 0 ? options.limit : 50;
    const companyFilter = options?.companyId?.trim().toLowerCase();

    let pool = db.products.filter(product => !product.isArchived);
    if (companyFilter) {
      pool = pool.filter(p => {
        const matchId = p.supplierId && p.supplierId.toLowerCase() === companyFilter;
        const matchBrand = p.brand && p.brand.toLowerCase() === companyFilter;
        const matchSupName = p.supplierName && p.supplierName.toLowerCase() === companyFilter;
        return matchId || matchBrand || matchSupName;
      });
    }

    const rawQ = (query || '').trim();
    if (!rawQ) {
      return pool.slice(0, limit);
    }

    const cleanQ = rawQ.toLowerCase();
    const withoutZero = cleanQ.startsWith('0') ? cleanQ.replace(/^0+/, '') : cleanQ;
    const padded14 = cleanQ.padStart(14, '0');

    // Normalize Arabic letters and accents for fuzzy matching
    const normQ = cleanQ
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\s\-_]+/g, ' ');

    const queryWords = normQ.split(' ').filter(Boolean);

    const scored: { product: Product; score: number }[] = [];

    for (const p of pool) {
      const pBar = (p.barcode || '').trim().toLowerCase();
      const pCode = (p.code || '').trim().toLowerCase();
      const pName = (p.name || '').trim().toLowerCase();
      const pBrand = (p.brand || '').trim().toLowerCase();
      const pCategory = (p.category || '').trim().toLowerCase();

      const normName = pName
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\s\-_]+/g, ' ');

      let score = 0;

      // 1. Exact Barcode or SKU match
      if (pCode === cleanQ || pBar === cleanQ) {
        score = 100;
      } else if (pBar && withoutZero && pBar.replace(/^0+/, '') === withoutZero) {
        score = 98;
      } else if (pBar && pBar.padStart(14, '0') === padded14) {
        score = 98;
      } else if (Array.isArray(p.additionalBarcodes) && p.additionalBarcodes.some(b => {
        const cb = String(b).trim().toLowerCase();
        return cb === cleanQ || (withoutZero && cb.replace(/^0+/, '') === withoutZero) || cb.padStart(14, '0') === padded14;
      })) {
        score = 95;
      }
      // 2. Barcode or SKU starts with query
      else if ((pCode && pCode.startsWith(cleanQ)) || (pBar && pBar.startsWith(cleanQ))) {
        score = 85;
      }
      // 3. Exact Name match or name starts with query
      else if (normName === normQ) {
        score = 90;
      } else if (normName.startsWith(normQ)) {
        score = 80;
      }
      // 4. SKU or Barcode contains query
      else if ((pCode && pCode.includes(cleanQ)) || (pBar && pBar.includes(cleanQ))) {
        score = 75;
      }
      // 5. Name contains full query string
      else if (normName.includes(normQ)) {
        score = 70;
      }
      // 6. Name contains all query words
      else if (queryWords.length > 1 && queryWords.every(w => normName.includes(w))) {
        score = 65;
      }
      // 7. Brand or Category matches
      else if (pBrand && pBrand.includes(cleanQ)) {
        score = 50;
      } else if (pCategory && pCategory.includes(cleanQ)) {
        score = 40;
      }
      // 8. Partial word matches
      else if (queryWords.some(w => normName.includes(w))) {
        score = 30;
      }

      if (score > 0) {
        scored.push({ product: p, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.product.name.localeCompare(b.product.name, 'ar');
    });

    return scored.slice(0, limit).map(s => s.product);
  },

  createProduct(data: Partial<Product>, performedBy: string): { success: boolean; product?: Product; error?: string } {
    const db = loadDatabase();

    if (!validProductDates(data))return {success:false,error:'تاريخ الصلاحية غير صالح'};
    if (duplicateBarcode(db,data))return {success:false,error:'الباركود ده مسجل بالفعل لصنف آخر في المخزن'};
    if (!data.name?.trim()) return { success: false, error: 'اسم الصنف مطلوب' };
    if (!data.code?.trim()) return { success: false, error: 'كود الصنف مطلوب' };
    if (data.quantity !== undefined && (!Number.isSafeInteger(Number(data.quantity)) || Number(data.quantity) < 0)) {
      return { success: false, error: 'الرصيد المخزني يجب أن يكون عدداً صحيحاً بالقطعة' };
    }
    if (data.piecesPerCarton !== undefined && (!Number.isSafeInteger(Number(data.piecesPerCarton)) || Number(data.piecesPerCarton) < 1)) {
      return { success: false, error: 'عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1' };
    }

    const codeExists = db.products.some(
      p => p.code.toLowerCase() === data.code!.trim().toLowerCase()
    );
    if (codeExists) {
      return { success: false, error: 'كود الصنف (SKU) مسجل مسبقاً لصنف آخر' };
    }

    if (data.barcode?.trim()) {
      const barcodeExists = db.products.some(
        p => p.barcode && p.barcode.trim() === data.barcode!.trim()
      );
      if (barcodeExists) {
        return { success: false, error: 'الباركود ده مسجل بالفعل لصنف آخر في المخزن' };
      }
    }

    const now = new Date().toISOString();
    const qty = Math.max(0, Number(data.quantity) || 0);
    const minLimit = Math.max(0, Number(data.minStockLimit) || 0);
    const baseUnit = data.unit?.trim() || 'قطعة';
    const packSize = Math.max(1, Number(data.piecesPerCarton) || 1);
    const wholesalePrice = Math.max(0, Number(data.wholesalePrice) || 0);
    // A product with a wholesale price but no retail price must not be sold at
    // zero. Retail defaults to the wholesale price until explicitly changed.
    const salePrice = Math.max(0, Number(data.salePrice) || 0) || wholesalePrice;

    const newProduct: Product = {
      id: generateUniqueEntityId('PRD'),
      code: data.code.trim().toUpperCase(),
      barcode: data.barcode?.trim() || '',
      additionalBarcodes: Array.isArray(data.additionalBarcodes) ? data.additionalBarcodes.map(b => String(b).trim()).filter(Boolean) : [],
      name: data.name.trim(),
      brand: data.brand?.trim() || 'عام',
      category: data.category?.trim() || 'بسكويت وكيك',
      unit: baseUnit,
      inventoryBaseUnit: 'قطعة',
      purchaseUnit: data.purchaseUnit?.trim() || (packSize > 1 ? 'كرتونة' : baseUnit),
      sellingUnit: data.sellingUnit?.trim() || baseUnit,
      piecesPerCarton: packSize,
      quantity: qty,
      damagedQuantity: 0,
      minStockLimit: minLimit,
      costPrice: Math.max(0, Number(data.costPrice) || 0),
      purchaseCartonPrice: round2(Math.max(0, Number(data.purchaseCartonPrice) || (Number(data.costPrice) || 0) * packSize)),
      defaultDiscountPercent: data.defaultDiscountPercent !== undefined ? Math.max(0, Number(data.defaultDiscountPercent) || 0) : 0,
      salePrice,
      saleCartonPrice: round2(Math.max(0, Number(data.saleCartonPrice) || 0) || salePrice * packSize),
      wholesalePrice,
      location: data.location?.trim() || 'مخزن الجملة الرئيسي',
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      expiryDate: data.expiryDate,
      batchNumber: data.batchNumber?.trim(),
      batches: Array.isArray(data.batches) ? data.batches : [],
      description: data.description?.trim(),
      status: determineStockStatus(qty, minLimit),
      createdAt: now,
      updatedAt: now,
    };

    if(qty>0 && (newProduct.expiryDate || newProduct.batchNumber) && !newProduct.batches?.length)reconcileOpeningBatch(newProduct,true);
    db.products.unshift(newProduct);

    // Initial movement log if quantity > 0
    if (qty > 0) {
      const movement: StockMovement = {
        id: generateUniqueEntityId('MOV'),
        type: 'initial',
        productId: newProduct.id,
        productCode: newProduct.code,
        productName: newProduct.name,
        barcode: newProduct.barcode,
        quantity: qty,
        previousStock: 0,
        newStock: qty,
        unitCost: newProduct.costPrice,
        reference: 'رصيد افتتاحي عند إضافة الصنف',
        party: 'رصيد مخزني أول المدة',
        batchNumber: newProduct.batchNumber,
        notes: 'تم تسجيل الرصيد الافتتاحي للصنف الجديد',
        performedBy,
        timestamp: now,
      };
      db.movements.unshift(movement);
    }

    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, product: newProduct };
  },

  updateProduct(id: string, updates: Partial<Product>, performedBy?: string): { success: boolean; product?: Product; error?: string } {
    const db = loadDatabase();
    const index = db.products.findIndex(p => p.id === id);
    if (index === -1) return { success: false, error: 'الصنف غير موجود' };

    const existing = db.products[index];
    if (updates.isArchived === true && (existing.quantity > 0 || (existing.damagedQuantity || 0) > 0)) {
      return { success: false, error: 'لا يمكن إيقاف صنف عليه رصيد. صفّر الرصيد من خلال جرد أو تسوية موثقة أولاً.' };
    }
    if (updates.quantity !== undefined && (!Number.isSafeInteger(Number(updates.quantity)) || Number(updates.quantity) < 0)) {
      return { success: false, error: 'الرصيد المخزني يجب أن يكون عدداً صحيحاً بالقطعة' };
    }
    if (updates.piecesPerCarton !== undefined && (!Number.isSafeInteger(Number(updates.piecesPerCarton)) || Number(updates.piecesPerCarton) < 1)) {
      return { success: false, error: 'عدد القطع داخل الكرتونة يجب أن يكون رقماً صحيحاً لا يقل عن 1' };
    }
    if (!validProductDates(updates)) return { success: false, error: 'تاريخ الصلاحية غير صالح' };
    if (duplicateBarcode(db, updates, id)) return { success: false, error: 'الباركود مسجل بالفعل لصنف آخر' };

    // Check code uniqueness
    if (updates.code && updates.code.trim().toLowerCase() !== existing.code.toLowerCase()) {
      const duplicate = db.products.some(
        p => p.id !== id && p.code.toLowerCase() === updates.code!.trim().toLowerCase()
      );
      if (duplicate) return { success: false, error: 'كود الصنف مستخدم بالفعل' };
    }

    const now = new Date().toISOString();
    const updatedQty = updates.quantity !== undefined ? Number(updates.quantity) : existing.quantity;
    const updatedMin = updates.minStockLimit !== undefined ? updates.minStockLimit : existing.minStockLimit;
    const nextPack = Math.max(1, Number(updates.piecesPerCarton ?? existing.piecesPerCarton) || 1);
    const nextCost = Math.max(0, Number(updates.costPrice ?? existing.costPrice) || 0);
    const nextWholesale = Math.max(0, Number(updates.wholesalePrice ?? existing.wholesalePrice) || 0);
    const nextSale = Math.max(0, Number(updates.salePrice ?? existing.salePrice) || 0) || nextWholesale;

    // Recompute carton prices only when their inputs actually changed. Partial
    // updates (archive, barcode, ...) must not silently overwrite a custom
    // carton price with a freshly derived value.
    const purchaseCartonPrice = updates.purchaseCartonPrice !== undefined
      ? round2(Math.max(0, Number(updates.purchaseCartonPrice) || 0))
      : updates.costPrice !== undefined || updates.piecesPerCarton !== undefined
        ? round2(nextCost * nextPack)
        : existing.purchaseCartonPrice;
    const saleCartonPrice = updates.saleCartonPrice !== undefined
      ? round2(Math.max(0, Number(updates.saleCartonPrice) || 0))
      : updates.salePrice !== undefined || updates.piecesPerCarton !== undefined
        ? round2(nextSale * nextPack)
        : existing.saleCartonPrice;

    const updatedProduct: Product = {
      ...existing,
      ...updates,
      id: existing.id,
      inventoryBaseUnit: 'قطعة',
      piecesPerCarton: nextPack,
      costPrice: nextCost,
      salePrice: nextSale,
      wholesalePrice: nextWholesale,
      purchaseCartonPrice,
      saleCartonPrice,
      createdAt: existing.createdAt,
      status: determineStockStatus(updatedQty, updatedMin),
      updatedAt: now,
      archivedAt: updates.isArchived === true ? now : updates.isArchived === false ? undefined : existing.archivedAt,
    };

    db.products[index] = updatedProduct;
    if (updatedQty !== existing.quantity) {
      alignTrackedBatchesToProductQuantity(updatedProduct);
      const quantityDelta = updatedQty - existing.quantity;
      db.movements.unshift({
        id: generateUniqueEntityId('MOV-ADJ'),
        type: 'adjustment',
        productId: updatedProduct.id,
        productCode: updatedProduct.code,
        productName: updatedProduct.name,
        barcode: updatedProduct.barcode,
        quantity: Math.abs(quantityDelta),
        quantityIn: quantityDelta > 0 ? quantityDelta : 0,
        quantityOut: quantityDelta < 0 ? Math.abs(quantityDelta) : 0,
        previousStock: existing.quantity,
        newStock: updatedQty,
        unitCost: updatedProduct.costPrice,
        totalCost: round2(Math.abs(quantityDelta) * updatedProduct.costPrice),
        documentType: 'stock_adjustment',
        documentId: updatedProduct.id,
        documentNumber: `PRODUCT-EDIT-${updatedProduct.code}`,
        baseQuantity: Math.abs(quantityDelta),
        reference: `تسوية مخزون من بطاقة الصنف ${updatedProduct.code}`,
        party: 'بطاقة الصنف',
        notes: `تغيير خاضع للتتبع من ${existing.quantity} إلى ${updatedQty} قطعة`,
        performedBy: performedBy || 'مدير المخزن',
        timestamp: now,
      });
    }
    db.updatedAt = now;
    if (updates.isArchived !== undefined && updates.isArchived !== existing.isArchived) {
      this.recordAuditLog(
        updates.isArchived ? 'PRODUCT_ARCHIVED' : 'PRODUCT_REACTIVATED',
        'Product',
        id,
        performedBy || 'مدير المخزن',
        `${updates.isArchived ? 'إيقاف' : 'إعادة تفعيل'} الصنف «${existing.name}» (كود SKU: ${existing.code})`
      );
    }
    persistDatabaseAsync();
    return { success: true, product: updatedProduct };
  },

  deleteProduct(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    const index = db.products.findIndex(p => p.id === id);
    if (index === -1) return { success: false, error: 'الصنف غير موجود' };

    const prod = db.products[index];
    const hasBusinessHistory =
      db.movements.some(movement => movement.productId === id) ||
      db.returns.some(record => record.productId === id) ||
      db.purchaseInvoices.some(invoice => invoice.items.some(item => item.productId === id)) ||
      db.stockOutInvoices.some(invoice => invoice.items.some(item => item.productId === id));
    if (hasBusinessHistory) {
      return {
        success: false,
        error: 'لا يمكن حذف صنف له سجل حركات أو فواتير. استخدم «إيقاف الصنف» للاحتفاظ بتاريخه ومنعه من العمليات الجديدة.',
      };
    }
    if (prod.quantity > 0 || (prod.damagedQuantity || 0) > 0) {
      return { success: false, error: 'لا يمكن حذف صنف له رصيد. صفّر الرصيد من خلال تسوية مخزون موثقة أولاً.' };
    }
    db.products.splice(index, 1);
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'PRODUCT_DELETED',
      'Product',
      id,
      performedBy || 'مدير المخزن',
      `حذف الصنف «${prod.name}» (كود SKU: ${prod.code}) نهائياً من المستودع`
    );

    persistDatabaseAsync();
    return { success: true };
  },

  // Stock In (Receiving)
  stockIn(params: {
    productId: string;
    quantity: number;
    supplierName?: string;
    reference: string;
    unitCost?: number;
    batchNumber?: string;
    expiryDate?: string;
    notes?: string;
    performedBy: string;
  }): { success: boolean; movement?: StockMovement; error?: string } {
    const db = loadDatabase();
    const product = db.products.find(p => p.id === params.productId);
    if (!product) return { success: false, error: 'الصنف غير موجود' };
    if (product.isArchived) return { success: false, error: 'الصنف موقوف. أعد تفعيله قبل استلام بضاعة جديدة.' };

    if (params.expiryDate && !validExpiryDate(params.expiryDate)) return { success: false, error: 'تاريخ الصلاحية غير صالح' };
    if (params.unitCost !== undefined && (!Number.isFinite(params.unitCost) || params.unitCost < 0)) {
      return { success: false, error: 'تكلفة القطعة يجب أن تكون رقماً غير سالب' };
    }
    if(params.expiryDate && !params.batchNumber)params.batchNumber=generateUniqueEntityId('LOT');
    const linkedBatch=product.batches?.find(batch=>batch.batchNumber===params.batchNumber);
    if(linkedBatch?.expiryDate && params.expiryDate && linkedBatch.expiryDate!==params.expiryDate)return {success:false,error:'تاريخ الصلاحية يتعارض مع التشغيلة الموجودة'};
    const qty = Number(params.quantity);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      return { success: false, error: 'كمية الاستلام يجب أن تكون أكبر من الصفر' };
    }

    if (params.batchNumber) reconcileOpeningBatch(product,true);
    const previousStock = product.quantity;
    const newStock = previousStock + qty;
    const now = new Date().toISOString();

    product.quantity = newStock;
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;
    if (params.unitCost !== undefined && params.unitCost > 0) {
      // Keep valuation consistent with purchase invoices: receiving stock at a
      // new cost updates the weighted average cost, not the latest price.
      product.costPrice = previousStock > 0
        ? Math.round((((previousStock * product.costPrice) + (qty * params.unitCost)) / (previousStock + qty)) * 10000) / 10000
        : params.unitCost;
    }
    if (params.batchNumber) {
      const bNum = params.batchNumber.trim();
      product.batchNumber = bNum;
      product.batches = product.batches || [];
      const existingBatch = product.batches.find(b => b.batchNumber === bNum);
      if (existingBatch) {
        existingBatch.remainingQuantity += qty;
        existingBatch.receivedQuantity += qty;
        if (params.unitCost) existingBatch.unitCost = params.unitCost;
        if (params.expiryDate) existingBatch.expiryDate = params.expiryDate;
      } else {
        product.batches.unshift({
          id: generateUniqueEntityId('BATCH'),
          productId: product.id,
          batchNumber: bNum,
          expiryDate: params.expiryDate,
          supplierName: params.supplierName?.trim() || product.supplierName,
          purchaseInvoiceNumber: params.reference,
          receivedQuantity: qty,
          remainingQuantity: qty,
          unitCost: params.unitCost || product.costPrice,
          status: 'active',
          createdAt: now,
        });
      }
    }
    if (params.expiryDate) product.expiryDate = params.expiryDate;

    const movement: StockMovement = {
      id: generateUniqueEntityId('MOV'),
      type: 'stock_in',
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      unitCost: params.unitCost || product.costPrice,
      reference: params.reference?.trim() || `إذن استلام #${Date.now().toString().slice(-4)}`,
      party: params.supplierName?.trim() || product.supplierName || 'مورد عام',
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim() || 'استلام وتوريد بضاعة للمستودع',
      performedBy: params.performedBy,
      timestamp: now,
    };

    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, movement };
  },

  // Stock Out (Issuing)
  stockOut(params: {
    productId: string;
    quantity: number;
    party: string;
    reference: string;
    notes?: string;
    performedBy: string;
  }): { success: boolean; movement?: StockMovement; error?: string } {
    const db = loadDatabase();
    const product = db.products.find(p => p.id === params.productId);
    if (!product) return { success: false, error: 'الصنف غير موجود' };
    if (product.isArchived) return { success: false, error: 'الصنف موقوف ولا يمكن صرفه أو بيعه قبل إعادة تفعيله.' };

    const qty = Number(params.quantity);
    const validation = validateStockOut(product.quantity, qty);
    if (!validation.valid) return { success: false, error: validation.error };

    if(!Number.isSafeInteger(qty))return {success:false,error:'الكمية يجب أن تكون عدداً صحيحاً'};
    if(product.batches?.length){
      const eligible=product.batches.filter(batch=>isBatchSellable(batch)).sort((a,b)=>(a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'));
      if(eligible.reduce((sum,batch)=>sum+batch.remainingQuantity,0)<qty)return {success:false,error:'رصيد التشغيلات الصالحة لا يكفي'};
      let remaining=qty;for(const batch of eligible){const amount=Math.min(remaining,batch.remainingQuantity);batch.remainingQuantity-=amount;remaining-=amount;if(batch.remainingQuantity===0)batch.status='depleted';if(remaining===0)break;}
    }else if(product.expiryDate && product.expiryDate<inventoryDay())return {success:false,error:'الصنف منتهي الصلاحية'};
    const previousStock = product.quantity;
    const newStock = previousStock - qty;
    const now = new Date().toISOString();

    product.quantity = newStock;
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;

    const movement: StockMovement = {
      id: generateUniqueEntityId('MOV'),
      type: 'stock_out',
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      reference: params.reference?.trim() || `أمر صرف #${Date.now().toString().slice(-4)}`,
      party: params.party?.trim() || 'سوبرماركت / عميل',
      batchNumber: product.batchNumber,
      notes: params.notes?.trim() || 'صرف وتوزيع بضاعة من المخزن',
      performedBy: params.performedBy,
      timestamp: now,
    };

    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, movement };
  },

  // Customer Return (مرتجع عميل)
  recordCustomerReturn(params: {
    operationId?: string;
    productId: string;
    quantity: number;
    party: string;
    reason: string;
    disposition: 'resaleable' | 'damaged' | 'quarantine';
    originalReference?: string;
    originalInvoiceId?: string;
    originalItemId?: string;
    piecesPerCarton?: number;
    cartons?: number;
    loosePieces?: number;
    settlementMode?: 'credit' | 'cash';
    allowDuplicateFingerprint?: boolean;
    batchNumber?: string;
    notes?: string;
    performedBy: string;
  }): {
    success: boolean;
    returnRecord?: InventoryReturn;
    invoice?: StockOutInvoice;
    isFullyReturned?: boolean;
    returnStatus?: InvoiceReturnStatus;
    remainingReturnablePieces?: number;
    error?: string;
  } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };
    const product = db.products.find(p => p.id === params.productId);
    if (!product) return abort('الصنف غير موجود');

    const qty = Number(params.quantity);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      return abort('الكمية المرتجعة يجب أن تكون عدداً صحيحاً أكبر من الصفر');
    }

    const fingerprint = transactionFingerprint([
      'customer-return', params.originalInvoiceId || params.party, params.productId,
      qty, params.disposition, new Date().toISOString().slice(0, 10),
    ]);
    if (!params.allowDuplicateFingerprint) {
      const duplicate = db.returns.find(ret =>
        ret.transactionFingerprint === fingerprint &&
        Math.abs(Date.now() - new Date(ret.timestamp).getTime()) <= 15 * 60 * 1000
      );
      if (duplicate) return abort(`تنبيه خطير: مرتجع مطابق محفوظ بالفعل برقم ${duplicate.id}. تم إيقاف التكرار.`);
    }

    if (!params.reason?.trim()) return {success:false,error:'سبب المرتجع مطلوب'};
    if (!['resaleable','damaged','quarantine'].includes(params.disposition)) return {success:false,error:'حالة المرتجع غير صالحة'};
    let unitCostAtSale: number | undefined;
    let origUnitPrice: number | undefined;
    let origDiscountPercent = 0;
    let netRefundRate: number | undefined;
    let costAtSale: number | undefined;
    let origDiscountAmount = 0;
    let totalRefund: number | undefined;
    let matchedInvoice: StockOutInvoice | undefined;
    let matchedItem: StockOutInvoiceItem | undefined;
    let remainingBeforeReturn = 0;

    // If linked to an original sales/stock-out invoice
    if (params.originalInvoiceId) {
      const inv = db.stockOutInvoices.find(
        i => i.id === params.originalInvoiceId || i.invoiceNumber === params.originalInvoiceId
      );
      if (!inv) return abort('فاتورة البيع الأصلية المحددة غير موجودة');
      matchedInvoice = inv;
      syncInvoiceReturnFields(inv);
      if (inv.isFullyReturned || (inv.remainingReturnablePieces ?? 0) <= 0) {
        return abort(`فاتورة البيع رقم ${inv.invoiceNumber} تم إرجاع جميع أصنافها بالكامل مسبقاً وغير مؤهلة للإرجاع مجدداً.`);
      }
      remainingBeforeReturn = Math.max(0, getInvoicePaymentSnapshot(inv).remainingAmount);
      if (inv) {
        const item = inv.items.find(
          it => it.productId === params.productId && (!params.originalItemId || it.id === params.originalItemId)
        );
        if (!item) return abort('الصنف المحدد غير موجود داخل فاتورة البيع الأصلية');
        if (item) {
          matchedItem = item;
          const alreadyReturned = item.returnedQuantity || 0;
          const maxReturnable = item.pieces - alreadyReturned;
          if (maxReturnable <= 0) {
            return abort(`تم إرجاع كامل كمية هذا الصنف (${alreadyReturned} من ${item.pieces}) من فاتورة البيع رقم ${inv.invoiceNumber}!`);
          }
          if (qty > maxReturnable) {
            return abort(`الكمية المطلوب إرجاعها (${qty}) تتجاوز الكمية المتبقية القابلة للإرجاع في الفاتورة الأصلية (${maxReturnable})!`);
          }
          item.returnedQuantity = alreadyReturned + qty;
          origUnitPrice = item.originalUnitPrice;
          origDiscountPercent = item.discountPercentage;
          unitCostAtSale = item.unitCostAtSale;
          const netAmounts = allocateNetAmounts(inv.items.map(it => it.lineNetTotal), inv.invoiceDiscountAmount || 0);
          const lockedTotal = item.finalNetLineTotal ?? netAmounts[inv.items.indexOf(item)];
          netRefundRate = lockedTotal / item.pieces;
          const unitDisc = Math.max(0, origUnitPrice - netRefundRate);
          origDiscountAmount = round2(unitDisc * qty);
          totalRefund = round2(netRefundRate * qty);
          costAtSale = item.unitCostAtSale ?? product.costPrice ?? costAtSale;
        }
      }
    }

    const debtOffsetAmount = round2(Math.min(totalRefund ?? 0, remainingBeforeReturn));
    const refundableExcess = round2(Math.max(0, (totalRefund ?? 0) - debtOffsetAmount));
    const cashSettlementAmount = params.settlementMode === 'cash' ? refundableExcess : 0;
    const creditBalanceAmount = round2(refundableExcess - cashSettlementAmount);
    const profitAdjustmentAmount = netRefundRate === undefined || costAtSale === undefined
      ? undefined
      : round2(-qty * (netRefundRate - costAtSale));
    if (matchedInvoice) {
      matchedInvoice.returnedAmount = round2((matchedInvoice.returnedAmount || 0) + (totalRefund ?? 0));
      matchedInvoice.adjustedNetTotal = round2(Math.max(0, matchedInvoice.finalTotal - matchedInvoice.returnedAmount));
      if (cashSettlementAmount > 0) {
        matchedInvoice.amountPaid = round2(Math.max(0, getInvoicePaymentSnapshot(matchedInvoice).amountPaid - cashSettlementAmount));
      }
      matchedInvoice.profitAdjustmentAmount = round2((matchedInvoice.profitAdjustmentAmount || 0) + (profitAdjustmentAmount ?? 0));
      matchedInvoice.adjustedProfit = round2((matchedInvoice.grossProfit || 0) + matchedInvoice.profitAdjustmentAmount);
      syncInvoicePaymentFields(matchedInvoice);
      syncInvoiceReturnFields(matchedInvoice);
    }

    if (product.isArchived) {
      product.isArchived = false;
      product.archivedAt = undefined;
    }
    const previousStock = product.quantity;
    const currentDamaged = product.damagedQuantity || 0;
    const calculation = calculateCustomerReturn(previousStock, currentDamaged, qty, params.disposition);
    const now = new Date().toISOString();

    const returnedBatches: Array<{batchId:string;quantity:number}> = [];
    if (params.disposition === 'resaleable' && product.batches?.length) {
      const inv = db.stockOutInvoices.find(inv => inv.id === params.originalInvoiceId);
      const item = inv?.items.find(item => item.id === params.originalItemId);
      let remaining = qty;
      let skip = (item?.returnedQuantity || qty) - qty;
      for (const allocation of item?.batchAllocations || []) {
        const skipped = Math.min(skip,allocation.quantity); skip -= skipped;
        const amount = Math.min(remaining,allocation.quantity-skipped);
        const batch = product.batches.find(b => b.id === allocation.batchId);
        if (amount > 0 && batch) { batch.remainingQuantity += amount; if (batch.status === 'depleted') batch.status = 'active'; returnedBatches.push({batchId:batch.id,quantity:amount}); remaining -= amount; }
      }
      if (remaining > 0) {
        // Legacy invoices have no batch allocation: quarantine for expiry verification.
        const id = generateUniqueEntityId('BATCH');
        product.batches.push({id,productId:product.id,batchNumber:`RETURN-${id}`,receivedQuantity:remaining,remainingQuantity:remaining,unitCost:unitCostAtSale ?? product.costPrice,status:'quarantine',createdAt:now});
        returnedBatches.push({batchId:id,quantity:remaining});
      }
    }
    if (params.disposition === 'resaleable' && unitCostAtSale !== undefined && calculation.newSaleableStock > 0) product.costPrice = Math.round((previousStock * product.costPrice + qty * unitCostAtSale) / calculation.newSaleableStock * 10000) / 10000;
    product.quantity = calculation.newSaleableStock;
    product.damagedQuantity = calculation.newDamagedStock;
    product.status = determineStockStatus(calculation.newSaleableStock, product.minStockLimit);
    product.updatedAt = now;

    const returnRecord: InventoryReturn = {
      id: generateUniqueEntityId('RET-C'),
      direction: 'customer',
      batchAllocations: returnedBatches,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      piecesPerCarton: Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1)),
      cartons: Math.floor(qty / Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1))),
      loosePieces: qty % Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1)),
      unit: product.unit,
      reason: params.reason.trim(),
      disposition: params.disposition,
      party: params.party.trim() || 'عميل / سوبرماركت',
      originalReference: params.originalReference?.trim(),
      originalInvoiceId: params.originalInvoiceId,
      originalItemId: matchedItem?.id || params.originalItemId,
      originalUnitPrice: origUnitPrice,
      originalDiscountPercent: origDiscountPercent,
      originalDiscountAmount: origDiscountAmount,
      netRefundUnitRate: netRefundRate,
      totalRefundAmount: totalRefund,
      unitCostAtSale,
      costUnitRate: costAtSale,
      profitAdjustmentAmount,
      debtOffsetAmount,
      cashSettlementAmount,
      creditBalanceAmount,
      transactionFingerprint: fingerprint,
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      timestamp: now,
      status: 'confirmed',
    };

    const movement: StockMovement = {
      id: generateUniqueEntityId('MOV'),
      type: 'customer_return',
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock: calculation.newSaleableStock,
      reference: returnRecord.id,
      party: returnRecord.party,
      batchNumber: returnRecord.batchNumber,
      notes: `[مرتجع عميل - ${params.disposition === 'resaleable' ? 'صالح لإعادة البيع' : params.disposition === 'damaged' ? 'تالف وهالك' : 'تحت الفحص'}] ${params.reason} (صافي القيمة: ${totalRefund ?? 'غير متاح'} ج.م)`,
      performedBy: params.performedBy,
      timestamp: now,
    };

    db.returns.unshift(returnRecord);
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return {
      success: true,
      returnRecord,
      invoice: matchedInvoice,
      isFullyReturned: matchedInvoice?.isFullyReturned,
      returnStatus: matchedInvoice?.returnStatus,
      remainingReturnablePieces: matchedInvoice?.remainingReturnablePieces,
    };
  },

  // Supplier Return (مرتجع لمورد مع استرجاع شروط الشراء الأصلية والخصومات)
  recordSupplierReturn(params: {
    operationId?: string;
    productId: string;
    quantity: number;
    supplierName: string;
    reason: string;
    originalReference?: string;
    originalInvoiceId?: string;
    originalItemId?: string;
    piecesPerCarton?: number;
    cartons?: number;
    loosePieces?: number;
    fromDamagedQuarantine?: boolean;
    settlementMode?: 'credit' | 'cash';
    allowDuplicateFingerprint?: boolean;
    batchNumber?: string;
    notes?: string;
    performedBy: string;
  }): {
    success: boolean;
    returnRecord?: InventoryReturn;
    invoice?: PurchaseInvoice;
    isFullyReturned?: boolean;
    returnStatus?: InvoiceReturnStatus;
    remainingReturnablePieces?: number;
    error?: string;
  } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };
    const product = db.products.find(p => p.id === params.productId);
    if (!product) return abort('الصنف غير موجود');

    const qty = Number(params.quantity);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      return abort('الكمية يجب أن تكون عدداً صحيحاً أكبر من الصفر');
    }

    const availableSource = params.fromDamagedQuarantine ? (product.damagedQuantity || 0) : product.quantity;
    if (qty > availableSource) {
      return abort(`الكمية المراد إرجاعها للمورد (${qty}) أكبر من الرصيد المتوفر في ${params.fromDamagedQuarantine ? 'مخزون التوالف' : 'المخزن المتاح'} (${availableSource})!`);
    }

    const fingerprint = transactionFingerprint([
      'supplier-return', params.originalInvoiceId || params.supplierName, params.productId,
      qty, Boolean(params.fromDamagedQuarantine), new Date().toISOString().slice(0, 10),
    ]);
    if (!params.allowDuplicateFingerprint) {
      const duplicate = db.returns.find(ret =>
        ret.transactionFingerprint === fingerprint &&
        Math.abs(Date.now() - new Date(ret.timestamp).getTime()) <= 15 * 60 * 1000
      );
      if (duplicate) return abort(`تنبيه خطير: مرتجع مطابق محفوظ بالفعل برقم ${duplicate.id}. تم إيقاف التكرار.`);
    }

    if (!params.reason?.trim()) return {success:false,error:'سبب المرتجع مطلوب'};
    let supplierBatches = product.batches?.filter(batch => !params.batchNumber || batch.batchNumber === params.batchNumber || batch.id === params.batchNumber) || [];
    if (product.batches?.length && supplierBatches.reduce((sum,batch)=>sum+batch.remainingQuantity,0) < qty) return {success:false,error:'رصيد التشغيلات لا يكفي للمرتجع'};
    let origUnitPrice = product.costPrice || 0;
    let origDiscountPercent = 0;
    let netRefundRate = origUnitPrice;
    let origDiscountAmount = 0;
    let totalRefund = round2(qty * netRefundRate);
    let matchedInvoice: PurchaseInvoice | undefined;
    let matchedItem: PurchaseInvoiceItem | undefined;
    let remainingBeforeReturn = 0;

    // If linked to an original purchase invoice
    if (params.originalInvoiceId) {
      const inv = db.purchaseInvoices.find(
        i => i.id === params.originalInvoiceId || i.invoiceNumber === params.originalInvoiceId
      );
      if (!inv) return abort('فاتورة التوريد الأصلية المحددة غير موجودة');
      matchedInvoice = inv;
      syncInvoiceReturnFields(inv);
      if (inv.isFullyReturned || (inv.remainingReturnablePieces ?? 0) <= 0) {
        return abort(`فاتورة التوريد رقم ${inv.invoiceNumber} تم إرجاع جميع أصنافها بالكامل مسبقاً وغير مؤهلة للإرجاع مجدداً.`);
      }
      remainingBeforeReturn = Math.max(0, getInvoicePaymentSnapshot(inv).remainingAmount);
      if (inv) {
        const item = inv.items.find(
          it => it.productId === params.productId && (!params.originalItemId || it.id === params.originalItemId)
        );
        if (!item) return abort('الصنف المحدد غير موجود داخل فاتورة التوريد الأصلية');
        if (item) {
          matchedItem = item;
          const alreadyReturned = item.returnedQuantity || 0;
          const maxReturnable = item.pieces - alreadyReturned;
          if (maxReturnable <= 0) {
            return abort(`تم إرجاع كامل كمية هذا الصنف (${alreadyReturned} من ${item.pieces}) من فاتورة التوريد رقم ${inv.invoiceNumber}!`);
          }
          if (qty > maxReturnable) {
            return abort(`الكمية المطلوب إرجاعها (${qty}) تتجاوز الكمية المتبقية القابلة للإرجاع في فاتورة التوريد (${maxReturnable})!`);
          }
          if (item.batchNumber && product.batches?.length) {
            supplierBatches = product.batches.filter(batch => batch.batchNumber === item.batchNumber && (!params.batchNumber || batch.batchNumber===params.batchNumber || batch.id===params.batchNumber));
            if (supplierBatches.reduce((sum,batch)=>sum+batch.remainingQuantity,0)<qty) return {success:false,error:'رصيد التشغيلة الأصلية لا يكفي للمرتجع'};
          }
          item.returnedQuantity = alreadyReturned + qty;
          origUnitPrice = item.originalUnitPrice || item.unitCost;
          origDiscountPercent = item.discountPercentage !== undefined ? item.discountPercentage : (item.discountValue || 0);
          const netAmounts = allocateNetAmounts(inv.items.map(it => it.subtotalNet), inv.invoiceDiscountAmount || 0);
          const lockedTotal = item.finalNetLineTotal ?? netAmounts[inv.items.indexOf(item)];
          netRefundRate = lockedTotal / item.pieces;
          const unitDisc = Math.max(0, origUnitPrice - netRefundRate);
          origDiscountAmount = round2(unitDisc * qty);
          totalRefund = returnAmount(lockedTotal, item.pieces, alreadyReturned, qty);
        }
      }
    } else {
      const supplierName = (params.supplierName || product.supplierName || '').trim().toLowerCase();
      const latest = [...db.purchaseInvoices]
        .filter(inv => inv.items.some(item => item.productId === params.productId))
        .filter(inv => !supplierName || inv.supplierName.trim().toLowerCase() === supplierName)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const latestItem = latest?.items.find(item => item.productId === params.productId);
      if (latestItem) {
        origUnitPrice = latestItem.originalUnitPrice || latestItem.unitCost;
        origDiscountPercent = latestItem.discountPercentage || 0;
        netRefundRate = latestItem.netUnitPrice;
        origDiscountAmount = round2(Math.max(0, origUnitPrice - netRefundRate) * qty);
        totalRefund = round2(netRefundRate * qty);
      }
    }

    const debtOffsetAmount = round2(Math.min(totalRefund, remainingBeforeReturn));
    const supplierCredit = round2(Math.max(0, totalRefund - debtOffsetAmount));
    const cashSettlementAmount = params.settlementMode === 'cash' ? supplierCredit : 0;
    const creditBalanceAmount = round2(supplierCredit - cashSettlementAmount);
    if (matchedInvoice) {
      matchedInvoice.returnedAmount = round2((matchedInvoice.returnedAmount || 0) + totalRefund);
      matchedInvoice.adjustedNetTotal = round2(Math.max(0, matchedInvoice.netTotal - matchedInvoice.returnedAmount));
      if (cashSettlementAmount > 0) {
        matchedInvoice.amountPaid = round2(Math.max(0, getInvoicePaymentSnapshot(matchedInvoice).amountPaid - cashSettlementAmount));
      }
      syncInvoicePaymentFields(matchedInvoice);
      syncInvoiceReturnFields(matchedInvoice);
    }

    const returnedBatches: Array<{batchId:string;quantity:number}> = [];
    let remaining = qty;
    for (const batch of supplierBatches) {
      const amount = Math.min(remaining,batch.remainingQuantity);
      if (amount > 0) { batch.remainingQuantity -= amount; returnedBatches.push({batchId:batch.id,quantity:amount}); remaining -= amount; if (batch.remainingQuantity === 0) batch.status = 'depleted'; }
    }
    const previousStock = product.quantity;
    const newStock = params.fromDamagedQuarantine ? previousStock : previousStock - qty;
    const now = new Date().toISOString();

    if (newStock > 0) product.costPrice = Math.max(0, Math.round((previousStock * product.costPrice - totalRefund) / newStock * 10000) / 10000);
    product.quantity = newStock;
    if (params.fromDamagedQuarantine) {
      product.damagedQuantity = Math.max(0, (product.damagedQuantity || 0) - qty);
    }
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;

    const returnRecord: InventoryReturn = {
      id: generateUniqueEntityId('RET-S'),
      direction: 'supplier',
      inventoryUnitCost: netRefundRate,
      batchAllocations: returnedBatches,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      piecesPerCarton: Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1)),
      cartons: Math.floor(qty / Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1))),
      loosePieces: qty % Math.max(1, Math.floor(Number(params.piecesPerCarton) || product.piecesPerCarton || 1)),
      unit: product.unit,
      reason: params.reason.trim(),
      disposition: params.fromDamagedQuarantine ? 'damaged' : 'resaleable',
      party: (params.supplierName || (params as any).party || product.supplierName || 'المورد').trim(),
      originalReference: params.originalReference?.trim(),
      originalInvoiceId: params.originalInvoiceId,
      originalItemId: matchedItem?.id || params.originalItemId,
      originalUnitPrice: origUnitPrice,
      originalDiscountPercent: origDiscountPercent,
      originalDiscountAmount: origDiscountAmount,
      netRefundUnitRate: netRefundRate,
      totalRefundAmount: totalRefund,
      costUnitRate: netRefundRate,
      debtOffsetAmount,
      cashSettlementAmount,
      creditBalanceAmount,
      transactionFingerprint: fingerprint,
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      timestamp: now,
      status: 'confirmed',
    };

    const movement: StockMovement = {
      id: generateUniqueEntityId('MOV'),
      type: 'supplier_return',
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      reference: returnRecord.id,
      party: returnRecord.party,
      batchNumber: returnRecord.batchNumber,
      notes: `[مرتجع لمورد] ${params.reason} (قيمة المطالبة: ${totalRefund} ج.م)`,
      performedBy: params.performedBy,
      timestamp: now,
    };

    db.returns.unshift(returnRecord);
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return {
      success: true,
      returnRecord,
      invoice: matchedInvoice,
      isFullyReturned: matchedInvoice?.isFullyReturned,
      returnStatus: matchedInvoice?.returnStatus,
      remainingReturnablePieces: matchedInvoice?.remainingReturnablePieces,
    };
  },

  // Stock Adjustment
  stockAdjustment(productId: string, newQuantity: number, reason: string, performedBy: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    const product = db.products.find(p => p.id === productId);
    if (!product) return { success: false, error: 'الصنف غير موجود' };

    if (!Number.isSafeInteger(Number(newQuantity)) || Number(newQuantity) < 0) {
      return { success: false, error: 'رصيد التسوية يجب أن يكون عدداً صحيحاً بالقطعة' };
    }
    const target = Number(newQuantity);
    const previousStock = product.quantity;
    const diff = target - previousStock;
    if (diff === 0) return { success: false, error: 'الرصيد المدخل مطابق للرصيد الحالي' };

    const now = new Date().toISOString();
    alignBatchQuantity(product,target);
    product.quantity = target;
    alignTrackedBatchesToProductQuantity(product);
    product.status = determineStockStatus(target, product.minStockLimit);
    product.updatedAt = now;

    const movement: StockMovement = {
      id: generateUniqueEntityId('MOV'),
      type: 'adjustment',
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: Math.abs(diff),
      previousStock,
      newStock: target,
      reference: 'محضر تسوية جردية معتمد',
      party: 'لجنة الجرد والمطابقة',
      notes: reason.trim() || `تسوية جردية بفارق (${diff > 0 ? '+' : ''}${diff})`,
      performedBy,
      timestamp: now,
    };

    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true };
  },

  // Suppliers
  createSupplier(data: Omit<Supplier, 'id' | 'totalSuppliedCount'>): { success: boolean; supplier?: Supplier; error?: string } {
    const db = loadDatabase();
    if (!data.name?.trim()) return { success: false, error: 'اسم المورد مطلوب' };

    const supplier: Supplier = {
      id: generateUniqueEntityId('SUP'),
      name: data.name.trim(),
      phone: data.phone?.trim() || '0200000000',
      city: data.city?.trim() || 'القاهرة',
      contactPerson: data.contactPerson?.trim() || 'مسؤول المبيعات',
      categories: data.categories || ['عام'],
      totalSuppliedCount: 0,
      notes: data.notes?.trim(),
    };

    db.suppliers.unshift(supplier);
    db.updatedAt = new Date().toISOString();
    persistDatabaseAsync();
    return { success: true, supplier };
  },

  updateSupplier(id: string, updates: Partial<Supplier>, performedBy?: string): { success: boolean; supplier?: Supplier; error?: string } {
    const db = loadDatabase();
    const index = db.suppliers.findIndex(s => s.id === id);
    if (index === -1) return { success: false, error: 'المورد غير موجود' };

    const updatedSupplier: Supplier = {
      ...db.suppliers[index],
      ...updates,
    };
    db.suppliers[index] = updatedSupplier;
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'SUPPLIER_UPDATED',
      'Supplier',
      id,
      performedBy || 'مدير النظام',
      `تعديل بيانات المورد «${updatedSupplier.name}»`
    );

    persistDatabaseAsync();
    return { success: true, supplier: updatedSupplier };
  },

  getSupplierById(id: string): Supplier | undefined {
    const db = loadDatabase();
    return (db.suppliers || []).find(s => s.id === id);
  },

  deleteSupplier(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    const index = db.suppliers.findIndex(s => s.id === id);
    if (index === -1) return { success: false, error: 'المورد غير موجود' };

    const sup = db.suppliers[index];
    db.suppliers.splice(index, 1);
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'SUPPLIER_DELETED',
      'Supplier',
      id,
      performedBy || 'مدير النظام',
      `حذف المورد «${sup.name}» نهائياً من سجل الموردين`
    );

    persistDatabaseAsync();
    return { success: true };
  },

  // Companies Management (Phase 6)
  getCompanies(): CompanyRecord[] {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) {
      db.companies = [];
      persistDatabaseAsync();
    }
    return db.companies;
  },

  createCompany(data: {
    name: string;
    type?: string;
    country?: string;
    contactPerson?: string;
    phone?: string;
    notes?: string;
    code?: string;
    category?: string;
    active?: boolean;
  }, performedBy?: string): {
    success: boolean;
    company?: CompanyRecord;
    error?: string;
  } {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) {
      db.companies = [];
    }

    const trimmedName = data.name?.trim();
    if (!trimmedName) {
      return { success: false, error: 'اسم الشركة مطلوب' };
    }

    // Check case-insensitive duplicate
    const exists = db.companies.some(c => normalizeEntityName(c.name) === normalizeEntityName(trimmedName));
    if (exists) {
      return { success: false, error: 'اسم الشركة مسجل بالفعل في قائمة الشركات' };
    }

    const company: CompanyRecord = {
      id: generateUniqueEntityId('CMP'),
      name: trimmedName,
      code: data.code?.trim(),
      type: (data.type as any) || 'manufacturer',
      category: data.category?.trim(),
      country: data.country?.trim() || 'مصر',
      contactPerson: data.contactPerson?.trim(),
      phone: data.phone?.trim(),
      notes: data.notes?.trim(),
      active: data.active !== undefined ? data.active : true,
      createdAt: new Date().toISOString(),
    };

    db.companies.unshift(company);
    db.updatedAt = new Date().toISOString();
    this.recordAuditLog(
      'COMPANY_CREATED',
      'Company',
      company.id,
      performedBy || 'مدير النظام',
      `إضافة شركة «${company.name}» إلى دليل الشركات`
    );
    persistDatabaseAsync();
    return { success: true, company };
  },

  updateCompany(id: string, updates: Partial<CompanyRecord>, performedBy?: string): { success: boolean; company?: CompanyRecord; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) db.companies = [];
    const index = db.companies.findIndex(c => c.id === id);
    if (index === -1) return { success: false, error: 'الشركة غير موجودة' };

    const existing = db.companies[index];
    const oldName = existing.name;
    if (updates.name !== undefined && !updates.name.trim()) {
      return { success: false, error: 'اسم الشركة مطلوب' };
    }
    const newName = updates.name?.trim() || oldName;
    const duplicateName = db.companies.some(
      (company, companyIndex) =>
        companyIndex !== index && normalizeEntityName(company.name) === normalizeEntityName(newName)
    );
    if (duplicateName) return { success: false, error: 'اسم الشركة مسجل بالفعل في قائمة الشركات' };

    const updated: CompanyRecord = {
      ...existing,
      ...updates,
      id: existing.id,
      name: newName,
      code: updates.code !== undefined ? updates.code?.trim() : existing.code,
      type: updates.type !== undefined ? updates.type?.trim() : existing.type,
      category: updates.category !== undefined ? updates.category?.trim() : existing.category,
      country: updates.country !== undefined ? updates.country?.trim() : existing.country,
      contactPerson: updates.contactPerson !== undefined ? updates.contactPerson?.trim() : existing.contactPerson,
      phone: updates.phone !== undefined ? updates.phone?.trim() : existing.phone,
      notes: updates.notes !== undefined ? updates.notes?.trim() : existing.notes,
      createdAt: existing.createdAt,
    };

    if (newName !== oldName) {
      const oldNameKey = normalizeEntityName(oldName);
      db.products.forEach(p => {
        if (p.supplierId === id || normalizeEntityName(p.brand) === oldNameKey || normalizeEntityName(p.supplierName) === oldNameKey) {
          p.brand = newName;
          p.supplierName = newName;
          p.supplierId = id;
        }
      });
      (db.purchaseInvoices || []).forEach(inv => {
        if (inv.supplierId === id || normalizeEntityName(inv.supplierName) === oldNameKey) {
          inv.supplierName = newName;
          inv.supplierId = id;
          (inv.items || []).forEach(item => {
            if (item.supplierId === id || normalizeEntityName(item.supplierName) === oldNameKey) {
              item.supplierName = newName;
              item.supplierId = id;
            }
          });
        }
      });
      (db.suppliers || []).forEach(supplier => {
        if (normalizeEntityName(supplier.name) === oldNameKey) supplier.name = newName;
      });
      (db.delegates || []).forEach(delegate => {
        if (delegate.companyId === id || normalizeEntityName(delegate.companyName) === oldNameKey) {
          delegate.companyId = id;
          delegate.companyName = newName;
        }
      });
      (db.returns || []).forEach(item => {
        if (item.direction === 'supplier' && normalizeEntityName(item.party) === oldNameKey) item.party = newName;
      });
      (db.paymentVouchers || []).forEach(voucher => {
        if (voucher.partyType === 'supplier' && (voucher.partyId === id || normalizeEntityName(voucher.partyName) === oldNameKey)) {
          voucher.partyId = id;
          voucher.partyName = newName;
        }
      });
    }

    db.companies[index] = updated;
    db.updatedAt = new Date().toISOString();
    this.recordAuditLog(
      'COMPANY_UPDATED',
      'Company',
      id,
      performedBy || 'مدير النظام',
      `تعديل بيانات الشركة «${oldName}»${newName !== oldName ? ` إلى «${newName}»` : ''}`
    );
    persistDatabaseAsync();
    return { success: true, company: updated };
  },

  deleteCompany(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) return { success: false, error: 'سجل الشركات فارغ' };
    const index = db.companies.findIndex(c => c.id === id || c.name === id);
    if (index === -1) return { success: false, error: 'الشركة غير موجودة' };

    const [deletedCompany] = db.companies.splice(index, 1);
    db.updatedAt = new Date().toISOString();
    this.recordAuditLog(
      'COMPANY_DELETED',
      'Company',
      deletedCompany.id,
      performedBy || 'مدير النظام',
      `حذف شركة «${deletedCompany.name}» من دليل الشركات`
    );
    persistDatabaseAsync();
    return { success: true };
  },

  // Visual Analytics Aggregator (Phase 8)
  getAnalytics(filters?: {
    dateRange?: string;
    period?: string;
    startDate?: string;
    endDate?: string;
    productId?: string;
    category?: string;
  }) {
    const db = loadDatabase();
    const products = db.products;
    let movements = [...db.movements];

    // Filter by product if specified
    if (filters?.productId) {
      movements = movements.filter(m => m.productId === filters.productId);
    }

    // Filter by category if specified
    if (filters?.category) {
      const categoryProductIds = new Set(
        products.filter(p => p.category === filters.category).map(p => p.id)
      );
      movements = movements.filter(m => categoryProductIds.has(m.productId));
    }

    // Date range filtering
    const now = new Date();
    let filterStart: Date | null = null;
    let filterEnd: Date = now;

    const range = filters?.period || filters?.dateRange;
    if (filters?.startDate) {
      filterStart = new Date(filters.startDate);
    } else if (range) {
      if (range === 'today') {
        filterStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (range === '7days' || range === 'week') {
        filterStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      } else if (range === '30days' || range === 'month') {
        filterStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      } else if (range === 'year') {
        filterStart = new Date(now.getFullYear(), 0, 1);
      }
    }

    if (filters?.endDate) {
      filterEnd = new Date(filters.endDate);
      filterEnd.setHours(23, 59, 59, 999);
    }

    if (filterStart) {
      movements = movements.filter(m => {
        const t = new Date(m.timestamp);
        return t >= filterStart! && t <= filterEnd;
      });
    }

    // Calculations based on confirmed movements
    let totalSalesQty = 0;
    let totalRevenue = 0;
    let totalInboundQty = 0;
    let totalInboundCost = 0;

    // Daily breakdown for column & line charts
    const dailyMap = new Map<string, { date: string; label: string; salesQty: number; salesRevenue: number; inboundQty: number }>();

    // Product sales tracking for top-selling rank
    const productSalesMap = new Map<string, { productId: string; name: string; category: string; code: string; qty: number; revenue: number }>();

    // Scan movements
    movements.forEach(m => {
      const d = new Date(m.timestamp);
      const dayKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('ar-EG-u-nu-latn', { month: 'short', day: 'numeric' });

      const dayRecord = dailyMap.get(dayKey) || {
        date: dayKey,
        label,
        salesQty: 0,
        salesRevenue: 0,
        inboundQty: 0,
      };

      if (m.type === 'stock_out') {
        totalSalesQty += m.quantity;
        const matchingProduct = products.find(p => p.id === m.productId);
        const invoice = db.stockOutInvoices.find(inv => inv.invoiceNumber === m.reference || inv.id === m.reference);
        const matchingLines = invoice?.items.filter(item => item.productId === m.productId) || [];
        const unitPrice = matchingLines.length ? matchingLines.reduce((sum,item)=>sum+(item.finalNetLineTotal ?? item.lineNetTotal),0) / matchingLines.reduce((sum,item)=>sum+item.pieces,0) : (m.unitCost ?? 0);
        const saleVal = m.quantity * unitPrice;
        totalRevenue += saleVal;

        dayRecord.salesQty += m.quantity;
        dayRecord.salesRevenue += saleVal;

        const prodRecord = productSalesMap.get(m.productId) || {
          productId: m.productId,
          name: m.productName,
          category: matchingProduct?.category || 'عام',
          code: m.productCode,
          qty: 0,
          revenue: 0,
        };
        prodRecord.qty += m.quantity;
        prodRecord.revenue += saleVal;
        productSalesMap.set(m.productId, prodRecord);
      } else if (m.type === 'stock_in' || m.type === 'initial') {
        totalInboundQty += m.quantity;
        const matchingProduct = products.find(p => p.id === m.productId);
        const cost = m.unitCost || matchingProduct?.costPrice || 0;
        totalInboundCost += m.quantity * cost;
        dayRecord.inboundQty += m.quantity;
      }

      dailyMap.set(dayKey, dayRecord);
    });

    // Sort daily records chronologically
    const salesOverTime = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    // Top selling products ranked
    const topSellingProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5)
      .map(p => ({
        ...p,
        percentageOfTotal: totalSalesQty > 0 ? Math.round((p.qty / totalSalesQty) * 100) : 0,
      }));

    // Category breakdown
    const categoryMap = new Map<string, { category: string; count: number; totalQty: number; totalValuation: number }>();
    let totalStockQty = 0;
    let totalValuation = 0;

    products.forEach(p => {
      totalStockQty += p.quantity;
      const val = p.quantity * p.costPrice;
      totalValuation += val;

      const cat = p.category || 'عام';
      const c = categoryMap.get(cat) || { category: cat, count: 0, totalQty: 0, totalValuation: 0 };
      c.count += 1;
      c.totalQty += p.quantity;
      c.totalValuation += val;
      categoryMap.set(cat, c);
    });

    const categoryBreakdown = Array.from(categoryMap.values()).map(c => ({
      ...c,
      percentage: totalValuation > 0 ? Math.min(100, Math.round((c.totalValuation / totalValuation) * 100)) : 0,
    })).sort((a, b) => b.totalValuation - a.totalValuation);

    // Low stock items
    const lowStockItems = products
      .filter(p => p.quantity <= p.minStockLimit)
      .map(p => {
        const piecesPerCarton = p.piecesPerCarton || 24;
        const deficit = Math.max(0, p.minStockLimit * 2 - p.quantity);
        return {
          id: p.id,
          name: p.name,
          code: p.code,
          category: p.category,
          quantity: p.quantity,
          minStockLimit: p.minStockLimit,
          piecesPerCarton,
          deficit,
          suggestedCartons: Math.ceil(deficit / piecesPerCarton),
          unit: p.unit,
          costPrice: p.costPrice,
        };
      })
      .sort((a, b) => (a.quantity / (a.minStockLimit || 1)) - (b.quantity / (b.minStockLimit || 1)));

    // Aggregate invoice-level financials
    const purchaseInvoices = db.purchaseInvoices || [];
    const stockOutInvoices = db.stockOutInvoices || [];
    const returnsList = db.returns || [];

    const totalPurchasesAmount = round2(purchaseInvoices.reduce((sum, inv) => sum + (inv.netTotal || 0), 0));
    const totalPurchaseDiscounts = round2(purchaseInvoices.reduce((sum, inv) => sum + (inv.totalDiscounts || 0), 0));

    const totalStockOutInvoiceAmount = round2(stockOutInvoices.reduce((sum, inv) => sum + (inv.finalTotal || 0), 0));
    const totalSalesDiscounts = round2(stockOutInvoices.reduce((sum, inv) => sum + (inv.totalDiscount || 0), 0));

    const totalCustomerReturnsAmount = round2(
      returnsList.filter(r => r.direction === 'customer').reduce((sum, r) => sum + (r.totalRefundAmount ?? 0), 0)
    );
    const totalSupplierReturnsAmount = round2(
      returnsList.filter(r => r.direction === 'supplier').reduce((sum, r) => sum + (r.totalRefundAmount ?? 0), 0)
    );

    const effectiveTotalRevenue = round2(totalStockOutInvoiceAmount - totalCustomerReturnsAmount);

    return {
      summary: {
        totalProducts: products.length,
        totalQuantity: totalStockQty,
        lowStockCount: lowStockItems.length,
        totalRevenue: effectiveTotalRevenue,
        totalSalesQty,
        totalInboundQty,
        totalInboundCost,
        netUnitsFlow: totalInboundQty - totalSalesQty,
        totalValuation,
        totalPurchases: totalPurchasesAmount,
        totalSales: effectiveTotalRevenue,
        totalIssuedStock: totalSalesQty,
        totalSupplierReturns: totalSupplierReturnsAmount,
        totalCustomerReturns: totalCustomerReturnsAmount,
        totalDiscountsGranted: totalSalesDiscounts,
        totalDiscountsReceived: totalPurchaseDiscounts,
        netSalesRevenue: round2(effectiveTotalRevenue - totalCustomerReturnsAmount),
        netPurchaseSpend: round2(totalPurchasesAmount - totalSupplierReturnsAmount),
      },
      salesOverTime,
      topSellingProducts,
      categoryBreakdown,
      lowStockItems,
      filteredMovementsCount: movements.length,
    };
  },

  // Reset to initial FMCG data
  resetToInitialData(): void {
    dbCache = {
      products: JSON.parse(JSON.stringify(INITIAL_PRODUCTS)),
      movements: JSON.parse(JSON.stringify(INITIAL_MOVEMENTS)),
      returns: JSON.parse(JSON.stringify(INITIAL_RETURNS)),
      suppliers: JSON.parse(JSON.stringify(INITIAL_SUPPLIERS)),
      companies: JSON.parse(JSON.stringify(INITIAL_COMPANIES)),
      delegates: JSON.parse(JSON.stringify(INITIAL_DELEGATES)),
      purchaseInvoices: [],
      stockOutInvoices: [],
      paymentVouchers: [],
      inventoryAudits: [],
      storeName: 'مخازن Hesabi',
      currency: 'ج.م',
      updatedAt: new Date().toISOString(),
    };
    saveDatabaseSync(dbCache);
  },

  // Import JSON backup
  importBackup(backupData: any): boolean {
    if (
      backupData &&
      Array.isArray(backupData.products) &&
      Array.isArray(backupData.movements)
    ) {
      dbCache = {
        products: backupData.products,
        movements: backupData.movements,
        returns: Array.isArray(backupData.returns) ? backupData.returns : [],
        suppliers: Array.isArray(backupData.suppliers) ? backupData.suppliers : [],
        companies: Array.isArray(backupData.companies) ? backupData.companies : [],
        delegates: Array.isArray(backupData.delegates) ? backupData.delegates : [],
        purchaseInvoices: Array.isArray(backupData.purchaseInvoices) ? backupData.purchaseInvoices : [],
        stockOutInvoices: Array.isArray(backupData.stockOutInvoices) ? backupData.stockOutInvoices : [],
        paymentVouchers: Array.isArray(backupData.paymentVouchers) ? backupData.paymentVouchers : [],
        inventoryAudits: Array.isArray(backupData.inventoryAudits) ? backupData.inventoryAudits : [],
        auditLogs: Array.isArray(backupData.auditLogs) ? backupData.auditLogs : [],
        financialEntries: Array.isArray(backupData.financialEntries) ? backupData.financialEntries : [],
        expiryAlertDays: Number.isFinite(Number(backupData.expiryAlertDays))
          ? Math.max(60, Number(backupData.expiryAlertDays))
          : 60,
        storeName: backupData.storeName || 'مخازن Hesabi',
        currency: backupData.currency || 'ج.م',
        updatedAt: new Date().toISOString(),
      };
      saveDatabaseSync(dbCache);
      return true;
    }
    return false;
  },

  // Delegates (المناديب)
  getDelegates(): SalesDelegate[] {
    const db = loadDatabase();
    return Array.isArray(db.delegates) ? db.delegates : [];
  },

  getDelegateById(id: string): SalesDelegate | undefined {
    return this.getDelegates().find(d => d.id === id);
  },

  createDelegate(data: Partial<SalesDelegate>): { success: boolean; delegate?: SalesDelegate; error?: string } {
    const db = loadDatabase();
    if (!data.name?.trim()) return { success: false, error: 'اسم المندوب مطلوب' };
    if (!data.phone?.trim()) return { success: false, error: 'رقم هاتف المندوب مطلوب' };

    const newDelegate: SalesDelegate = {
      id: generateUniqueEntityId('DEL'),
      name: data.name.trim(),
      phone: data.phone.trim(),
      companyName: data.companyName?.trim() || 'شركة توريد عامة',
      companyId: data.companyId,
      route: data.route?.trim(),
      vehiclePlate: data.vehiclePlate?.trim(),
      notes: data.notes?.trim(),
      active: data.active !== undefined ? data.active : true,
      createdAt: new Date().toISOString(),
    };

    if (!Array.isArray(db.delegates)) db.delegates = [];
    db.delegates.unshift(newDelegate);
    db.updatedAt = new Date().toISOString();
    persistDatabaseAsync();
    return { success: true, delegate: newDelegate };
  },

  updateDelegate(id: string, updates: Partial<SalesDelegate>): { success: boolean; delegate?: SalesDelegate; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.delegates)) db.delegates = [];
    const index = db.delegates.findIndex(d => d.id === id);
    if (index === -1) return { success: false, error: 'المندوب غير موجود' };

    const updated: SalesDelegate = {
      ...db.delegates[index],
      ...updates,
    };
    db.delegates[index] = updated;
    db.updatedAt = new Date().toISOString();
    persistDatabaseAsync();
    return { success: true, delegate: updated };
  },

  deleteDelegate(id: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.delegates)) return { success: false, error: 'سجل المناديب فارغ' };
    const index = db.delegates.findIndex(d => d.id === id);
    if (index === -1) return { success: false, error: 'المندوب غير موجود' };

    db.delegates.splice(index, 1);
    db.updatedAt = new Date().toISOString();
    persistDatabaseAsync();
    return { success: true };
  },

  // Purchase Invoices (فواتير التوريد متعددة الأصناف والخصومات)
  getPurchaseInvoices(): PurchaseInvoice[] {
    const db = loadDatabase();
    const invoices = Array.isArray(db.purchaseInvoices) ? db.purchaseInvoices : [];
    invoices.forEach(syncInvoiceReturnFields);
    return invoices;
  },

  getEligibleSupplierReturnInvoices(searchQuery?: string): PurchaseInvoice[] {
    const invoices = this.getPurchaseInvoices();
    const q = searchQuery?.trim().toLowerCase();
    return invoices.filter(inv => {
      if (inv.status === 'pending' || (inv as any).status === 'cancelled' || (inv as any).status === 'reversed') return false;
      syncInvoiceReturnFields(inv);
      if (inv.isFullyReturned || (inv.remainingReturnablePieces ?? 0) <= 0) return false;
      if (q) {
        const matchNum = inv.invoiceNumber.toLowerCase().includes(q);
        const matchSupplier = inv.supplierName ? inv.supplierName.toLowerCase().includes(q) : false;
        const matchItems = inv.items?.some(it =>
          (it.barcode && it.barcode.toLowerCase().includes(q)) ||
          (it.productName && it.productName.toLowerCase().includes(q))
        );
        if (!matchNum && !matchSupplier && !matchItems) return false;
      }
      return true;
    });
  },

  getPurchaseInvoiceById(id: string): PurchaseInvoice | undefined {
    const inv = this.getPurchaseInvoices().find(inv => inv.id === id || inv.invoiceNumber === id);
    if (!inv || inv.status === 'reversed' || (inv as any).status === 'cancelled') return undefined;
    return inv;
  },

  createPurchaseInvoice(params: {
    operationId?: string;
    invoiceNumber?: string;
    supplierName: string;
    supplierId?: string;
    delegateName?: string;
    delegatePhone?: string;
    delegateId?: string;
    date?: string;
    items: RawPurchaseItemInput[];
    invoiceDiscountType?: 'percentage' | 'fixed';
    invoiceDiscountValue?: number;
    notes?: string;
    paymentStatus?: 'paid' | 'credit' | 'partial';
    paymentMethod?: PaymentMethod;
    paidAmount?: number;
    amountPaid?: number;
    initialPaidAmount?: number;
    allowDuplicateFingerprint?: boolean;
    performedBy: string;
  }): { success: boolean; invoice?: PurchaseInvoice; movements?: StockMovement[]; error?: string } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };

    if (!params.items || !Array.isArray(params.items) || params.items.length === 0) {
      return abort('يجب إضافة صنف واحد على الأقل في الفاتورة');
    }

    if (!validPurchaseInputs(params.items,params.invoiceDiscountValue)) return abort('الكميات يجب أن تكون أعداداً صحيحة والأسعار والخصومات أرقاماً غير سالبة');

    if (!params.supplierName?.trim()) {
      return abort('اسم شركة التوريد مطلوب');
    }
    const requestedPaidAmount = params.paidAmount ?? params.amountPaid ?? params.initialPaidAmount;
    if (requestedPaidAmount !== undefined && (!Number.isFinite(Number(requestedPaidAmount)) || Number(requestedPaidAmount) < 0)) {
      return abort('المبلغ المدفوع الآن يجب أن يكون رقماً صحيحاً غير سالب');
    }

    if (params.invoiceNumber?.trim()) {
      const trimmedNum = params.invoiceNumber.trim();
      const duplicate = (db.purchaseInvoices || []).find(
        inv => inv.invoiceNumber.trim().toLowerCase() === trimmedNum.toLowerCase() &&
          ((params.supplierId && inv.supplierId && inv.supplierId === params.supplierId) ||
            inv.supplierName.trim().toLowerCase() === params.supplierName.trim().toLowerCase())
      );
      if (duplicate) {
        return abort(`تحذير منع الخسائر: رقم فاتورة التوريد «${trimmedNum}» مسجل مسبقاً بالفعل لهذا المورد بتاريخ ${duplicate.date?.slice(0, 10)} وقيمتها ${duplicate.netTotal} ج! لا يمكن إضافتها مرتين.`);
      }
    }

    const invoiceNum = params.invoiceNumber?.trim() || generateInvoiceNumber('INV-REC');
    const invoiceDate = params.date || new Date().toISOString();
    const fingerprint = transactionFingerprint([
      'purchase',
      params.supplierId || params.supplierName,
      invoiceDate.slice(0, 10),
      params.items.map(item => ({
        productId: item.productId,
        productName: item.productName,
        cartons: item.cartons,
        pieces: item.pieces ?? item.quantity,
        piecesPerCarton: item.piecesPerCarton ?? item.unitsPerCarton,
        unitCost: item.originalUnitPrice ?? item.unitCost,
        cartonPrice: item.cartonPrice,
        discountType: item.discountType,
        discountValue: item.discountValue ?? item.discountPercentage,
      })),
      params.invoiceDiscountType,
      params.invoiceDiscountValue,
    ]);
    if (!params.allowDuplicateFingerprint) {
      const recentDuplicate = (db.purchaseInvoices || []).find(inv =>
        inv.transactionFingerprint === fingerprint &&
        Math.abs(Date.now() - new Date(inv.createdAt || inv.date).getTime()) <= 24 * 60 * 60 * 1000
      );
      if (recentDuplicate) {
        return abort(`تنبيه خطير: توجد فاتورة مطابقة محفوظة بالفعل برقم ${recentDuplicate.invoiceNumber}. تم إيقاف التكرار لحماية الحسابات.`);
      }
    }
    const invoiceId = generateUniqueEntityId('PINV');
    const createdMovements: StockMovement[] = [];
    const calculatedItems: PurchaseInvoiceItem[] = [];

    try {
    for (let i = 0; i < params.items.length; i++) {
      const rawItem = params.items[i];
      const requestedPack = rawItem.piecesPerCarton ?? rawItem.unitsPerCarton;
      if (requestedPack !== undefined && (!Number.isSafeInteger(Number(requestedPack)) || Number(requestedPack) < 1)) {
        return abort(`عدد القطع داخل الكرتونة في البند رقم (${i + 1}) يجب أن يكون رقماً صحيحاً لا يقل عن 1`);
      }
      if (rawItem.quantityMode === 'cartons' && rawItem.pieces !== undefined && requestedPack !== undefined) {
        const converted = Math.floor(Number(rawItem.cartons) || 0) * Number(requestedPack);
        if (converted !== Math.floor(Number(rawItem.pieces) || 0)) {
          return abort(`عدم تطابق تحويل الكرتونة/القطعة في البند رقم (${i + 1}). الإجمالي الصحيح هو ${converted} قطعة.`);
        }
      }
      let figures = resolvePurchaseFigures(rawItem);
      let product = db.products.find(p => p.id === rawItem.productId);

      // Lookup by barcode if rawItem.barcode is provided and product not matched yet
      if (!product && rawItem.barcode?.trim()) {
        const trimmedBarcode = rawItem.barcode.trim();
        product = db.products.find(
          p =>
            p.barcode === trimmedBarcode ||
            p.code?.toLowerCase() === trimmedBarcode.toLowerCase() ||
            (Array.isArray(p.additionalBarcodes) && p.additionalBarcodes.includes(trimmedBarcode))
        );
      }

      // Inline On-the-Fly Product Creation: If item doesn't exist by ID, check by name or create it
      if (!product && rawItem.productName?.trim()) {
        const trimmedName = rawItem.productName.trim();
        const existingByName = db.products.find(
          p => p.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
               (p.brand === params.supplierName || p.supplierName === params.supplierName || (params.supplierId && p.supplierId === params.supplierId))
        );
        if (existingByName) {
          product = existingByName;
        } else {
          const piecesPerCarton = Math.max(1, figures.piecesPerCarton || 1);
          const origUnitP = figures.unitCost;
          const saleP = rawItem.salePrice ?? 0;
          const randSuffix = crypto.randomBytes(2).toString('hex');
          const newCode = `PRD-${Date.now().toString().slice(-6)}-${randSuffix}`;
          const newBarcode = rawItem.barcode?.trim() || `622${Date.now().toString().slice(-8)}${i + 1}`;

          product = {
            id: generateUniqueEntityId('PRD'),
            code: newCode,
            barcode: newBarcode,
            name: trimmedName,
            brand: params.supplierName.trim(),
            category: 'عام',
            unit: 'قطعة',
            inventoryBaseUnit: 'قطعة',
            purchaseUnit: figures.quantityMode === 'cartons' ? 'كرتونة' : 'قطعة',
            sellingUnit: 'قطعة',
            piecesPerCarton,
            quantity: 0,
            damagedQuantity: 0,
            minStockLimit: 10,
            reorderPoint: 10,
            costPrice: origUnitP,
            salePrice: saleP,
            location: 'المستودع الرئيسي',
            supplierId: params.supplierId,
            supplierName: params.supplierName.trim(),
            status: 'out_of_stock',
            createdAt: invoiceDate,
            updatedAt: invoiceDate,
          };
          db.products.push(product);
        }
      }

      if (product?.isArchived) {
        return abort(`الصنف «${product.name}» موقوف. أعد تفعيله قبل إضافته إلى فاتورة استلام جديدة.`);
      }

      if (!product) {
        return abort(`الصنف المحدد بالبند رقم (${i + 1}) غير موجود بالنظام، يرجى كتابة اسم الصنف`);
      }

      if (rawItem.barcode?.trim()) {
        const trimmedBarcode = rawItem.barcode.trim();
        if (!product.barcode || (product.barcode.startsWith('622') && product.barcode.length > 15)) {
          product.barcode = trimmedBarcode;
          product.updatedAt = invoiceDate;
        } else if (product.barcode !== trimmedBarcode) {
          if (!Array.isArray(product.additionalBarcodes)) {
            product.additionalBarcodes = [];
          }
          if (!product.additionalBarcodes.includes(trimmedBarcode)) {
            product.additionalBarcodes.push(trimmedBarcode);
            product.updatedAt = invoiceDate;
          }
        }
      }

      // If the client omitted a unit price but the product has a cost, use it.
      if (figures.totalUnits > 0 && figures.unitCost <= 0) {
        figures = resolvePurchaseFigures({
          ...rawItem,
          originalUnitPrice: product.costPrice,
        });
      }

      const existingLot=product.batches?.find(batch=>batch.batchNumber===rawItem.batchNumber);
      if(existingLot?.expiryDate && rawItem.expiryDate && existingLot.expiryDate!==rawItem.expiryDate)return abort('تاريخ الصلاحية يتعارض مع التشغيلة الموجودة');
      // Remember the carton pack size entered for this receipt, so the next
      // purchase line does not have to guess how many pieces a carton holds.
      if (figures.quantityMode === 'cartons' && figures.piecesPerCarton > 0) {
        if (product.piecesPerCarton !== figures.piecesPerCarton) {
          product.piecesPerCarton = figures.piecesPerCarton;
          product.updatedAt = invoiceDate;
        }
        product.purchaseUnit = 'كرتونة';
      }

      if (rawItem.catalogSalePrice !== undefined) {
        product.salePrice = round2(rawItem.catalogSalePrice);
        product.saleCartonPrice = round2(product.salePrice * Math.max(1, product.piecesPerCarton || 1));
        product.updatedAt = invoiceDate;
      }

      if (figures.totalUnits <= 0) {
        return abort(
          figures.autoFellBackToPieces
            ? `بيانات الكرتونة للصنف «${product.name}» غير مكتملة، ويرجى إدخال الكمية بالقطع`
            : `الكمية المستلمة للصنف «${product.name}» يجب أن تكون أكبر من الصفر`
        );
      }

      const pieces = figures.totalUnits;
      const unitCost = figures.netUnitPrice;

      const calculatedItem: PurchaseInvoiceItem = {
        id: generateUniqueEntityId('ITM'),
        productId: product.id,
        productName: product.name,
        productCode: product.code,
        barcode: product.barcode || '',
        unit: product.unit || 'قطعة',
        quantityMode: figures.quantityMode,
        cartons: figures.cartons,
        pieces,
        quantity: pieces,
        piecesPerCarton: figures.piecesPerCarton,
        cartonPrice: figures.cartonPrice,
        unitCost,
        originalUnitPrice: figures.originalUnitPrice,
        subtotalGross: figures.grossTotal,
        discountType: figures.discountType,
        discountValue: figures.discountValue,
        discountPercentage: figures.discountPercentage,
        discountCode: rawItem.discountCode?.trim(),
        discountAmount: figures.discountAmount,
        subtotalNet: figures.subtotalNet,
        netUnitPrice: figures.netUnitPrice,
        expiryDate: rawItem.expiryDate || product.expiryDate,
        batchNumber: rawItem.batchNumber?.trim() || product.batchNumber,
        notes: rawItem.notes?.trim(),
        returnedQuantity: 0,
        supplierName: params.supplierName.trim(),
        supplierId: params.supplierId,
        purchaseInvoiceId: invoiceId,
        purchaseInvoiceNumber: invoiceNum,
        purchaseDate: invoiceDate,
      };
      calculatedItems.push(calculatedItem);

      // Update product inventory
      if (rawItem.batchNumber) reconcileOpeningBatch(product,true);
      const previousStock = product.quantity;
      const newStock = previousStock + pieces;
      // Calculate Weighted Average Cost (WAC) according to Section 2.2
      const prevCost = product.costPrice;
      const updatedWac = previousStock > 0
        ? Math.round(((previousStock * prevCost) + (pieces * unitCost)) / (previousStock + pieces) * 10000) / 10000
        : unitCost;
      product.quantity = newStock;
      product.costPrice = updatedWac;
      if (rawItem.expiryDate) product.expiryDate = rawItem.expiryDate;
      if (rawItem.batchNumber) {
        const bNum = rawItem.batchNumber.trim();
        product.batchNumber = bNum;
        product.batches = product.batches || [];
        const existingBatch = product.batches.find(b => b.batchNumber === bNum);
        if (existingBatch) {
          existingBatch.remainingQuantity += pieces;
          existingBatch.receivedQuantity += pieces;
          existingBatch.unitCost = unitCost;
          if (rawItem.expiryDate) existingBatch.expiryDate = rawItem.expiryDate;
        } else {
          product.batches.unshift({
            id: generateUniqueEntityId('BATCH'),
            productId: product.id,
            batchNumber: bNum,
            expiryDate: rawItem.expiryDate,
            supplierId: params.supplierId,
            supplierName: params.supplierName.trim(),
            purchaseInvoiceId: invoiceId,
            purchaseInvoiceNumber: invoiceNum,
            receivedQuantity: pieces,
            remainingQuantity: pieces,
            unitCost,
            status: 'active',
            createdAt: invoiceDate || new Date().toISOString(),
          });
        }
      }
      product.status = determineStockStatus(newStock, product.minStockLimit);
      product.updatedAt = new Date().toISOString();

      // Create stock movement
      const movement: StockMovement = {
        id: generateUniqueEntityId('MOV'),
        type: 'stock_in',
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode || '',
        quantity: pieces,
        previousStock,
        newStock,
        unitCost,
        reference: invoiceNum,
        party: params.delegateName ? `${params.supplierName} (المندوب: ${params.delegateName})` : params.supplierName,
        batchNumber: calculatedItem.batchNumber,
        notes: calculatedItem.discountAmount > 0
          ? `فاتورة توريد مع خصم صنف: ${calculatedItem.discountAmount} ج.م (${calculatedItem.discountPercentage}%)`
          : 'فاتورة استلام وتوريد بضاعة للمستودع',
        performedBy: params.performedBy,
        timestamp: invoiceDate,
      };

      db.movements.unshift(movement);
      createdMovements.push(movement);
    }
    } catch (err) {
      restoreDatabase(db, snapshot);
      throw err;
    }

    const normalizedPurchaseInvoiceDiscountType: 'percentage' | 'fixed' =
      String(params.invoiceDiscountType || 'percentage').toLowerCase().startsWith('p')
        ? 'percentage'
        : 'fixed';

    // Calculate totals
    const invoiceTotals = calculateInvoiceTotals(
      calculatedItems,
      normalizedPurchaseInvoiceDiscountType,
      params.invoiceDiscountValue || 0
    );

    // Lock every historical line to its true net cost after the invoice-level
    // discount. This is also the rate used by WAC and future supplier returns.
    const purchaseInvoiceShares = allocateDiscountProRata(
      calculatedItems.map(item => item.subtotalNet),
      invoiceTotals.invoiceDiscountAmount
    );
    const discountByProduct = new Map<string, number>();
    calculatedItems.forEach((item, index) => {
      const beforeInvoiceDiscount = item.subtotalNet;
      const distributed = purchaseInvoiceShares[index] || 0;
      const finalLine = round2(Math.max(0, beforeInvoiceDiscount - distributed));
      const finalUnit = item.pieces > 0
        ? Math.round((finalLine / item.pieces) * 10000) / 10000
        : 0;
      item.lineNetBeforeInvoiceDiscount = beforeInvoiceDiscount;
      item.distributedInvoiceDiscountAmount = distributed;
      item.subtotalNet = finalLine;
      item.finalNetLineTotal = finalLine;
      item.netUnitPrice = finalUnit;
      item.unitCost = finalUnit;
      discountByProduct.set(
        item.productId,
        (discountByProduct.get(item.productId) || 0) + decimalToCents(distributed)
      );
      if (createdMovements[index]) createdMovements[index].unitCost = finalUnit;

      const product = db.products.find(p => p.id === item.productId);
      const batch = product?.batches?.find(b =>
        b.purchaseInvoiceId === invoiceId &&
        (!item.batchNumber || b.batchNumber === item.batchNumber)
      );
      if (batch) batch.unitCost = finalUnit;
    });
    for (const [productId, discountCents] of discountByProduct) {
      const product = db.products.find(p => p.id === productId);
      if (!product || product.quantity <= 0 || discountCents <= 0) continue;
      const currentValueCents = decimalToCents(product.costPrice) * product.quantity;
      product.costPrice = centsToMoney(
        Math.max(0, Math.round((currentValueCents - discountCents) / product.quantity))
      );
      product.purchaseCartonPrice = round2(product.costPrice * Math.max(1, product.piecesPerCarton));
    }

    const now = new Date().toISOString();
    const isLegacyImplicitPaid = params.paymentStatus === undefined && params.paidAmount === undefined && params.amountPaid === undefined && params.initialPaidAmount === undefined && params.paymentMethod === undefined;
    const payment = isLegacyImplicitPaid
      ? {
          initialPaidAmount: undefined,
          amountPaid: undefined,
          remainingAmount: undefined,
          paymentStatus: 'paid' as const,
          paymentMethod: undefined,
        }
      : resolveInitialPayment(invoiceTotals.netTotal, params);
    const invoice: PurchaseInvoice = {
      id: invoiceId,
      invoiceNumber: invoiceNum,
      supplierName: params.supplierName.trim(),
      supplierId: params.supplierId,
      delegateName: params.delegateName?.trim(),
      delegatePhone: params.delegatePhone?.trim(),
      delegateId: params.delegateId,
      date: invoiceDate,
      items: calculatedItems,
      itemsCount: calculatedItems.length,
      totalPieces: invoiceTotals.totalPieces,
      totalGross: invoiceTotals.totalGross,
      totalItemsDiscount: invoiceTotals.totalItemsDiscount,
      invoiceDiscountType: normalizedPurchaseInvoiceDiscountType,
      invoiceDiscountValue: params.invoiceDiscountValue || 0,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      totalDiscounts: invoiceTotals.totalDiscounts,
      netTotal: invoiceTotals.netTotal,
      adjustedNetTotal: invoiceTotals.netTotal,
      returnedAmount: 0,
      status: 'confirmed',
      ...payment,
      linkedPaymentVoucherIds: [],
      transactionFingerprint: fingerprint,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      createdAt: now,
    };

    if (!Array.isArray(db.purchaseInvoices)) {
      db.purchaseInvoices = [];
    }
    db.purchaseInvoices.unshift(invoice);

    // Synchronize supplier totalSuppliedCount counter
    if (Array.isArray(db.suppliers)) {
      const supp = db.suppliers.find(
        s => (params.supplierId && s.id === params.supplierId) || s.name.trim().toLowerCase() === params.supplierName.trim().toLowerCase()
      );
      if (supp) {
        supp.totalSuppliedCount = (supp.totalSuppliedCount || 0) + 1;
      }
    }
    db.updatedAt = now;

    // Record audit log
    this.recordAuditLog(
      'INVOICE_PURCHASE_CREATED',
      'PurchaseInvoice',
      invoice.id,
      params.performedBy,
      `تسجيل فاتورة توريد متعددة الأصناف رقم ${invoice.invoiceNumber} بقيمة إجمالية ${invoice.totalGross} ج.م وخصم إجمالي ${invoice.totalDiscounts} ج.م وصافي ${invoice.netTotal} ج.م`
    );

    persistDatabaseAsync();
    return { success: true, invoice, movements: createdMovements };
  },

  deleteStockOutInvoice(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.stockOutInvoices)) return { success: false, error: 'سجل فواتير الصرف فارغ' };
    const index = db.stockOutInvoices.findIndex(inv => inv.id === id || inv.invoiceNumber === id);
    if (index === -1) return { success: false, error: 'فاتورة الصرف والتوزيع غير موجودة' };

    const inv = db.stockOutInvoices[index];
    if (inv.status === 'reversed' || inv.status === 'cancelled') {
      return { success: false, error: 'تم عكس فاتورة المبيعات مسبقاً ولا يمكن تطبيق العكس مرتين' };
    }
    if (getInvoicePaymentSnapshot(inv).amountPaid > 0 || getInvoicePaymentSnapshot(inv).paymentDataIncomplete) {
      return { success: false, error: 'لا تحذف سجلاً مدفوعاً؛ سجل المرتجع والاسترداد الفعلي للحفاظ على الخزينة' };
    }
    if (db.returns.some(ret => ret.originalInvoiceId === inv.id || ret.originalInvoiceId === inv.invoiceNumber)) {
      return { success: false, error: 'لا يمكن حذف فاتورة لها مرتجعات مرتبطة. ألغِ المرتجعات أولاً للحفاظ على أثر المخزون.' };
    }
    if ((db.paymentVouchers || []).some(voucher => voucher.allocations?.some(allocation => allocation.invoiceId === inv.id))) {
      return { success: false, error: 'لا يمكن حذف فاتورة لها فواتير تحصيل مرتبطة. يجب الحفاظ على سجل المراجعة المالي.' };
    }
    if (db.financialEntries?.some(entry => entry.invoiceId === inv.id)) {
      return { success: false, error: 'الفاتورة مرتبطة بقيود مالية ولا يمكن عكسها' };
    }
    // Controlled reversal: preserve the posted document and add opposite ledger movements.
    const reversedAt = new Date().toISOString();
    const reversalReference = `REV-${inv.invoiceNumber}`;
    for (const item of inv.items) {
      const product = db.products.find(p => p.id === item.productId);
      if (product) {
        const restoredQuantity = item.pieces || item.quantity || 0;
        const previousStock = product.quantity;
        product.quantity += restoredQuantity;
        if (product.batches?.length) {
          let restoredFromAllocations = 0;
          for (const allocation of item.batchAllocations || []) {
            const batch = product.batches.find(candidate => candidate.id === allocation.batchId);
            if (!batch) continue;
            batch.remainingQuantity += allocation.quantity;
            restoredFromAllocations += allocation.quantity;
            if (batch.status === 'depleted') batch.status = 'active';
          }
          if (restoredFromAllocations === 0) {
            const batch = product.batches.find(candidate =>
              candidate.id === item.batchNumber || candidate.batchNumber === item.batchNumber
            );
            if (batch) {
              batch.remainingQuantity += restoredQuantity;
              if (batch.status === 'depleted') batch.status = 'active';
            } else {
              reconcileOpeningBatch(product, true);
            }
          }
        }
        product.status = determineStockStatus(product.quantity, product.minStockLimit);
        product.updatedAt = reversedAt;
        db.movements.unshift({
          id: generateUniqueEntityId('MOV-REV'),
          type: 'adjustment',
          productId: product.id,
          productCode: product.code,
          productName: product.name,
          barcode: product.barcode,
          quantity: restoredQuantity,
          quantityIn: restoredQuantity,
          quantityOut: 0,
          previousStock,
          newStock: product.quantity,
          unitCost: item.unitCostAtSale || product.costPrice,
          totalCost: round2(restoredQuantity * (item.unitCostAtSale || product.costPrice || 0)),
          documentType: 'sales_invoice',
          documentId: inv.id,
          documentNumber: inv.invoiceNumber,
          baseQuantity: restoredQuantity,
          reversalReference: inv.id,
          reference: reversalReference,
          party: inv.customerName,
          batchNumber: item.batchNumber,
          notes: `عكس ${inv.invoiceNumber} مع الحفاظ على المستند الأصلي`,
          performedBy: performedBy || 'مدير النظام',
          timestamp: reversedAt,
        });
      }
    }

    inv.status = 'reversed';
    inv.reversedAt = reversedAt;
    inv.reversedBy = performedBy || 'مدير النظام';
    inv.reversalReference = reversalReference;
    db.movements = db.movements.filter(movement => movement.reference !== inv.invoiceNumber && movement.reference !== inv.id);
    db.updatedAt = reversedAt;

    this.recordAuditLog(
      'INVOICE_STOCK_OUT_REVERSED',
      'StockOutInvoice',
      inv.id,
      performedBy || 'مدير النظام',
      `عكس فاتورة المبيعات رقم ${inv.invoiceNumber} وإعادة ${inv.totalPieces} قطعة للمخزون مع الاحتفاظ بالمستند الأصلي`
    );

    persistDatabaseAsync();
    return { success: true };
  },

  deleteReturn(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.returns)) return { success: false, error: 'سجل المرتجعات فارغ' };
    const index = db.returns.findIndex(r => r.id === id);
    if (index === -1) return { success: false, error: 'سجل المرتجع غير موجود' };

    const ret = db.returns[index];
    if (ret.status === 'reversed' || ret.status === 'cancelled') {
      return { success: false, error: 'تم عكس المرتجع مسبقاً ولا يمكن تطبيق العكس مرتين' };
    }
    const product = db.products.find(p => p.id === ret.productId);
    const previousStock = product?.quantity;
    if (product) {
      if (ret.direction === 'customer') {
        if (ret.disposition === 'resaleable') {
          product.quantity = Math.max(0, product.quantity - ret.quantity);
          deductFromTrackedBatches(product, ret.quantity, ret.batchNumber);
        } else if (ret.disposition === 'damaged') {
          product.damagedQuantity = Math.max(0, (product.damagedQuantity || 0) - ret.quantity);
        }
      } else if (ret.direction === 'supplier') {
        if (ret.disposition === 'damaged') {
          product.damagedQuantity = (product.damagedQuantity || 0) + ret.quantity;
        } else {
          product.quantity += ret.quantity;
          if (product.batches?.length) {
            const batch = product.batches.find(candidate =>
              candidate.id === ret.batchNumber || candidate.batchNumber === ret.batchNumber
            );
            if (batch) {
              batch.remainingQuantity += ret.quantity;
              if (batch.status === 'depleted') batch.status = 'active';
            } else {
              reconcileOpeningBatch(product, true);
            }
          }
        }
      }
      product.status = determineStockStatus(product.quantity, product.minStockLimit);
      product.updatedAt = new Date().toISOString();
    }

    if (ret.originalInvoiceId) {
      const invoice = ret.direction === 'customer'
        ? db.stockOutInvoices.find(inv => inv.id === ret.originalInvoiceId || inv.invoiceNumber === ret.originalInvoiceId)
        : db.purchaseInvoices.find(inv => inv.id === ret.originalInvoiceId || inv.invoiceNumber === ret.originalInvoiceId);
      if (invoice) {
        const item = invoice.items.find(candidate =>
          (ret.originalItemId && candidate.id === ret.originalItemId) || candidate.productId === ret.productId
        );
        if (item) item.returnedQuantity = Math.max(0, (item.returnedQuantity || 0) - ret.quantity);
        invoice.returnedAmount = round2(Math.max(0, (invoice.returnedAmount || 0) - (ret.totalRefundAmount || 0)));
        const baseTotal = 'finalTotal' in invoice ? invoice.finalTotal : invoice.netTotal;
        invoice.adjustedNetTotal = round2(Math.max(0, baseTotal - invoice.returnedAmount));
        if ((ret.cashSettlementAmount || 0) > 0) {
          invoice.amountPaid = round2(getInvoicePaymentSnapshot(invoice).amountPaid + (ret.cashSettlementAmount || 0));
        }
        if ('customerName' in invoice && ret.direction === 'customer') {
          invoice.profitAdjustmentAmount = round2((invoice.profitAdjustmentAmount || 0) - (ret.profitAdjustmentAmount || 0));
          invoice.adjustedProfit = round2((invoice.grossProfit || 0) + invoice.profitAdjustmentAmount);
        }
        syncInvoicePaymentFields(invoice);
        syncInvoiceReturnFields(invoice);
      }
    }

    const reversedAt = new Date().toISOString();
    if (product && previousStock !== undefined) {
      const delta = product.quantity - previousStock;
      db.movements.unshift({
        id: generateUniqueEntityId('MOV-REV'),
        type: 'adjustment',
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode,
        quantity: Math.abs(delta) || ret.quantity,
        quantityIn: delta > 0 ? delta : 0,
        quantityOut: delta < 0 ? Math.abs(delta) : 0,
        previousStock,
        newStock: product.quantity,
        unitCost: ret.costUnitRate || product.costPrice,
        totalCost: round2(ret.quantity * (ret.costUnitRate || product.costPrice || 0)),
        documentType: ret.direction === 'customer' ? 'sales_return' : 'purchase_return',
        documentId: ret.id,
        documentNumber: ret.id,
        baseQuantity: ret.quantity,
        reversalReference: ret.id,
        reference: `REV-${ret.id}`,
        party: ret.party,
        batchNumber: ret.batchNumber,
        notes: `عكس المرتجع ${ret.id} مع الحفاظ على السجل الأصلي`,
        performedBy: performedBy || 'مدير النظام',
        timestamp: reversedAt,
      });
    }

    db.returns.splice(index, 1);
    db.updatedAt = reversedAt;

    this.recordAuditLog(
      'RETURN_DELETED',
      'InventoryReturn',
      ret.id,
      performedBy || 'مدير النظام',
      `حذف إذن المرتجع رقم ${ret.id} وإلغاء أثره المخزني`
    );

    persistDatabaseAsync();
    return { success: true };
  },

  updatePurchaseInvoice(id: string, updates: any, performedBy?: string): { success: boolean; invoice?: PurchaseInvoice; error?: string } {
    if(Object.keys(updates).every(key=>key==='notes')){const result=this.updateDocumentNotes('purchase',id,updates.notes,performedBy || 'النظام');return {...result,invoice:result.success?this.getPurchaseInvoiceById(id):undefined};}
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };

    if (!Array.isArray(db.purchaseInvoices)) return abort('سجل الفواتير فارغ');
    const index = db.purchaseInvoices.findIndex(inv => inv.id === id || inv.invoiceNumber === id);
    if (index === -1) return abort('الفاتورة غير موجودة');

    if (updates.items && (!Array.isArray(updates.items) || !validPurchaseInputs(updates.items,updates.invoiceDiscountValue))) return abort('بيانات الأصناف أو الأسعار غير صالحة');
    const oldInv = db.purchaseInvoices[index];
    if (db.returns.some(ret => ret.originalInvoiceId === oldInv.id || ret.originalInvoiceId === oldInv.invoiceNumber)) {
      return abort('لا يمكن تعديل فاتورة بعد تسجيل مرتجع عليها. أنشئ فاتورة تصحيح مستقلة للحفاظ على سجل المراجعة.');
    }
    if ((db.paymentVouchers || []).some(voucher => voucher.allocations?.some(allocation => allocation.invoiceId === oldInv.id))) {
      return abort('لا يمكن تعديل فاتورة بعد ربط فواتير سداد بها. أنشئ تسوية مستقلة للحفاظ على السجل المالي.');
    }
    const invoiceNum = updates.invoiceNumber?.trim() || oldInv.invoiceNumber;
    const invoiceDate = updates.date || oldInv.date;

    let newItems = oldInv.items;
    if (Array.isArray(updates.items) && updates.items.length > 0) {
      try {
        const preparedItems: Array<{
          raw: RawPurchaseItemInput;
          figures: ReturnType<typeof resolvePurchaseFigures>;
          product: Product;
        }> = [];

        // 1) Resolve/validate every row before touching any stock.
        for (let i = 0; i < updates.items.length; i++) {
          const rawItem = updates.items[i] as RawPurchaseItemInput;
          const requestedPack = rawItem.piecesPerCarton ?? rawItem.unitsPerCarton;
          if (requestedPack !== undefined && (!Number.isSafeInteger(Number(requestedPack)) || Number(requestedPack) < 1)) {
            return abort(`عدد القطع داخل الكرتونة في البند رقم (${i + 1}) يجب أن يكون رقماً صحيحاً لا يقل عن 1`);
          }
          if (rawItem.quantityMode === 'cartons' && rawItem.pieces !== undefined && requestedPack !== undefined) {
            const converted = Math.floor(Number(rawItem.cartons) || 0) * Number(requestedPack);
            if (converted !== Math.floor(Number(rawItem.pieces) || 0)) {
              return abort(`عدم تطابق تحويل الكرتونة/القطعة في البند رقم (${i + 1}). الإجمالي الصحيح هو ${converted} قطعة.`);
            }
          }
          const oldItem =
            oldInv.items.find(oi => oi.id && rawItem.id && oi.id === rawItem.id) ||
            (oldInv.items[i] && oldInv.items[i].productId === rawItem.productId
              ? oldInv.items[i]
              : undefined);

          let figures = resolvePurchaseFigures(rawItem, oldItem);
          let product = db.products.find(p => p.id === rawItem.productId);

      // Lookup by barcode if rawItem.barcode is provided and product not matched yet
      if (!product && rawItem.barcode?.trim()) {
        const trimmedBarcode = rawItem.barcode.trim();
        product = db.products.find(
          p =>
            p.barcode === trimmedBarcode ||
            p.code?.toLowerCase() === trimmedBarcode.toLowerCase() ||
            (Array.isArray(p.additionalBarcodes) && p.additionalBarcodes.includes(trimmedBarcode))
        );
      }

          if (!product && rawItem.productName?.trim()) {
            const trimmedName = rawItem.productName.trim();
            product = db.products.find(
              p => p.name.trim().toLowerCase() === trimmedName.toLowerCase()
            );
            if (!product) {
              const randSuffix = crypto.randomBytes(2).toString('hex');
              product = {
                id: generateUniqueEntityId('PROD'),
                code: `SKU-${Date.now().toString().slice(-6)}-${randSuffix}`,
                barcode: rawItem.barcode?.trim() || `${Date.now()}${i}`,
                name: trimmedName,
                brand: updates.supplierName?.trim() || oldInv.supplierName,
                category: 'عام',
                unit: 'قطعة',
                inventoryBaseUnit: 'قطعة',
                purchaseUnit: figures.quantityMode === 'cartons' ? 'كرتونة' : 'قطعة',
                sellingUnit: 'قطعة',
                piecesPerCarton: Math.max(1, figures.piecesPerCarton || 1),
                quantity: 0,
                minStockLimit: 5,
                costPrice: figures.unitCost,
                salePrice: rawItem.salePrice ?? 0,
                location: 'مستودع رئيسي',
                supplierId: updates.supplierId || oldInv.supplierId,
                supplierName: updates.supplierName?.trim() || oldInv.supplierName,
                status: 'out_of_stock',
                createdAt: invoiceDate,
                updatedAt: invoiceDate,
              };
              db.products.push(product);
            }
          }

          if (!product) {
            return abort(`الصنف المحدد بالبند رقم (${i + 1}) غير موجود بالنظام`);
          }
          if (product.isArchived && !oldItem) {
            return abort(`الصنف «${product.name}» موقوف. أعد تفعيله قبل إضافته إلى الفاتورة.`);
          }

          if (figures.totalUnits > 0 && figures.unitCost <= 0) {
            figures = resolvePurchaseFigures(
              { ...rawItem, originalUnitPrice: product.costPrice },
              oldItem
            );
          }

          if (figures.totalUnits <= 0) {
            return abort(
              figures.autoFellBackToPieces
                ? `بيانات الكرتونة للصنف «${product.name}» غير مكتملة، ويرجى إدخال الكمية بالقطع`
                : `الكمية المستلمة للصنف «${product.name}» يجب أن تكون أكبر من الصفر`
            );
          }

          preparedItems.push({ raw: rawItem, figures, product });
        }

        // 2) Aggregate historical values by product (old vs new).
        type ProductAggregate = { qty: number; valueCents: number; unitCost: number };
        const aggregate = (
          rows: Array<{ productId: string; qty: number; valueCents: number; unitCost: number }>
        ): Map<string, ProductAggregate> => {
          const map = new Map<string, ProductAggregate>();
          for (const row of rows) {
            const prev = map.get(row.productId) || { qty: 0, valueCents: 0, unitCost: 0 };
            map.set(row.productId, {
              qty: prev.qty + row.qty,
              valueCents: prev.valueCents + row.valueCents,
              unitCost: row.unitCost,
            });
          }
          return map;
        };

        const oldTotals = aggregate(
          oldInv.items.map(item => ({
            productId: item.productId,
            qty: getInvoiceItemQuantity(item),
            valueCents: getInvoiceItemValueCents(item),
            unitCost: item.netUnitPrice ?? item.unitCost ?? 0,
          }))
        );
        const newTotals = aggregate(
          preparedItems.map(({ figures, product }) => ({
            productId: product.id,
            qty: figures.totalUnits,
            valueCents: decimalToCents(figures.subtotalNet),
            unitCost: figures.netUnitPrice,
          }))
        );

        // 3) Apply only the net delta per product (never add the same quantity twice).
        const affectedProductIds = new Set<string>([
          ...oldTotals.keys(),
          ...newTotals.keys(),
        ]);

        for (const productId of affectedProductIds) {
          const oldAgg = oldTotals.get(productId) || { qty: 0, valueCents: 0, unitCost: 0 };
          const newAgg = newTotals.get(productId) || { qty: 0, valueCents: 0, unitCost: 0 };
          const deltaQty = newAgg.qty - oldAgg.qty;
          const lastUnitCost = newAgg.unitCost || oldAgg.unitCost || 0;

          applyPurchaseStockDelta(db, {
            productId,
            deltaQty,
            removedValueCents: oldAgg.valueCents,
            addedValueCents: newAgg.valueCents,
            newUnitCost: lastUnitCost,
            reference: invoiceNum,
            party: updates.supplierName?.trim() || oldInv.supplierName,
            performedBy: performedBy || 'مدير النظام',
            timestamp: new Date().toISOString(),
            notes: `تسوية تعديل فاتورة توريد رقم ${invoiceNum} — فرق الكمية ${deltaQty >= 0 ? '+' : ''}${deltaQty}`,
          });
        }

        // 4) Build historical item snapshots (independent from current product settings).
        newItems = preparedItems.map(({ raw, figures, product }, i) => ({
          id: raw.id || generateUniqueEntityId('ITM'),
          productId: product.id,
          productName: product.name,
          productCode: product.code,
          barcode: product.barcode || '',
          unit: product.unit || 'قطعة',
          quantityMode: figures.quantityMode,
          cartons: figures.cartons,
          pieces: figures.totalUnits,
          quantity: figures.totalUnits,
          piecesPerCarton: figures.piecesPerCarton,
          cartonPrice: figures.cartonPrice,
          unitCost: figures.netUnitPrice,
          originalUnitPrice: figures.originalUnitPrice,
          subtotalGross: figures.grossTotal,
          discountType: figures.discountType,
          discountValue: figures.discountValue,
          discountPercentage: figures.discountPercentage,
          discountCode: raw.discountCode,
          discountAmount: figures.discountAmount,
          subtotalNet: figures.subtotalNet,
          netUnitPrice: figures.netUnitPrice,
          expiryDate: raw.expiryDate,
          batchNumber: raw.batchNumber,
          notes: raw.notes,
          returnedQuantity: raw.returnedQuantity || 0,
          supplierName: updates.supplierName?.trim() || oldInv.supplierName,
          supplierId: updates.supplierId || oldInv.supplierId,
          purchaseInvoiceId: oldInv.id,
          purchaseInvoiceNumber: invoiceNum,
          purchaseDate: invoiceDate,
        }));
      } catch (err) {
        restoreDatabase(db, snapshot);
        throw err;
      }
    }

    const normalizedUpdatedDiscountType: 'percentage' | 'fixed' =
      String(updates.invoiceDiscountType || oldInv.invoiceDiscountType || 'percentage').toLowerCase().startsWith('p')
        ? 'percentage'
        : 'fixed';
    const invoiceTotals = calculateInvoiceTotals(
      newItems,
      normalizedUpdatedDiscountType,
      updates.invoiceDiscountValue !== undefined ? updates.invoiceDiscountValue : oldInv.invoiceDiscountValue
    );

    const rebuiltInvoiceItems = Array.isArray(updates.items) && updates.items.length > 0;
    const updateLineBases = newItems.map(item =>
      item.lineNetBeforeInvoiceDiscount ?? round2(item.subtotalNet + (item.distributedInvoiceDiscountAmount || 0))
    );
    const updateInvoiceShares = allocateDiscountProRata(
      updateLineBases,
      invoiceTotals.invoiceDiscountAmount
    );
    const updateDiscountByProduct = new Map<string, number>();
    newItems.forEach((item, itemIndex) => {
      const before = updateLineBases[itemIndex];
      const oldShare = item.distributedInvoiceDiscountAmount || 0;
      const share = updateInvoiceShares[itemIndex] || 0;
      const finalLine = round2(Math.max(0, before - share));
      item.lineNetBeforeInvoiceDiscount = before;
      item.distributedInvoiceDiscountAmount = share;
      item.subtotalNet = finalLine;
      item.finalNetLineTotal = finalLine;
      item.netUnitPrice = item.pieces > 0 ? Math.round((finalLine / item.pieces) * 10000) / 10000 : 0;
      item.unitCost = item.netUnitPrice;
      const costCorrection = rebuiltInvoiceItems ? share : round2(share - oldShare);
      updateDiscountByProduct.set(item.productId, (updateDiscountByProduct.get(item.productId) || 0) + decimalToCents(costCorrection));
    });
    for (const [productId, discountCents] of updateDiscountByProduct) {
      const product = db.products.find(candidate => candidate.id === productId);
      if (!product || product.quantity <= 0 || discountCents === 0) continue;
      const valueCents = decimalToCents(product.costPrice) * product.quantity;
      product.costPrice = centsToMoney(Math.max(0, Math.round((valueCents - discountCents) / product.quantity)));
      product.purchaseCartonPrice = round2(product.costPrice * Math.max(1, product.piecesPerCarton));
    }

    const preservesImplicitLegacyPayment = oldInv.initialPaidAmount === undefined && oldInv.amountPaid === undefined && oldInv.remainingAmount === undefined &&
      updates.paidAmount === undefined && updates.amountPaid === undefined && updates.initialPaidAmount === undefined && updates.paymentMethod === undefined && updates.paymentStatus === undefined;
    const updatedPaid = updates.paidAmount ?? updates.amountPaid ?? updates.initialPaidAmount ?? oldInv.initialPaidAmount ?? oldInv.amountPaid;
    const updatedPayment = preservesImplicitLegacyPayment
      ? {
          initialPaidAmount: undefined,
          amountPaid: undefined,
          remainingAmount: undefined,
          paymentStatus: oldInv.paymentStatus,
          paymentMethod: oldInv.paymentMethod,
        }
      : resolveInitialPayment(invoiceTotals.netTotal, {
          paidAmount: updatedPaid,
          paymentMethod: updates.paymentMethod || oldInv.paymentMethod,
          paymentStatus: updates.paymentStatus || oldInv.paymentStatus,
        });

    const updatedInv: PurchaseInvoice = {
      ...oldInv,
      invoiceNumber: invoiceNum,
      supplierName: updates.supplierName?.trim() || oldInv.supplierName,
      supplierId: updates.supplierId || oldInv.supplierId,
      delegateName: updates.delegateName !== undefined ? updates.delegateName?.trim() : oldInv.delegateName,
      delegatePhone: updates.delegatePhone !== undefined ? updates.delegatePhone?.trim() : oldInv.delegatePhone,
      date: invoiceDate,
      items: newItems,
      itemsCount: newItems.length,
      totalPieces: invoiceTotals.totalPieces,
      totalGross: invoiceTotals.totalGross,
      totalItemsDiscount: invoiceTotals.totalItemsDiscount,
      invoiceDiscountType: normalizedUpdatedDiscountType,
      invoiceDiscountValue: updates.invoiceDiscountValue !== undefined ? updates.invoiceDiscountValue : oldInv.invoiceDiscountValue,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      totalDiscounts: invoiceTotals.totalDiscounts,
      netTotal: invoiceTotals.netTotal,
      adjustedNetTotal: invoiceTotals.netTotal,
      returnedAmount: 0,
      ...updatedPayment,
      linkedPaymentVoucherIds: [],
      notes: updates.notes !== undefined ? updates.notes?.trim() : oldInv.notes,
    };

    if(!preservesImplicitLegacyPayment && updatedPayment.initialPaidAmount!==getInvoicePaymentSnapshot(oldInv).initialPaidAmount)this.recordAuditLog('INVOICE_INITIAL_PAYMENT_CORRECTED','PurchaseInvoice',oldInv.id,performedBy || 'النظام',`تصحيح الدفعة الأصلية من ${getInvoicePaymentSnapshot(oldInv).initialPaidAmount} إلى ${updatedPayment.initialPaidAmount}`);
    db.purchaseInvoices[index] = updatedInv;
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'INVOICE_PURCHASE_UPDATED',
      'PurchaseInvoice',
      updatedInv.id,
      performedBy || 'مدير النظام',
      `تعديل فاتورة التوريد رقم ${updatedInv.invoiceNumber} — إجمالي بعد التعديل: ${updatedInv.netTotal} ج.م`
    );

    persistDatabaseAsync();
    return { success: true, invoice: updatedInv };
  },

  deletePurchaseInvoice(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };

    if (!Array.isArray(db.purchaseInvoices)) return abort('سجل الفواتير فارغ');
    const index = db.purchaseInvoices.findIndex(inv => inv.id === id || inv.invoiceNumber === id);
    if (index === -1) return abort('الفاتورة غير موجودة');

    const inv = db.purchaseInvoices[index];
    if (inv.status === 'reversed' || inv.status === 'cancelled') {
      return abort('تم عكس فاتورة المشتريات مسبقاً ولا يمكن تطبيق العكس مرتين');
    }
    const hasExplicitInitialPayment = inv.initialPaidAmount !== undefined || inv.amountPaid !== undefined || inv.remainingAmount !== undefined;
    if ((hasExplicitInitialPayment && getInvoicePaymentSnapshot(inv).amountPaid > 0) || getInvoicePaymentSnapshot(inv).paymentDataIncomplete) {
      return abort('لا تحذف سجلاً مدفوعاً؛ سجل المرتجع والاسترداد الفعلي للحفاظ على الخزينة');
    }
    if (db.returns.some(ret => ret.originalInvoiceId === inv.id || ret.originalInvoiceId === inv.invoiceNumber)) {
      return abort('لا يمكن حذف فاتورة لها مرتجعات مرتبطة. ألغِ المرتجعات أولاً للحفاظ على أثر المخزون.');
    }
    if ((db.paymentVouchers || []).some(voucher => voucher.allocations?.some(allocation => allocation.invoiceId === inv.id))) {
      return abort('لا يمكن حذف فاتورة لها فواتير سداد مرتبطة. يجب الحفاظ على سجل المراجعة المالي.');
    }
    if (db.financialEntries?.some(entry => entry.invoiceId === inv.id)) {
      return abort('الفاتورة مرتبطة بقيود مالية ولا يمكن عكسها');
    }

    try {
      const totals = new Map<string, { qty: number; valueCents: number }>();
      for (const item of inv.items) {
        const prev = totals.get(item.productId) || { qty: 0, valueCents: 0 };
        totals.set(item.productId, {
          qty: prev.qty + getInvoiceItemQuantity(item),
          valueCents: prev.valueCents + getInvoiceItemValueCents(item),
        });
      }

      for (const [productId, total] of totals) {
        const product = db.products.find(candidate => candidate.id === productId);
        if (!product || product.quantity < total.qty) {
          return abort('لا يمكن حذف فاتورة التوريد لأن جزءاً من كمياتها تم صرفه أو لم يعد متاحاً بالمخزن. استخدم فاتورة تصحيح أو مرتجع مورد.');
        }
      }

      for (const item of inv.items) {
        const product = db.products.find(candidate => candidate.id === item.productId);
        if (product) deductFromTrackedBatches(product, getInvoiceItemQuantity(item), item.batchNumber);
      }

      for (const [productId, total] of totals) {
        const reversalMovement = applyPurchaseStockDelta(db, {
          productId,
          deltaQty: -total.qty,
          removedValueCents: total.valueCents,
          addedValueCents: 0,
          newUnitCost: 0,
          reference: inv.invoiceNumber,
          party: inv.supplierName,
          performedBy: performedBy || 'مدير النظام',
          timestamp: new Date().toISOString(),
          notes: `حذف فاتورة توريد رقم ${inv.invoiceNumber} — خصم الكمية من المخزون`,
        });
        if (reversalMovement) {
          reversalMovement.documentType = 'purchase_invoice';
          reversalMovement.documentId = inv.id;
          reversalMovement.documentNumber = inv.invoiceNumber;
          reversalMovement.reversalReference = inv.id;
          reversalMovement.reference = `REV-${inv.invoiceNumber}`;
          reversalMovement.notes = `عكس فاتورة المشتريات ${inv.invoiceNumber} مع الحفاظ على المستند الأصلي`;
        }
      }

      const reversedAt = new Date().toISOString();
      inv.status = 'reversed';
      inv.reversedAt = reversedAt;
      inv.reversedBy = performedBy || 'مدير النظام';
      inv.reversalReference = `REV-${inv.invoiceNumber}`;

      // Decrement supplier totalSuppliedCount counter
      if (Array.isArray(db.suppliers) && (inv.supplierId || inv.supplierName)) {
        const supp = db.suppliers.find(
          s => (inv.supplierId && s.id === inv.supplierId) || s.name.trim().toLowerCase() === inv.supplierName.trim().toLowerCase()
        );
        if (supp && supp.totalSuppliedCount > 0) {
          supp.totalSuppliedCount -= 1;
        }
      }

      db.updatedAt = new Date().toISOString();

      this.recordAuditLog(
        'INVOICE_PURCHASE_REVERSED',
        'PurchaseInvoice',
        inv.id,
        performedBy || 'مدير النظام',
        `عكس فاتورة المشتريات رقم ${inv.invoiceNumber} مع الاحتفاظ بالمستند الأصلي وإثبات حركة المخزون العكسية`
      );

      persistDatabaseAsync();
      return { success: true };
    } catch (err) {
      restoreDatabase(db, snapshot);
      throw err;
    }
  },

  // Stock Out Invoices (فواتير الصرف والتوزيع متعددة الأصناف)
  getStockOutInvoices(): StockOutInvoice[] {
    const db = loadDatabase();
    const invoices = Array.isArray(db.stockOutInvoices) ? db.stockOutInvoices : [];
    invoices.forEach(syncInvoiceReturnFields);
    return invoices;
  },

  getEligibleCustomerReturnInvoices(searchQuery?: string): StockOutInvoice[] {
    const invoices = this.getStockOutInvoices();
    const q = searchQuery?.trim().toLowerCase();
    return invoices.filter(inv => {
      if (inv.status === 'pending' || (inv as any).status === 'cancelled' || (inv as any).status === 'reversed') return false;
      syncInvoiceReturnFields(inv);
      if (inv.isFullyReturned || (inv.remainingReturnablePieces ?? 0) <= 0) return false;
      if (q) {
        const matchNum = inv.invoiceNumber.toLowerCase().includes(q);
        const matchCustomer = inv.customerName ? inv.customerName.toLowerCase().includes(q) : false;
        const matchItems = inv.items?.some(it =>
          (it.barcode && it.barcode.toLowerCase().includes(q)) ||
          (it.productName && it.productName.toLowerCase().includes(q))
        );
        if (!matchNum && !matchCustomer && !matchItems) return false;
      }
      return true;
    });
  },

  checkInvoiceReturnEligibility(
    invoiceIdOrNumber: string,
    direction: 'customer' | 'supplier'
  ): {
    exists: boolean;
    isEligible: boolean;
    isFullyReturned: boolean;
    reason?: 'not_found' | 'fully_returned' | 'eligible';
    invoiceNumber?: string;
    remainingPieces?: number;
    message?: string;
  } {
    const target = invoiceIdOrNumber.trim().toLowerCase();
    const invoice = direction === 'customer'
      ? this.getStockOutInvoices().find(inv => inv.id.toLowerCase() === target || inv.invoiceNumber.toLowerCase() === target)
      : this.getPurchaseInvoices().find(inv => inv.id.toLowerCase() === target || inv.invoiceNumber.toLowerCase() === target);

    if (!invoice) {
      return { exists: false, isEligible: false, isFullyReturned: false, reason: 'not_found' };
    }

    syncInvoiceReturnFields(invoice);
    if (invoice.isFullyReturned || (invoice.remainingReturnablePieces ?? 0) <= 0) {
      return {
        exists: true,
        isEligible: false,
        isFullyReturned: true,
        reason: 'fully_returned',
        invoiceNumber: invoice.invoiceNumber,
        remainingPieces: 0,
        message: 'هذه الفاتورة تم إرجاع جميع أصنافها بالكامل مسبقاً (غير قابلة للإرجاع مجدداً)',
      };
    }

    return {
      exists: true,
      isEligible: true,
      isFullyReturned: false,
      reason: 'eligible',
      invoiceNumber: invoice.invoiceNumber,
      remainingPieces: invoice.remainingReturnablePieces,
    };
  },

  getStockOutInvoiceById(id: string): StockOutInvoice | undefined {
    return this.getStockOutInvoices().find(inv => inv.id === id || inv.invoiceNumber === id);
  },

  createStockOutInvoice(params: {
    operationId?: string;
    invoiceNumber?: string;
    customerName: string;
    customerId?: string;
    customerPhone?: string;
    date?: string;
    items: Array<{
      productId: string;
      productName?: string;
      quantityMode?: 'cartons' | 'pieces';
      cartons?: number;
      loosePieces?: number;
      piecesPerCarton?: number;
      pieces: number;
      originalUnitPrice?: number;
      unitPrice?: number;
      cartonPrice?: number;
      discountType?: 'percentage' | 'fixed';
      discountValue?: number;
      batchNumber?: string;
      notes?: string;
    }>;
    invoiceDiscountType?: 'percentage' | 'fixed';
    invoiceDiscountValue?: number;
    additionalCharges?: number;
    paymentStatus?: 'paid' | 'credit' | 'partial';
    paymentMethod?: PaymentMethod;
    paidAmount?: number;
    amountPaid?: number;
    initialPaidAmount?: number;
    allowDuplicateFingerprint?: boolean;
    notes?: string;
    performedBy: string;
  }): { success: boolean; invoice?: StockOutInvoice; movements?: StockMovement[]; error?: string } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };
    if (!params.items || !Array.isArray(params.items) || params.items.length === 0) {
      return abort('يجب إضافة صنف واحد على الأقل في فاتورة الصرف والتوزيع');
    }

    if (!params.customerName?.trim()) {
      return abort('اسم العميل / الجهة المستلمة مطلوب');
    }
    const requestedPaidAmount = params.paidAmount ?? params.amountPaid ?? params.initialPaidAmount;
    if (requestedPaidAmount !== undefined && (!Number.isFinite(Number(requestedPaidAmount)) || Number(requestedPaidAmount) < 0)) {
      return abort('المبلغ المدفوع الآن يجب أن يكون رقماً صحيحاً غير سالب');
    }

    const nonnegative = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
    if (![params.invoiceDiscountValue,params.additionalCharges,...params.items.flatMap(item=>[item.originalUnitPrice,item.unitPrice,item.discountValue])].every(nonnegative)) return {success:false,error:'الأسعار والخصومات يجب أن تكون أرقاماً غير سالبة'};
    const saleDate = new Date(params.date || Date.now());
    if (!Number.isFinite(saleDate.getTime())) return abort('تاريخ الفاتورة غير صالح');
    const requestedByBatch = new Map<string, number>();
    // Step 1: Pre-validation of all items & available stock
    const requestedByProduct = new Map<string, number>();
    for (let i = 0; i < params.items.length; i++) {
      const raw = params.items[i];
      const product = db.products.find(p => p.id === raw.productId);
      if (!product) {
        return abort(`الصنف في البند رقم (${i + 1}) غير موجود بالنظام`);
      }
      if (product.isArchived) {
        return abort(`الصنف «${product.name}» موقوف ولا يمكن بيعه قبل إعادة تفعيله.`);
      }
      if (raw.piecesPerCarton !== undefined && (!Number.isSafeInteger(Number(raw.piecesPerCarton)) || Number(raw.piecesPerCarton) < 1)) {
        return abort(`عدد القطع داخل الكرتونة للصنف «${product.name}» يجب أن يكون رقماً صحيحاً لا يقل عن 1`);
      }
      const pieces = Math.max(0, Number(raw.pieces) || 0);
      const validationPack = Math.max(1, Number(raw.piecesPerCarton) || product.piecesPerCarton || 1);
      if (raw.loosePieces !== undefined && (!Number.isSafeInteger(Number(raw.loosePieces)) || Number(raw.loosePieces) < 0 || Number(raw.loosePieces) >= validationPack)) {
        return abort(`عدد القطع الفرط للصنف «${product.name}» يجب أن يكون أقل من سعة الكرتونة (${validationPack})`);
      }
      if (raw.cartons !== undefined && raw.loosePieces !== undefined) {
        const converted = Math.max(0, Math.floor(Number(raw.cartons) || 0)) * validationPack + Math.max(0, Math.floor(Number(raw.loosePieces) || 0));
        if (converted !== pieces) return abort(`عدم تطابق تحويل الكرتونة/القطعة للصنف «${product.name}». الإجمالي الصحيح هو ${converted} قطعة.`);
      }
      if (!Number.isSafeInteger(pieces) || pieces <= 0) {
        return abort(`الكمية المصروفة للصنف «${product.name}» يجب أن تكون أكبر من الصفر`);
      }
      if (product.batches?.length) {
        const eligible = product.batches.filter(batch=>isBatchSellable(batch,saleDate));
        const eligibleTotal=eligible.reduce((sum,batch)=>sum+batch.remainingQuantity,0);
        if ((requestedByProduct.get(product.id)||0)+pieces>eligibleTotal) return abort('رصيد التشغيلات الصالحة للبيع لا يكفي. راجع الصلاحية والحجر.');
        if(raw.batchNumber){
          const batch=eligible.find(batch=>batch.batchNumber===raw.batchNumber||batch.id===raw.batchNumber);
          const key=`${product.id}:${batch?.id}`;
          const requested=(requestedByBatch.get(key)||0)+pieces;
          if(!batch||requested>batch.remainingQuantity)return abort('التشغيلة المحددة غير صالحة للبيع أو رصيدها لا يكفي.');
          requestedByBatch.set(key,requested);
        }
      }
      const totalRequested = (requestedByProduct.get(product.id) || 0) + pieces;
      requestedByProduct.set(product.id, totalRequested);
      if (totalRequested > product.quantity) {
        return abort(`الكمية المطلوبة للصنف «${product.name}» (${pieces} قطعة) تتجاوز الرصيد المتاح للبيع بالمخزن (${product.quantity} قطعة)!`);
      }
    }

    if (params.invoiceNumber?.trim()) {
      const trimmedNum = params.invoiceNumber.trim();
      const duplicate = (db.stockOutInvoices || []).some(
        inv => inv.invoiceNumber.toLowerCase() === trimmedNum.toLowerCase()
      );
      if (duplicate) {
        return abort(`رقم إذن الصرف «${trimmedNum}» مسجل مسبقاً بالنظام لمنع التكرار`);
      }
    }

    const invoiceNum = params.invoiceNumber?.trim() || generateInvoiceNumber('INV-OUT');
    const invoiceDate = params.date || new Date().toISOString();
    const fingerprint = transactionFingerprint([
      'sale',
      params.customerId || params.customerName,
      invoiceDate.slice(0, 10),
      params.items.map(item => ({
        productId: item.productId,
        pieces: item.pieces,
        cartons: item.cartons,
        loosePieces: item.loosePieces,
        piecesPerCarton: item.piecesPerCarton,
        price: item.originalUnitPrice ?? item.unitPrice,
        cartonPrice: item.cartonPrice,
        discountType: item.discountType,
        discountValue: item.discountValue,
      })),
      params.invoiceDiscountType,
      params.invoiceDiscountValue,
      params.additionalCharges,
    ]);
    if (!params.allowDuplicateFingerprint) {
      const recentDuplicate = (db.stockOutInvoices || []).find(inv =>
        inv.transactionFingerprint === fingerprint &&
        Math.abs(Date.now() - new Date(inv.createdAt || inv.date).getTime()) <= 15 * 60 * 1000
      );
      if (recentDuplicate) {
        return abort(`تنبيه خطير: توجد فاتورة بيع مطابقة حُفظت منذ قليل برقم ${recentDuplicate.invoiceNumber}. تم إيقاف التكرار لحماية الحسابات.`);
      }
    }
    const invoiceId = generateUniqueEntityId('SOINV');
    const createdMovements: StockMovement[] = [];
    const calculatedItems: StockOutInvoiceItem[] = [];

    // Step 2: Atomic stock deduction and movement generation
    for (let i = 0; i < params.items.length; i++) {
      const raw = params.items[i];
      const product = db.products.find(p => p.id === raw.productId)!;
      const pieces = Math.max(0, Number(raw.pieces) || 0);
      const requestedPack = Number(raw.piecesPerCarton);
      const piecesPerCarton = Number.isSafeInteger(requestedPack) && requestedPack >= 1
        ? requestedPack
        : Math.max(1, product.piecesPerCarton || 1);
      const cartons = raw.cartons !== undefined
        ? Math.max(0, Math.floor(Number(raw.cartons) || 0))
        : Math.floor(pieces / piecesPerCarton);
      const loosePieces = raw.loosePieces !== undefined
        ? Math.max(0, Math.floor(Number(raw.loosePieces) || 0))
        : Math.max(0, pieces - cartons * piecesPerCarton);

      const originalUnitPrice = Number(raw.originalUnitPrice ?? raw.unitPrice ?? product.wholesalePrice ?? product.salePrice ?? 0);

      const discType = raw.discountType || 'percentage';
      const discVal = Math.max(0, Number(raw.discountValue) || 0);

      const cartonPrice = Number(raw.cartonPrice) > 0
        ? Number(raw.cartonPrice)
        : round2(originalUnitPrice * piecesPerCarton);
      const grossLineTotal = round2(cartons * cartonPrice + loosePieces * originalUnitPrice);
      const effectiveBaseUnitPrice = pieces > 0 ? grossLineTotal / pieces : originalUnitPrice;
      const lineCalc = calculateLineItem(pieces, effectiveBaseUnitPrice, discType, discVal);
      const selectedCostBatch = product.batches?.find(
        batch => batch.id === raw.batchNumber || batch.batchNumber === raw.batchNumber
      );
      const unitCostAtSale = Math.max(0, selectedCostBatch?.unitCost || product.costPrice || 0);

      const previousStock = product.quantity;
      const newStock = previousStock - pieces;
      product.quantity = newStock;
      product.status = determineStockStatus(newStock, product.minStockLimit);
      product.updatedAt = new Date().toISOString();

      const batchAllocations: Array<{batchId: string; quantity: number}> = [];
      // FEFO Batch stock deduction
      let resolvedBatchNumber = raw.batchNumber?.trim() || product.batchNumber;
      if (Array.isArray(product.batches) && product.batches.length > 0) {
        let remainingToDeduct = pieces;
        if (raw.batchNumber) {
          const targetedBatch = product.batches.find(
            b => b.batchNumber === raw.batchNumber || b.id === raw.batchNumber
          );
          if (targetedBatch && targetedBatch.remainingQuantity > 0) {
            const reservationKey = `${product.id}:${targetedBatch.id}`;
            requestedByBatch.set(reservationKey, Math.max(0,(requestedByBatch.get(reservationKey)||0)-pieces));
            const dec = Math.min(targetedBatch.remainingQuantity, remainingToDeduct);
            batchAllocations.push({batchId:targetedBatch.id,quantity:dec});
            targetedBatch.remainingQuantity -= dec;
            if (targetedBatch.remainingQuantity <= 0) targetedBatch.status = 'depleted';
            remainingToDeduct -= dec;
            resolvedBatchNumber = targetedBatch.batchNumber;
          }
        }

        if (remainingToDeduct > 0) {
          // Sort remaining active batches by expiryDate ascending (FEFO)
          const sortedActiveBatches = product.batches
            .filter(b => isBatchSellable(b, saleDate))
            .sort((a, b) => {
              if (a.expiryDate && b.expiryDate) {
                return new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime();
              }
              return a.expiryDate ? -1 : 1;
            });

          for (const b of sortedActiveBatches) {
            if (remainingToDeduct <= 0) break;
            const unreserved = Math.max(0,b.remainingQuantity-(requestedByBatch.get(`${product.id}:${b.id}`)||0));
            const dec = Math.min(unreserved, remainingToDeduct);
            batchAllocations.push({batchId:b.id,quantity:dec});
            b.remainingQuantity -= dec;
            if (b.remainingQuantity <= 0) b.status = 'depleted';
            remainingToDeduct -= dec;
            if (!resolvedBatchNumber) resolvedBatchNumber = b.batchNumber;
          }
        }
      }

      const itemRecord: StockOutInvoiceItem = {
        id: generateUniqueEntityId('SOITM'),
        productId: product.id,
        productName: product.name,
        productCode: product.code,
        barcode: product.barcode || '',
        unit: product.unit || 'قطعة',
        quantityMode: raw.quantityMode || (cartons > 0 ? 'cartons' : 'pieces'),
        cartons,
        loosePieces,
        pieces,
        quantity: pieces,
        piecesPerCarton,
        cartonPrice,
        originalUnitPrice: effectiveBaseUnitPrice,
        discountType: discType,
        discountValue: discVal,
        discountPercentage: lineCalc.discountPercentage,
        discountAmount: lineCalc.lineDiscount,
        netUnitPrice: lineCalc.netUnitPrice,
        lineSubtotal: lineCalc.lineSubtotal,
        lineDiscount: lineCalc.lineDiscount,
        lineNetTotal: lineCalc.lineNetTotal,
        lineNetBeforeInvoiceDiscount: lineCalc.lineNetTotal,
        distributedInvoiceDiscountAmount: 0,
        finalNetLineTotal: lineCalc.lineNetTotal,
        batchAllocations,
        unitCostAtSale,
        unitProfit: round2(lineCalc.netUnitPrice - unitCostAtSale),
        lineProfit: round2((lineCalc.netUnitPrice - unitCostAtSale) * pieces),
        availableStockAtIssue: previousStock,
        batchNumber: resolvedBatchNumber || raw.batchNumber?.trim() || product.batchNumber,
        notes: raw.notes?.trim(),
        returnedQuantity: 0,
      };
      calculatedItems.push(itemRecord);

      const movement: StockMovement = {
        id: generateUniqueEntityId('MOV'),
        type: 'stock_out',
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode || '',
        quantity: pieces,
        previousStock,
        newStock,
        unitCost: unitCostAtSale,
        reference: invoiceNum,
        party: params.customerName.trim(),
        batchNumber: itemRecord.batchNumber,
        notes: itemRecord.discountAmount > 0
          ? `صرف وتوزيع بالفاتورة ${invoiceNum} مع خصم ${itemRecord.discountAmount} ج.م (${itemRecord.discountPercentage}%)`
          : `صرف وتوزيع بضاعة بالفاتورة ${invoiceNum}`,
        performedBy: params.performedBy,
        timestamp: invoiceDate,
      };

      db.movements.unshift(movement);
      createdMovements.push(movement);
    }

    // Step 3: Compute overall invoice totals
    const invoiceTotals = calculateInvoiceTotals(
      calculatedItems,
      params.invoiceDiscountType || 'percentage',
      params.invoiceDiscountValue || 0,
      params.additionalCharges || 0
    );

    // Allocate the general invoice discount before enforcing the server-side
    // no-loss rule. Frontend confirmations can never bypass this guard.
    const saleInvoiceShares = allocateDiscountProRata(
      calculatedItems.map(item => item.lineNetTotal),
      invoiceTotals.invoiceDiscountAmount
    );
    for (let index = 0; index < calculatedItems.length; index++) {
      const item = calculatedItems[index];
      const distributed = saleInvoiceShares[index] || 0;
      const finalLine = round2(Math.max(0, item.lineNetTotal - distributed));
      const finalUnit = item.pieces > 0
        ? Math.round((finalLine / item.pieces) * 10000) / 10000
        : 0;
      item.lineNetBeforeInvoiceDiscount = item.lineNetTotal;
      item.distributedInvoiceDiscountAmount = distributed;
      item.lineNetTotal = finalLine;
      item.finalNetLineTotal = finalLine;
      item.netUnitPrice = finalUnit;
      item.unitProfit = round2(finalUnit - (item.unitCostAtSale || 0));
      item.lineProfit = round2((item.unitProfit || 0) * item.pieces);
      if (finalUnit + 0.00001 < (item.unitCostAtSale || 0)) {
        return abort(
          `تحذير خسارة: صافي بيع القطعة من «${item.productName}» بعد كل الخصومات (${finalUnit.toFixed(2)} ج) أقل من تكلفة الشراء الصافية (${(item.unitCostAtSale || 0).toFixed(2)} ج). تم إيقاف الفاتورة.`
        );
      }
    }

    const payment = resolveInitialPayment(invoiceTotals.netTotal, params);
    const invoice: StockOutInvoice = {
      id: invoiceId,
      invoiceNumber: invoiceNum,
      customerName: params.customerName.trim(),
      customerId: params.customerId,
      customerPhone: params.customerPhone?.trim(),
      date: invoiceDate,
      items: calculatedItems,
      itemsCount: calculatedItems.length,
      totalPieces: invoiceTotals.totalPieces,
      subtotal: invoiceTotals.totalGross,
      totalDiscount: invoiceTotals.totalDiscounts,
      invoiceDiscountType: params.invoiceDiscountType || 'percentage',
      invoiceDiscountValue: params.invoiceDiscountValue || 0,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      additionalCharges: invoiceTotals.additionalCharges,
      finalTotal: invoiceTotals.netTotal,
      netTotal: invoiceTotals.netTotal,
      adjustedNetTotal: invoiceTotals.netTotal,
      returnedAmount: 0,
      grossProfit: round2(calculatedItems.reduce((sum, item) => sum + (item.lineProfit || 0), 0)),
      profitAdjustmentAmount: 0,
      adjustedProfit: round2(calculatedItems.reduce((sum, item) => sum + (item.lineProfit || 0), 0)),
      status: 'confirmed',
      ...payment,
      linkedPaymentVoucherIds: [],
      transactionFingerprint: fingerprint,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      createdAt: new Date().toISOString(),
    };

    if (!Array.isArray(db.stockOutInvoices)) {
      db.stockOutInvoices = [];
    }
    db.stockOutInvoices.unshift(invoice);
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'INVOICE_STOCK_OUT_CREATED',
      'StockOutInvoice',
      invoice.id,
      params.performedBy,
      `تسجيل فاتورة صرف وتوزيع متعددة الأصناف رقم ${invoice.invoiceNumber} للعميل ${invoice.customerName} بعدد ${invoice.itemsCount} صنف بقيمة إجمالية ${invoice.subtotal} ج.م وخصم ${invoice.totalDiscount} ج.م وصافي نهائي ${invoice.finalTotal} ج.م`
    );

    persistDatabaseAsync();
    return { success: true, invoice, movements: createdMovements };
  },

  // Independent PAY-IN / PAY-OUT vouchers with FIFO invoice allocation.
  getPaymentVouchers(): PaymentVoucher[] {
    const db = loadDatabase();
    db.paymentVouchers ||= [];
    return db.paymentVouchers;
  },

  createPaymentVoucher(params: {
    operationId?: string;
    direction: 'IN' | 'OUT';
    partyType: PartyType;
    partyId?: string;
    partyName: string;
    linkedInvoiceId?: string;
    linkedInvoiceType?: LinkedInvoiceType;
    amount: number;
    paymentMethod?: PaymentMethod;
    date?: string;
    notes?: string;
    overpaymentHandling?: 'credit' | 'fifo' | 'reject';
    allowDuplicateFingerprint?: boolean;
    performedBy: string;
  }): { success: boolean; voucher?: PaymentVoucher; error?: string } {
    const db = loadDatabase();
    const snapshot = snapshotDatabase(db);
    const abort = (error: string): { success: false; error: string } => {
      restoreDatabase(db, snapshot);
      return { success: false, error };
    };
    db.paymentVouchers ||= [];

    if (params.direction !== 'IN' && params.direction !== 'OUT') return abort('نوع حركة السداد غير صالح');
    if (!['supplier', 'customer', 'delegate', 'other'].includes(params.partyType)) return abort('تصنيف الطرف غير صالح');
    if (!params.partyName?.trim()) return abort('اسم الطرف مطلوب لإصدار فاتورة السداد');
    const amount = round2(Number(params.amount));
    if (!Number.isFinite(amount) || amount <= 0) return abort('قيمة الدفعة يجب أن تكون أكبر من الصفر');
    const voucherDate = params.date || new Date().toISOString();
    if (!Number.isFinite(new Date(voucherDate).getTime())) return abort('تاريخ فاتورة السداد غير صالح');

    if(params.paymentMethod && !['cash','wallet','bank_transfer','cheque','credit'].includes(params.paymentMethod))return abort('طريقة الدفع غير صالحة');
    if(params.paymentMethod==='credit')return abort('سند السداد يجب أن يسجل حركة مالية فعلية؛ الآجل لا يمثل تحصيلاً');
    const operationFingerprint=transactionFingerprint([params.direction,params.partyType,params.partyId,params.partyName,params.linkedInvoiceId,params.linkedInvoiceType,amount,params.date,params.paymentMethod,params.notes,params.overpaymentHandling]);
    if(params.operationId){
      const previous=db.paymentVouchers.find(voucher=>voucher.operationId===params.operationId);
      if(previous)return previous.operationFingerprint===operationFingerprint ? {success:true,voucher:previous} : abort('معرف العملية مستخدم لسند مختلف');
    }
    const isRefund=(params.partyType==='supplier' && params.direction==='IN') || (['customer','delegate'].includes(params.partyType) && params.direction==='OUT');
    const expectedInvoiceType: LinkedInvoiceType = params.partyType==='supplier' ? 'purchase' : params.partyType==='customer' || params.partyType==='delegate' ? 'stock_out' : params.direction==='IN'?'stock_out':'purchase';
    if (params.linkedInvoiceType && params.linkedInvoiceType !== expectedInvoiceType) {
      return abort(params.direction === 'IN'
        ? 'فاتورة التحصيل الوارد IN لا يمكن ربطها إلا بفاتورة بيع مستحقة'
        : 'فاتورة السداد الصادر OUT لا يمكن ربطها إلا بفاتورة شراء مستحقة');
    }

    const fingerprint = transactionFingerprint([
      'payment', params.direction, params.partyType, params.partyId || params.partyName,
      params.linkedInvoiceId || 'general', amount, voucherDate.slice(0, 10), params.paymentMethod || 'cash',
    ]);
    if (!params.operationId && !params.allowDuplicateFingerprint) {
      const duplicate = db.paymentVouchers.find(voucher =>
        voucher.status === 'confirmed' &&
        voucher.transactionFingerprint === fingerprint &&
        Math.abs(Date.now() - new Date(voucher.createdAt).getTime()) <= 15 * 60 * 1000
      );
      if (duplicate) {
        return abort(`تنبيه خطير: دفعة مطابقة محفوظة بالفعل برقم ${duplicate.voucherNumber}. تم إيقاف التكرار لحماية الخزينة.`);
      }
    }

    const partyName = params.partyName.trim();
    const matchesParty = (invoice: PurchaseInvoice | StockOutInvoice) => {
      if ('supplierName' in invoice) {
        if(params.partyId && invoice.supplierId)return invoice.supplierId===params.partyId;
        return invoice.supplierName.trim().toLowerCase() === partyName.toLowerCase();
      }
      if(params.partyId && invoice.customerId)return invoice.customerId===params.partyId;
      return invoice.customerName.trim().toLowerCase() === partyName.toLowerCase();
    };

    const source: Array<PurchaseInvoice | StockOutInvoice> = expectedInvoiceType === 'stock_out'
      ? db.stockOutInvoices
      : db.purchaseInvoices;
    let candidates = source
      .filter(matchesParty)
      .filter(invoice=>!getInvoicePaymentSnapshot(invoice).paymentDataIncomplete)
      .filter(invoice => invoice.status==='confirmed' && (isRefund ? getInvoicePaymentSnapshot(invoice).remainingAmount<0 : getInvoicePaymentSnapshot(invoice).remainingAmount>0))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let explicitlyLinked: PurchaseInvoice | StockOutInvoice | undefined;
    if (params.linkedInvoiceId) {
      explicitlyLinked = source.find(invoice =>
        invoice.id === params.linkedInvoiceId || invoice.invoiceNumber === params.linkedInvoiceId
      );
      if (!explicitlyLinked) return abort('الفاتورة الأصلية المرتبطة غير موجودة');
      if (!matchesParty(explicitlyLinked)) return abort('الفاتورة المختارة لا تخص الطرف المحدد');
      if(getInvoicePaymentSnapshot(explicitlyLinked).paymentDataIncomplete)return abort('أكمل مبلغ الدفعة التاريخية قبل تسجيل دفعات إضافية');
      if(explicitlyLinked.status!=='confirmed')return abort('الفاتورة غير معتمدة');
      const remaining = (isRefund?-1:1)*getInvoicePaymentSnapshot(explicitlyLinked).remainingAmount;
      if (remaining <= 0) return abort('الفاتورة المختارة خالصة بالفعل ولا يوجد عليها مبلغ مفتوح');
      if (amount > remaining && params.overpaymentHandling === 'reject') {
        return abort(`قيمة الدفعة (${amount} ج) أكبر من المتبقي على الفاتورة (${remaining} ج). اختر الترحيل FIFO أو تسجيل الفائض رصيداً دائناً.`);
      }
      candidates = [
        explicitlyLinked,
        ...(params.overpaymentHandling === 'fifo'
          ? candidates.filter(invoice => invoice.id !== explicitlyLinked!.id)
          : []),
      ];
    }

    const balanceBefore = round2(candidates.reduce(
      (sum, invoice) => sum + Math.max(0, (isRefund?-1:1)*getInvoicePaymentSnapshot(invoice).remainingAmount),
      0
    ));
    let amountLeftCents = decimalToCents(amount);
    const allocations: PaymentAllocation[] = [];
    const linkedIds = new Set<string>();

    for (const invoice of candidates) {
      if (amountLeftCents <= 0) break;
      const before = (isRefund?-1:1)*getInvoicePaymentSnapshot(invoice).remainingAmount;
      if (before <= 0) continue;
      const allocationCents = Math.min(amountLeftCents, decimalToCents(before));
      const allocation = centsToMoney(allocationCents);
      invoice.amountPaid = round2(getInvoicePaymentSnapshot(invoice).amountPaid + (isRefund?-allocation:allocation));
      invoice.linkedPaymentVoucherIds ||= [];
      // The real voucher ID is appended after creation below.
      syncInvoicePaymentFields(invoice);
      allocations.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceType: expectedInvoiceType,
        amount: allocation,
        balanceBefore: before,
        balanceAfter: getInvoicePaymentSnapshot(invoice).remainingAmount,
      });
      linkedIds.add(invoice.id);
      amountLeftCents -= allocationCents;
      if (params.linkedInvoiceId && params.overpaymentHandling !== 'fifo') break;
    }

    const creditAllocations:Array<{voucherId:string;amount:number}>=[];
    if(isRefund && amountLeftCents>0){
      const credits=db.paymentVouchers.filter(voucher=>voucher.status==='confirmed' && !voucher.isRefund && voucher.partyType===params.partyType && (params.partyId && voucher.partyId ? params.partyId===voucher.partyId : voucher.partyName.trim().toLowerCase()===partyName.toLowerCase()));
      for(const credit of credits){
        const used=db.paymentVouchers.filter(voucher=>voucher.status==='confirmed').reduce((sum,voucher)=>sum+(voucher.creditAllocations || []).filter(allocation=>allocation.voucherId===credit.id).reduce((value,allocation)=>value+decimalToCents(allocation.amount),0),0);
        const available=Math.max(0,decimalToCents(credit.unallocatedAmount)-used);const applied=Math.min(available,amountLeftCents);
        if(applied>0){creditAllocations.push({voucherId:credit.id,amount:centsToMoney(applied)});amountLeftCents-=applied;}
        if(amountLeftCents===0)break;
      }
      if(amountLeftCents>0)return abort('الاسترداد يتجاوز الرصيد الدائن الفعلي للطرف');
    }
    if(amountLeftCents>0 && params.overpaymentHandling==='reject')return abort('الدفعة تتجاوز الرصيد المستحق');
    const allocatedAmount = round2(allocations.reduce((sum, allocation) => sum + allocation.amount, 0) + creditAllocations.reduce((sum,allocation)=>sum+allocation.amount,0));
    const unallocatedAmount = centsToMoney(Math.max(0, amountLeftCents));
    const sequence = db.paymentVouchers.filter(v => v.direction === params.direction).length + 1;
    const voucherNumber = `PAY-${params.direction}-${String(sequence).padStart(5, '0')}`;
    const voucherId = generateUniqueEntityId(`PAY-${params.direction}`);
    for (const invoice of source.filter(inv => linkedIds.has(inv.id))) {
      invoice.linkedPaymentVoucherIds ||= [];
      if (!invoice.linkedPaymentVoucherIds.includes(voucherId)) invoice.linkedPaymentVoucherIds.push(voucherId);
    }

    const firstAllocation = allocations[0];
    const voucher: PaymentVoucher = {
      id: voucherId,
      operationId:params.operationId,
      operationFingerprint,
      isRefund,
      creditAllocations,
      voucherNumber,
      direction: params.direction,
      partyType: params.partyType,
      partyId: params.partyId,
      partyName,
      linkedInvoiceId: explicitlyLinked?.id,
      linkedInvoiceNumber: explicitlyLinked?.invoiceNumber,
      linkedInvoiceType: explicitlyLinked ? expectedInvoiceType : undefined,
      isGeneralPayment: !explicitlyLinked,
      amount,
      allocatedAmount,
      unallocatedAmount,
      balanceBefore: firstAllocation?.balanceBefore ?? balanceBefore,
      balanceAfter: explicitlyLinked
        ? (firstAllocation?.balanceAfter ?? balanceBefore)
        : round2(balanceBefore - allocatedAmount),
      allocations,
      paymentMethod: params.paymentMethod || 'cash',
      notes: params.notes?.trim(),
      status: 'confirmed',
      transactionFingerprint: fingerprint,
      performedBy: params.performedBy,
      date: voucherDate,
      createdAt: new Date().toISOString(),
    };

    db.paymentVouchers.unshift(voucher);
    db.updatedAt = voucher.createdAt;
    this.recordAuditLog(
      'PAYMENT_VOUCHER_CREATED',
      'PaymentVoucher',
      voucher.id,
      params.performedBy,
      `إصدار ${voucher.voucherNumber} بقيمة ${voucher.amount} ج للطرف ${voucher.partyName} (موزع: ${voucher.allocatedAmount}، رصيد: ${voucher.unallocatedAmount})`
    );
    persistDatabaseAsync();
    return { success: true, voucher };
  },

  cancelPaymentVoucher(id:string,reason:string,performedBy:string):{success:boolean;error?:string} {
    const db=loadDatabase();const voucher=db.paymentVouchers.find(voucher=>voucher.id===id);
    if(!voucher)return {success:false,error:'سند السداد غير موجود'};
    if(voucher.status==='void')return {success:true};
    if(db.paymentVouchers.some(other=>other.status==='confirmed' && other.creditAllocations?.some(allocation=>allocation.voucherId===id)))return {success:false,error:'ألغِ سند الاسترداد المرتبط أولاً'};
    const updates=[];
    for(const allocation of voucher.allocations){
      const invoice=(allocation.invoiceType==='purchase'?db.purchaseInvoices:db.stockOutInvoices).find(invoice=>invoice.id===allocation.invoiceId);
      if(!invoice)return {success:false,error:'الفاتورة المرتبطة غير موجودة'};
      const amountPaid=round2(getInvoicePaymentSnapshot(invoice).amountPaid+(voucher.isRefund?allocation.amount:-allocation.amount));
      if(amountPaid<0)return {success:false,error:'لا يمكن الإلغاء بعد صرف استرداد؛ ألغِ الاسترداد أولاً'};
      updates.push({invoice,amountPaid});
    }
    for(const {invoice,amountPaid} of updates){invoice.amountPaid=amountPaid;syncInvoicePaymentFields(invoice);}
    voucher.status='void';voucher.voidReason=reason?.trim() || 'إلغاء بناءً على طلب المستخدم';voucher.voidedAt=new Date().toISOString();voucher.voidedBy=performedBy;
    db.updatedAt=voucher.voidedAt;this.recordAuditLog('PAYMENT_VOUCHER_VOIDED','PaymentVoucher',id,performedBy,voucher.voidReason);persistDatabaseAsync();return {success:true};
  },

  repairLegacyPayment(type:string,id:string,paidAmount:number,paymentMethod:PaymentMethod,performedBy:string):{success:boolean;error?:string}{
    const db=loadDatabase();const invoice=(type==='purchase'?db.purchaseInvoices:type==='stock_out'?db.stockOutInvoices:[]).find(invoice=>invoice.id===id);
    if(!invoice || !getInvoicePaymentSnapshot(invoice).paymentDataIncomplete)return {success:false,error:'هذه العملية للفواتير القديمة ذات مبالغ السداد المفقودة فقط'};
    if(invoice.linkedPaymentVoucherIds?.length || db.returns.some(ret=>ret.originalInvoiceId===invoice.id || ret.originalInvoiceId===invoice.invoiceNumber))return {success:false,error:'توجد معاملات مرتبطة؛ يلزم مراجعة المستندات الأصلية'};
    Object.assign(invoice,resolveInitialPayment(getInvoicePaymentSnapshot(invoice).originalNetTotal,{paidAmount,paymentMethod}));
    db.updatedAt=new Date().toISOString();this.recordAuditLog('LEGACY_PAYMENT_RECORDED','Invoice',id,performedBy,'تسجيل مبلغ تاريخي فعلي بناءً على المستند الأصلي');persistDatabaseAsync();return {success:true};
  },

  updateDocumentNotes(type:string,id:string,notes:unknown,performedBy:string):{success:boolean;error?:string} {
    const db=loadDatabase();const source=type==='purchase'?db.purchaseInvoices:type==='stock_out'?db.stockOutInvoices:type==='customer_return'||type==='supplier_return'?db.returns:type==='payment'?db.paymentVouchers:type==='audit'?db.inventoryAudits:undefined;
    if(!source)return {success:false,error:'نوع المستند غير صالح'};
    const record=source.find(record=>record.id===id);if(!record)return {success:false,error:'المستند غير موجود'};
    if(notes!==undefined && notes!==null && typeof notes!=='string')return {success:false,error:'الملاحظات يجب أن تكون نصاً'};
    record.notes=typeof notes==='string'?notes.trim() || undefined:undefined;
    db.updatedAt=new Date().toISOString();this.recordAuditLog('DOCUMENT_NOTES_UPDATED','Document',id,performedBy,'تعديل الملاحظات دون تغيير القيم المالية');persistDatabaseAsync();return {success:true};
  },

  // Audit Logs
  recordAuditLog(action: string, entity: string, entityId: string, performedBy: string, details: string): AuditLogRecord {
    const db = loadDatabase();
    if (!Array.isArray(db.auditLogs)) {
      db.auditLogs = [];
    }
    const log: AuditLogRecord = {
      id: generateUniqueEntityId('LOG'),
      action,
      entity,
      entityId,
      performedBy: performedBy || 'النظام',
      timestamp: new Date().toISOString(),
      details,
    };
    db.auditLogs.unshift(log);
    persistDatabaseAsync();
    return log;
  },

  getAuditLogs(): AuditLogRecord[] {
    const db = loadDatabase();
    return Array.isArray(db.auditLogs) ? db.auditLogs : [];
  },

  getReconciliationReport() {
    const db = loadDatabase();
    return reconcileInventorySystem({
      products: db.products,
      movements: db.movements,
      purchaseInvoices: db.purchaseInvoices,
      stockOutInvoices: db.stockOutInvoices,
      returns: db.returns,
      paymentVouchers: db.paymentVouchers,
      inventoryAudits: db.inventoryAudits,
    });
  },

  // -----------------------------------------------------------
  // INVENTORY AUDITS (Stocktaking / المطابقة والجرد الفعلي)
  // -----------------------------------------------------------
  getInventoryAudits(): InventoryAuditRecord[] {
    const db = loadDatabase();
    if (!Array.isArray(db.inventoryAudits)) {
      db.inventoryAudits = [];
    }
    return db.inventoryAudits;
  },

  getInventoryAuditById(id: string): InventoryAuditRecord | undefined {
    const db = loadDatabase();
    return (db.inventoryAudits || []).find(a => a.id === id);
  },

  createInventoryAudit(params: {
    periodType: AuditPeriodType;
    startDate: string;
    endDate: string;
    title?: string;
    items: Array<{ productId: string; countedQuantity: number; notes?: string }>;
    notes?: string;
    performedBy: string;
  }): { success: boolean; audit?: InventoryAuditRecord; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(params.items) || params.items.length === 0) {
      return { success: false, error: 'يجب إضافة صنف واحد على الأقل في محضر الجرد' };
    }

    if (!Array.isArray(db.inventoryAudits)) {
      db.inventoryAudits = [];
    }

    const auditCount = db.inventoryAudits.length + 1;
    const year = new Date().getFullYear();
    const auditNumber = `AUD-${year}-${String(auditCount).padStart(3, '0')}`;
    const auditId = generateUniqueEntityId('AUDIT');

    let totalExpectedPieces = 0;
    let totalCountedPieces = 0;
    let totalSurplusPieces = 0;
    let totalShortagePieces = 0;
    let totalSurplusValuation = 0;
    let totalShortageValuation = 0;

    const auditItems: InventoryAuditItem[] = [];

    for (const rawItem of params.items) {
      const product = db.products.find(p => p.id === rawItem.productId);
      if (!product) continue;

      const expectedQuantity = product.quantity;
      const countedQuantity = Math.max(0, Math.floor(Number(rawItem.countedQuantity) || 0));
      const difference = countedQuantity - expectedQuantity;
      const valuationDifference = round2(difference * (product.costPrice || 0));

      const status = difference === 0 ? 'matched' : (difference > 0 ? 'surplus' : 'shortage');

      totalExpectedPieces += expectedQuantity;
      totalCountedPieces += countedQuantity;

      if (difference > 0) {
        totalSurplusPieces += difference;
        totalSurplusValuation = round2(totalSurplusValuation + valuationDifference);
      } else if (difference < 0) {
        totalShortagePieces += Math.abs(difference);
        totalShortageValuation = round2(totalShortageValuation + Math.abs(valuationDifference));
      }

      auditItems.push({
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode || '',
        unit: product.unit,
        piecesPerCarton: Math.max(1, product.piecesPerCarton || 1),
        costPrice: product.costPrice || 0,
        salePrice: product.salePrice || 0,
        expectedQuantity,
        countedQuantity,
        countedCartons: Math.floor(countedQuantity / Math.max(1, product.piecesPerCarton || 1)),
        countedLoosePieces: countedQuantity % Math.max(1, product.piecesPerCarton || 1),
        difference,
        valuationDifference,
        notes: rawItem.notes?.trim(),
        status,
      });
    }

    const netPiecesDifference = totalCountedPieces - totalExpectedPieces;
    const netValuationDifference = round2(totalSurplusValuation - totalShortageValuation);

    const defaultTitle = params.title?.trim() || `محضر جرد ${
      params.periodType === 'daily' ? 'يومي' :
      params.periodType === 'weekly' ? 'أسبوعي' :
      params.periodType === 'monthly' ? 'شهري' : 'فترة مخصصة'
    } — ${params.startDate}`;

    const auditRecord: InventoryAuditRecord = {
      id: auditId,
      auditNumber,
      periodType: params.periodType,
      startDate: params.startDate,
      endDate: params.endDate,
      auditDate: new Date().toISOString(),
      title: defaultTitle,
      items: auditItems,
      totalExpectedPieces,
      totalCountedPieces,
      totalSurplusPieces,
      totalShortagePieces,
      netPiecesDifference,
      totalSurplusValuation,
      totalShortageValuation,
      netValuationDifference,
      status: 'draft',
      notes: params.notes?.trim(),
      conductedBy: params.performedBy,
      createdAt: new Date().toISOString(),
    };

    db.inventoryAudits.unshift(auditRecord);
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'INVENTORY_AUDIT_CREATED',
      'InventoryAudit',
      auditRecord.id,
      params.performedBy,
      `إنشاء مسودة محضر جرد رقم ${auditRecord.auditNumber} بعنوان "${auditRecord.title}" بعدد ${auditRecord.items.length} صنف (عجز: ${auditRecord.totalShortagePieces}، فائض: ${auditRecord.totalSurplusPieces})`
    );

    persistDatabaseAsync();
    return { success: true, audit: auditRecord };
  },

  confirmInventoryAudit(id: string, performedBy: string): { success: boolean; audit?: InventoryAuditRecord; adjustmentsCreated?: number; error?: string } {
    const db = loadDatabase();
    const audit = (db.inventoryAudits || []).find(a => a.id === id);
    if (!audit) {
      return { success: false, error: 'محضر الجرد غير موجود' };
    }
    if (audit.status === 'confirmed') {
      return { success: false, error: 'تم اعتماد محضر الجرد مسبقاً ولا يمكن تطبيقه مرتين' };
    }
    if (audit.status === 'cancelled') {
      return { success: false, error: 'هذا المحضر ملغي ولا يمكن اعتماده' };
    }

    let adjustmentsCreated = 0;
    const nowIso = new Date().toISOString();

    for (const item of audit.items) {
      if (item.difference === 0) continue;

      const product = db.products.find(p => p.id === item.productId);
      if (!product) continue;

      const previousStock = product.quantity;
      const newStock = item.countedQuantity;
      alignBatchQuantity(product,newStock);
      product.quantity = newStock;
      alignTrackedBatchesToProductQuantity(product);
      product.status = determineStockStatus(product.quantity, product.minStockLimit);
      product.updatedAt = nowIso;

      const movement: StockMovement = {
        id: generateUniqueEntityId('MOV-ADJ'),
        type: 'adjustment',
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode || '',
        quantity: Math.abs(item.difference),
        previousStock,
        newStock,
        unitCost: item.costPrice,
        reference: audit.auditNumber,
        party: 'محضر جرد معتمد',
        notes: item.difference > 0
          ? `تسوية فائض جرد معتمد بمحضر ${audit.auditNumber} (+${item.difference} قطعة). ${item.notes || ''}`.trim()
          : `تسوية عجز جرد معتمد بمحضر ${audit.auditNumber} (${item.difference} قطعة). ${item.notes || ''}`.trim(),
        performedBy,
        timestamp: nowIso,
      };

      db.movements.unshift(movement);
      adjustmentsCreated++;
    }

    audit.status = 'confirmed';
    audit.confirmedBy = performedBy;
    audit.confirmedAt = nowIso;
    db.updatedAt = nowIso;

    this.recordAuditLog(
      'INVENTORY_AUDIT_CONFIRMED',
      'InventoryAudit',
      audit.id,
      performedBy,
      `اعتماد وتطبيق محضر الجرد رقم ${audit.auditNumber} بنجاح، وتحديث أرصدة ${adjustmentsCreated} صنف في المخزن`
    );

    persistDatabaseAsync();
    return { success: true, audit, adjustmentsCreated };
  },

  deleteInventoryAudit(id: string, performedBy?: string): { success: boolean; error?: string } {
    const db = loadDatabase();
    if (!Array.isArray(db.inventoryAudits)) {
      return { success: false, error: 'محضر الجرد غير موجود' };
    }
    const index = db.inventoryAudits.findIndex(a => a.id === id);
    if (index === -1) {
      return { success: false, error: 'محضر الجرد غير موجود' };
    }

    const audit = db.inventoryAudits[index];
    if (audit.status === 'confirmed') {
      return { success: false, error: 'لا يمكن حذف محضر جرد معتمد للحفاظ على دقة السجلات المحاسبية والمخزنية' };
    }

    db.inventoryAudits.splice(index, 1);
    db.updatedAt = new Date().toISOString();

    this.recordAuditLog(
      'INVENTORY_AUDIT_DELETED',
      'InventoryAudit',
      id,
      performedBy || 'النظام',
      `حذف مسودة محضر الجرد رقم ${audit.auditNumber}`
    );

    persistDatabaseAsync();
    return { success: true };
  },
};


// Keep every multi-record domain operation atomic. Operation IDs are replayed
// only for byte-equivalent requests; a changed request with the same ID fails.
for (const name of [
  'stockAdjustment','confirmInventoryAudit','updateSettings','createProduct','updateProduct','stockIn','stockOut',
  'recordFinancialEntry','createPurchaseInvoice','updatePurchaseInvoice','deletePurchaseInvoice',
  'createStockOutInvoice','deleteStockOutInvoice','recordCustomerReturn','recordSupplierReturn','deleteReturn',
  'createPaymentVoucher','cancelPaymentVoucher','repairLegacyPayment','updateDocumentNotes',
  'createExpense','deleteExpense','createExpenseCategory','updateExpenseCategory',
] as const) {
  const operation = InventoryRepository[name];
  (InventoryRepository as any)[name] = function (...args: any[]) {
    const operationId = args[0] && typeof args[0] === 'object' && typeof args[0].operationId === 'string'
      ? args[0].operationId
      : undefined;
    const signature = operationId ? JSON.stringify([name, ...args]) : '';
    if (operationId) {
      const prior = dbCache.localOperations?.find(operation => operation.id === operationId);
      if (prior) {
        return prior.signature === signature
          ? structuredClone(prior.result)
          : { success: false, error: 'معرف العملية مستخدم لطلب مختلف' };
      }
    }

    const snapshot = snapshotDatabase(dbCache);
    const priorPending = pendingSave;
    transactionDepth++;
    try {
      const result = (operation as Function).apply(InventoryRepository, args);
      if (!result.success) {
        restoreDatabase(dbCache, snapshot);
        pendingSave = priorPending;
      } else if (operationId) {
        dbCache.localOperations ||= [];
        dbCache.localOperations.push({ id: operationId, signature, result: structuredClone(result) });
        pendingSave = true;
      }
      transactionDepth--;
      if (transactionDepth === 0 && pendingSave) {
        pendingSave = false;
        save(dbCache);
      }
      return result;
    } catch (error) {
      if (transactionDepth > 0) transactionDepth--;
      restoreDatabase(dbCache, snapshot);
      pendingSave = priorPending;
      if (error instanceof PaymentValidationError) return { success: false, error: error.message };
      throw error;
    }
  };
}
return InventoryRepository;
}
