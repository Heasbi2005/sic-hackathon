import type { DatabaseSchema } from '../../inventoryRepository';
import type { PurchaseInvoice, StockOutInvoice } from '../../../src/types/inventory';
import { isPostedDocumentStatus } from '../../../src/domain/documentRegistry';
import {
  buildPartyAccounts,
  buildPartyAging,
  getInvoicePaymentSnapshot,
} from '../../../src/utils/accounting';
import { centsToMoney, decimalToCents } from '../../../src/utils/financialEngine';
import { round2 } from '../../../src/utils/invoice';
import type {
  AgingBucketSummary,
  PartyBalanceRow,
  PayablesSummary,
  ReceivablesSummary,
  TopDebtorItem,
} from '../types';

const normalizePartyName = (value: unknown): string =>
  String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');

function computeFourBucketAging(input: {
  partyKind: 'customer' | 'supplier';
  data: DatabaseSchema;
  now: Date;
}): {
  rows: PartyBalanceRow[];
  buckets: AgingBucketSummary[];
  openInvoicesCount: number;
  oldestInvoiceAgeDays: number;
  current0to30Cents: number;
  overdueOver30Cents: number;
  paymentDataIncomplete: boolean;
} {
  const { partyKind, data, now } = input;
  const nowMs = now.getTime();
  const baseAging = buildPartyAging({
    partyKind,
    companies: data.companies || [],
    suppliers: data.suppliers || [],
    delegates: data.delegates || [],
    purchaseInvoices: data.purchaseInvoices || [],
    stockOutInvoices: data.stockOutInvoices || [],
    returns: data.returns || [],
    paymentVouchers: data.paymentVouchers || [],
    now,
  });

  const postedInvoices: Array<PurchaseInvoice | StockOutInvoice> =
    partyKind === 'supplier'
      ? (data.purchaseInvoices || []).filter(inv => isPostedDocumentStatus(inv.status))
      : (data.stockOutInvoices || []).filter(inv => isPostedDocumentStatus(inv.status));

  const accounts = buildPartyAccounts({
    companies: data.companies || [],
    suppliers: data.suppliers || [],
    delegates: data.delegates || [],
    purchaseInvoices: data.purchaseInvoices || [],
    stockOutInvoices: data.stockOutInvoices || [],
    returns: data.returns || [],
    paymentVouchers: data.paymentVouchers || [],
  }).filter(acc => (partyKind === 'supplier' ? acc.partyType === 'supplier' : acc.partyType !== 'supplier'));

  const sameParty = (
    partyId: string | undefined,
    partyName: string,
    inv: PurchaseInvoice | StockOutInvoice
  ) => {
    const id = 'supplierName' in inv ? inv.supplierId : inv.customerId;
    const name = 'supplierName' in inv ? inv.supplierName : inv.customerName;
    if (partyId && id) return partyId === id;
    return normalizePartyName(partyName) === normalizePartyName(name);
  };

  let b0_30 = { cents: 0, count: 0 };
  let b31_60 = { cents: 0, count: 0 };
  let b61_90 = { cents: 0, count: 0 };
  let b90Plus = { cents: 0, count: 0 };
  let openInvoicesCount = 0;
  let oldestInvoiceAgeDays = 0;
  let paymentDataIncomplete = false;

  for (const inv of postedInvoices) {
    const snap = getInvoicePaymentSnapshot(inv);
    if (snap.paymentDataIncomplete) {
      paymentDataIncomplete = true;
      openInvoicesCount += 1;
      continue;
    }
    const remCents = Math.max(0, decimalToCents(snap.remainingAmount));
    if (remCents <= 0) continue;
    openInvoicesCount += 1;
    const invMs = new Date(inv.date || inv.createdAt).getTime();
    const ageDays = Number.isFinite(invMs) ? Math.max(0, Math.floor((nowMs - invMs) / 86_400_000)) : 0;
    if (ageDays > oldestInvoiceAgeDays) oldestInvoiceAgeDays = ageDays;
    if (ageDays <= 30) {
      b0_30.cents += remCents;
      b0_30.count += 1;
    } else if (ageDays <= 60) {
      b31_60.cents += remCents;
      b31_60.count += 1;
    } else if (ageDays <= 90) {
      b61_90.cents += remCents;
      b61_90.count += 1;
    } else {
      b90Plus.cents += remCents;
      b90Plus.count += 1;
    }
  }

  const rows: PartyBalanceRow[] = baseAging
    .filter(r => r.remaining > 0)
    .map(row => {
      const partyInvoices = postedInvoices.filter(inv => sameParty(row.partyId, row.partyName, inv));
      let c61_90 = 0;
      let c90p = 0;
      for (const inv of partyInvoices) {
        const snap = getInvoicePaymentSnapshot(inv);
        const remCents = Math.max(0, decimalToCents(snap.remainingAmount));
        if (remCents <= 0) continue;
        const invMs = new Date(inv.date || inv.createdAt).getTime();
        const ageDays = Number.isFinite(invMs) ? Math.max(0, Math.floor((nowMs - invMs) / 86_400_000)) : 0;
        if (ageDays > 60 && ageDays <= 90) c61_90 += remCents;
        else if (ageDays > 90) c90p += remCents;
      }
      return {
        key: row.key,
        partyId: row.partyId,
        partyName: row.partyName,
        totalBilled: row.totalBilled,
        totalPaid: row.totalPaid,
        remaining: row.remaining,
        unappliedCredit: row.unappliedCredit,
        bucket0to30: row.bucket0to30,
        bucket31to60: row.bucket31to60,
        bucket61to90: centsToMoney(c61_90),
        bucket90Plus: centsToMoney(c90p),
        oldestInvoiceAgeDays: row.oldestInvoiceAgeDays,
        openInvoicesCount: row.openInvoicesCount,
        paymentDataIncomplete: row.paymentDataIncomplete,
      };
    });

  // Also include account-level incomplete payment flags
  if (accounts.some(a => a.paymentDataIncomplete)) {
    paymentDataIncomplete = true;
  }

  const buckets: AgingBucketSummary[] = [
    { key: '0_30', amount: centsToMoney(b0_30.cents), count: b0_30.count },
    { key: '31_60', amount: centsToMoney(b31_60.cents), count: b31_60.count },
    { key: '61_90', amount: centsToMoney(b61_90.cents), count: b61_90.count },
    { key: '90_plus', amount: centsToMoney(b90Plus.cents), count: b90Plus.count },
  ];

  return {
    rows,
    buckets,
    openInvoicesCount,
    oldestInvoiceAgeDays,
    current0to30Cents: b0_30.cents,
    overdueOver30Cents: b31_60.cents + b61_90.cents + b90Plus.cents,
    paymentDataIncomplete,
  };
}

