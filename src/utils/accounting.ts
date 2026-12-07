import {
  CompanyRecord,
  ExpenseRecord,
  FinancialEntry,
  InventoryAuditRecord,
  InventoryReturn,
  OpeningBalanceConfig,
  PartyAccountSummary,
  PartyType,
  PaymentStatus,
  PaymentVoucher,
  Product,
  PurchaseInvoice,
  SalesDelegate,
  StockOutInvoice,
  Supplier,
} from '../types/inventory';
import { centsToMoney, decimalToCents } from './financialEngine';
import { isPostedDocumentStatus } from '../domain/documentRegistry';
import { round2 } from './invoice';
import { financialSummary } from './financialSummary';

type FinancialInvoice = PurchaseInvoice | StockOutInvoice;

export interface InvoicePaymentSnapshot {
  paymentDataIncomplete: boolean;
  originalNetTotal: number;
  returnedAmount: number;
  adjustedNetTotal: number;
  initialPaidAmount: number;
  amountPaid: number;
  remainingAmount: number;
  overpaymentAmount: number;
  paymentStatus: PaymentStatus;
}

export interface FinancialSummaryResult {
  paymentDataIncomplete: boolean;
  suppliersOwedByUs: number;
  suppliersOwedToUs: number;
  customersOwedToUs: number;
  customersOwedByUs: number;
  totalCashIn: number;
  totalCashOut: number;
  cashInBox: number;
  inventoryValueAtCost: number;
  netSales: number;
  netPurchases: number;
  netCOGS: number;
  auditShortageLosses: number;
  damagedLosses: number;
  totalLosses: number;
  expenses: number;
  netProfit: number;
  netPosition: number;
}

const money = (value: unknown): number => centsToMoney(decimalToCents(Number(value) || 0));
const normalizedName = (value: unknown): string => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');

export function getInvoiceBaseTotal(invoice: FinancialInvoice): number {
  return money('finalTotal' in invoice ? invoice.finalTotal : invoice.netTotal);
}

export function calculatePaymentStatus(total: number, paid: number): PaymentStatus {
  const totalCents = Math.max(0, decimalToCents(total));
  const paidCents = Math.max(0, decimalToCents(paid));
  if (totalCents === 0 && paidCents === 0) return 'paid';
  if (paidCents === 0) return 'credit';
  if (paidCents < totalCents) return 'partial';
  if (paidCents === totalCents) return 'paid';
  return 'overpaid';
}

/**
 * Reads both V2 financial invoices and legacy invoices that only stored a
 * payment status. New writes always persist all values returned here.
 */
export function getInvoicePaymentSnapshot(invoice: FinancialInvoice): InvoicePaymentSnapshot {
  const originalNetTotal = getInvoiceBaseTotal(invoice);
  const returnedAmount = money(invoice.returnedAmount || 0);
  const adjustedNetTotal = money(
    invoice.adjustedNetTotal !== undefined
      ? invoice.adjustedNetTotal
      : Math.max(0, originalNetTotal - returnedAmount)
  );

  const paymentDataIncomplete=invoice.paymentStatus==='partial' && invoice.initialPaidAmount===undefined && invoice.amountPaid===undefined && invoice.remainingAmount===undefined;
  let initialPaidAmount: number;
  if (invoice.initialPaidAmount !== undefined) {
    initialPaidAmount = money(invoice.initialPaidAmount);
  } else if (invoice.amountPaid !== undefined && !(invoice.linkedPaymentVoucherIds?.length)) {
    initialPaidAmount = money(invoice.amountPaid);
  } else if(invoice.remainingAmount!==undefined && !invoice.linkedPaymentVoucherIds?.length){
    initialPaidAmount=money(Math.max(0,adjustedNetTotal-invoice.remainingAmount));
  } else {
    initialPaidAmount = invoice.paymentStatus === 'paid' ? originalNetTotal : 0;
  }

  const amountPaid = money(invoice.amountPaid !== undefined ? invoice.amountPaid : initialPaidAmount);
  const remainingCents = decimalToCents(adjustedNetTotal) - decimalToCents(amountPaid);
  const remainingAmount = centsToMoney(remainingCents);

  return {
    paymentDataIncomplete,
    originalNetTotal,
    returnedAmount,
    adjustedNetTotal,
    initialPaidAmount,
    amountPaid,
    remainingAmount,
    overpaymentAmount: remainingCents < 0 ? centsToMoney(Math.abs(remainingCents)) : 0,
    paymentStatus: paymentDataIncomplete ? 'partial' : calculatePaymentStatus(adjustedNetTotal, amountPaid),
  };
}

/** Exact pro-rata allocation; the largest line absorbs any final penny. */
export function allocateDiscountProRata(lineNetAmounts: number[], discountAmount: number): number[] {
  const lineCents = lineNetAmounts.map(value => Math.max(0, decimalToCents(value)));
  const totalCents = lineCents.reduce((sum, value) => sum + value, 0);
  const discountCents = Math.min(totalCents, Math.max(0, decimalToCents(discountAmount)));
  if (!lineCents.length || totalCents === 0 || discountCents === 0) {
    return lineCents.map(() => 0);
  }

  const shares = lineCents.map(value => Math.round((discountCents * value) / totalCents));
  const allocated = shares.reduce((sum, value) => sum + value, 0);
  const discrepancy = discountCents - allocated;
  if (discrepancy !== 0) {
    let largestIndex = 0;
    for (let i = 1; i < lineCents.length; i++) {
      if (lineCents[i] > lineCents[largestIndex]) largestIndex = i;
    }
    shares[largestIndex] += discrepancy;
  }
  return shares.map(centsToMoney);
}

