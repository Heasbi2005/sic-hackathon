/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Root Test Setup, State Factories & Deterministic Isolation Sandbox
 * For V-Inventory System (Node.js & TypeScript Test Suite)
 */

import {
  Product,
  StockMovement,
  Supplier,
  CompanyRecord,
  SalesDelegate,
  PurchaseInvoice,
  StockOutInvoice,
  InventoryReturn,
  InventoryAuditRecord,
  AppUser,
} from '../src/types/inventory';

// ============================================================================
// 1. DETERMINISTIC STATE FACTORIES
// ============================================================================

export function createMockProduct(overrides?: Partial<Product>): Product {
  const idSuffix = Math.floor(100000 + Math.random() * 900000);
  return {
    id: `PRD-TEST-${idSuffix}`,
    code: `SKU-TEST-${idSuffix}`,
    barcode: `6221000${idSuffix}`,
    name: 'منتج تجريبي غذائي فائق الدقة',
    brand: 'ماركة تجريبية',
    category: 'منتجات ألبان',
    quantity: 100,
    unit: 'قطعة',
    piecesPerCarton: 12,
    costPrice: 20,
    wholesalePrice: 25,
    salePrice: 28,
    minStockLimit: 15,
    location: 'مستودع A - رف 1',
    expiryDate: '2027-12-31',
    supplierId: 'SUP-01',
    supplierName: 'شركة تجريبية للتوريد',
    damagedQuantity: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'available',
    ...overrides,
  };
}

export function createMockSupplier(overrides?: Partial<Supplier>): Supplier {
  const idSuffix = Math.floor(1000 + Math.random() * 9000);
  return {
    id: `SUP-TEST-${idSuffix}`,
    name: `مورد تجريبي ${idSuffix}`,
    contactPerson: 'محمد علي',
    phone: '01012345678',
    email: `supplier${idSuffix}@test.com`,
    address: 'القاهرة - المنطقة الصناعية',
    categories: ['ألبان', 'مشروبات'],
    totalSuppliedCount: 5,
    notes: 'مورد موثوق معتمد',
    ...overrides,
  };
}

