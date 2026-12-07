import { expiryAlerts as evaluateExpiryAlerts, inventoryDay, type ExpiryAlert } from '../utils/expiry';
import { apiFetch } from '../services/api';
import { useAuth } from './AuthContext';
import { useToast, type ToastItem } from './ToastContext';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode } from 'react';
import {
  AppPreferencesSettings,
  ExpenseCategory,
  ExpenseRecord,
  FinancialEntry,
  OpeningBalanceConfig,
  Product,
  StockMovement,
  Supplier,
  InventoryReturn,
  InventoryStats,
  CompanyRecord,
  AppUser,
  StorageStatus,
  UserStatus,
  ReorderAlert,
  SalesDelegate,
  PurchaseInvoice,
  StockOutInvoice,
  InventoryAuditRecord,
  AuditPeriodType,
  UnifiedInvoiceSummary,
  PaymentVoucher,
  PaymentMethod,
  PartyType,
  LinkedInvoiceType,
  InvoiceReturnStatus,
} from '../types/inventory';
import {
  calculateStockMetrics,
  evaluateReorderAlerts,
  playReorderAlertSound,
} from '../utils/inventory';
import { parseBarcode, ParsedBarcodeResult } from '../utils/barcodeParser';
import { getDocumentLabel } from '../domain/documentRegistry';

interface InventoryContextType {
  updateDocumentNotes:(type:string,id:string,notes:string)=>Promise<{success:boolean;error?:string}>;
  cancelPaymentVoucher:(id:string,reason?:string)=>Promise<{success:boolean;error?:string}>;
  expiryAlerts: ExpiryAlert[];
  expiryAlertDays: number;
  setExpiryAlertDays: (days:number)=>void;
  financialEntries: FinancialEntry[];
  expenses: ExpenseRecord[];
  expenseCategories: ExpenseCategory[];
  productCategories: string[];
  productUnits: string[];
  openingBalance: OpeningBalanceConfig | null;
  appSettings: AppPreferencesSettings;
  products: Product[];
  movements: StockMovement[];
  returns: InventoryReturn[];
  suppliers: Supplier[];
  companies: CompanyRecord[];
  users: AppUser[];
  storeName: string;
  setStoreName: (name: string) => void;
  currency: string;
  setCurrency: (c: string) => void;
  stats: InventoryStats;
  reorderAlerts: ReorderAlert[];
  isSoundEnabled: boolean;
  toggleSound: () => void;
  toasts: ToastItem[];
  searchTerm: string;
  isLoading: boolean;

  // Actions
  setSearchTerm: (term: string) => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
  refreshData: () => Promise<void>;

  // Inventory business operations (Server-Authoritative)
  searchProducts: (query: string, options?: { companyId?: string; limit?: number }) => Promise<Product[]>;
  addProduct: (productData: Partial<Product>) => Promise<{ success: boolean; product?: Product; error?: string }>;
  updateProduct: (id: string, updates: Partial<Product>) => Promise<{ success: boolean; error?: string }>;
  setProductArchived: (id: string, archived: boolean) => Promise<{ success: boolean; error?: string }>;
  deleteProduct: (id: string) => Promise<{ success: boolean; error?: string }>;
  lookupBarcode: (barcode: string) => Promise<{
    found: boolean;
    error?: boolean;
    product?: Product;
    message?: string;
    parsed?: ParsedBarcodeResult;
  }>;
  linkBarcodeToProduct: (productId: string, barcode: string) => Promise<{ success: boolean; product?: Product; error?: string }>;

  stockIn: (params: {
    productId: string;
    quantity: number;
    supplierName?: string;
    reference: string;
    unitCost?: number;
    batchNumber?: string;
    expiryDate?: string;
    notes?: string;
  }) => Promise<{ success: boolean; error?: string }>;

  stockOut: (params: {
    productId: string;
    quantity: number;
    party: string;
    reference: string;
    notes?: string;
  }) => Promise<{ success: boolean; error?: string }>;

  recordCustomerReturn: (params: {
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
    batchNumber?: string;
    notes?: string;
  }) => Promise<{
    success: boolean;
    returnRecord?: InventoryReturn;
    invoice?: StockOutInvoice;
    isFullyReturned?: boolean;
    returnStatus?: InvoiceReturnStatus;
    remainingReturnablePieces?: number;
    error?: string;
  }>;

  recordSupplierReturn: (params: {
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
    batchNumber?: string;
    notes?: string;
  }) => Promise<{
    success: boolean;
    returnRecord?: InventoryReturn;
    invoice?: PurchaseInvoice;
    isFullyReturned?: boolean;
    returnStatus?: InvoiceReturnStatus;
    remainingReturnablePieces?: number;
    error?: string;
  }>;

  stockAdjustment: (
    productId: string,
    newQuantity: number,
    reason: string
  ) => Promise<{ success: boolean; error?: string }>;

  addSupplier: (
    supplierData: Omit<Supplier, 'id' | 'totalSuppliedCount'>
  ) => Promise<{ success: boolean; error?: string }>;
  updateSupplier: (id: string, updates: Partial<Supplier>) => Promise<{ success: boolean; error?: string }>;
  deleteSupplier: (id: string) => Promise<{ success: boolean; error?: string }>;

  // Companies Management (Phase 6)
  addCompany: (
    companyData: {
      name: string;
      type?: string;
      country?: string;
      contactPerson?: string;
      phone?: string;
      notes?: string;
      category?: string;
      code?: string;
      active?: boolean;
    }
  ) => Promise<{ success: boolean; company?: CompanyRecord; error?: string }>;
  createCompany: (
    companyData: {
      name: string;
      type?: string;
      country?: string;
      contactPerson?: string;
      phone?: string;
      notes?: string;
      category?: string;
      code?: string;
      active?: boolean;
    }
  ) => Promise<{ success: boolean; company?: CompanyRecord; error?: string }>;
  updateCompany: (id: string, updates: Partial<CompanyRecord>) => Promise<{ success: boolean; company?: CompanyRecord; error?: string }>;
  deleteCompany: (id: string) => Promise<{ success: boolean; error?: string }>;