export function createTransactionFingerprint(parts: Array<unknown>): string {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, child]) => [key, normalize(child)])
      );
    }
    if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
    if (typeof value === 'number') return money(value);
    return value ?? '';
  };
  return JSON.stringify(parts.map(normalize));
}

function accountKey(type: PartyType, id: string | undefined, name?: string): string {
  return `${type}:${id?.trim() || normalizedName(name)}`;
}

function createAccount(type: PartyType, id: string | undefined, name?: string): PartyAccountSummary {
  const safeName = typeof name === 'string' ? name.trim() : String(name || '').trim();
  return {
    key: accountKey(type, id, safeName),
    partyId: id,
    partyName: safeName || 'Ø·Ø±Ù ØºÙŠØ± Ù…Ø³Ù…Ù‰',
    partyType: type,
    netBalance: 0,
    classification: 'settled',
    openInvoicesCount: 0,
    receivables: 0,
    payables: 0,
    creditsOwedToParty: 0,
    creditsOwedByParty: 0,
  };
}

export function buildPartyAccounts(input: {
  companies?: CompanyRecord[];
  suppliers?: Supplier[];
  delegates?: SalesDelegate[];
  purchaseInvoices?: PurchaseInvoice[];
  stockOutInvoices?: StockOutInvoice[];
  returns?: InventoryReturn[];
  paymentVouchers?: PaymentVoucher[];
}): PartyAccountSummary[] {
  const accounts = new Map<string, PartyAccountSummary>();
  const aliases = new Map<string, string>();
  const directoryAccountKeys = new Set<string>();
  const marketHistoryAccountKeys = new Set<string>();

  const ensure = (type: PartyType, id: string | undefined, name?: string): PartyAccountSummary => {
    const safeName = typeof name === 'string' ? name : String(name || '');
    const nameAlias = `${type}:name:${normalizedName(safeName)}`;
    const requestedKey = accountKey(type, id, safeName);
    const alias=aliases.get(nameAlias);
    const registered=[...accounts.values()].filter(account=>account.partyType===type && normalizedName(account.partyName)===normalizedName(safeName));
    const key = id?.trim() ? requestedKey : registered.length===1 ? registered[0].key : alias && !accounts.get(alias)?.partyId ? alias : requestedKey;
    let account = accounts.get(key);
    if (!account) {
      account = createAccount(type, id, safeName);
      accounts.set(account.key, account);
    } else if (!account.partyId && id) {
      accounts.delete(account.key);
      account.partyId = id;
      account.key = accountKey(type, id, name);
      accounts.set(account.key, account);
    }
    aliases.set(nameAlias, account.key);
    return account;
  };

  // Companies are the canonical party directory. Suppliers and delegates are
  // contact/reference directories and must not create empty financial accounts
  // by themselves. They are added below only when an invoice, return, or
  // unapplied payment gives them a real balance. This also prevents a deleted
  // company from being recreated by an old, fully-settled invoice.
  for (const company of input.companies || []) {
    if (company.active === false) continue;
    const account = ensure('supplier', company.id, company.name);
    directoryAccountKeys.add(account.key);
  }

  for (const invoice of (input.purchaseInvoices || []).filter(invoice => isPostedDocumentStatus(invoice.status))) {
    const account = ensure('supplier', invoice.supplierId, invoice.supplierName);
    const snapshot = getInvoicePaymentSnapshot(invoice);
    if(snapshot.paymentDataIncomplete){account.paymentDataIncomplete=true;account.openInvoicesCount++;continue;}
    if (snapshot.remainingAmount > 0) {
      account.payables = money(account.payables + snapshot.remainingAmount);
      account.openInvoicesCount += 1;
      account.netBalance = money(account.netBalance - snapshot.remainingAmount);
    } else if (snapshot.remainingAmount < 0) {
      account.creditsOwedByParty = money(account.creditsOwedByParty + Math.abs(snapshot.remainingAmount));
      account.netBalance = money(account.netBalance + Math.abs(snapshot.remainingAmount));
    }
  }

  for (const invoice of (input.stockOutInvoices || []).filter(invoice => isPostedDocumentStatus(invoice.status))) {
    const type: PartyType = invoice.customerId?.startsWith('DEL-') ? 'delegate' : 'customer';
    const account = ensure(type, invoice.customerId, invoice.customerName);
    marketHistoryAccountKeys.add(account.key);
    const snapshot = getInvoicePaymentSnapshot(invoice);
    if(snapshot.paymentDataIncomplete){account.paymentDataIncomplete=true;account.openInvoicesCount++;continue;}
    if (snapshot.remainingAmount > 0) {
      account.receivables = money(account.receivables + snapshot.remainingAmount);
      account.openInvoicesCount += 1;
      account.netBalance = money(account.netBalance + snapshot.remainingAmount);
    } else if (snapshot.remainingAmount < 0) {
      account.creditsOwedToParty = money(account.creditsOwedToParty + Math.abs(snapshot.remainingAmount));
      account.netBalance = money(account.netBalance - Math.abs(snapshot.remainingAmount));
    }
  }

  // Linked returns are already represented through adjustedNetTotal.
  for (const item of (input.returns || []).filter(item => item.status === 'confirmed' && !item.originalInvoiceId)) {
    const amount = money(item.creditBalanceAmount ?? item.totalRefundAmount ?? 0);
    if (amount <= 0) continue;
    if (item.direction === 'customer') {
      const account = ensure('customer', undefined, item.party);
      account.creditsOwedToParty = money(account.creditsOwedToParty + amount);
      account.netBalance = money(account.netBalance - amount);
    } else {
      const account = ensure('supplier', undefined, item.party);
      account.creditsOwedByParty = money(account.creditsOwedByParty + amount);
      account.netBalance = money(account.netBalance + amount);
    }
  }

  // Allocated vouchers are reflected in invoice.amountPaid. Only unapplied
  // advance/credit amounts need a separate party-ledger entry.
  for (const voucher of input.paymentVouchers || []) {
    if (voucher.status !== 'confirmed' || voucher.unallocatedAmount <= 0) continue;
    const refunded=(input.paymentVouchers || []).filter(refund=>refund.status==='confirmed').reduce((sum,refund)=>sum+(refund.creditAllocations || []).filter(allocation=>allocation.voucherId===voucher.id).reduce((value,allocation)=>value+allocation.amount,0),0);
    const unallocatedAmount=Math.max(0,money(voucher.unallocatedAmount-refunded));
    const account = ensure(voucher.partyType, voucher.partyId, voucher.partyName);
    if (voucher.direction === 'IN') {
      account.creditsOwedToParty = money(account.creditsOwedToParty + unallocatedAmount);
      account.netBalance = money(account.netBalance - unallocatedAmount);
    } else {
      account.creditsOwedByParty = money(account.creditsOwedByParty + unallocatedAmount);
      account.netBalance = money(account.netBalance + unallocatedAmount);
    }
  }

  return [...accounts.values()]
    .filter(account =>
      directoryAccountKeys.has(account.key) ||
      marketHistoryAccountKeys.has(account.key) ||
      account.openInvoicesCount > 0 ||
      decimalToCents(account.netBalance) !== 0
    )
    .map(account => ({
      ...account,
      netBalance: money(account.netBalance),
      classification:
        decimalToCents(account.netBalance) > 0
          ? 'owed_to_us' as const
          : decimalToCents(account.netBalance) < 0
            ? 'owed_by_us' as const
            : 'settled' as const,
    }))
    .sort((a, b) => Math.abs(b.netBalance) - Math.abs(a.netBalance) || a.partyName.localeCompare(b.partyName, 'ar'));
}

