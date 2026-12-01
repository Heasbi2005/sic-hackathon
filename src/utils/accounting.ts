import {
  CompanyRecord,
  FinancialEntry,
  InventoryAuditRecord,
  InventoryReturn,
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

function accountKey(type: PartyType, id: string | undefined, name: string): string {
  return `${type}:${id?.trim() || normalizedName(name)}`;
}

function createAccount(type: PartyType, id: string | undefined, name: string): PartyAccountSummary {
  return {
    key: accountKey(type, id, name),
    partyId: id,
    partyName: name.trim() || 'Ø·Ø±Ù ØºÙŠØ± Ù…Ø³Ù…Ù‰',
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

  const ensure = (type: PartyType, id: string | undefined, name: string): PartyAccountSummary => {
    const nameAlias = `${type}:name:${normalizedName(name)}`;
    const requestedKey = accountKey(type, id, name);
    const alias=aliases.get(nameAlias);
    const registered=[...accounts.values()].filter(account=>account.partyType===type && normalizedName(account.partyName)===normalizedName(name));
    const key = id?.trim() ? requestedKey : registered.length===1 ? registered[0].key : alias && !accounts.get(alias)?.partyId ? alias : requestedKey;
    let account = accounts.get(key);
    if (!account) {
      account = createAccount(type, id, name);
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
  openingCash?: number;
  expenses?: number;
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
  const expenses = money(input.expenses || 0);
  const totalCashIn = money(initialSalesCash + voucherIn + supplierCashRefunds);
  const totalCashOut = money(initialPurchaseCash + voucherOut + customerCashRefunds + expenses);
  const cashInBox = money((input.openingCash || 0) + totalCashIn - totalCashOut);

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