  // Sales Delegates & Multi-Item Invoices
  delegates: SalesDelegate[];
  invoices: PurchaseInvoice[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  paymentVouchers: PaymentVoucher[];
  unifiedInvoices: UnifiedInvoiceSummary[];
  fetchDelegates: () => Promise<void>;
  addDelegate: (delegateData: Omit<SalesDelegate, 'id' | 'createdAt'>) => Promise<{ success: boolean; delegate?: SalesDelegate; error?: string }>;
  updateDelegate: (id: string, updates: Partial<SalesDelegate>) => Promise<{ success: boolean; error?: string }>;
  deleteDelegate: (id: string) => Promise<{ success: boolean; error?: string }>;
  fetchInvoices: () => Promise<void>;
  createPurchaseInvoice: (invoiceData: any) => Promise<{ success: boolean; invoice?: PurchaseInvoice; error?: string }>;
  updatePurchaseInvoice: (id: string, updates: any) => Promise<{ success: boolean; invoice?: PurchaseInvoice; error?: string }>;
  deletePurchaseInvoice: (id: string) => Promise<{ success: boolean; error?: string }>;
  fetchStockOutInvoices: () => Promise<void>;
  createStockOutInvoice: (invoiceData: any) => Promise<{ success: boolean; invoice?: StockOutInvoice; error?: string }>;
  deleteStockOutInvoice: (id: string) => Promise<{ success: boolean; error?: string }>;
  deleteReturn: (id: string) => Promise<{ success: boolean; error?: string }>;
  fetchPaymentVouchers: () => Promise<void>;
  createPaymentVoucher: (params: {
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
  }) => Promise<{ success: boolean; voucher?: PaymentVoucher; error?: string }>;

  // Flexible Inventory Auditing (Stocktaking / المطابقة والجرد الفعلي)
  inventoryAudits: InventoryAuditRecord[];
  fetchInventoryAudits: () => Promise<void>;
  createInventoryAudit: (params: {
    periodType: AuditPeriodType;
    startDate: string;
    endDate: string;
    title?: string;
    items: Array<{ productId: string; countedQuantity: number; notes?: string }>;
    notes?: string;
  }) => Promise<{ success: boolean; audit?: InventoryAuditRecord; error?: string }>;
  confirmInventoryAudit: (id: string) => Promise<{ success: boolean; audit?: InventoryAuditRecord; adjustmentsCreated?: number; error?: string }>;
  deleteInventoryAudit: (id: string) => Promise<{ success: boolean; error?: string }>;

  // User Management (Phase 3)
  fetchUsers: () => Promise<void>;
  inviteUser: (userData: {
    fullName: string;
    email: string;
    username: string;
    temporaryPassword?: string;
  }) => Promise<{ success: boolean; user?: AppUser; invitationLink?: string; error?: string }>;
  setUserStatus: (userId: string, status: UserStatus) => Promise<{ success: boolean; error?: string }>;
  deleteUser: (userId: string) => Promise<{ success: boolean; error?: string }>;

  // Cloud storage (Supabase database + Storage)
  workspaceStatus: StorageStatus | null;
  fetchWorkspaceStatus: () => Promise<StorageStatus | null>;
  syncGoogleWorkspace: () => Promise<{ success: boolean; message?: string; error?: string }>;
  createDriveBackup: (notes?: string) => Promise<{ success: boolean; backupUrl?: string; backupName?: string; error?: string }>;
  uploadReportToDrive: (fileName: string, mimeType: string, content: string | Blob, folderName?: string) => Promise<{ success: boolean; url?: string; error?: string }>;
  auditLogs: any[];
  fetchAuditLogs: () => Promise<void>;

  importBackupData: (jsonData: string) => Promise<boolean>;
  getBackupJSON: () => string;

  createExpense: (params: { date: string; categoryId?: string; categoryName?: string; amount: number; note?: string }) => Promise<{ success: boolean; expense?: ExpenseRecord; error?: string }>;
  deleteExpense: (id: string) => Promise<{ success: boolean; error?: string }>;
  createExpenseCategory: (name: string) => Promise<{ success: boolean; category?: ExpenseCategory; error?: string }>;
  updateExpenseCategory: (id: string, updates: { name?: string; isActive?: boolean }) => Promise<{ success: boolean; category?: ExpenseCategory; error?: string }>;
  updateTenantSettings: (patch: {
    storeName?: string;
    currency?: string;
    expiryAlertDays?: number;
    openingBalance?: { amount: number; asOfDate: string } | null;
    productCategories?: string[];
    productUnits?: string[];
    appSettings?: AppPreferencesSettings;
  }) => Promise<{ success: boolean; error?: string }>;
}

const InventoryContext = createContext<InventoryContextType | undefined>(undefined);

function uniqueRecords<T extends { id?: string }>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.filter((record): record is T => {
    if (!record || typeof record !== 'object') return false;
    const id = typeof (record as T).id === 'string' ? (record as T).id!.trim() : '';
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [returns, setReturns] = useState<InventoryReturn[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [delegates, setDelegates] = useState<SalesDelegate[]>([]);
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);
  const [financialEntries, setFinancialEntries] = useState<FinancialEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [productCategories, setProductCategories] = useState<string[]>([]);
  const [productUnits, setProductUnits] = useState<string[]>([]);
  const [openingBalance, setOpeningBalance] = useState<OpeningBalanceConfig | null>(null);
  const [appSettings, setAppSettings] = useState<AppPreferencesSettings>({});
  const [stockOutInvoices, setStockOutInvoices] = useState<StockOutInvoice[]>([]);
  const [paymentVouchers, setPaymentVouchers] = useState<PaymentVoucher[]>([]);
  const [inventoryAudits, setInventoryAudits] = useState<InventoryAuditRecord[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [workspaceStatus, setWorkspaceStatus] = useState<StorageStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [storeName, setStoreName] = useState('مخازن Hesabi');
  const [currency, setCurrency] = useState('ج.م');
  const [expiryAlertDays,setExpiryAlertDays]=useState(60);
  const [expiryDay,setExpiryDay]=useState(()=>inventoryDay());
  useEffect(()=>{const timer=window.setInterval(()=>setExpiryDay(inventoryDay()),30000);return ()=>window.clearInterval(timer);},[]);
  const operationalProducts=useMemo(()=>products.filter(product=>!product.isArchived),[products]);
  const expiryAlerts=useMemo(()=>evaluateExpiryAlerts(operationalProducts,expiryAlertDays,expiryDay),[operationalProducts,expiryAlertDays,expiryDay]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { status: authStatus, currentUser, refresh: refreshAuth } = useAuth();
  const { toasts, showToast, removeToast } = useToast();
  const refreshRequestVersion = useRef(0);

  // Re-calculate stats
  const stats = useMemo(() => calculateStockMetrics(operationalProducts), [operationalProducts]);

  // Real-time evaluation of Reorder Point (حد الطلب) alerts
  const reorderAlerts = useMemo(() => evaluateReorderAlerts(operationalProducts), [operationalProducts]);

  // Unified invoices combination for invoices history view & management
  const unifiedInvoices = useMemo<UnifiedInvoiceSummary[]>(() => {
    const list: UnifiedInvoiceSummary[] = [];

    for (const inv of invoices) {
      list.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: 'purchase',
        date: inv.date,
        partyName: inv.supplierName,
        partyPhone: inv.delegatePhone,
        itemsCount: inv.itemsCount || inv.items?.length || 0,
        totalPieces: inv.totalPieces || (inv.items || []).reduce((acc, it) => acc + (it.quantity || 0), 0),
        grossSubtotal: inv.totalGross,
        totalDiscount: inv.totalDiscounts,
        finalTotal: inv.adjustedNetTotal ?? inv.netTotal,
        paymentStatus: inv.paymentStatus,
        status: inv.status,
        performedBy: inv.performedBy,
        notes: inv.notes,
        rawInvoice: inv,
      });
    }

    for (const inv of stockOutInvoices) {
      list.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: 'stock_out',
        date: inv.date,
        partyName: inv.customerName,
        partyPhone: inv.customerPhone,
        itemsCount: inv.itemsCount || inv.items?.length || 0,
        totalPieces: inv.totalPieces || (inv.items || []).reduce((acc, it) => acc + (it.quantity || 0), 0),
        grossSubtotal: inv.subtotal,
        totalDiscount: inv.totalDiscount,
        finalTotal: inv.adjustedNetTotal ?? inv.finalTotal,
        paymentStatus: inv.paymentStatus,
        status: inv.status,
        performedBy: inv.performedBy,
        notes: inv.notes,
        rawInvoice: inv,
      });
    }

    for (const voucher of paymentVouchers) {
      list.push({
        id: voucher.id,
        invoiceNumber: voucher.voucherNumber,
        type: 'payment',
        isVoid:voucher.status==='void',
        date: voucher.date,
        partyName: voucher.partyName,
        itemsCount: 0,
        totalPieces: 0,
        grossSubtotal: voucher.amount,
        totalDiscount: 0,
        finalTotal: voucher.amount,
        paymentStatus: 'paid',
        status: voucher.status === 'confirmed' ? 'confirmed' : 'pending',
        performedBy: voucher.performedBy,
        notes: voucher.notes,
        rawInvoice: voucher,
      });
    }

    return list.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [invoices, stockOutInvoices, paymentVouchers]);

  // Audio alerts setting (stored in localStorage)
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('v_inventory_sound_muted') !== 'true';
  });

  const toggleSound = () => {
    setIsSoundEnabled(prev => {
      const nextState = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('v_inventory_sound_muted', nextState ? 'false' : 'true');
      }
      return nextState;
    });
  };

  const authFetch = (input: RequestInfo | URL, init?: RequestInit) => apiFetch(input,init,currentUser?.id);

  const fetchWorkspaceStatus = async (): Promise<StorageStatus | null> => {
    try {
      const res = await authFetch('/api/workspace/status');
      if (res.ok) {
        const data = await res.json();
        if (data.status) {
          setWorkspaceStatus(data.status);
          return data.status;
        }
      }
    } catch (err) {
      console.warn('Failed to fetch workspace status:', err);
    }
    return null;
  };

  const syncGoogleWorkspace = async (): Promise<{ success: boolean; message?: string; error?: string }> => {
    try {
      const res = await authFetch('/api/workspace/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'تعذرت مزامنة البيانات مع Supabase', 'error');
        return { success: false, error: data.error };
      }

      if (data.status) setWorkspaceStatus(data.status);
      showToast(data.message || 'البيانات محفوظة في Supabase');
      await refreshData();
      await fetchAuditLogs();
      return { success: true, message: data.message };
    } catch (err: any) {
      showToast('خطأ في الاتصال أثناء المزامنة', 'error');
      return { success: false, error: err.message };
    }
  };

  const createDriveBackup = async (notes?: string): Promise<{ success: boolean; backupUrl?: string; backupName?: string; error?: string }> => {
    try {
      const res = await authFetch('/api/workspace/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إنشاء النسخة الاحتياطية', 'error');
        return { success: false, error: data.error };
      }

      if (data.status) setWorkspaceStatus(data.status);
      showToast(`تم إنشاء النسخة الاحتياطية بنجاح: ${data.backupName || ''}`);
      await fetchAuditLogs();
      return { success: true, backupUrl: data.backupUrl, backupName: data.backupName };
    } catch (err: any) {
      showToast('خطأ في الاتصال أثناء إنشاء النسخة الاحتياطية', 'error');
      return { success: false, error: err.message };
    }
  };

  const uploadReportToDrive = async (
    fileName: string,
    mimeType: string,
    content: string | Blob,
    folderName: string = 'Reports'
  ): Promise<{ success: boolean; url?: string; error?: string }> => {
    try {
      const fileData =
        content instanceof Blob
          ? await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(reader.error || new Error('تعذر قراءة ملف التقرير'));
              reader.readAsDataURL(content);
            })
          : undefined;
      const res = await authFetch('/api/workspace/upload-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName,
          mimeType,
          ...(fileData ? { fileData } : { content }),
          folderName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حفظ الملف في التخزين السحابي', 'error');
        return { success: false, error: data.error };
      }

      showToast(`تم حفظ الملف «${fileName}» بنجاح في التخزين السحابي`);
      await fetchAuditLogs();
      return { success: true, url: data.url };
    } catch (err: any) {
      showToast('خطأ في الاتصال أثناء حفظ الملف', 'error');
      return { success: false, error: err.message };
    }
  };

  const fetchAuditLogs = async (): Promise<void> => {
    try {
      const res = await authFetch('/api/inventory/audit-logs');
      if (res.ok) {
        const data = await res.json();
        setAuditLogs(data.logs || []);
      }
    } catch (err) {
      console.warn('Failed to fetch audit logs:', err);
    }
  };

  const refreshData = async () => {
    const requestVersion = ++refreshRequestVersion.current;
    setIsLoading(true);
    try {
      const res = await authFetch('/api/inventory/data', { cache: 'no-store' });
      if (res.status === 401) {
        if (requestVersion !== refreshRequestVersion.current) return;
        await refreshAuth();
        return;
      }
      if (!res.ok) throw new Error('فشل جلب البيانات');
      const data = await res.json();
      // A slow older fetch must not overwrite a newer mutation snapshot.
      if (requestVersion !== refreshRequestVersion.current) return;
      setExpiryAlertDays(Number.isSafeInteger(data.expiryAlertDays) ? Math.max(60, data.expiryAlertDays) : 60);
      setFinancialEntries(data.financialEntries || []);
      setExpenses(uniqueRecords<ExpenseRecord>(data.expenses));
      setExpenseCategories(uniqueRecords<ExpenseCategory>(data.expenseCategories));
      setProductCategories(Array.isArray(data.productCategories) ? data.productCategories : []);
      setProductUnits(Array.isArray(data.productUnits) ? data.productUnits : []);
      setOpeningBalance(data.openingBalance ?? null);
      setAppSettings(data.appSettings && typeof data.appSettings === 'object' ? data.appSettings : {});
      const normalizedProducts = (data.products || []).map((p: Product) => ({
        ...p,
        batches: Array.isArray(p?.batches) ? p.batches : [],
      }));
      setProducts(uniqueRecords<Product>(normalizedProducts));
      setMovements(uniqueRecords<StockMovement>(data.movements));
      setReturns(uniqueRecords<InventoryReturn>(data.returns));
      setSuppliers(uniqueRecords<Supplier>(data.suppliers));
      setCompanies(uniqueRecords<CompanyRecord>(data.companies));
      setDelegates(uniqueRecords<SalesDelegate>(data.delegates));
      setInvoices(uniqueRecords<PurchaseInvoice>(data.purchaseInvoices));
      setStockOutInvoices(uniqueRecords<StockOutInvoice>(data.stockOutInvoices));
      setPaymentVouchers(uniqueRecords<PaymentVoucher>(data.paymentVouchers));
      setInventoryAudits(uniqueRecords<InventoryAuditRecord>(data.inventoryAudits));
      setAuditLogs(uniqueRecords<any>(data.auditLogs));
      if (data.storeName) setStoreName(data.storeName);
      if (data.currency) setCurrency(data.currency);
      void fetchWorkspaceStatus();
    } catch (err) {
      if (requestVersion === refreshRequestVersion.current) {
        showToast('تعذر تحميل بيانات المخزون. يرجى المحاولة مرة أخرى.', 'error');
      }
    } finally {
      if (requestVersion === refreshRequestVersion.current) {
        setIsLoading(false);
      }
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await authFetch('/api/admin/users');
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch (err) {
      console.error('Failed fetching users:', err);
    }
  };

  useEffect(() => {
    if (authStatus === 'authenticated' && currentUser?.id) {
      void refreshData();
      return;
    }
    if (authStatus !== 'loading') {
      refreshRequestVersion.current++;
      setProducts([]);
      setMovements([]);
      setReturns([]);
      setSuppliers([]);
      setInvoices([]);
      setStockOutInvoices([]);
      setPaymentVouchers([]);
      setInventoryAudits([]);
      setFinancialEntries([]);
      setCompanies([]);
      setDelegates([]);
      setUsers([]);
      setAuditLogs([]);
      setWorkspaceStatus(null);
      setIsLoading(false);
    }
  }, [authStatus, currentUser?.id]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !currentUser) return;
    const refreshStatus = () => { if (document.visibilityState === 'visible') void fetchWorkspaceStatus(); };
    const timer = window.setInterval(refreshStatus, 30000);
    return () => window.clearInterval(timer);
  }, [authStatus, currentUser?.id]);

  // Search Products from Live Database
  const searchProducts = async (
    query: string,
    options?: { companyId?: string; limit?: number }
  ): Promise<Product[]> => {
    try {
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (options?.companyId) params.set('companyId', options.companyId);
      if (options?.limit) params.set('limit', String(options.limit));
      const res = await authFetch(`/api/inventory/products?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.products)) {
          return data.products;
        }
      }
    } catch (err) {
      console.warn('Backend product search failed, falling back to local pool:', err);
    }
    // Fallback to local products array
    const rawQ = (query || '').trim().toLowerCase();
    const companyFilter = options?.companyId?.trim().toLowerCase();
    let pool = products;
    if (companyFilter) {
      pool = pool.filter(p => {
        const matchId = p.supplierId && p.supplierId.toLowerCase() === companyFilter;
        const matchBrand = p.brand && p.brand.toLowerCase() === companyFilter;
        const matchSup = p.supplierName && p.supplierName.toLowerCase() === companyFilter;
        return matchId || matchBrand || matchSup;
      });
    }
    if (!rawQ) return pool.slice(0, options?.limit || 50);

    const normQ = rawQ
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');

    return pool.filter(p => {
      const normName = (p.name || '').toLowerCase()
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي');
      const code = (p.code || '').toLowerCase();
      const bar = (p.barcode || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      return normName.includes(normQ) || code.includes(rawQ) || bar.includes(rawQ) || brand.includes(rawQ);
    }).slice(0, options?.limit || 50);
  };

  // Add Product
  const addProduct = async (productData: Partial<Product>) => {
    try {
      const res = await authFetch('/api/inventory/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إضافة الصنف', 'error');
        return { success: false, error: data.error };
      }

      const safeProduct: Product = {
        ...data.product,
        batches: Array.isArray(data.product?.batches) ? data.product.batches : [],
      };
      await refreshData();
      showToast(`تم إضافة الصنف "${safeProduct.name}" بنجاح!`);
      return { success: true, product: safeProduct };
    } catch {
      showToast('خطأ في الشبكة أثناء إضافة الصنف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Update Product
  const updateProduct = async (id: string, updates: Partial<Product>) => {
    try {
      const res = await authFetch(`/api/inventory/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل الصنف', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast('تم تحديث بيانات الصنف بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الشبكة أثناء التعديل', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const setProductArchived = async (id: string, archived: boolean) => {
    try {
      const res = await authFetch(`/api/inventory/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isArchived: archived }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'تعذر تغيير حالة الصنف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast(archived ? 'تم إيقاف الصنف مع الاحتفاظ بكل تاريخه' : 'تمت إعادة تفعيل الصنف');
      return { success: true };
    } catch {
      showToast('خطأ في الشبكة أثناء تغيير حالة الصنف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Delete Product
  const deleteProduct = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/products/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف الصنف', 'error');
        return { success: false, error: data.error };
      }

      setProducts(prev => prev.filter(p => p.id !== id));
      await refreshData();
      showToast('تم حذف الصنف من المستودع بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الشبكة أثناء الحذف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Intelligent Lookup Barcode
  const lookupBarcode = async (rawCode: string) => {
    if (!rawCode || !rawCode.trim()) {
      return { found: false, message: 'كود الباركود فارغ' };
    }

    const parsed = parseBarcode(rawCode.trim());
    const candidates = [
      parsed.primaryCode,
      ...parsed.alternativeCodes,
      rawCode.trim(),
    ].filter((c, idx, arr) => Boolean(c) && arr.indexOf(c) === idx);

    // 1. Fast local cache lookup
    for (const code of candidates) {
      const clean = code.toLowerCase().trim();
      const localMatch = products.find(p => {
        const pBar = p.barcode?.toLowerCase().trim();
        const pCode = p.code?.toLowerCase().trim();
        if (pBar === clean || pCode === clean) return true;
        if (Array.isArray(p.additionalBarcodes)) {
          return p.additionalBarcodes.some(b => b.toLowerCase().trim() === clean);
        }
        return false;
      });

      if (localMatch) {
        if (localMatch.isArchived) {
          return { found: true, error: true, product: localMatch, message: 'الصنف موجود لكنه موقوف. أعد تفعيله من المخزون قبل استخدامه.', parsed };
        }
        return { found: true, product: localMatch, parsed };
      }
    }

    // 2. Authoritative server lookup for primary and alternative candidates
    try {
      for (const code of candidates) {
        const res = await authFetch(`/api/inventory/barcode/${encodeURIComponent(code)}`);
        if (!res.ok && res.status!==404)throw new Error('Barcode lookup failed');
        if (res.ok) {
          const data = await res.json();
          if (data.found && data.product) {
            if (data.product.isArchived) {
              return { found: true, error: true, product: data.product, message: 'الصنف موجود لكنه موقوف. أعد تفعيله من المخزون قبل استخدامه.', parsed };
            }
            return { found: true, product: data.product, parsed };
          }
        }
      }
      return { found: false, message: 'الصنف غير مسجل في قاعدة بيانات المخزن', parsed };
    } catch {
      return { found: false, error:true, message: 'خطأ في الاتصال بالسيرفر أثناء البحث عن الصنف', parsed };
    }
  };

  // Link additional barcode to existing product
  const linkBarcodeToProduct = async (productId: string, barcode: string) => {
    try {
      const res = await authFetch(`/api/inventory/products/${productId}/barcodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل ربط الباركود الإضافي', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم ربط الباركود الإضافي بالصنف بنجاح!');
      return { success: true, product: data.product };
    } catch {
      showToast('خطأ في الاتصال بالخادم أثناء ربط الباركود', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Stock In (توريد)
  const stockIn = async (params: {
    productId: string;
    quantity: number;
    supplierName?: string;
    reference: string;
    unitCost?: number;
    batchNumber?: string;
    expiryDate?: string;
    notes?: string;
  }) => {
    try {
      const res = await authFetch('/api/inventory/stock-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل استلام الشحنة', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast(`تم استلام وإيداع الشحنة في المخزن بنجاح (رصيد جديد: ${data.product.quantity})`);
      return { success: true };
    } catch {
      showToast('خطأ في الشبكة أثناء استلام الشحنة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Stock Out (صرف لماركت)
  const stockOut = async (params: {
    productId: string;
    quantity: number;
    party: string;
    reference: string;
    notes?: string;
  }) => {
    try {
      const res = await authFetch('/api/inventory/stock-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل صرف البضاعة', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast(`تم صرف البضاعة بنجاح للعميل/الماركت (المتبقي: ${data.product.quantity})`);

      // فحص تنبيه حد الطلب فوراً بعد الصرف
      if (data.product) {
        const remaining = Number(data.product.quantity) || 0;
        const reorderLimit = Number(data.product.minStockLimit) || 0;
        if (remaining <= 0) {
          showToast(`🚨 تنبيه نفاد المخزون: صنف «${data.product.name}» رصيده أصبح صفر! يجب طلب توريد شحنة فوراً.`, 'error');
          playReorderAlertSound('critical');
        } else if (remaining <= reorderLimit) {
          showToast(`⚠️ تنبيه حد الطلب الذكي: رصيد «${data.product.name}» انخفض إلى ${remaining} وهو دون حد إعادة الطلب (${reorderLimit}). يُرجى إصدار أمر شراء.`, 'info');
          playReorderAlertSound('warning');
        }
      }

      return { success: true };
    } catch {
      showToast('خطأ في الشبكة أثناء صرف البضاعة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Customer Return (مرتجع عميل)
  const recordCustomerReturn = async (params: {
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
    batchNumber?: string;
    notes?: string;
  }) => {
    try {
      const res = await authFetch('/api/inventory/returns/customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تسجيل المرتجع', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast(
        params.disposition === 'resaleable'
          ? 'تم تسجيل المرتجع الصالح وإعادته للمخزون القابل للبيع'
          : 'تم حجز المرتجع التالف في رصيد التوالف المعزول لحماية المخزون',
        'info'
      );
      return {
        success: true,
        returnRecord: data.returnRecord,
        invoice: data.invoice,
        isFullyReturned: data.isFullyReturned,
        returnStatus: data.returnStatus,
        remainingReturnablePieces: data.remainingReturnablePieces,
      };
    } catch {
      showToast('خطأ في الاتصال بالخادم أثناء تسجيل المرتجع', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Supplier Return (مرتجع للمورد)
  const recordSupplierReturn = async (params: {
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
    batchNumber?: string;
    notes?: string;
  }) => {
    try {
      const res = await authFetch('/api/inventory/returns/supplier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تسجيل إرجاع البضاعة للمورد', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast('تم تسجيل إرجاع البضاعة للمورد وخصمها من الرصيد بنجاح');

      if (data.product) {
        const remaining = Number(data.product.quantity) || 0;
        const reorderLimit = Number(data.product.minStockLimit) || 0;
        if (remaining <= reorderLimit) {
          showToast(`⚠️ تنبيه ذكي: بعد الإرجاع للمورد، رصيد «${data.product.name}» (${remaining}) وصل إلى حد إعادة الطلب (${reorderLimit}).`, 'info');
          playReorderAlertSound('warning');
        }
      }

      return {
        success: true,
        returnRecord: data.returnRecord,
        invoice: data.invoice,
        isFullyReturned: data.isFullyReturned,
        returnStatus: data.returnStatus,
        remainingReturnablePieces: data.remainingReturnablePieces,
      };
    } catch {
      showToast('خطأ في الاتصال بالخادم أثناء إرجاع البضاعة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Stock Adjustment (تسوية جردية)
  const stockAdjustment = async (
    productId: string,
    newQuantity: number,
    reason: string
  ) => {
    try {
      const res = await authFetch('/api/inventory/adjustment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, newQuantity, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إجراء التسوية الجردية', 'error');
        return { success: false, error: data.error };
      }

      await refreshData();
      showToast('تمت التسوية الجردية وتحديث رصيد المخزن بنجاح');

      if (data.product) {
        const remaining = Number(data.product.quantity) || 0;
        const reorderLimit = Number(data.product.minStockLimit) || 0;
        if (remaining <= reorderLimit) {
          showToast(`⚠️ تنبيه ذكي: نتيجة التسوية الجردية، رصيد «${data.product.name}» (${remaining}) أقل من أو مساوٍ لحد إعادة الطلب (${reorderLimit}).`, 'info');
          playReorderAlertSound('warning');
        }
      }

      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء التسوية', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Add Supplier
  const addSupplier = async (supplierData: Omit<Supplier, 'id' | 'totalSuppliedCount'>) => {
    try {
      const res = await authFetch('/api/inventory/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supplierData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إضافة المورد', 'error');
        return { success: false, error: data.error };
      }

      if (data.supplier) {
        setSuppliers(prev => [data.supplier, ...prev.filter(supplier => supplier.id !== data.supplier.id)]);
      }
      await refreshData();
      showToast(`تم إضافة المورد "${data.supplier.name}" بنجاح!`);
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء إضافة المورد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Update Supplier
  const updateSupplier = async (id: string, updates: Partial<Supplier>) => {
    try {
      const res = await authFetch(`/api/inventory/suppliers/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل بيانات المورد', 'error');
        return { success: false, error: data.error };
      }
      if (data.supplier) {
        setSuppliers(prev => prev.map(supplier => supplier.id === id ? data.supplier : supplier));
      }
      await refreshData();
      showToast('تم تحديث بيانات المورد بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء تعديل المورد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Delete Supplier
  const deleteSupplier = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/suppliers/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف المورد', 'error');
        return { success: false, error: data.error };
      }
      setSuppliers(prev => prev.filter(s => s.id !== id));
      await refreshData();
      showToast('تم حذف المورد بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف المورد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Add Company (Phase 6)
  const addCompany = async (companyData: {
    name: string;
    type?: string;
    country?: string;
    contactPerson?: string;
    phone?: string;
    notes?: string;
    category?: string;
    code?: string;
    active?: boolean;
  }) => {
    try {
      const res = await authFetch('/api/inventory/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(companyData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إضافة الشركة', 'error');
        return { success: false, error: data.error };
      }

      if (data.company) {
        setCompanies(prev => [data.company, ...prev.filter(company => company.id !== data.company.id)]);
      }
      await refreshData();
      showToast(`تم إضافة الشركة / الماركة "${data.company.name}" بنجاح!`);
      return { success: true, company: data.company };
    } catch {
      showToast('خطأ في الاتصال أثناء إضافة الشركة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const updateCompany = async (id: string, updates: Partial<CompanyRecord>) => {
    try {
      const res = await authFetch(`/api/inventory/companies/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل بيانات الشركة', 'error');
        return { success: false, error: data.error };
      }
      if (data.company) {
        setCompanies(prev => prev.map(company => company.id === id ? data.company : company));
      }
      await refreshData();
      showToast('تم تحديث بيانات الشركة بنجاح!');
      return { success: true, company: data.company };
    } catch {
      showToast('خطأ في الاتصال أثناء تعديل الشركة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteCompany = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/companies/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف الشركة', 'error');
        return { success: false, error: data.error };
      }
      // Reflect the authoritative DELETE immediately. A failed follow-up refresh
      // must not leave the deleted company visible in selectors.
      setCompanies(prev => prev.filter(company => company.id !== id));
      await refreshData();
      showToast('تم حذف الشركة بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف الشركة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Sales Delegates & Multi-Item Invoices Methods
  const fetchDelegates = async () => {
    try {
      const res = await authFetch('/api/inventory/delegates');
      if (res.ok) {
        const data = await res.json();
        setDelegates(uniqueRecords<SalesDelegate>(data.delegates));
      }
    } catch (err) {
      console.warn('Failed to fetch delegates:', err);
    }
  };

  const addDelegate = async (delegateData: Omit<SalesDelegate, 'id' | 'createdAt'>) => {
    try {
      const res = await authFetch('/api/inventory/delegates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(delegateData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إضافة المندوب', 'error');
        return { success: false, error: data.error };
      }
      if (data.delegate) {
        setDelegates(prev => [data.delegate, ...prev.filter(delegate => delegate.id !== data.delegate.id)]);
      }
      await refreshData();
      showToast(`تم تسجيل المندوب «${data.delegate.name}» بنجاح!`);
      return { success: true, delegate: data.delegate };
    } catch {
      showToast('خطأ في الاتصال أثناء إضافة المندوب', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const updateDelegate = async (id: string, updates: Partial<SalesDelegate>) => {
    try {
      const res = await authFetch(`/api/inventory/delegates/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل بيانات المندوب', 'error');
        return { success: false, error: data.error };
      }
      if (data.delegate) {
        setDelegates(prev => prev.map(delegate => delegate.id === id ? data.delegate : delegate));
      }
      await refreshData();
      showToast('تم تحديث بيانات المندوب بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء تعديل المندوب', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteDelegate = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/delegates/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف المندوب', 'error');
        return { success: false, error: data.error };
      }
      setDelegates(prev => prev.filter(delegate => delegate.id !== id));
      await refreshData();
      showToast('تم حذف المندوب بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف المندوب', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const fetchInvoices = async () => {
    try {
      const res = await authFetch('/api/inventory/invoices');
      if (res.ok) {
        const data = await res.json();
        setInvoices(uniqueRecords<PurchaseInvoice>(data.invoices));
      }
    } catch (err) {
      console.warn('Failed to fetch invoices:', err);
    }
  };

  const createPurchaseInvoice = async (invoiceData: Partial<PurchaseInvoice>) => {
    try {
      const res = await authFetch('/api/inventory/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invoiceData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حفظ الفاتورة', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast(`تم ترحيل ${getDocumentLabel('purchase_invoice')} «${data.invoice.invoiceNumber}» وتحديث المخزون وحساب المورد مرة واحدة`);
      return { success: true, invoice: data.invoice };
    } catch {
      showToast('خطأ في الاتصال أثناء تسجيل الفاتورة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const updatePurchaseInvoice = async (id: string, updates: any) => {
    try {
      const res = await authFetch(`/api/inventory/invoices/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل الفاتورة', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast(`تم تعديل الفاتورة «${data.invoice.invoiceNumber}» وتحديث أرصدة المخزن بنجاح!`);
      return { success: true, invoice: data.invoice };
    } catch {
      showToast('خطأ في الاتصال أثناء تعديل الفاتورة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deletePurchaseInvoice = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/invoices/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف الفاتورة', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم عكس فاتورة المشتريات وإثبات الحركة العكسية مع الاحتفاظ بالمستند الأصلي');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف الفاتورة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const fetchStockOutInvoices = async () => {
    try {
      const res = await authFetch('/api/inventory/stock-out-invoices');
      if (res.ok) {
        const data = await res.json();
        setStockOutInvoices(data.invoices || []);
      }
    } catch (err) {
      console.warn('Failed to fetch stock out invoices:', err);
    }
  };

  const createStockOutInvoice = async (invoiceData: Partial<StockOutInvoice>) => {
    try {
      const res = await authFetch('/api/inventory/stock-out-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invoiceData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حفظ وتأكيد فاتورة الصرف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast(`تم ترحيل ${getDocumentLabel('sales_invoice')} «${data.invoice.invoiceNumber}» وتحديث المخزون وحساب العميل مرة واحدة`);
      return { success: true, invoice: data.invoice };
    } catch {
      showToast('خطأ في الاتصال أثناء تسجيل فاتورة الصرف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteStockOutInvoice = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/stock-out-invoices/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف فاتورة الصرف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم عكس فاتورة المبيعات وإعادة كمياتها للمخزون مع الاحتفاظ بالمستند الأصلي');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف فاتورة الصرف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteReturn = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/returns/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف سجل المرتجع', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم عكس المرتجع وتسجيل حركة التصحيح مع الاحتفاظ بالسجل الأصلي');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف المرتجع', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const fetchPaymentVouchers = async () => {
    try {
      const res = await authFetch('/api/inventory/payment-vouchers');
      if (res.ok) {
        const data = await res.json();
        setPaymentVouchers(data.vouchers || []);
      }
    } catch (err) {
      console.warn('Failed to fetch payment vouchers:', err);
    }
  };

  const updateDocumentNotes=async(type:string,id:string,notes:string)=>{
    const response=await authFetch(`/api/inventory/document-notes/${type}/${encodeURIComponent(id)}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({notes})});const result=await response.json();if(response.ok)await refreshData();return {success:response.ok,error:result.error};
  };
  const cancelPaymentVoucher=async(id:string,reason='إلغاء من شاشة الحسابات')=>{
    const response=await authFetch(`/api/inventory/payment-vouchers/${encodeURIComponent(id)}/void`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason})});const result=await response.json();if(response.ok)await refreshData();else showToast(result.error || 'تعذر إلغاء السند','error');return {success:response.ok,error:result.error};
  };

  const createPaymentVoucher = async (params: {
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
  }) => {
    try {
      const res = await authFetch('/api/inventory/payment-vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إصدار فاتورة السداد', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast(`تم إصدار فاتورة ${data.voucher.voucherNumber} وتحديث الفواتير والأرصدة فوراً`);
      return { success: true, voucher: data.voucher as PaymentVoucher };
    } catch {
      showToast('خطأ في الاتصال أثناء إصدار فاتورة السداد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // User Management Actions (Phase 3)
  const inviteUser = async (userData: {
    fullName: string;
    email: string;
    username: string;
    temporaryPassword?: string;
  }) => {
    try {
      const res = await authFetch('/api/admin/users/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userData),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل إنشاء حساب المشاهد', 'error');
        return { success: false, error: data.error };
      }

      await fetchUsers();
      showToast(`تم السماح للمشاهد "${data.user.fullName}" بنجاح!`);
      return { success: true, user: data.user, invitationLink: data.invitationLink };
    } catch {
      showToast('خطأ في الاتصال أثناء إنشاء الحساب', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const setUserStatus = async (userId: string, status: UserStatus) => {
    try {
      const res = await authFetch(`/api/admin/users/${userId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل تعديل حالة الحساب', 'error');
        return { success: false, error: data.error };
      }

      await fetchUsers();
      showToast(status === 'active' ? 'تم تنشيط الحساب بنجاح' : 'تم تعطيل الحساب بنجاح وإلغاء جلساته');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء تعديل الحالة', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteUser = async (userId: string) => {
    try {
      const res = await authFetch(`/api/admin/users/${userId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف الحساب', 'error');
        return { success: false, error: data.error };
      }

      await fetchUsers();
      showToast('تم حذف الحساب بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف الحساب', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  // Get backup JSON string
  const getBackupJSON = () => {
    return JSON.stringify(
      {
        products,
        movements,
        returns,
        suppliers,
        companies,
        delegates,
        purchaseInvoices: invoices,
        financialEntries,
        stockOutInvoices,
        paymentVouchers,
        inventoryAudits,
        auditLogs,
        storeName,
        currency,
        expiryAlertDays,
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
  };

  // Import JSON backup
  const importBackupData = async (jsonData: string): Promise<boolean> => {
    try {
      const parsed = JSON.parse(jsonData);
      const res = await authFetch('/api/inventory/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      if (res.ok) {
        await refreshData();
        showToast('تم استيراد نسخة البيانات الاحتياطية بنجاح!');
        return true;
      }
      showToast('ملف البيانات غير صالح', 'error');
      return false;
    } catch {
      showToast('فشل استيراد الملف', 'error');
      return false;
    }
  };

  const fetchInventoryAudits = async () => {
    try {
      const res = await authFetch('/api/inventory/audits');
      if (res.ok) {
        const data = await res.json();
        setInventoryAudits(data.audits || []);
      }
    } catch (err) {
      console.warn('Failed to fetch audits:', err);
    }
  };

  const createInventoryAudit = async (params: {
    periodType: AuditPeriodType;
    startDate: string;
    endDate: string;
    title?: string;
    items: Array<{ productId: string; countedQuantity: number; notes?: string }>;
    notes?: string;
  }) => {
    try {
      const res = await authFetch('/api/inventory/audits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حفظ محضر الجرد', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      await fetchInventoryAudits();
      showToast(`تم حفظ مسودة محضر الجرد «${data.audit.auditNumber}» بنجاح! لم يتم تغيير الأرصدة حتى يتم الاعتماد.`);
      return { success: true, audit: data.audit };
    } catch {
      showToast('خطأ في الاتصال بالخادم أثناء حفظ محضر الجرد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const confirmInventoryAudit = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/audits/${id}/confirm`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل اعتماد وتطبيق محضر الجرد', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      await fetchInventoryAudits();
      showToast(`تم اعتماد محضر الجرد «${data.audit.auditNumber}» بنجاح وتحديث أرصدة ${data.adjustmentsCreated || 0} صنف في المخزن!`);
      return { success: true, audit: data.audit, adjustmentsCreated: data.adjustmentsCreated };
    } catch {
      showToast('خطأ في الاتصال بالخادم أثناء اعتماد محضر الجرد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteInventoryAudit = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/audits/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'فشل حذف محضر الجرد', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      await fetchInventoryAudits();
      showToast('تم حذف مسودة محضر الجرد بنجاح');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف محضر الجرد', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const createExpense = async (params: { date: string; categoryId?: string; categoryName?: string; amount: number; note?: string }) => {
    try {
      const res = await authFetch('/api/inventory/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || 'تعذر تسجيل المصروف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم تسجيل المصروف وخصمه من الخزينة');
      return { success: true, expense: data.expense };
    } catch {
      showToast('خطأ في الاتصال أثناء تسجيل المصروف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const deleteExpense = async (id: string) => {
    try {
      const res = await authFetch(`/api/inventory/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || 'تعذر حذف المصروف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      showToast('تم حذف المصروف وإعادة القيمة للخزينة');
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حذف المصروف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const createExpenseCategory = async (name: string) => {
    try {
      const res = await authFetch('/api/inventory/expense-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || 'تعذر إضافة التصنيف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      return { success: true, category: data.category };
    } catch {
      showToast('خطأ في الاتصال أثناء إضافة التصنيف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const updateExpenseCategory = async (id: string, updates: { name?: string; isActive?: boolean }) => {
    try {
      const res = await authFetch(`/api/inventory/expense-categories/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || 'تعذر تحديث التصنيف', 'error');
        return { success: false, error: data.error };
      }
      await refreshData();
      return { success: true, category: data.category };
    } catch {
      showToast('خطأ في الاتصال أثناء تحديث التصنيف', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  const updateTenantSettings: InventoryContextType['updateTenantSettings'] = async patch => {
    try {
      const res = await authFetch('/api/inventory/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'تعذر حفظ الإعدادات', 'error');
        return { success: false, error: data.error };
      }
      if (patch.storeName?.trim()) setStoreName(patch.storeName.trim());
      if (patch.currency?.trim()) setCurrency(patch.currency.trim());
      if (patch.expiryAlertDays !== undefined) setExpiryAlertDays(patch.expiryAlertDays);
      if (patch.openingBalance !== undefined) setOpeningBalance(patch.openingBalance);
      if (patch.productCategories !== undefined) setProductCategories(patch.productCategories);
      if (patch.productUnits !== undefined) setProductUnits(patch.productUnits);
      if (patch.appSettings !== undefined) setAppSettings(prev => ({ ...prev, ...patch.appSettings }));
      await refreshData();
      return { success: true };
    } catch {
      showToast('خطأ في الاتصال أثناء حفظ الإعدادات', 'error');
      return { success: false, error: 'خطأ في الشبكة' };
    }
  };

  return (
    <InventoryContext.Provider
      value={{
        products,
        movements,
        returns,
        suppliers,
        companies,
        users,
        storeName,
        setStoreName,
        currency,
        setCurrency,
        stats,
        expiryAlerts,
        expiryAlertDays,
        setExpiryAlertDays,
        reorderAlerts,
        isSoundEnabled,
        toggleSound,
        toasts,
        searchTerm,
        isLoading,
        setSearchTerm,
        showToast,
        removeToast,
        refreshData,
        searchProducts,
        addProduct,
        updateProduct,
        setProductArchived,
        deleteProduct,
        lookupBarcode,
        linkBarcodeToProduct,
        stockIn,
        stockOut,
        recordCustomerReturn,
        recordSupplierReturn,
        stockAdjustment,
        addSupplier,
        updateSupplier,
        deleteSupplier,
        addCompany,
        createCompany: addCompany,
        updateCompany,
        deleteCompany,
        delegates,
        invoices,
        purchaseInvoices: invoices,
        financialEntries,
        expenses,
        expenseCategories,
        productCategories,
        productUnits,
        openingBalance,
        appSettings,
        stockOutInvoices,
        paymentVouchers,
        unifiedInvoices,
        fetchDelegates,
        addDelegate,
        updateDelegate,
        deleteDelegate,
        fetchInvoices,
        createPurchaseInvoice,
        updatePurchaseInvoice,
        deletePurchaseInvoice,
        fetchStockOutInvoices,
        createStockOutInvoice,
        deleteStockOutInvoice,
        deleteReturn,
        fetchPaymentVouchers,
        updateDocumentNotes,
        cancelPaymentVoucher,
        createPaymentVoucher,
        inventoryAudits,
        fetchInventoryAudits,
        createInventoryAudit,
        confirmInventoryAudit,
        deleteInventoryAudit,
        fetchUsers,
        inviteUser,
        setUserStatus,
        deleteUser,
        workspaceStatus,
        fetchWorkspaceStatus,
        syncGoogleWorkspace,
        createDriveBackup,
        uploadReportToDrive,
        auditLogs,
        fetchAuditLogs,
        importBackupData,
        getBackupJSON,
        createExpense,
        deleteExpense,
        createExpenseCategory,
        updateExpenseCategory,
        updateTenantSettings,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory() {
  const context = useContext(InventoryContext);
  if (!context) {
    throw new Error('useInventory must be used within an InventoryProvider');
  }
  return context;
}