export function createMockCompany(overrides?: Partial<CompanyRecord>): CompanyRecord {
  const idSuffix = Math.floor(1000 + Math.random() * 9000);
  return {
    id: `CMP-TEST-${idSuffix}`,
    name: `شركة صناعية تجريبية ${idSuffix}`,
    type: 'manufacturer',
    country: 'مصر',
    notes: 'مصنع أغذية معتمد',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createMockDelegate(overrides?: Partial<SalesDelegate>): SalesDelegate {
  const idSuffix = Math.floor(1000 + Math.random() * 9000);
  return {
    id: `DEL-TEST-${idSuffix}`,
    companyId: 'CMP-01',
    companyName: 'شركة إيديتا',
    name: 'مندوب مبيعات تجريبي',
    phone: '01123456789',
    region: 'الجيزة والهرم',
    notes: 'مندوب رئيسي',
    ...overrides,
  };
}

export function createMockPurchaseInvoice(overrides?: Partial<PurchaseInvoice>): PurchaseInvoice {
  const idSuffix = Math.floor(100000 + Math.random() * 900000);
  return {
    id: `PINV-ID-${idSuffix}`,
    invoiceNumber: `PINV-20261102-${idSuffix}`,
    supplierName: 'شركة التوريدات الحديثة',
    supplierId: 'SUP-01',
    delegateName: 'كريم أحمد',
    delegatePhone: '01234567890',
    date: new Date().toISOString(),
    items: [
      {
        id: `PITEM-${idSuffix}-1`,
        productId: 'PRD-01',
        productName: 'حليب 1 لتر',
        productCode: 'SKU-001',
        barcode: '6221111111111',
        unit: 'قطعة',
        quantityMode: 'pieces',
        cartons: 0,
        pieces: 50,
        quantity: 50,
        piecesPerCarton: 12,
        unitCost: 30,
        originalUnitPrice: 30,
        subtotalGross: 1500,
        discountType: 'percentage',
        discountValue: 10,
        discountPercentage: 10,
        discountAmount: 150,
        subtotalNet: 1350,
        netUnitPrice: 27,
      },
    ],
    itemsCount: 1,
    totalPieces: 50,
    totalGross: 1500,
    totalItemsDiscount: 150,
    invoiceDiscountType: 'fixed',
    invoiceDiscountValue: 0,
    invoiceDiscountAmount: 0,
    totalDiscounts: 150,
    netTotal: 1350,
    status: 'confirmed',
    paymentStatus: 'paid',
    notes: 'فاتورة استلام معتمدة',
    performedBy: 'أمين المستودع التجريبي',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createMockStockOutInvoice(overrides?: Partial<StockOutInvoice>): StockOutInvoice {
  const idSuffix = Math.floor(100000 + Math.random() * 900000);
  return {
    id: `SINV-ID-${idSuffix}`,
    invoiceNumber: `SINV-20261102-${idSuffix}`,
    customerName: 'سوبرماركت البركة',
    customerId: 'CUST-01',
    customerPhone: '01099887766',
    date: new Date().toISOString(),
    items: [
      {
        id: `SITEM-${idSuffix}-1`,
        productId: 'PRD-01',
        productName: 'حليب 1 لتر',
        productCode: 'SKU-001',
        barcode: '6221111111111',
        pieces: 20,
        cartons: 1,
        piecesPerCarton: 12,
        originalUnitPrice: 35,
        discountAmount: 70,
        discountPercentage: 10,
        netUnitPrice: 31.5,
        lineNetTotal: 630,
      },
    ],
    itemsCount: 1,
    totalPieces: 20,
    subtotal: 700,
    totalDiscount: 70,
    additionalCharges: 0,
    finalTotal: 630,
    netTotal: 630,
    status: 'confirmed',
    paymentStatus: 'paid',
    notes: 'إذن صرف وتسليم تجريبي',
    performedBy: 'مسؤول المبيعات التجريبي',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createMockReturn(overrides?: Partial<InventoryReturn>): InventoryReturn {
  const idSuffix = Math.floor(100000 + Math.random() * 900000);
  return {
    id: `RET-${idSuffix}`,
    direction: 'customer',
    productId: 'PRD-01',
    productCode: 'SKU-001',
    productName: 'حليب 1 لتر',
    barcode: '6221111111111',
    quantity: 2,
    unit: 'قطعة',
    reason: 'تلف غطاء العبوة',
    disposition: 'damaged',
    party: 'سوبرماركت البركة',
    originalReference: 'SINV-20261102-001',
    originalUnitPrice: 35,
    originalDiscountPercent: 10,
    originalDiscountAmount: 7,
    netRefundUnitRate: 31.5,
    totalRefundAmount: 63,
    performedBy: 'أمين المستودع',
    timestamp: new Date().toISOString(),
    status: 'confirmed',
    ...overrides,
  };
}

export function createMockAudit(overrides?: Partial<InventoryAuditRecord>): InventoryAuditRecord {
  const idSuffix = Math.floor(1000 + Math.random() * 9000);
  return {
    id: `AUD-${idSuffix}`,
    auditNumber: `AUD-20261102-${idSuffix}`,
    title: 'جرد تجريبي شهري',
    auditDate: new Date().toISOString(),
    periodType: 'monthly',
    conductedBy: 'فريق الجرد والتدقيق',
    status: 'confirmed',
    items: [
      {
        id: `AITEM-${idSuffix}-1`,
        productId: 'PRD-01',
        productCode: 'SKU-001',
        productName: 'حليب 1 لتر',
        barcode: '6221111111111',
        unit: 'قطعة',
        expectedQuantity: 50,
        countedQuantity: 48,
        difference: -2,
        unitCost: 20,
        valuationDifference: -40,
        status: 'shortage',
      },
    ],
    totalShortagePieces: 2,
    totalSurplusPieces: 0,
    netPiecesDifference: -2,
    totalShortageValuation: 40,
    totalSurplusValuation: 0,
    netValuationDifference: -40,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createMockUser(overrides?: Partial<AppUser>): AppUser {
  const idSuffix = Math.floor(100 + Math.random() * 900);
  return {
    id: `USR-${idSuffix}`,
    username: `user_${idSuffix}`,
    fullName: `مستخدم تجريبي ${idSuffix}`,
    email: `user${idSuffix}@vinventory.eg`,
    role: 'admin',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

// ============================================================================
// 2. DETERMINISTIC SANDBOX DATABASE (In-Memory Transactional Layer)
// ============================================================================

export interface SandboxDB {
  products: Product[];
  movements: StockMovement[];
  returns: InventoryReturn[];
  suppliers: Supplier[];
  companies: CompanyRecord[];
  delegates: SalesDelegate[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  audits: InventoryAuditRecord[];
  users: AppUser[];
}

export class TestDatabaseSandbox {
  private initialSnapshot: string;
  private currentDB: SandboxDB;

  constructor() {
    this.currentDB = {
      products: [],
      movements: [],
      returns: [],
      suppliers: [],
      companies: [],
      delegates: [],
      purchaseInvoices: [],
      stockOutInvoices: [],
      audits: [],
      users: [],
    };
    this.initialSnapshot = JSON.stringify(this.currentDB);
  }

  public seed(data: Partial<SandboxDB>): void {
    this.currentDB = {
      products: data.products ? [...data.products] : [],
      movements: data.movements ? [...data.movements] : [],
      returns: data.returns ? [...data.returns] : [],
      suppliers: data.suppliers ? [...data.suppliers] : [],
      companies: data.companies ? [...data.companies] : [],
      delegates: data.delegates ? [...data.delegates] : [],
      purchaseInvoices: data.purchaseInvoices ? [...data.purchaseInvoices] : [],
      stockOutInvoices: data.stockOutInvoices ? [...data.stockOutInvoices] : [],
      audits: data.audits ? [...data.audits] : [],
      users: data.users ? [...data.users] : [],
    };
    this.initialSnapshot = JSON.stringify(this.currentDB);
  }

  public rollback(): void {
    this.currentDB = JSON.parse(this.initialSnapshot);
  }

  public getDB(): SandboxDB {
    return this.currentDB;
  }
}

// Global deterministic sandbox instance for unit tests
export const sandbox = new TestDatabaseSandbox();

// ============================================================================
// 3. EPHEMERAL TEST HTTP SERVER HARNESS
// ============================================================================

import http from 'node:http';
import { AddressInfo } from 'node:net';
import { app } from '../server/main';

export interface TestServerInstance {
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}

export function startTestServer(): Promise<TestServerInstance> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve({
        server,
        baseUrl,
        close: () => new Promise<void>((res, rej) => {
          server.close(err => (err ? rej(err) : res()));
        }),
      });
    });
    server.on('error', reject);
  });
}