export function hasConfiguredOpeningBalance(
  openingBalance?: OpeningBalanceConfig | null,
  financialEntries?: FinancialEntry[]
): boolean {
  if (openingBalance && typeof openingBalance.amount === 'number' && Number.isFinite(openingBalance.amount)) {
    return true;
  }
  return Boolean(financialEntries?.some(entry => entry.kind === 'opening_balance'));
}

export function resolveOpeningCashAmount(
  openingBalance?: OpeningBalanceConfig | null,
  financialEntries?: FinancialEntry[],
  explicitOpeningCash?: number
): { amount: number; asOfDate: string | null; configured: boolean } {
  if (openingBalance && typeof openingBalance.amount === 'number' && Number.isFinite(openingBalance.amount)) {
    return {
      amount: money(openingBalance.amount),
      asOfDate: openingBalance.asOfDate || null,
      configured: true,
    };
  }
  const legacyEntries = (financialEntries || []).filter(entry => entry.kind === 'opening_balance');
  if (legacyEntries.length > 0) {
    return {
      amount: money(legacyEntries.reduce((sum, entry) => sum + entry.amount, 0)),
      asOfDate: legacyEntries[0]?.date ? legacyEntries[0].date.slice(0, 10) : null,
      configured: true,
    };
  }
  if (explicitOpeningCash !== undefined && Number.isFinite(explicitOpeningCash)) {
    return {
      amount: money(explicitOpeningCash),
      asOfDate: null,
      configured: explicitOpeningCash !== 0,
    };
  }
  return { amount: 0, asOfDate: null, configured: false };
}