export function computePartyMetrics(input: {
  data: DatabaseSchema;
  curSales: StockOutInvoice[];
  customersOwedToUs: number;
  customersOwedByUs: number;
  suppliersOwedByUs: number;
  suppliersOwedToUs: number;
  now: Date;
}): {
  receivables: ReceivablesSummary;
  payables: PayablesSummary;
  topDebtorsLegacy: TopDebtorItem[];
} {
  const { data, curSales, now } = input;
  const asOf = now.toISOString();

  const custAging = computeFourBucketAging({ partyKind: 'customer', data, now });
  const supAging = computeFourBucketAging({ partyKind: 'supplier', data, now });

  // Period collection rate: collected on period sales / adjusted net of period sales
  let periodAdjustedNetCents = 0;
  let periodCollectedCents = 0;
  for (const inv of curSales) {
    const snap = getInvoicePaymentSnapshot(inv);
    periodAdjustedNetCents += Math.max(0, decimalToCents(snap.adjustedNetTotal));
    // Cap collected at adjustedNetTotal per invoice so overpayments don't inflate ratio over 100%
    periodCollectedCents += Math.min(
      Math.max(0, decimalToCents(snap.adjustedNetTotal)),
      Math.max(0, decimalToCents(snap.amountPaid))
    );
  }
  const collectionRatePct =
    periodAdjustedNetCents > 0 ? round2((periodCollectedCents / periodAdjustedNetCents) * 100) : null;

  const topDebtorsLegacy: TopDebtorItem[] = custAging.rows.slice(0, 8).map(row => ({
    key: row.key,
    partyId: row.partyId,
    partyName: row.partyName,
    remaining: row.remaining,
    oldestInvoiceAgeDays: row.oldestInvoiceAgeDays,
    openInvoicesCount: row.openInvoicesCount,
  }));

  return {
    topDebtorsLegacy,
    receivables: {
      asOf,
      total: input.customersOwedToUs,
      current0to30: centsToMoney(custAging.current0to30Cents),
      overdueOver30: centsToMoney(custAging.overdueOver30Cents),
      customerCredits: input.customersOwedByUs,
      openInvoicesCount: custAging.openInvoicesCount,
      oldestInvoiceAgeDays: custAging.oldestInvoiceAgeDays,
      collectionRatePct,
      aging: custAging.buckets,
      topDebtors: custAging.rows.slice(0, 10),
      paymentDataIncomplete: custAging.paymentDataIncomplete,
    },
    payables: {
      asOf,
      total: input.suppliersOwedByUs,
      current0to30: centsToMoney(supAging.current0to30Cents),
      overdueOver30: centsToMoney(supAging.overdueOver30Cents),
      supplierAdvances: input.suppliersOwedToUs,
      openInvoicesCount: supAging.openInvoicesCount,
      oldestInvoiceAgeDays: supAging.oldestInvoiceAgeDays,
      aging: supAging.buckets,
      topSuppliers: supAging.rows.slice(0, 10),
      paymentDataIncomplete: supAging.paymentDataIncomplete,
    },
  };
}
