import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createInventoryRepository, emptyDatabase } from '../../server/inventoryRepository';
import { buildPartyAccounts, calculateFinancialSummary, getInvoicePaymentSnapshot } from '../../src/utils/accounting';
import { Product } from '../../src/types/inventory';

function product(): Product {
  return {
    id: 'PRD-PAY-1',
    code: 'PAY-1',
    barcode: '6220000000001',
    name: 'صنف سداد تجريبي',
    brand: 'شركة الاختبار',
    category: 'اختبار',
    unit: 'قطعة',
    inventoryBaseUnit: 'قطعة',
    piecesPerCarton: 10,
    quantity: 100,
    damagedQuantity: 0,
    minStockLimit: 5,
    costPrice: 10,
    salePrice: 20,
    location: 'A1',
    status: 'available',
    createdAt: '2026-11-03T08:00:00.000Z',
    updatedAt: '2026-11-03T08:00:00.000Z',
  };
}

describe('Payment vouchers and synchronized party accounting', () => {
  test('settled deleted parties are not recreated from contact lists or historical invoices', () => {
    const accounts = buildPartyAccounts({
      companies: [
        { id: 'CMP-ACTIVE', name: 'شركة حالية', active: true, createdAt: '2026-11-03T08:00:00.000Z' },
        { id: 'CMP-INACTIVE', name: 'شركة مؤرشفة', active: false, createdAt: '2026-11-03T08:00:00.000Z' },
      ],
      suppliers: [
        { id: 'SUP-CONTACT', name: 'مورد بلا حساب', phone: '', city: '', contactPerson: '', categories: [], totalSuppliedCount: 0 },
      ],
      delegates: [
        { id: 'DEL-CONTACT', name: 'مندوب بلا حساب', phone: '', companyName: 'شركة محذوفة', active: true, createdAt: '2026-11-03T08:00:00.000Z' },
      ],
      purchaseInvoices: [
        {
          id: 'PUR-SETTLED',
          supplierId: 'CMP-DELETED',
          supplierName: 'شركة محذوفة وخالصة',
          netTotal: 100,
          amountPaid: 100,
          paymentStatus: 'paid',
        } as any,
        {
          id: 'PUR-OPEN',
          supplierId: 'CMP-DELETED-WITH-DEBT',
          supplierName: 'شركة محذوفة ولها مستحقات',
          netTotal: 75,
          amountPaid: 25,
          paymentStatus: 'partial',
        } as any,
      ],
      stockOutInvoices: [
        {
          id: 'SALE-SETTLED-CUSTOMER',
          customerId: 'CUST-SETTLED',
          customerName: 'عميل خالص',
          finalTotal: 40,
          amountPaid: 40,
          paymentStatus: 'paid',
        } as any,
      ],
    });

    assert.ok(accounts.some(account => account.partyId === 'CMP-ACTIVE'));
    assert.equal(accounts.some(account => account.partyId === 'CMP-INACTIVE'), false);
    assert.equal(accounts.some(account => account.partyId === 'SUP-CONTACT'), false);
    assert.equal(accounts.some(account => account.partyId === 'DEL-CONTACT'), false);
    assert.equal(accounts.some(account => account.partyId === 'CMP-DELETED'), false);
    assert.equal(accounts.find(account => account.partyId === 'CMP-DELETED-WITH-DEBT')?.netBalance, -50);
    assert.equal(accounts.find(account => account.partyId === 'CUST-SETTLED')?.classification, 'settled');
  });

  test('PAY-IN updates the linked sale, remaining balance and party ledger exactly once', () => {
    const db = emptyDatabase();
    db.products.push(product());
    const repo = createInventoryRepository(db);
    const sale = repo.createStockOutInvoice({
      invoiceNumber: 'SALE-PAY-001',
      customerName: 'عميل الحساب',
      customerId: 'C-100',
      date: '2026-11-03T09:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', pieces: 10, originalUnitPrice: 20 }],
      invoiceDiscountType: 'percentage',
      invoiceDiscountValue: 10,
      paidAmount: 20,
      paymentMethod: 'cash',
      performedBy: 'Tester',
    });
    assert.equal(sale.success, true);
    assert.equal(sale.invoice!.items[0].netUnitPrice, 18);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).remainingAmount, 160);

    const voucher = repo.createPaymentVoucher({
      direction: 'IN',
      partyType: 'customer',
      partyId: 'C-100',
      partyName: 'عميل الحساب',
      linkedInvoiceId: sale.invoice!.id,
      linkedInvoiceType: 'stock_out',
      amount: 60,
      paymentMethod: 'wallet',
      performedBy: 'Tester',
    });
    assert.equal(voucher.success, true);
    assert.equal(voucher.voucher!.voucherNumber, 'PAY-IN-00001');
    assert.equal(voucher.voucher!.allocatedAmount, 60);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).amountPaid, 80);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).remainingAmount, 100);
    assert.deepEqual(sale.invoice!.linkedPaymentVoucherIds, [voucher.voucher!.id]);

    const accounts = buildPartyAccounts(repo.getFullData());
    const customer = accounts.find(account => account.partyId === 'C-100');
    assert.equal(customer?.netBalance, 100);
    assert.equal(customer?.classification, 'owed_to_us');
  });

  test('discount-locked return uses the pro-rata invoice net price and reduces debt first', () => {
    const db = emptyDatabase();
    db.products.push(product());
    const repo = createInventoryRepository(db);
    const sale = repo.createStockOutInvoice({
      invoiceNumber: 'SALE-RET-001',
      customerName: 'عميل مرتجع',
      date: '2026-11-03T10:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', pieces: 10, originalUnitPrice: 20 }],
      invoiceDiscountType: 'fixed',
      invoiceDiscountValue: 20,
      paidAmount: 50,
      performedBy: 'Tester',
    });
    assert.equal(sale.success, true);
    assert.equal(sale.invoice!.items[0].netUnitPrice, 18);

    const result = repo.recordCustomerReturn({
      productId: 'PRD-PAY-1',
      quantity: 2,
      party: 'عميل مرتجع',
      reason: 'إرجاع جزئي',
      disposition: 'resaleable',
      originalInvoiceId: sale.invoice!.id,
      originalItemId: sale.invoice!.items[0].id,
      performedBy: 'Tester',
    });
    assert.equal(result.success, true);
    assert.equal(result.returnRecord!.netRefundUnitRate, 18);
    assert.equal(result.returnRecord!.totalRefundAmount, 36);
    assert.equal(result.returnRecord!.debtOffsetAmount, 36);
    assert.equal(result.returnRecord!.creditBalanceAmount, 0);
    assert.equal(sale.invoice!.items[0].returnedQuantity, 2);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).adjustedNetTotal, 144);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).remainingAmount, 94);
  });

  test('overpayment can be retained as a party credit and duplicate voucher fingerprints are blocked', () => {
    const db = emptyDatabase();
    db.products.push(product());
    const repo = createInventoryRepository(db);
    const sale = repo.createStockOutInvoice({
      invoiceNumber: 'SALE-CREDIT-001',
      customerName: 'عميل دائن',
      customerId: 'C-200',
      date: '2026-11-03T11:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', pieces: 2, originalUnitPrice: 20 }],
      paidAmount: 0,
      performedBy: 'Tester',
    });
    assert.equal(sale.success, true);

    const first = repo.createPaymentVoucher({
      direction: 'IN',
      partyType: 'customer',
      partyId: 'C-200',
      partyName: 'عميل دائن',
      linkedInvoiceId: sale.invoice!.id,
      linkedInvoiceType: 'stock_out',
      amount: 50,
      overpaymentHandling: 'credit',
      date: '2026-11-03T11:05:00.000Z',
      performedBy: 'Tester',
    });
    assert.equal(first.success, true);
    assert.equal(first.voucher!.allocatedAmount, 40);
    assert.equal(first.voucher!.unallocatedAmount, 10);
    assert.equal(getInvoicePaymentSnapshot(sale.invoice!).remainingAmount, 0);

    const duplicate = repo.createPaymentVoucher({
      direction: 'IN',
      partyType: 'customer',
      partyId: 'C-200',
      partyName: 'عميل دائن',
      linkedInvoiceId: sale.invoice!.id,
      linkedInvoiceType: 'stock_out',
      amount: 50,
      overpaymentHandling: 'credit',
      date: '2026-11-03T11:05:00.000Z',
      performedBy: 'Tester',
    });
    assert.equal(duplicate.success, false);
    assert.match(duplicate.error || '', /مطابقة|التكرار/);

    const account = buildPartyAccounts(repo.getFullData()).find(item => item.partyId === 'C-200');
    assert.equal(account?.netBalance, -10);
    assert.equal(account?.classification, 'owed_by_us');
  });

  test('PAY-OUT general settlement allocates oldest supplier invoices FIFO and reaches the financial hub', () => {
    const db = emptyDatabase();
    db.products.push(product());
    db.companies.push({ id: 'CMP-FIFO', name: 'مورد FIFO', active: true, createdAt: '2026-11-01T08:00:00.000Z' });
    const repo = createInventoryRepository(db);
    const first = repo.createPurchaseInvoice({
      invoiceNumber: 'PUR-FIFO-1',
      supplierName: 'مورد FIFO',
      supplierId: 'CMP-FIFO',
      date: '2026-11-01T09:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', quantityMode: 'pieces', pieces: 5, piecesPerCarton: 10, unitCost: 10 }],
      paidAmount: 0,
      performedBy: 'Tester',
    });
    const second = repo.createPurchaseInvoice({
      invoiceNumber: 'PUR-FIFO-2',
      supplierName: 'مورد FIFO',
      supplierId: 'CMP-FIFO',
      date: '2026-11-02T09:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', quantityMode: 'pieces', pieces: 4, piecesPerCarton: 10, unitCost: 10 }],
      paidAmount: 0,
      performedBy: 'Tester',
    });
    assert.equal(first.success, true);
    assert.equal(second.success, true);

    const voucher = repo.createPaymentVoucher({
      direction: 'OUT',
      partyType: 'supplier',
      partyId: 'CMP-FIFO',
      partyName: 'مورد FIFO',
      amount: 70,
      paymentMethod: 'bank_transfer',
      performedBy: 'Tester',
    });
    assert.equal(voucher.success, true);
    assert.deepEqual(voucher.voucher!.allocations.map(item => [item.invoiceNumber, item.amount]), [
      ['PUR-FIFO-1', 50],
      ['PUR-FIFO-2', 20],
    ]);
    assert.equal(getInvoicePaymentSnapshot(first.invoice!).remainingAmount, 0);
    assert.equal(getInvoicePaymentSnapshot(second.invoice!).remainingAmount, 20);

    const state = repo.getFullData();
    const financial = calculateFinancialSummary({
      products: state.products,
      companies: state.companies,
      suppliers: state.suppliers,
      delegates: state.delegates,
      purchaseInvoices: state.purchaseInvoices,
      stockOutInvoices: state.stockOutInvoices,
      returns: state.returns,
      paymentVouchers: state.paymentVouchers,
      inventoryAudits: state.inventoryAudits,
    });
    assert.equal(financial.suppliersOwedByUs, 20);
    assert.equal(financial.totalCashOut, 70);
    assert.equal(financial.cashInBox, -70);
  });

  test('All 11 financial cards update reactively upon recording PAY-IN and PAY-OUT vouchers', () => {
    const db = emptyDatabase();
    db.products.push(product()); // quantity 100, costPrice 10 -> initial inventory = 1000
    db.companies.push({ id: 'CMP-TEST', name: 'شركة المواد الغذائية', active: true, createdAt: '2026-11-01T08:00:00.000Z' });
    const repo = createInventoryRepository(db);

    // 1. Purchase invoice: 20 pieces @ 10 = 200 EGP, paid 50 EGP upfront (Remaining: 150)
    const purRes = repo.createPurchaseInvoice({
      invoiceNumber: 'PUR-FIN-1',
      supplierName: 'شركة المواد الغذائية',
      supplierId: 'CMP-TEST',
      date: '2026-11-01T09:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', quantityMode: 'pieces', pieces: 20, piecesPerCarton: 10, unitCost: 10 }],
      paidAmount: 50,
      performedBy: 'Tester',
    });
    assert.equal(purRes.success, true);

    // 2. Sales invoice: 10 pieces @ 20 = 200 EGP, paid 80 EGP upfront (Remaining: 120)
    const saleRes = repo.createStockOutInvoice({
      invoiceNumber: 'SALE-FIN-1',
      customerName: 'سوبرماركت البركة',
      date: '2026-11-01T10:00:00.000Z',
      items: [{ productId: 'PRD-PAY-1', quantityMode: 'pieces', pieces: 10, piecesPerCarton: 10, unitPrice: 20 }],
      paidAmount: 80,
      performedBy: 'Tester',
    });
    assert.equal(saleRes.success, true);

    // State before vouchers:
    let state = repo.getFullData();
    let summary = calculateFinancialSummary(state);

    assert.equal(summary.suppliersOwedByUs, 150, 'Suppliers owed by us before PAY-OUT');
    assert.equal(summary.customersOwedToUs, 120, 'Customers owed to us before PAY-IN');
    assert.equal(summary.totalCashIn, 80, 'Cash IN from initial cash sales');
    assert.equal(summary.totalCashOut, 50, 'Cash OUT from initial purchase deposit');
    assert.equal(summary.cashInBox, 30, 'Net cash in box = 80 - 50 = 30');
    assert.equal(summary.netSales, 200, 'Gross sales');
    assert.equal(summary.netCOGS, 100, 'COGS for 10 units @ 10');
    assert.equal(summary.netProfit, 100, 'Profit = 200 - 100');

    // 3. Perform PAY-OUT to settle supplier remaining 150 EGP
    const payOutRes = repo.createPaymentVoucher({
      direction: 'OUT',
      partyType: 'supplier',
      partyId: 'CMP-TEST',
      partyName: 'شركة المواد الغذائية',
      linkedInvoiceId: purRes.invoice!.id,
      linkedInvoiceType: 'purchase',
      amount: 150,
      paymentMethod: 'cash',
      performedBy: 'Tester',
    });
    assert.equal(payOutRes.success, true);

    // 4. Perform PAY-IN to collect customer remaining 120 EGP
    const payInRes = repo.createPaymentVoucher({
      direction: 'IN',
      partyType: 'customer',
      partyName: 'سوبرماركت البركة',
      linkedInvoiceId: saleRes.invoice!.id,
      linkedInvoiceType: 'stock_out',
      amount: 120,
      paymentMethod: 'cash',
      performedBy: 'Tester',
    });
    assert.equal(payInRes.success, true);

    // State after both vouchers:
    state = repo.getFullData();
    summary = calculateFinancialSummary(state);

    // All debts settled:
    assert.equal(summary.suppliersOwedByUs, 0, 'Suppliers owed by us is now 0');
    assert.equal(summary.customersOwedToUs, 0, 'Customers owed to us is now 0');
    assert.equal(summary.totalCashIn, 200, 'Total cash IN = 80 + 120 = 200');
    assert.equal(summary.totalCashOut, 200, 'Total cash OUT = 50 + 150 = 200');
    assert.equal(summary.cashInBox, 0, 'Cash in box = 200 - 200 = 0');

    // Verify net position calculation:
    // Net Position = (cashInBox + inventoryValueAtCost + customersOwedToUs + suppliersOwedToUs) - (suppliersOwedByUs + customersOwedByUs)
    // stock remaining = 100 initial + 20 in - 10 out = 110 pieces @ 10 = 1100
    assert.equal(summary.inventoryValueAtCost, 1100);
    assert.equal(summary.netPosition, 1100);
  });
});