export function calculateFinancialSummary(input: {
  products: Product[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  paymentVouchers: PaymentVoucher[];
  inventoryAudits?: InventoryAuditRecord[];
  companies?: CompanyRecord[];
  suppliers?: Supplier[];
  delegates?: SalesDelegate[];
  expensesList?: ExpenseRecord[];
  openingBalance?: OpeningBalanceConfig | null;
  financialEntries?: FinancialEntry[];
  openingCash?: number;
  expenses?: number | ExpenseRecord[];
}): FinancialSummaryResult {
  const accounts = buildPartyAccounts(input);
  const postedPurchases = input.purchaseInvoices.filter(invoice => isPostedDocumentStatus(invoice.status));
  const postedSales = input.stockOutInvoices.filter(invoice => isPostedDocumentStatus(invoice.status));
  const postedReturns = input.returns.filter(item => item.status === 'confirmed');
  const postedPayments = input.paymentVouchers.filter(voucher => voucher.status === 'confirmed');
  const supplierAccounts = accounts.filter(account => account.partyType === 'supplier');
  const marketAccounts = accounts.filter(account => account.partyType !== 'supplier');

  const suppliersOwedByUs = money(supplierAccounts.reduce((sum, account) => sum + Math.max(0, -account.netBalance), 0));
  const suppliersOwedToUs = money(supplierAccounts.reduce((sum, account) => sum + Math.max(0, account.netBalance), 0));
  const customersOwedToUs = money(marketAccounts.reduce((sum, account) => sum + Math.max(0, account.netBalance), 0));
  const customersOwedByUs = money(marketAccounts.reduce((sum, account) => sum + Math.max(0, -account.netBalance), 0));

  const initialSalesCash = postedSales.reduce(
    (sum, invoice) => sum + getInvoicePaymentSnapshot(invoice).initialPaidAmount,
    0
  );
  const initialPurchaseCash = postedPurchases.reduce(
    (sum, invoice) => sum + getInvoicePaymentSnapshot(invoice).initialPaidAmount,
    0
  );
  const voucherIn = postedPayments.filter(v => v.direction === 'IN').reduce((sum, v) => sum + v.amount, 0);
  const voucherOut = postedPayments.filter(v => v.direction === 'OUT').reduce((sum, v) => sum + v.amount, 0);
  const supplierCashRefunds = postedReturns.filter(r => r.direction === 'supplier').reduce((sum, r) => sum + (r.cashSettlementAmount || 0), 0);
  const customerCashRefunds = postedReturns.filter(r => r.direction === 'customer').reduce((sum, r) => sum + (r.cashSettlementAmount || 0), 0);

  const entries = input.financialEntries || [];
  const legacyEntryExpenses = entries
    .filter(entry => entry.kind === 'expense')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const expensesFromArray = Array.isArray(input.expenses)
    ? input.expenses.reduce((sum, exp) => sum + exp.amount, 0)
    : 0;
  const recordsExpenses = (input.expensesList || []).reduce((sum, exp) => sum + exp.amount, 0);
  const resolvedRecordsExpenses = input.expensesList !== undefined ? recordsExpenses : expensesFromArray;
  const explicitExpenseNumber = typeof input.expenses === 'number' ? input.expenses : legacyEntryExpenses;
  const expenses = money(resolvedRecordsExpenses + explicitExpenseNumber);

  const entryCashIn = entries
    .filter(e =>
      ((e.kind === 'payment' || e.kind === 'payment_history') && e.direction !== 'supplier') ||
      (e.kind === 'refund' && e.direction === 'supplier')
    )
    .reduce((sum, e) => sum + e.amount, 0);
  const entryCashOut = entries
    .filter(e =>
      ((e.kind === 'payment' || e.kind === 'payment_history') && e.direction === 'supplier') ||
      (e.kind === 'refund' && e.direction !== 'supplier')
    )
    .reduce((sum, e) => sum + e.amount, 0);

  const opening = resolveOpeningCashAmount(input.openingBalance, entries, input.openingCash);
  const totalCashIn = money(initialSalesCash + voucherIn + supplierCashRefunds + entryCashIn);
  const totalCashOut = money(initialPurchaseCash + voucherOut + customerCashRefunds + expenses + entryCashOut);
  const cashInBox = money(opening.amount + totalCashIn - totalCashOut);

  const inventoryValueAtCost = money(input.products.reduce((sum, product) => sum + product.quantity * product.costPrice, 0));
  const unlinkedCustomerReturns = postedReturns.filter(r => r.direction === 'customer' && !r.originalInvoiceId).reduce((sum, r) => sum + (r.totalRefundAmount || 0), 0);
  const unlinkedSupplierReturns = postedReturns.filter(r => r.direction === 'supplier' && !r.originalInvoiceId).reduce((sum, r) => sum + (r.totalRefundAmount || 0), 0);
  const netSales = money(postedSales.reduce((sum, invoice) => sum + getInvoicePaymentSnapshot(invoice).adjustedNetTotal, 0) - unlinkedCustomerReturns);
  const netPurchases = money(postedPurchases.reduce((sum, invoice) => sum + getInvoicePaymentSnapshot(invoice).adjustedNetTotal, 0) - unlinkedSupplierReturns);

  let netCOGS = 0;
  for (const invoice of postedSales) {
    for (const item of invoice.items || []) {
      const goodReturned = postedReturns
        .filter(r => r.direction === 'customer' && r.disposition === 'resaleable' && r.originalInvoiceId && (r.originalInvoiceId === invoice.id || r.originalInvoiceId === invoice.invoiceNumber) && r.productId === item.productId)
        .reduce((sum, r) => sum + r.quantity, 0);
      const product = input.products.find(p => p.id === item.productId);
      const unitCost = item.unitCostAtSale ?? product?.costPrice ?? 0;
      netCOGS += Math.max(0, item.pieces - goodReturned) * unitCost;
    }
  }
  netCOGS -= postedReturns
    .filter(item => item.direction === 'customer' && item.disposition === 'resaleable' && !item.originalInvoiceId)
    .reduce((sum, item) => sum + item.quantity * (item.costUnitRate || input.products.find(product => product.id === item.productId)?.costPrice || 0), 0);
  netCOGS = money(Math.max(0, netCOGS));

  const auditShortageLosses = money((input.inventoryAudits || [])
    .filter(audit => audit.status === 'confirmed')
    .reduce((sum, audit) => sum + (audit.totalShortageValuation || 0), 0));
  const damagedLosses = money(postedReturns
    .filter(item => item.direction === 'customer' && item.disposition === 'damaged')
    .reduce((sum, item) => sum + (item.costUnitRate || 0) * item.quantity, 0));
  const totalLosses = money(auditShortageLosses + damagedLosses);
  const netProfit = money(netSales - netCOGS - expenses - totalLosses);
  const netPosition = money(
    cashInBox + inventoryValueAtCost + customersOwedToUs + suppliersOwedToUs
      - suppliersOwedByUs - customersOwedByUs
  );

  return {
    paymentDataIncomplete:[...input.purchaseInvoices,...input.stockOutInvoices].some(invoice=>getInvoicePaymentSnapshot(invoice).paymentDataIncomplete),
    suppliersOwedByUs,
    suppliersOwedToUs,
    customersOwedToUs,
    customersOwedByUs,
    totalCashIn,
    totalCashOut,
    cashInBox,
    inventoryValueAtCost,
    netSales,
    netPurchases,
    netCOGS,
    auditShortageLosses,
    damagedLosses,
    totalLosses,
    expenses,
    netProfit,
    netPosition,
  };
}

export function accountingSummary(purchases: PurchaseInvoice[], sales: StockOutInvoice[], returns: InventoryReturn[], entries: FinancialEntry[]) {
  const movements: Array<{date:string;amount:number}> = [];
  const balances = [...purchases.map(invoice=>({invoice,direction:'supplier' as const})),...sales.map(invoice=>({invoice,direction:'customer' as const}))].filter(({invoice})=>invoice.status==='confirmed').map(({invoice,direction})=>{
    const total = 'finalTotal' in invoice ? invoice.finalTotal : invoice.netTotal;
    const base = invoice.initialPaidAmount ?? (invoice.paymentStatus === 'paid' ? total : invoice.paymentStatus === 'credit' ? 0 : null);
    const sign = direction === 'customer' ? 1 : -1;
    if (base !== null && base !== 0) movements.push({date:invoice.date,amount:base*sign});
    const linked = entries.filter(entry=>entry.invoiceId===invoice.id && entry.direction===direction);
    const paid = base === null ? null : round2(base + linked.reduce((sum,entry)=>sum+(entry.kind==='payment'||entry.kind==='payment_history'?entry.amount:entry.kind==='refund'?-entry.amount:0),0));
    const credits = returns.filter(ret=>ret.status==='confirmed' && ret.direction===direction && (ret.originalInvoiceId===invoice.id || ret.originalInvoiceId===invoice.invoiceNumber));
    const missingCredit = credits.some(ret=>ret.totalRefundAmount===undefined);
    const netDue = round2(total-credits.reduce((sum,ret)=>sum+(ret.totalRefundAmount ?? 0),0));
    return {id:invoice.id,number:invoice.invoiceNumber,direction,total,paid,credits:round2(total-netDue),balance:paid===null||missingCredit?null:round2(netDue-paid)};
  });
  for (const entry of entries) {
    const sign = entry.direction === 'supplier' ? -1 : 1;
    if (entry.kind==='payment'||entry.kind==='payment_history') movements.push({date:entry.date,amount:entry.amount*sign});
    if (entry.kind==='refund') movements.push({date:entry.date,amount:-entry.amount*sign});
    if (entry.kind==='expense') movements.push({date:entry.date,amount:-entry.amount});
  }
  const opening = entries.find(entry=>entry.kind==='opening_balance');
  const unknownPayments = balances.some(balance=>balance.paid===null);
  const cashMovement = unknownPayments ? null : round2(movements.reduce((sum,m)=>sum+m.amount,0));
  const cashBalance = !opening || unknownPayments ? null : round2(opening.amount+movements.filter(m=>new Date(m.date).getTime()>=new Date(opening.date).getTime()).reduce((sum,m)=>sum+m.amount,0));
  const expenseTotal = round2(entries.filter(entry=>entry.kind==='expense').reduce((sum,entry)=>sum+entry.amount,0));
  const gross = financialSummary(sales,returns);
  const damageReturns = returns.filter(ret=>ret.status==='confirmed' && ret.direction==='customer' && ret.disposition==='damaged');
  const damagedLoss = damageReturns.some(ret=>ret.unitCostAtSale===undefined) ? null : round2(damageReturns.reduce((sum,ret)=>sum+ret.quantity*(ret.unitCostAtSale ?? 0),0));
  const latestConfirmation = entries.filter(entry=>entry.kind==='expense_confirmation').sort((a,b)=>b.date.localeCompare(a.date))[0];
  const latestActivity = [...sales.map(inv=>inv.date),...returns.map(ret=>ret.timestamp),...entries.filter(entry=>entry.kind==='expense').map(entry=>entry.date)].sort().at(-1);
  const expensesComplete = !!latestConfirmation && (!latestActivity || new Date(latestConfirmation.date).getTime() >= new Date(latestActivity).getTime());
  return {balances,cashMovement,cashBalance,expenseTotal,damagedLoss,expensesComplete,netProfit:expensesComplete && gross.grossProfit!==null && damagedLoss!==null?round2(gross.grossProfit-expenseTotal-damagedLoss):null,...gross};
}

/**
 * Format party display names to prevent leaking raw UUIDs, technical codes, or backend artifacts
 * e.g., "memoCMP-4041ae37-1761-446e-8b83-9a47f2442e4f" -> { displayName: "memo", codeBadge: "#SUP-001" }
 */
export function formatPartyDisplay(
  rawName: string,
  type?: string,
  index?: number
): { displayName: string; codeBadge?: string } {
  if (!rawName) return { displayName: 'طرف غير مسمى' };

  // Remove UUID patterns (standard 36-char UUID or preceded by alphanumeric identifiers like CMP-)
  const uuidPattern = /(?:[A-Za-z0-9_-]+)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  let clean = rawName.replace(uuidPattern, '').trim();
  clean = clean.replace(/[-_:]+$/, '').trim();

  if (!clean) {
    clean = rawName.split(/[-_]/)[0] || 'طرف مسجل';
  }

  const prefix = type === 'supplier' ? 'SUP' : type === 'delegate' ? 'DEL' : 'CUS';
  const codeBadge = index !== undefined ? `#${prefix}-${String(index + 1).padStart(3, '0')}` : undefined;

  return { displayName: clean, codeBadge };
}

export type TreasuryLedgerType =
  | 'opening_balance'
  | 'sale_cash'
  | 'purchase_cash'
  | 'voucher_in'
  | 'voucher_out'
  | 'return_refund'
  | 'expense'
  | 'manual_entry';

export interface TreasuryLedgerRow {
  id: string;
  date: string;
  docNumber: string;
  partyName: string;
  type: TreasuryLedgerType;
  amountIn: number;
  amountOut: number;
  runningBalance: number;
  note?: string;
  voucher?: PaymentVoucher;
}

export function buildTreasuryLedger(input: {
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  paymentVouchers: PaymentVoucher[];
  expensesList?: ExpenseRecord[];
  openingBalance?: OpeningBalanceConfig | null;
  financialEntries?: FinancialEntry[];
}): TreasuryLedgerRow[] {
  const entries = input.financialEntries || [];
  const opening = resolveOpeningCashAmount(input.openingBalance, entries);
  const rawRows: Array<Omit<TreasuryLedgerRow, 'runningBalance'> & { sortOrder: number }> = [];

  if (opening.configured) {
    rawRows.push({
      id: 'opening-balance',
      date: opening.asOfDate ? `${opening.asOfDate}T00:00:00.000Z` : '1970-01-01T00:00:00.000Z',
      docNumber: 'OB-001',
      partyName: 'الخزينة',
      type: 'opening_balance',
      amountIn: opening.amount >= 0 ? opening.amount : 0,
      amountOut: opening.amount < 0 ? Math.abs(opening.amount) : 0,
      note: opening.asOfDate ? `رصيد افتتاحي بتاريخ ${opening.asOfDate}` : 'رصيد افتتاحي',
      sortOrder: 0,
    });
  }

  for (const inv of input.stockOutInvoices.filter(i => isPostedDocumentStatus(i.status))) {
    const paid = getInvoicePaymentSnapshot(inv).initialPaidAmount;
    if (paid > 0) {
      rawRows.push({
        id: `sale-cash-${inv.id}`,
        date: inv.date || inv.createdAt,
        docNumber: inv.invoiceNumber,
        partyName: inv.customerName,
        type: 'sale_cash',
        amountIn: paid,
        amountOut: 0,
        note: inv.notes,
        sortOrder: 1,
      });
    }
  }

  for (const inv of input.purchaseInvoices.filter(i => isPostedDocumentStatus(i.status))) {
    const paid = getInvoicePaymentSnapshot(inv).initialPaidAmount;
    if (paid > 0) {
      rawRows.push({
        id: `purchase-cash-${inv.id}`,
        date: inv.date || inv.createdAt,
        docNumber: inv.invoiceNumber,
        partyName: inv.supplierName,
        type: 'purchase_cash',
        amountIn: 0,
        amountOut: paid,
        note: inv.notes,
        sortOrder: 1,
      });
    }
  }

  for (const v of input.paymentVouchers.filter(v => v.status === 'confirmed')) {
    rawRows.push({
      id: `voucher-${v.id}`,
      date: v.date || v.createdAt,
      docNumber: v.voucherNumber,
      partyName: v.partyName,
      type: v.direction === 'IN' ? 'voucher_in' : 'voucher_out',
      amountIn: v.direction === 'IN' ? v.amount : 0,
      amountOut: v.direction === 'OUT' ? v.amount : 0,
      note: v.notes,
      voucher: v,
      sortOrder: 2,
    });
  }

  for (const ret of input.returns.filter(r => r.status === 'confirmed' && (r.cashSettlementAmount || 0) > 0)) {
    const amt = money(ret.cashSettlementAmount || 0);
    const isSupplier = ret.direction === 'supplier';
    rawRows.push({
      id: `return-cash-${ret.id}`,
      date: ret.timestamp,
      docNumber: ret.id,
      partyName: ret.party,
      type: 'return_refund',
      amountIn: isSupplier ? amt : 0,
      amountOut: isSupplier ? 0 : amt,
      note: ret.reason,
      sortOrder: 3,
    });
  }

  for (const exp of input.expensesList || []) {
    if (exp.amount > 0) {
      rawRows.push({
        id: `expense-${exp.id}`,
        date: exp.date,
        docNumber: exp.id,
        partyName: exp.categoryName,
        type: 'expense',
        amountIn: 0,
        amountOut: money(exp.amount),
        note: exp.note,
        sortOrder: 4,
      });
    }
  }

  for (const entry of entries) {
    if (entry.kind === 'opening_balance' || entry.kind === 'expense_confirmation') continue;
    if (entry.kind === 'expense') {
      rawRows.push({
        id: `fin-${entry.id}`,
        date: entry.date,
        docNumber: entry.id,
        partyName: 'مصروف',
        type: 'expense',
        amountIn: 0,
        amountOut: money(entry.amount),
        note: entry.notes,
        sortOrder: 4,
      });
      continue;
    }
    const isIn =
      ((entry.kind === 'payment' || entry.kind === 'payment_history') && entry.direction !== 'supplier') ||
      (entry.kind === 'refund' && entry.direction === 'supplier');
    rawRows.push({
      id: `fin-${entry.id}`,
      date: entry.date,
      docNumber: entry.invoiceId || entry.id,
      partyName: entry.direction === 'supplier' ? 'مورد' : 'عميل',
      type: 'manual_entry',
      amountIn: isIn ? money(entry.amount) : 0,
      amountOut: isIn ? 0 : money(entry.amount),
      note: entry.notes,
      sortOrder: 5,
    });
  }

  rawRows.sort((a, b) => {
    if (a.type === 'opening_balance' && b.type !== 'opening_balance') return -1;
    if (b.type === 'opening_balance' && a.type !== 'opening_balance') return 1;
    const ta = new Date(a.date).getTime() || 0;
    const tb = new Date(b.date).getTime() || 0;
    if (ta !== tb) return ta - tb;
    return a.sortOrder - b.sortOrder;
  });

  let runningCents = 0;
  return rawRows.map(({ sortOrder: _sortOrder, ...row }) => {
    runningCents += decimalToCents(row.amountIn) - decimalToCents(row.amountOut);
    return {
      ...row,
      runningBalance: centsToMoney(runningCents),
    };
  });
}

export interface PartyAgingRow {
  key: string;
  partyId?: string;
  partyName: string;
  partyType: PartyType;
  totalBilled: number;
  totalPaid: number;
  remaining: number;
  unappliedCredit: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket61Plus: number;
  oldestInvoiceAgeDays: number;
  openInvoicesCount: number;
  paymentDataIncomplete: boolean;
}

export function buildPartyAging(input: {
  partyKind: 'customer' | 'supplier';
  companies?: CompanyRecord[];
  suppliers?: Supplier[];
  delegates?: SalesDelegate[];
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  paymentVouchers: PaymentVoucher[];
  now?: Date;
}): PartyAgingRow[] {
  const nowMs = (input.now ?? new Date()).getTime();
  const accounts = buildPartyAccounts(input).filter(acc =>
    input.partyKind === 'supplier' ? acc.partyType === 'supplier' : acc.partyType !== 'supplier'
  );

  const invoices =
    input.partyKind === 'supplier'
      ? input.purchaseInvoices.filter(inv => isPostedDocumentStatus(inv.status))
      : input.stockOutInvoices.filter(inv => isPostedDocumentStatus(inv.status));

  const sameParty = (acc: PartyAccountSummary, inv: PurchaseInvoice | StockOutInvoice) => {
    const id = 'supplierName' in inv ? inv.supplierId : inv.customerId;
    const name = 'supplierName' in inv ? inv.supplierName : inv.customerName;
    if (acc.partyId && id) return acc.partyId === id;
    return normalizedName(acc.partyName) === normalizedName(name);
  };

  return accounts
    .map(acc => {
      const partyInvoices = invoices.filter(inv => sameParty(acc, inv));
      let totalBilledCents = 0;
      let totalPaidCents = 0;
      let bucket0to30Cents = 0;
      let bucket31to60Cents = 0;
      let bucket61PlusCents = 0;
      let oldestAge = 0;

      for (const inv of partyInvoices) {
        const snap = getInvoicePaymentSnapshot(inv);
        totalBilledCents += decimalToCents(snap.adjustedNetTotal);
        totalPaidCents += decimalToCents(snap.amountPaid);
        const remCents = Math.max(0, decimalToCents(snap.remainingAmount));
        if (remCents > 0) {
          const invMs = new Date(inv.date || inv.createdAt).getTime();
          const ageDays = Number.isFinite(invMs) ? Math.max(0, Math.floor((nowMs - invMs) / 86_400_000)) : 0;
          if (ageDays > oldestAge) oldestAge = ageDays;
          if (ageDays <= 30) bucket0to30Cents += remCents;
          else if (ageDays <= 60) bucket31to60Cents += remCents;
          else bucket61PlusCents += remCents;
        }
      }

      const remaining =
        input.partyKind === 'supplier'
          ? money(acc.payables)
          : money(acc.receivables);
      const unappliedCredit =
        input.partyKind === 'supplier'
          ? money(acc.creditsOwedByParty)
          : money(acc.creditsOwedToParty);

      return {
        key: acc.key,
        partyId: acc.partyId,
        partyName: acc.partyName,
        partyType: acc.partyType,
        totalBilled: centsToMoney(totalBilledCents),
        totalPaid: centsToMoney(totalPaidCents),
        remaining,
        unappliedCredit,
        bucket0to30: centsToMoney(bucket0to30Cents),
        bucket31to60: centsToMoney(bucket31to60Cents),
        bucket61Plus: centsToMoney(bucket61PlusCents),
        oldestInvoiceAgeDays: oldestAge,
        openInvoicesCount: acc.openInvoicesCount,
        paymentDataIncomplete: Boolean(acc.paymentDataIncomplete),
      };
    })
    .filter(row => row.totalBilled > 0 || row.remaining > 0 || row.unappliedCredit > 0 || row.openInvoicesCount > 0)
    .sort((a, b) => b.remaining - a.remaining || b.oldestInvoiceAgeDays - a.oldestInvoiceAgeDays);
}

export interface PartyStatementLine {
  id: string;
  date: string;
  docNumber: string;
  kind: 'invoice' | 'initial_payment' | 'voucher' | 'return';
  description: string;
  debit: number; // increases what they owe us (or decreases what we owe supplier)
  credit: number; // reduces what they owe us (or increases what we owe supplier)
  balance: number;
}

export function buildPartyStatement(input: {
  partyKind: 'customer' | 'supplier';
  partyId?: string;
  partyName: string;
  purchaseInvoices: PurchaseInvoice[];
  stockOutInvoices: StockOutInvoice[];
  returns: InventoryReturn[];
  paymentVouchers: PaymentVoucher[];
}): { lines: PartyStatementLine[]; totalDebit: number; totalCredit: number; closingBalance: number } {
  const matchParty = (id: string | undefined, name: string) =>
    Boolean(input.partyId && id ? input.partyId === id : normalizedName(input.partyName) === normalizedName(name));

  const raw: Array<Omit<PartyStatementLine, 'balance'> & { sortOrder: number }> = [];

  if (input.partyKind === 'customer') {
    for (const inv of input.stockOutInvoices.filter(i => isPostedDocumentStatus(i.status) && matchParty(i.customerId, i.customerName))) {
      const snap = getInvoicePaymentSnapshot(inv);
      raw.push({
        id: `inv-${inv.id}`,
        date: inv.date || inv.createdAt,
        docNumber: inv.invoiceNumber,
        kind: 'invoice',
        description: `فاتورة مبيعات (${inv.itemsCount} صنف)`,
        debit: snap.originalNetTotal,
        credit: 0,
        sortOrder: 0,
      });
      if (snap.initialPaidAmount > 0) {
        raw.push({
          id: `inv-paid-${inv.id}`,
          date: inv.date || inv.createdAt,
          docNumber: inv.invoiceNumber,
          kind: 'initial_payment',
          description: `دفعة مقدمة مع الفاتورة ${inv.invoiceNumber}`,
          debit: 0,
          credit: snap.initialPaidAmount,
          sortOrder: 1,
        });
      }
    }
    for (const ret of input.returns.filter(r => r.status === 'confirmed' && r.direction === 'customer' && matchParty(undefined, r.party))) {
      const amt = money(ret.totalRefundAmount || 0);
      if (amt > 0) {
        raw.push({
          id: `ret-${ret.id}`,
          date: ret.timestamp,
          docNumber: ret.id,
          kind: 'return',
          description: `مرتجع عميل (${ret.productName})`,
          debit: 0,
          credit: amt,
          sortOrder: 2,
        });
        if ((ret.cashSettlementAmount || 0) > 0) {
          raw.push({
            id: `ret-cash-${ret.id}`,
            date: ret.timestamp,
            docNumber: ret.id,
            kind: 'return',
            description: `صرف نقدي مقابل مرتجع ${ret.id}`,
            debit: money(ret.cashSettlementAmount || 0),
            credit: 0,
            sortOrder: 3,
          });
        }
      }
    }
    for (const v of input.paymentVouchers.filter(v => v.status === 'confirmed' && v.partyType !== 'supplier' && matchParty(v.partyId, v.partyName))) {
      raw.push({
        id: `v-${v.id}`,
        date: v.date || v.createdAt,
        docNumber: v.voucherNumber,
        kind: 'voucher',
        description: v.direction === 'IN' ? `سند قبض (${v.linkedInvoiceNumber || 'عام'})` : 'سند رد نقدية للعميل',
        debit: v.direction === 'OUT' ? v.amount : 0,
        credit: v.direction === 'IN' ? v.amount : 0,
        sortOrder: 4,
      });
    }
  } else {
    for (const inv of input.purchaseInvoices.filter(i => isPostedDocumentStatus(i.status) && matchParty(i.supplierId, i.supplierName))) {
      const snap = getInvoicePaymentSnapshot(inv);
      raw.push({
        id: `inv-${inv.id}`,
        date: inv.date || inv.createdAt,
        docNumber: inv.invoiceNumber,
        kind: 'invoice',
        description: `فاتورة مشتريات (${inv.itemsCount} صنف)`,
        debit: 0,
        credit: snap.originalNetTotal,
        sortOrder: 0,
      });
      if (snap.initialPaidAmount > 0) {
        raw.push({
          id: `inv-paid-${inv.id}`,
          date: inv.date || inv.createdAt,
          docNumber: inv.invoiceNumber,
          kind: 'initial_payment',
          description: `دفعة نقدية مع الفاتورة ${inv.invoiceNumber}`,
          debit: snap.initialPaidAmount,
          credit: 0,
          sortOrder: 1,
        });
      }
    }
    for (const ret of input.returns.filter(r => r.status === 'confirmed' && r.direction === 'supplier' && matchParty(undefined, r.party))) {
      const amt = money(ret.totalRefundAmount || 0);
      if (amt > 0) {
        raw.push({
          id: `ret-${ret.id}`,
          date: ret.timestamp,
          docNumber: ret.id,
          kind: 'return',
          description: `مرتجع لمورد (${ret.productName})`,
          debit: amt,
          credit: 0,
          sortOrder: 2,
        });
        if ((ret.cashSettlementAmount || 0) > 0) {
          raw.push({
            id: `ret-cash-${ret.id}`,
            date: ret.timestamp,
            docNumber: ret.id,
            kind: 'return',
            description: `تحصيل نقدي من مرتجع ${ret.id}`,
            debit: 0,
            credit: money(ret.cashSettlementAmount || 0),
            sortOrder: 3,
          });
        }
      }
    }
    for (const v of input.paymentVouchers.filter(v => v.status === 'confirmed' && v.partyType === 'supplier' && matchParty(v.partyId, v.partyName))) {
      raw.push({
        id: `v-${v.id}`,
        date: v.date || v.createdAt,
        docNumber: v.voucherNumber,
        kind: 'voucher',
        description: v.direction === 'OUT' ? `سند صرف (${v.linkedInvoiceNumber || 'عام'})` : 'سند استرداد من المورد',
        debit: v.direction === 'OUT' ? v.amount : 0,
        credit: v.direction === 'IN' ? v.amount : 0,
        sortOrder: 4,
      });
    }
  }

  raw.sort((a, b) => {
    const ta = new Date(a.date).getTime() || 0;
    const tb = new Date(b.date).getTime() || 0;
    if (ta !== tb) return ta - tb;
    return a.sortOrder - b.sortOrder;
  });

  let balanceCents = 0;
  let totalDebitCents = 0;
  let totalCreditCents = 0;
  const lines: PartyStatementLine[] = raw.map(({ sortOrder: _sortOrder, ...row }) => {
    const dCents = decimalToCents(row.debit);
    const cCents = decimalToCents(row.credit);
    totalDebitCents += dCents;
    totalCreditCents += cCents;
    balanceCents += input.partyKind === 'customer' ? dCents - cCents : cCents - dCents;
    return {
      ...row,
      balance: centsToMoney(balanceCents),
    };
  });

  return {
    lines,
    totalDebit: centsToMoney(totalDebitCents),
    totalCredit: centsToMoney(totalCreditCents),
    closingBalance: centsToMoney(balanceCents),
  };
}
