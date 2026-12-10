/**
 * src/api/agent/appBridge.ts — bridge between the agent and `public.app_records`.
 *
 * The app keeps its operational inventory in `public.app_records` (one JSON
 * row per record; see supabase/migrations/002_app_records.sql). The hardened
 * agent RPCs operate on the normalized ERP tables (`public.products`, …),
 * which are empty for app tenants. Without this bridge the assistant answers
 * "no products" even when the store is full of them.
 *
 * Read tools are therefore served straight from app records. Write tools keep
 * the full SQL proposal/approval lifecycle: the affected app product is
 * mirrored into `public.products` under a deterministic synthetic UUID
 * (`uuidFromSeed`), the RPC previews/executes against that mirror, and the
 * resulting quantity/price is copied back into `app_records` through the
 * app's own inventory repository (so movements and batch alignment stay
 * consistent).
 *
 * Server-only: imported by `context.ts`, never by the browser bundle.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AppDataBridge } from '../../agent/core/types.ts';
import { AgentRpcError } from '../../agent/core/errors.ts';
import { uuidFromSeed } from '../../agent/core/ids.ts';
import { arFold } from '../../agent/adapters/supabase.ts';
import type { Product, ProductBatch, Supplier } from '../../types/inventory';
import { createInventoryRepository } from '../../../server/inventoryRepository';
import { sealPlan } from '../../intelligence/plan';
import {
  computeBacktest,
  computePlan,
  computeRobustAnalysis,
  computePriceElasticity,
  computeScenario,
  planSummaryOf,
} from '../../intelligence/service';
import { RULESET_VERSION, ALGORITHM_VERSION } from '../../intelligence/config';
import { buildDailyBrief } from '../../intelligence/dailyBrief';
import { buildWhyExplanation, buildCalculationSteps } from '../../intelligence/explain';
import type { InventoryPlan, InventoryPlanAction, ScenarioRequest } from '../../intelligence/types';
import {
  VersionConflictError,
  commitStore,
  diffStore,
  getRecord,
  listRecords,
  loadStore,
  putRecord,
  PLANS,
  type TenantInfo,
} from '../../../server/supabase/store';
import { createHash, randomUUID } from 'node:crypto';
import {
  buildDraft,
  sealDraft,
  splitIssues,
  validateCandidate,
  type Catalog,
  type Candidate as IntakeCandidate,
} from '../../intake';

/** Deterministic mirror id for an app product record. */
export function syntheticProductId(tenantId: string, appProductId: string): string {
  return uuidFromSeed(`agent-app-product:${tenantId}:${appProductId}`);
}

/** Deterministic mirror id for an app supplier record. */
function syntheticSupplierId(tenantId: string, appSupplierId: string): string {
  return uuidFromSeed(`agent-app-supplier:${tenantId}:${appSupplierId}`);
}

/** Deterministic id for an app customer/company record. */
function syntheticCustomerId(tenantId: string, appCustomerId: string): string {
  return uuidFromSeed(`agent-app-customer:${tenantId}:${appCustomerId}`);
}

/** Deterministic id for an app company record. */
function syntheticCompanyId(tenantId: string, appCompanyId: string): string {
  return uuidFromSeed(`agent-app-company:${tenantId}:${appCompanyId}`);
}

/** Write tools that operate entirely within app_records (no normalized-table mirroring). */
export const NATIVE_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'customers.create',
  'customers.update',
  'customers.archive',
  'suppliers.create',
  'suppliers.update',
  'suppliers.archive',
  'companies.create',
  'companies.update',
  'companies.archive',
  'purchase_invoices.create',
  'sales_invoices.create',
  'payment_vouchers.create',
  'payment_vouchers.void',
  'customer_returns.create',
  'supplier_returns.create',
  'inventory_audits.create',
  'inventory_audits.confirm',
  'stock_in.create',
  'stock_out.create',
  'inventory.create_product',
  'inventory.update_product',
  'inventory.delete_product',
  'expenses.create_category',
  'expenses.create',
  'expenses.delete',
  'settings.update',
]);

/** Read tools that operate entirely within app_records (no normalized-table mirroring). */
export const NATIVE_READ_TOOLS: ReadonlySet<string> = new Set([
  'customers.list',
  'customers.get',
  'customers.search',
  'suppliers.list',
  'suppliers.get',
  'suppliers.search',
  'companies.list',
  'companies.get',
  'companies.search',
  'purchase_invoices.list',
  'purchase_invoices.get',
  'sales_invoices.list',
  'sales_invoices.get',
  'payment_vouchers.list',
  'payment_vouchers.get',
  'inventory_audits.list',
  'inventory_audits.get',
  'intake.list_documents',
  'intake.get_document',
  'intake.list_blockers',
  'inventory.list_products',
  'inventory.get_product',
  'expenses.list',
  'expenses.list_categories',
  'reports.accounting_summary',
  'settings.get',
]);

/**
 * Prepared native write params, stored between preview and execute keyed by
 * proposalId. The adapter's `execute()` looks these up by proposalId.
 */
const nativeWriteParams = new Map<string, {
  tool: string;
  prepared: Record<string, unknown>;
  actorId: string;
}>();

function finite(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function nonNegative(value: unknown): number {
  return Math.max(0, finite(value));
}

/** Canonical decimal string without exponent notation (bounded to 6 dp). */
function decimalText(value: unknown): string {
  const n = nonNegative(value);
  return Number.isInteger(n) ? String(n) : n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

/** App product → the row shape the read tools / ResultTable expect. */
function productOut(p: Product): Record<string, unknown> {
  const quantity = decimalText(p.quantity);
  const min = decimalText(p.minStockLimit);
  return {
    record_id: p.id,
    item_record_id: p.id,
    product_id: p.id,
    name: p.name,
    code: p.code ?? '',
    barcode: p.barcode ?? '',
    brand: p.brand ?? '',
    category: p.category ?? '',
    unit: p.unit ?? 'قطعة',
    location: p.location ?? '',
    quantity,
    quantity_on_hand: quantity,
    ledger_balance: quantity,
    cost_price: decimalText(p.costPrice),
    sale_price: decimalText(p.salePrice ?? p.wholesalePrice),
    wholesale_price: decimalText(p.wholesalePrice),
    min_stock_limit: min,
    reorder_level: min,
    is_active: !p.isArchived,
    is_archived: Boolean(p.isArchived),
    supplier_record_id: p.supplierId ?? '',
    supplier_name: p.supplierName ?? '',
  };
}

/** Flat batch rows (product.batches plus the legacy product-level expiry). */
function batchRows(p: Product): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const batches: ProductBatch[] = Array.isArray(p.batches) ? p.batches : [];
  for (const batch of batches) {
    if (nonNegative(batch.remainingQuantity) <= 0) continue;
    rows.push({
      batch_id: batch.id,
      record_id: batch.id,
      item_record_id: p.id,
      product_id: p.id,
      product_name: p.name,
      name: p.name,
      batch_number: batch.batchNumber,
      batch_no: batch.batchNumber,
      expiry_date: batch.expiryDate ?? null,
      quantity_remaining: decimalText(batch.remainingQuantity),
      unit_cost: decimalText(batch.unitCost),
      supplier_name: batch.supplierName ?? p.supplierName ?? '',
    });
  }
  if (rows.length === 0 && p.expiryDate) {
    rows.push({
      batch_id: p.batchNumber ?? `BATCH-${p.id}`,
      record_id: p.batchNumber ?? `BATCH-${p.id}`,
      item_record_id: p.id,
      product_id: p.id,
      product_name: p.name,
      name: p.name,
      batch_number: p.batchNumber ?? '',
      batch_no: p.batchNumber ?? '',
      expiry_date: p.expiryDate,
      quantity_remaining: decimalText(p.quantity),
      unit_cost: decimalText(p.costPrice),
      supplier_name: p.supplierName ?? '',
    });
  }
  return rows;
}

/** Native app_records read tools: customers, suppliers, companies, invoices,
 * payments, audits. Reads directly from app_records collections. */
function readNative(
  client: SupabaseClient,
  tenantId: string,
  tool: string,
  params: Record<string, unknown>,
): unknown {
  const limit = typeof params.limit === 'number' ? Math.min(params.limit, 100) : 20;
  const query = typeof params.query === 'string' ? arFold(params.query) : '';
  const recordId = typeof params.record_id === 'string' ? params.record_id : '';

  // ---------- Customers / Companies (stored in 'companies' collection) ----------
  if (tool === 'customers.list' || tool === 'companies.list') {
    return readCollectionList(client, tenantId, 'companies', query, limit);
  }
  if (tool === 'customers.get' || tool === 'companies.get') {
    return readCollectionGet(client, tenantId, 'companies', recordId);
  }
  if (tool === 'customers.search' || tool === 'companies.search') {
    return readCollectionList(client, tenantId, 'companies', query, limit);
  }

  // ---------- Suppliers ----------
  if (tool === 'suppliers.list' || tool === 'suppliers.search') {
    return readCollectionList(client, tenantId, 'suppliers', query, limit);
  }
  if (tool === 'suppliers.get') {
    return readCollectionGet(client, tenantId, 'suppliers', recordId);
  }

  // ---------- Purchase Invoices ----------
  if (tool === 'purchase_invoices.list' || tool === 'purchase_invoices.search') {
    return readCollectionList(client, tenantId, 'purchaseInvoices', query, limit);
  }
  if (tool === 'purchase_invoices.get') {
    return readCollectionGet(client, tenantId, 'purchaseInvoices', recordId);
  }

  // ---------- Sales Invoices ----------
  if (tool === 'sales_invoices.list' || tool === 'sales_invoices.search') {
    return readCollectionList(client, tenantId, 'stockOutInvoices', query, limit);
  }
  if (tool === 'sales_invoices.get') {
    return readCollectionGet(client, tenantId, 'stockOutInvoices', recordId);
  }

  // ---------- Payment Vouchers ----------
  if (tool === 'payment_vouchers.list' || tool === 'payment_vouchers.search') {
    return readCollectionList(client, tenantId, 'paymentVouchers', query, limit);
  }
  if (tool === 'payment_vouchers.get') {
    return readCollectionGet(client, tenantId, 'paymentVouchers', recordId);
  }

  // ---------- Inventory Audits ----------
  if (tool === 'inventory_audits.list') {
    return readCollectionList(client, tenantId, 'inventoryAudits', '', limit);
  }
  if (tool === 'inventory_audits.get') {
    return readCollectionGet(client, tenantId, 'inventoryAudits', recordId);
  }

  // ---------- Products Full Read ----------
  if (tool === 'inventory.list_products') {
    return (async () => {
      const category = typeof params.category === 'string' ? arFold(params.category) : '';
      const rawProducts = (await listRecords(client, tenantId, 'products')) as Product[];
      const filtered = rawProducts.filter((p) => {
        if (p.isArchived) return false;
        if (category && !arFold(String(p.category ?? '')).includes(category)) return false;
        if (query) {
          const hay = arFold([p.name, p.code, p.barcode, p.category].filter(Boolean).join(' '));
          if (!hay.includes(query)) return false;
        }
        return true;
      });
      filtered.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
      return {
        rows: filtered.slice(0, limit).map(productOut),
        count: filtered.length,
      };
    })();
  }
  if (tool === 'inventory.get_product') {
    return (async () => {
      const rawProducts = (await listRecords(client, tenantId, 'products')) as Product[];
      const code = typeof params.code === 'string' ? params.code.trim().toLowerCase() : '';
      const barcode = typeof params.barcode === 'string' ? params.barcode.trim() : '';
      const hit = rawProducts.find((p) => {
        if (recordId && p.id === recordId) return true;
        if (code && String(p.code ?? '').trim().toLowerCase() === code) return true;
        if (barcode && String(p.barcode ?? '').trim() === barcode) return true;
        return false;
      });
      if (!hit) {
        throw new AgentRpcError('45012', `item_not_found: ${recordId || code || barcode}`);
      }
      return {
        ...productOut(hit),
        cost_price: hit.costPrice ?? null,
        wholesale_price: hit.wholesalePrice ?? null,
        pieces_per_carton: hit.piecesPerCarton ?? 1,
        location: hit.location ?? null,
        notes: hit.description ?? null,
        batches: hit.batches ?? [],
      };
    })();
  }

  // ---------- Expenses ----------
  if (tool === 'expenses.list') {
    return (async () => {
      const rows = (await listRecords(client, tenantId, 'expenses')) as Array<Record<string, unknown>>;
      const fromDate = typeof params.from_date === 'string' ? params.from_date : '';
      const toDate = typeof params.to_date === 'string' ? params.to_date : '';
      const categoryId = typeof params.category_id === 'string' ? params.category_id : '';
      const filtered = rows.filter((row) => {
        const d = String(row.date ?? '');
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        if (categoryId && String(row.categoryId ?? '') !== categoryId) return false;
        return true;
      });
      filtered.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
      return { rows: filtered.slice(0, limit).map(formatCollectionRow), count: filtered.length };
    })();
  }
  if (tool === 'expenses.list_categories') {
    return readCollectionList(client, tenantId, 'expenseCategories', '', 100);
  }

  // ---------- Accounting Summary & Settings ----------
  if (tool === 'reports.accounting_summary') {
    return (async () => {
      const loaded = await loadStore(client, { id: tenantId } as TenantInfo);
      const repo = createInventoryRepository(loaded.data);
      return repo.getAccountingSummary();
    })();
  }
  if (tool === 'settings.get') {
    return (async () => {
      const loaded = await loadStore(client, { id: tenantId } as TenantInfo);
      const d = loaded.data as any;
      return {
        store_name: d.storeName ?? null,
        currency: d.currency ?? 'EGP',
        expiry_alert_days: d.expiryAlertDays ?? 60,
        product_categories: d.productCategories ?? [],
        product_units: d.productUnits ?? [],
        opening_balance: d.openingBalance ?? null,
        timezone: d.appSettings?.timezone ?? 'Africa/Cairo',
      };
    })();
  }

  throw new AgentRpcError('45014', `tool_denied: unknown native read tool ${tool}`);
}

/** List records from an app_records collection with optional search filter. */
async function readCollectionList(
  client: SupabaseClient,
  tenantId: string,
  collection: string,
  query: string,
  limit: number,
): Promise<{ rows: Array<Record<string, unknown>>; count: number }> {
  const rows = (await listRecords(client, tenantId, collection)) as Array<Record<string, unknown>>;
  let filtered = rows;
  if (query) {
    filtered = rows.filter((row) => {
      const data = typeof row === 'object' && row !== null ? row : {};
      const searchable = [
        data.name,
        data.supplier_name,
        data.customer_name,
        data.invoice_number,
        data.voucher_number,
        data.audit_number,
        data.title,
        data.code,
        data.notes,
      ]
        .filter((v): v is string => typeof v === 'string')
        .join(' ');
      return arFold(searchable).includes(query);
    });
  }
  filtered.sort((a, b) => {
    const aName = String(a.name ?? a.supplier_name ?? a.customer_name ?? a.invoice_number ?? a.voucher_number ?? a.audit_number ?? '');
    const bName = String(b.name ?? b.supplier_name ?? b.customer_name ?? b.invoice_number ?? b.voucher_number ?? b.audit_number ?? '');
    return aName.localeCompare(bName, 'ar');
  });
  return { rows: filtered.slice(0, limit).map(formatCollectionRow), count: filtered.length };
}

/** Get a single record from an app_records collection by record_id. */
async function readCollectionGet(
  client: SupabaseClient,
  tenantId: string,
  collection: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  if (!id) {
    throw new AgentRpcError('22023', 'invalid param: record_id required');
  }
  const data = await getRecord(client, tenantId, collection, id);
  if (!data) return null;
  return formatCollectionRow(data);
}

/** Format a raw app_records row into a consistent output shape. */
function formatCollectionRow(row: Record<string, unknown>): Record<string, unknown> {
  const data = typeof row === 'object' && row !== null && !Array.isArray(row) ? row : {};
  const record_id = data.record_id ?? data.id ?? '';
  const name = data.name ?? data.supplier_name ?? data.customer_name ?? '';
  const code = data.code ?? data.invoice_number ?? data.voucher_number ?? data.audit_number ?? '';
  return {
    record_id,
    item_record_id: record_id,
    name,
    code,
    ...data,
  };
}

function daysUntil(date: string): number | null {
  const ms = new Date(date).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - Date.now()) / 86_400_000);
}

/** Fixed reporting order for regime scenarios. */
const REGIME_ORDER = ['low', 'base', 'high'] as const;

// ---------------------------------------------------------------------------
// Invoice & Document Intelligence (intake)
//
// The agent may READ intake documents and PREPARE a draft. It may NOT receive
// one: posting moves stock and the supplier balance, so the tool registry has no
// such tool and the bridge has no such branch. `prepare_draft` writes only the
// draft field of the intake record — no ledger, no movement.
// ---------------------------------------------------------------------------

const INTAKE_COLLECTION = 'intakeDocuments';

interface IntakeRow extends Record<string, unknown> {
  id: string;
  status: string;
  candidate?: {
    supplierName?: string | null;
    invoiceNumber?: string | null;
    date?: string | null;
    lines?: Array<Record<string, unknown>>;
    printed?: Record<string, number | null>;
  } | null;
  review?: { blockers?: Array<Record<string, unknown>>; warnings?: Array<Record<string, unknown>> } | null;
  draft?: Record<string, unknown> | null;
  receipt?: Record<string, unknown> | null;
  source?: { fileName?: string; kind?: string } | null;
}

async function intakeRows(client: SupabaseClient, tenantId: string): Promise<IntakeRow[]> {
  const rows = (await listRecords(client, tenantId, INTAKE_COLLECTION)) as IntakeRow[];
  return rows
    .filter((row) => row && row.tenantId === tenantId && !row.deletedAt)
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

function summarizeIntake(row: IntakeRow) {
  const blockers = row.review?.blockers ?? [];
  const warnings = row.review?.warnings ?? [];
  return {
    document_id: row.id,
    status: row.status,
    source_kind: row.source?.kind ?? null,
    file_name: row.source?.fileName ?? null,
    supplier_name: row.candidate?.supplierName ?? null,
    invoice_number: row.candidate?.invoiceNumber ?? null,
    document_date: row.candidate?.date ?? null,
    printed_net_total:
      row.candidate?.printed?.netTotalCents == null ? null : row.candidate.printed.netTotalCents / 100,
    blocker_count: blockers.length,
    warning_count: warnings.length,
    blocker_codes: blockers.map((issue) => String(issue.code ?? '')),
    has_draft: !!row.draft,
    receipt_invoice_number: (row.receipt?.invoiceNumber as string | undefined) ?? null,
  };
}

function intakeIssues(row: IntakeRow, severity: 'blocker' | 'warning') {
  const list = severity === 'blocker' ? row.review?.blockers ?? [] : row.review?.warnings ?? [];
  return list.map((issue) => ({
    document_id: row.id,
    code: String(issue.code ?? ''),
    severity: String(issue.severity ?? severity),
    message: String(issue.message ?? ''),
    field: issue.field ?? null,
    line_index: issue.lineIndex ?? null,
    details: issue.details ?? null,
  }));
}

/**
 * Execute `intake.prepare_draft`.
 *
 * This is the ONLY write the agent can do to an intake document, and it writes
 * ONE field: `draft`. It calls the same pure pipeline the HTTP endpoint calls
 * (validate -> buildDraft -> sealDraft), so an agent-built draft and a
 * human-built draft are byte-identical for the same document state.
 *
 * It deliberately does NOT receive the invoice: that path
 * (`POST /api/intake/documents/:id/receipt`) is owner/admin-only, and no agent
 * tool maps to it.
 */
async function executeIntakeDraft(
  client: SupabaseClient,
  tenantId: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const documentId = String(params.document_id ?? '');
  const row = (await intakeRows(client, tenantId)).find((entry) => entry.id === documentId) ?? null;
  if (!row) throw new AgentRpcError('45012', `document_not_found: ${documentId}`);
  if (row.status === 'posted' || row.status === 'rejected') {
    throw new AgentRpcError('22023', `document_closed: ${row.status}`);
  }

  if (!row.candidate) throw new AgentRpcError('22023', 'document_has_no_readable_candidate');
  // Copy: the correction below must not mutate the row we persist.
  let candidate: IntakeCandidate = JSON.parse(JSON.stringify(row.candidate)) as IntakeCandidate;

  // Optional: resolve one line to a catalogue product, exactly like the reviewer
  // does in the UI (the ambiguity blocker is cleared by a human/tool choice).
  const lineProduct = params.line_product as { line_index?: number; product_record_id?: string } | undefined;
  if (lineProduct && Number.isInteger(lineProduct.line_index) && lineProduct.product_record_id) {
    const products = (await listRecords(client, tenantId, 'products')) as Product[];
    const product = products.find((entry) => entry.id === lineProduct.product_record_id);
    if (!product) throw new AgentRpcError('45012', `item_not_found: ${lineProduct.product_record_id}`);
    const index = Number(lineProduct.line_index) - 1;
    if (!Array.isArray(candidate.lines) || index < 0 || index >= candidate.lines.length) {
      throw new AgentRpcError('22023', 'invalid param: line_index out of range');
    }
    candidate = {
      ...candidate,
      lines: candidate.lines.map((line, i) =>
        i === index
          ? {
              ...line,
              productId: product.id,
              productName: product.name,
              piecesPerCarton: line.piecesPerCarton ?? product.piecesPerCarton ?? null,
              match: { id: product.id, method: 'name', score: 100, alternatives: [{ id: product.id, name: product.name, score: 100 }] },
            }
          : line),
    };
  }

  const loaded = await loadStore(client, { id: tenantId, name: '', currency: 'EGP', expiry_alert_days: 60 } as never);
  const catalog: Catalog = {
    products: (loaded.data.products || []).map((product: any) => ({
      id: String(product.id),
      code: product.code,
      barcode: product.barcode,
      additionalBarcodes: product.additionalBarcodes,
      name: String(product.name || ''),
      brand: product.brand,
      category: product.category,
      unit: product.unit,
      piecesPerCarton: product.piecesPerCarton,
      costPrice: product.costPrice,
      isArchived: !!product.isArchived,
    })),
    suppliers: (loaded.data.suppliers || []).map((supplier: any) => ({ id: String(supplier.id), name: String(supplier.name || '') })),
  };
  const existingInvoices = (loaded.data.purchaseInvoices || []).map((invoice: any) => ({
    id: String(invoice.id),
    invoiceNumber: String(invoice.invoiceNumber || ''),
    supplierName: String(invoice.supplierName || ''),
    supplierId: invoice.supplierId ? String(invoice.supplierId) : undefined,
    date: invoice.date,
  }));

  const others = (await intakeRows(client, tenantId))
    .filter((entry) => entry.id !== documentId)
    .map((entry) => ({
      id: entry.id,
      status: entry.status as never,
      sourceHash: entry.sourceHash as string | undefined,
      supplierName: entry.candidate?.supplierName ?? null,
      invoiceNumber: entry.candidate?.invoiceNumber ?? null,
    }));

  const asOf = new Date().toISOString().slice(0, 10);
  const issues = validateCandidate(candidate as never, {
    catalog,
    existingInvoices,
    sourceHash: row.sourceHash as string | undefined,
    knownSourceHashes: [],
    otherDocuments: others,
  });
  const { blockers, warnings } = splitIssues(issues);
  if (blockers.length) {
    // A blocked document is NOT an exception: it is a deterministic answer the
    // agent must relay verbatim.
    return {
      success: false,
      status: row.status,
      code: 'draft_incomplete',
      blockers,
      warnings,
    };
  }

  const built = buildDraft(candidate as never, { catalog, existingInvoices }, { asOf, issues });
  if (!built.draft) {
    return { success: false, status: row.status, code: 'draft_incomplete', blockers, warnings };
  }
  // Re-drafting always produces a NEW sealed draft from the CURRENT candidate,
  // so an earlier draft (and its hash) is replaced rather than kept alongside.
  const sealed = await sealDraft(built.draft);
  await putRecord(client, tenantId, INTAKE_COLLECTION, documentId, {
    ...row,
    status: 'drafted',
    candidate,
    draft: sealed,
    draftHash: sealed.draftHash ?? null,
    review: { blockers, warnings, corrections: (row.review as any)?.corrections ?? [] },
    updatedAt: new Date().toISOString(),
  });

  return {
    success: true,
    status: 'drafted',
    document_id: documentId,
    draft_hash: sealed.draftHash,
    net_total: sealed.totals.netTotal,
    total_pieces: sealed.totals.totalPieces,
    item_count: sealed.items.length,
    printed_net_total: sealed.comparison.printedNetTotalCents == null ? null : sealed.comparison.printedNetTotalCents / 100,
    net_total_delta: sealed.comparison.netTotalDeltaCents == null ? null : sealed.comparison.netTotalDeltaCents / 100,
    next_step:
      'الاستلام ليس إجراءً للوكيل: يحتاج مالكاً أو مديراً لتأكيد الاستلام من شاشة الفواتير.',
  };
}

const INTELLIGENCE_TOOLS: ReadonlySet<string> = new Set([
  'intelligence.get_plan',
  'intelligence.get_action',
  'intelligence.list_data_gaps',
  'intelligence.simulate_scenario',
  'intelligence.backtest',
  'intelligence.assess_risk',
  'intelligence.price_elasticity',
  'business.daily_brief',
]);

/** Analysis date in the store timezone, as a YYYY-MM-DD key. */
function analysisDateFor(timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Rank map used by the `priority` filter (higher = more urgent). */
const PRIORITY_RANK: Readonly<Record<string, number>> = {
  critical: 3,
  high: 2,
  medium: 1,
  low: 0,
};

/** Maps an app product record id to the id the engine sees (same string). */
function actionMatchesProduct(action: InventoryPlanAction, productId: string): boolean {
  return action.productId === productId;
}

/**
 * Shapes one action for the assistant. The full trace/evidence is preserved:
 * the point of these tools is that every number the model may quote arrives
 * with the formula that produced it.
 */
function actionOut(action: InventoryPlanAction) {
  return {
    action_id: action.id,
    product_id: action.productId,
    product_name: action.productName,
    sku: action.sku,
    condition: action.condition,
    action_type: action.actionType,
    priority_class: action.priority.class,
    quantity: action.proposedQuantityMilli === null ? null : action.proposedQuantityMilli / 1000,
    proposed_price: action.proposedPriceCents === null ? null : action.proposedPriceCents / 100,
    current_price: action.financial.currentPriceCents === null ? null : action.financial.currentPriceCents / 100,
    minimum_price: action.financial.minimumPriceCents === null ? null : action.financial.minimumPriceCents / 100,
    discount_pct: action.financial.proposedDiscountPct,
    inventory_value_at_risk: action.financial.inventoryValueAtRiskCents / 100,
    potential_recovery: action.financial.potentialRecoveryCents / 100,
    net_benefit: action.financial.netBenefitCents / 100,
    benefit_basis: action.financial.benefitBasis,
    demand_impact: action.financial.demandImpact,
    required_units_to_recover_cost: action.financial.requiredUnitsToRecoverCost,
    data_quality: action.dataQuality,
    approval_required: action.approvalRequired,
    execution_supported: action.executionSupported,
    execution_note: action.executionNote,
    evidence: action.evidence,
    formula: action.calculationTrace.formula,
    assumptions: action.assumptions,
  };
}

export function createAppDataBridge(
  client: SupabaseClient,
  tenantId: string,
): AppDataBridge {
  let productsCache: Product[] | null = null;
  let suppliersCache: Supplier[] | null = null;
  /** Proposal+mirror combinations already synced this request (idempotency). */
  const syncedKeys = new Set<string>();

  async function loadProducts(force = false): Promise<Product[]> {
    if (!productsCache || force) {
      productsCache = (await listRecords(client, tenantId, 'products')) as Product[];
    }
    return productsCache;
  }

  async function loadSuppliers(): Promise<Supplier[]> {
    if (!suppliersCache) {
      suppliersCache = (await listRecords(client, tenantId, 'suppliers')) as Supplier[];
    }
    return suppliersCache;
  }

  /** Upserts one app product into the normalized products table. */
  async function mirrorProduct(p: Product, mirrorId: string): Promise<void> {
    const { error } = await client.from('products').upsert(
      {
        id: mirrorId,
        tenant_id: tenantId,
        // Barcode/SKU stay null: the app-side uniqueness rules differ from the
        // normalized unique indexes, and read tools never consult this mirror.
        name: p.name?.trim() || p.code?.trim() || 'صنف',
        sku: null,
        barcode: null,
        unit: p.unit?.trim() || 'piece',
        cost_price: nonNegative(p.costPrice),
        sale_price: nonNegative(p.salePrice ?? p.wholesalePrice),
        reorder_level: nonNegative(p.minStockLimit),
        quantity_on_hand: nonNegative(p.quantity),
        is_active: !p.isArchived,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
    if (error) {
      throw new AgentRpcError('XX000', `app mirror failed: ${error.message}`);
    }
  }

  async function mirrorSupplier(s: Supplier, mirrorId: string): Promise<void> {
    const { error } = await client.from('suppliers').upsert(
      {
        id: mirrorId,
        tenant_id: tenantId,
        name: s.name?.trim() || 'مورد',
        phone: s.phone ?? null,
        notes: s.notes ?? null,
        is_active: true,
      },
      { onConflict: 'id' },
    );
    if (error) {
      throw new AgentRpcError('XX000', `supplier mirror failed: ${error.message}`);
    }
  }

  async function tenantInfo(): Promise<TenantInfo> {
    const { data, error } = await client
      .from('tenants')
      .select('id, name, currency, expiry_alert_days')
      .eq('id', tenantId)
      .maybeSingle();
    if (error) throw new AgentRpcError('XX000', `tenant lookup failed: ${error.message}`);
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      id: tenantId,
      name: typeof row.name === 'string' ? row.name : 'متجري',
      currency: typeof row.currency === 'string' ? row.currency : 'EGP',
      expiry_alert_days: finite(row.expiry_alert_days) || 60,
    };
  }

  /**
   * Copies the normalized mirror values back into app records using the app's
   * repository (movement log + batch alignment), retrying on version conflicts.
   *
   * Idempotent: re-applying the same `proposalId`+mirror combination is a
   * no-op (tracked in `syncedKeys`). Stock adjustments that already match the
   * target quantity, and price updates that already match, are treated as
   * already-synced rather than errors — so a retried run never double-applies.
   */
  async function applyToApp(
    targets: Array<{ appId: string; mirrorId: string }>,
    proposalId?: string,
  ): Promise<void> {
    if (targets.length === 0) return;

    const syncedTargetKeys = targets
      .map((t) => `${proposalId ?? 'no-proposal'}:${t.appId}`)
      .filter((k) => {
        if (syncedKeys.has(k)) return false; // already synced this request
        syncedKeys.add(k);
        return true;
      });
    if (syncedTargetKeys.length === 0) return;
    const idempotentTargets = targets.filter((t, i) =>
      syncedTargetKeys.includes(`${proposalId ?? 'no-proposal'}:${t.appId}`),
    );

    const { data, error } = await client
      .from('products')
      .select('id, quantity_on_hand::text, cost_price::text, sale_price::text')
      .eq('tenant_id', tenantId)
      .in('id', idempotentTargets.map((t) => t.mirrorId));
    if (error) throw new AgentRpcError('XX000', `mirror read failed: ${error.message}`);
    const mirrorRows = (data ?? []) as Array<{
      id: string;
      quantity_on_hand: string;
      cost_price: string;
      sale_price: string;
    }>;
    const byId = new Map(mirrorRows.map((row) => [String(row.id), row]));

    const tenant = await tenantInfo();
    const actor = 'الوكيل الذكي';
    for (let attempt = 0; attempt < 4; attempt++) {
      const loaded = await loadStore(client, tenant);
      const repo = createInventoryRepository(loaded.data);
      let changed = false;

      for (const target of idempotentTargets) {
        const mirror = byId.get(target.mirrorId);
        if (!mirror) continue;
        const product = repo.getProductById(target.appId);
        if (!product) continue;

        const nextQty = Number(mirror.quantity_on_hand);
        if (Number.isFinite(nextQty) && nextQty !== finite(product.quantity)) {
          if (!Number.isSafeInteger(nextQty) || nextQty < 0) {
            throw new AgentRpcError(
              '22023',
              'invalid_payload: كمية المخزون في التطبيق تُحفظ بعدد صحيح من القطع',
            );
          }
          const res = repo.stockAdjustment(
            target.appId,
            nextQty,
            'تسوية منشأة عبر الوكيل الذكي بعد اعتماد المقترح',
            actor,
          );
          if (!res.success) {
            // Idempotent re-sync: quantity already at target → nothing to do.
            if (/مطابق للرصيد الحالي/.test(res.error ?? '')) continue;
            throw new AgentRpcError('45002', `app_sync_failed: ${res.error ?? 'stock adjustment'}`);
          }
          changed = true;
        }

        const nextCost = Number(mirror.cost_price);
        const nextSale = Number(mirror.sale_price);
        const priceChanged =
          (Number.isFinite(nextCost) && nextCost !== finite(product.costPrice)) ||
          (Number.isFinite(nextSale) && nextSale !== finite(product.salePrice));
        if (priceChanged) {
          const res = repo.updateProduct(
            target.appId,
            {
              ...(Number.isFinite(nextCost) ? { costPrice: Math.max(0, nextCost) } : {}),
              ...(Number.isFinite(nextSale) ? { salePrice: Math.max(0, nextSale) } : {}),
            },
            actor,
          );
          if (!res.success) {
            // Idempotent re-sync: prices already match → nothing to do.
            if (/مطابق|مستخدمة بالفعل|غير موجود/.test(res.error ?? '')) continue;
            throw new AgentRpcError('45002', `app_sync_failed: ${res.error ?? 'price update'}`);
          }
          changed = true;
        }
      }

      if (!changed) return;
      const next = repo.getFullData();
      const { upserts, deletes } = diffStore(loaded, next);
      try {
        await commitStore(client, tenantId, loaded.version, upserts, deletes);
        return;
      } catch (e) {
        if (e instanceof VersionConflictError && attempt < 3) continue;
        throw e;
      }
    }
    throw new AgentRpcError('45002', 'app_sync_failed: version conflict');
  }

  const prepareNativeWrite = async (
    tool: string,
    params: Record<string, unknown>,
    actorId: string,
  ): Promise<{ prepared: Record<string, unknown>; syntheticIds: Record<string, string> }> => {
    // Validate and prepare native write operations. Returns prepared params
    // plus any synthetic IDs assigned. The actorId is passed from the
    // adapter's preview() method.
    const actor = actorId || 'الوكيل الذكي';

    // ---------- Customers / Companies ----------
    if (tool === 'customers.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }
    if (tool === 'customers.update') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'customers.archive') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    // ---------- Suppliers ----------
    if (tool === 'suppliers.create') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'suppliers.update') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'suppliers.archive') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    // ---------- Companies ----------
    if (tool === 'companies.create') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'companies.update') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'companies.archive') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    // ---------- Purchase Invoices ----------
    if (tool === 'purchase_invoices.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }

    // ---------- Sales Invoices ----------
    if (tool === 'sales_invoices.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }

    // ---------- Payment Vouchers ----------
    if (tool === 'payment_vouchers.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }
    if (tool === 'payment_vouchers.void') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    // ---------- Returns ----------
    if (tool === 'customer_returns.create' || tool === 'supplier_returns.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }

    // ---------- Inventory Audits ----------
    if (tool === 'inventory_audits.create') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }
    if (tool === 'inventory_audits.confirm') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

      // ---------- Stock In / Stock Out ----------
    if (tool === 'stock_in.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }
    if (tool === 'stock_out.create') {
      return {
        prepared: {
          ...params,
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }

    // ---------- Products full CRUD ----------
    if (tool === 'inventory.create_product') {
      const code =
        typeof params.code === 'string' && params.code.trim()
          ? params.code.trim()
          : `SKU-${randomUUID().slice(0, 6).toUpperCase()}`;
      return {
        prepared: {
          ...params,
          code,
          performedBy: actor,
        },
        syntheticIds: {},
      };
    }
    if (tool === 'inventory.update_product' || tool === 'inventory.delete_product') {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    // ---------- Expenses & Settings ----------
    if (tool === 'expenses.create') {
      return {
        prepared: {
          ...params,
          date:
            typeof params.date === 'string' && params.date.trim()
              ? params.date.trim()
              : new Date().toISOString().slice(0, 10),
          performedBy: actor,
          operationId: `agent-${randomUUID()}`,
        },
        syntheticIds: {},
      };
    }
    if (
      tool === 'expenses.create_category' ||
      tool === 'expenses.delete' ||
      tool === 'settings.update' ||
      tool === 'intake.prepare_draft'
    ) {
      return {
        prepared: { ...params, performedBy: actor },
        syntheticIds: {},
      };
    }

    throw new AgentRpcError('45014', `tool_denied: unknown native write tool ${tool}`);
  };

  const executeNativeWrite = async (
    tool: string,
    preparedParams: Record<string, unknown>,
    proposalId: string,
    actorId: string,
  ): Promise<Record<string, unknown>> => {
    const actor = actorId || 'الوكيل الذكي';
    const tenant = await tenantInfo();
    const p = preparedParams as any;

    // ---- Invoice intake draft: writes ONE field, never the ledger ----
    if (tool === 'intake.prepare_draft') {
      return await executeIntakeDraft(client, tenantId, p);
    }

    let repo: ReturnType<typeof createInventoryRepository>;
    let next: any;
    let upserts: any[];
    let deletes: any[];

    for (let attempt = 0; attempt < 4; attempt++) {
      const loaded = await loadStore(client, tenant);
      repo = createInventoryRepository(loaded.data);

      let result: any;

      try {
        // ---------- Customers / Companies ----------
        if (tool === 'customers.create') {
          result = repo.createCompany(p, actor);
          if (result.success && result.company?.id) {
            result = {
              ...result,
              record_id: result.company.id,
              company_id: result.company.id,
              customer_id: result.company.id,
              message: `تم إضافة العميل «${result.company.name}» بنجاح`,
            };
          }
        } else if (tool === 'customers.update') {
          result = repo.updateCompany(String(p.record_id), p, actor);
        } else if (tool === 'customers.archive') {
          result = repo.updateCompany(String(p.record_id), { active: false } as any, actor);
        }

        // ---------- Suppliers ----------
        else if (tool === 'suppliers.create') {
          result = repo.createSupplier(p);
          if (result.success && result.supplier?.id) {
            result = {
              ...result,
              record_id: result.supplier.id,
              supplier_id: result.supplier.id,
              message: `تم إضافة المورد «${result.supplier.name}» بنجاح`,
            };
          }
        } else if (tool === 'suppliers.update') {
          result = repo.updateSupplier(String(p.record_id), p, actor);
        } else if (tool === 'suppliers.archive') {
          result = repo.deleteSupplier(String(p.record_id), actor);
        }

        // ---------- Companies ----------
        else if (tool === 'companies.create') {
          result = repo.createCompany(p, actor);
          if (result.success && result.company?.id) {
            result = {
              ...result,
              record_id: result.company.id,
              company_id: result.company.id,
              message: `تم إضافة الشركة «${result.company.name}» بنجاح`,
            };
          }
        } else if (tool === 'companies.update') {
          result = repo.updateCompany(String(p.record_id), p, actor);
        } else if (tool === 'companies.archive') {
          result = repo.deleteCompany(String(p.record_id), actor);
        }

        // ---------- Purchase Invoices ----------
        else if (tool === 'purchase_invoices.create') {
          const mappedItems = Array.isArray(p.items)
            ? p.items.map((raw: Record<string, unknown>) => {
                const ppc = raw.pieces_per_carton ?? raw.piecesPerCarton;
                const unitPriceNum =
                  raw.unit_price !== undefined
                    ? Number(raw.unit_price)
                    : raw.unitCost !== undefined
                      ? Number(raw.unitCost)
                      : undefined;
                const origPriceNum =
                  raw.original_unit_price !== undefined
                    ? Number(raw.original_unit_price)
                    : raw.originalUnitPrice !== undefined
                      ? Number(raw.originalUnitPrice)
                      : unitPriceNum;
                return {
                  productId: (raw.product_id ?? raw.productId) as string | undefined,
                  productName: (raw.product_name ?? raw.productName) as string | undefined,
                  quantityMode: (raw.quantity_mode ?? raw.quantityMode) as 'cartons' | 'pieces' | undefined,
                  cartons: raw.cartons !== undefined ? Number(raw.cartons) : undefined,
                  piecesPerCarton: ppc !== undefined ? Number(ppc) : undefined,
                  pieces: raw.pieces !== undefined ? Number(raw.pieces) : undefined,
                  unitCost: unitPriceNum,
                  originalUnitPrice: origPriceNum,
                  discountType: (raw.discount_type ?? raw.discountType) as 'percentage' | 'fixed' | undefined,
                  discountValue:
                    raw.discount_value !== undefined
                      ? Number(raw.discount_value)
                      : raw.discountValue !== undefined
                        ? Number(raw.discountValue)
                        : undefined,
                  batchNumber: (raw.batch_number ?? raw.batchNumber) as string | undefined,
                  notes: raw.notes as string | undefined,
                };
              })
            : [];
          result = repo.createPurchaseInvoice({
            operationId: p.operationId,
            invoiceNumber: p.invoice_number ?? p.invoiceNumber,
            supplierName: p.supplier_name ?? p.supplierName,
            supplierId: p.supplier_id ?? p.supplierId,
            date: p.date,
            items: mappedItems,
            invoiceDiscountType: p.invoice_discount_type ?? p.invoiceDiscountType,
            invoiceDiscountValue:
              p.invoice_discount_value !== undefined
                ? Number(p.invoice_discount_value)
                : p.invoiceDiscountValue,
            notes: p.notes,
            paymentStatus: p.payment_status ?? p.paymentStatus,
            paymentMethod: p.payment_method ?? p.paymentMethod,
            paidAmount: p.paid_amount !== undefined ? Number(p.paid_amount) : p.paidAmount,
            performedBy: actor,
          });
          if (result.success && result.invoice?.id) {
            result = {
              ...result,
              record_id: result.invoice.id,
              invoice_id: result.invoice.id,
              invoice_number: result.invoice.invoiceNumber,
              message: `تم إنشاء فاتورة الشراء رقم ${result.invoice.invoiceNumber} بنجاح`,
            };
          }
        }

        // ---------- Sales Invoices ----------
        else if (tool === 'sales_invoices.create') {
          const mappedItems = Array.isArray(p.items)
            ? p.items.map((raw: Record<string, unknown>) => {
                const ppc = raw.pieces_per_carton ?? raw.piecesPerCarton;
                const unitPriceNum =
                  raw.unit_price !== undefined
                    ? Number(raw.unit_price)
                    : raw.unitPrice !== undefined
                      ? Number(raw.unitPrice)
                      : undefined;
                const origPriceNum =
                  raw.original_unit_price !== undefined
                    ? Number(raw.original_unit_price)
                    : raw.originalUnitPrice !== undefined
                      ? Number(raw.originalUnitPrice)
                      : unitPriceNum;
                return {
                  productId: String(raw.product_id ?? raw.productId ?? ''),
                  productName: (raw.product_name ?? raw.productName) as string | undefined,
                  quantityMode: (raw.quantity_mode ?? raw.quantityMode) as 'cartons' | 'pieces' | undefined,
                  cartons: raw.cartons !== undefined ? Number(raw.cartons) : undefined,
                  loosePieces:
                    raw.loose_pieces !== undefined
                      ? Number(raw.loose_pieces)
                      : raw.loosePieces !== undefined
                        ? Number(raw.loosePieces)
                        : undefined,
                  piecesPerCarton: ppc !== undefined ? Number(ppc) : undefined,
                  pieces: Number(raw.pieces ?? 0),
                  unitPrice: unitPriceNum,
                  originalUnitPrice: origPriceNum,
                  discountType: (raw.discount_type ?? raw.discountType) as 'percentage' | 'fixed' | undefined,
                  discountValue:
                    raw.discount_value !== undefined
                      ? Number(raw.discount_value)
                      : raw.discountValue !== undefined
                        ? Number(raw.discountValue)
                        : undefined,
                  batchNumber: (raw.batch_number ?? raw.batchNumber) as string | undefined,
                  notes: raw.notes as string | undefined,
                };
              })
            : [];
          result = repo.createStockOutInvoice({
            operationId: p.operationId,
            invoiceNumber: p.invoice_number ?? p.invoiceNumber,
            customerName: p.customer_name ?? p.customerName,
            customerId: p.customer_id ?? p.customerId,
            customerPhone: p.customer_phone ?? p.customerPhone,
            date: p.date,
            items: mappedItems,
            invoiceDiscountType: p.invoice_discount_type ?? p.invoiceDiscountType,
            invoiceDiscountValue:
              p.invoice_discount_value !== undefined
                ? Number(p.invoice_discount_value)
                : p.invoiceDiscountValue,
            additionalCharges:
              p.additional_charges !== undefined ? Number(p.additional_charges) : p.additionalCharges,
            notes: p.notes,
            paymentStatus: p.payment_status ?? p.paymentStatus,
            paymentMethod: p.payment_method ?? p.paymentMethod,
            paidAmount: p.paid_amount !== undefined ? Number(p.paid_amount) : p.paidAmount,
            performedBy: actor,
          });
          if (result.success && result.invoice?.id) {
            result = {
              ...result,
              record_id: result.invoice.id,
              invoice_id: result.invoice.id,
              invoice_number: result.invoice.invoiceNumber,
              message: `تم إنشاء فاتورة البيع رقم ${result.invoice.invoiceNumber} بنجاح`,
            };
          }
        }

        // ---------- Payment Vouchers ----------
        else if (tool === 'payment_vouchers.create') {
          result = repo.createPaymentVoucher(p);
        } else if (tool === 'payment_vouchers.void') {
          result = repo.cancelPaymentVoucher(
            String(p.record_id),
            String(p.reason),
            actor,
          );
        }

        // ---------- Returns ----------
        else if (tool === 'customer_returns.create') {
          result = repo.recordCustomerReturn(p);
        } else if (tool === 'supplier_returns.create') {
          result = repo.recordSupplierReturn(p);
        }

        // ---------- Inventory Audits ----------
        else if (tool === 'inventory_audits.create') {
          result = repo.createInventoryAudit(p);
        } else if (tool === 'inventory_audits.confirm') {
          result = repo.confirmInventoryAudit(String(p.record_id), actor);
        }

        // ---------- Stock In / Stock Out ----------
        else if (tool === 'stock_in.create') {
          result = repo.stockIn(p);
        } else if (tool === 'stock_out.create') {
          result = repo.stockOut(p);
        }

        // ---------- Products full CRUD ----------
        else if (tool === 'inventory.create_product') {
          result = repo.createProduct(
            {
              name: p.name,
              code: p.code,
              barcode: p.barcode,
              category: p.category,
              unit: p.unit,
              piecesPerCarton: p.pieces_per_carton,
              quantity: p.quantity,
              salePrice: p.sale_price !== undefined ? Number(p.sale_price) : undefined,
              costPrice: p.cost_price !== undefined ? Number(p.cost_price) : undefined,
              wholesalePrice: p.wholesale_price !== undefined ? Number(p.wholesale_price) : undefined,
              minStockLimit: p.min_stock_limit,
              expiryDate: p.expiry_date,
              batchNumber: p.batch_number,
              location: p.location,
              description: p.notes,
            },
            actor,
          );
          if (result.success && result.product?.id) {
            result = { ...result, product_id: result.product.id, record_id: result.product.id };
          }
        } else if (tool === 'inventory.update_product') {
          const updates: Partial<Product> = {};
          if (p.name !== undefined) updates.name = p.name;
          if (p.code !== undefined) updates.code = p.code;
          if (p.barcode !== undefined) updates.barcode = p.barcode;
          if (p.category !== undefined) updates.category = p.category;
          if (p.unit !== undefined) updates.unit = p.unit;
          if (p.pieces_per_carton !== undefined) updates.piecesPerCarton = p.pieces_per_carton;
          if (p.sale_price !== undefined) updates.salePrice = Number(p.sale_price);
          if (p.cost_price !== undefined) updates.costPrice = Number(p.cost_price);
          if (p.wholesale_price !== undefined) updates.wholesalePrice = Number(p.wholesale_price);
          if (p.min_stock_limit !== undefined) updates.minStockLimit = p.min_stock_limit;
          if (p.location !== undefined) updates.location = p.location;
          if (p.notes !== undefined) updates.description = p.notes;
          result = repo.updateProduct(String(p.record_id), updates, actor);
          if (result.success) {
            result = { ...result, product_id: String(p.record_id), record_id: String(p.record_id) };
          }
        } else if (tool === 'inventory.delete_product') {
          result = repo.deleteProduct(String(p.record_id), actor);
        }

        // ---------- Expenses & Categories ----------
        else if (tool === 'expenses.create_category') {
          result = repo.createExpenseCategory({ name: String(p.name), performedBy: actor });
        } else if (tool === 'expenses.create') {
          result = repo.createExpense({
            operationId: p.operationId,
            date: String(p.date || new Date().toISOString().slice(0, 10)),
            categoryId: p.category_id,
            categoryName: p.category_name,
            amount: Number(p.amount),
            note: p.note,
            performedBy: actor,
          });
          if (result.success && result.expense?.id) {
            result = { ...result, record_id: result.expense.id };
          }
        } else if (tool === 'expenses.delete') {
          result = repo.deleteExpense(String(p.record_id), actor);
        }

        // ---------- Store Settings ----------
        else if (tool === 'settings.update') {
          result = repo.updateSettings({
            storeName: p.store_name,
            currency: p.currency,
            expiryAlertDays: p.expiry_alert_days,
            productCategories: p.product_categories,
            productUnits: p.product_units,
            performedBy: actor,
          });
        }

        else {
          throw new AgentRpcError('45014', `tool_denied: unknown native write tool ${tool}`);
        }
      } catch (e) {
        if (e instanceof AgentRpcError) throw e;
        throw e;
      }

      if (!result.success) {
        throw new AgentRpcError('45002', `app_write_failed: ${result.error ?? 'unknown error'}`);
      }

      next = repo.getFullData();
      const diff = diffStore(loaded, next);
      upserts = diff.upserts;
      deletes = diff.deletes;

      try {
        await commitStore(client, tenantId, loaded.version, upserts, deletes);
        productsCache = null;
        return result;
      } catch (e) {
        if (e instanceof VersionConflictError && attempt < 3) continue;
        throw e;
      }
    }
    throw new AgentRpcError('45002', 'app_write_failed: version conflict');
  };

  return {
    async read(tool, params) {
      const products = await loadProducts();

      // Preserve the existing fallback contract: with no app products this
      // bridge falls through to SQL only for legacy SQL-mirrored tools.
      // Intelligence tools and native app_records read tools must still answer
      // on an empty/new store (e.g. listing products, expenses, settings).
      if (products.length === 0 && !INTELLIGENCE_TOOLS.has(tool) && !NATIVE_READ_TOOLS.has(tool)) {
        return null;
      }

      if (tool === 'reports.stock_summary') {
        return {
          result: products
            .filter((p) => !p.isArchived)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'))
            .map(productOut),
        };
      }

      if (tool === 'reports.low_stock') {
        const limit = typeof params.limit === 'number' ? Math.min(params.limit, 100) : 50;
        const rows = products
          .filter((p) => !p.isArchived)
          .filter((p) => finite(p.quantity) <= finite(p.minStockLimit))
          .sort((a, b) => finite(a.quantity) - finite(b.quantity))
          .slice(0, limit)
          .map((p) => ({
            ...productOut(p),
            deficit: decimalText(finite(p.minStockLimit) - finite(p.quantity)),
          }));
        return { result: rows };
      }

      if (tool === 'reports.expiring_batches') {
        const withinDays =
          typeof params.within_days === 'number' && params.within_days >= 0
            ? params.within_days
            : 30;
        const rows: Array<Record<string, unknown>> = [];
        for (const product of products) {
          if (product.isArchived) continue;
          for (const batch of batchRows(product)) {
            const days = daysUntil(String(batch.expiry_date ?? ''));
            if (days === null || days > withinDays) continue;
            rows.push({ ...batch, days_left: String(days) });
          }
        }
        rows.sort((a, b) => finite(a.days_left) - finite(b.days_left));
        return { result: rows.slice(0, 200) };
      }

      if (tool === 'inventory.search_products') {
        const limit = typeof params.limit === 'number' ? Math.min(params.limit, 100) : 20;
        const query = typeof params.query === 'string' ? arFold(params.query) : '';
        let rows = products.filter((p) => !p.isArchived);
        if (query) {
          rows = rows.filter((p) => {
            const haystacks = [
              p.name,
              p.code,
              p.barcode,
              p.brand,
              p.category,
              ...(Array.isArray(p.additionalBarcodes) ? p.additionalBarcodes : []),
            ];
            return haystacks.some((value) => value && arFold(String(value)).includes(query));
          });
        }
        rows.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
        return { result: { rows: rows.slice(0, limit).map(productOut), count: rows.length } };
      }

      if (tool === 'inventory.get_stock') {
        const ids = Array.isArray(params.item_record_ids)
          ? (params.item_record_ids as string[])
          : typeof params.item_record_id === 'string'
            ? [params.item_record_id]
            : [];
        if (ids.length === 0) {
          throw new AgentRpcError(
            '22023',
            'invalid param: item_record_id or item_record_ids required',
          );
        }
        const wanted = new Set(ids.slice(0, 50).map(String));
        const rows = products.filter((p) => wanted.has(p.id)).map(productOut);
        return { result: { rows, count: rows.length } };
      }

      // ---- Deterministic intelligence -------------------------------
      //
      // These run the real planning engine over the tenant's app records.
      // They are READ tools: a plan is computed in memory and never persisted,
      // so the assistant cannot create plan state.
      if (INTELLIGENCE_TOOLS.has(tool)) {
        const loaded = await loadStore(client, { id: tenantId } as TenantInfo);
        const data = loaded.data as any;
        const timezone: string = data?.appSettings?.timezone || 'Africa/Cairo';
        const analysisDate = analysisDateFor(timezone);
        const source = params.source === 'generate' ? 'generate' : 'latest';

        const buildOptions = {
          tenantId,
          createdBy: 'agent',
          planId: 'agent-plan',
          analysisDate,
          timezone,
        };

        const generatePlanNow = (overrides?: { planId?: string }) =>
          computePlan(data, { ...buildOptions, planId: overrides?.planId || 'agent-plan' });

        if (tool === 'business.daily_brief') {
          const plan = generatePlanNow();
          const maxDecisions =
            typeof params.max_decisions === 'number' && Number.isFinite(params.max_decisions)
              ? Math.max(1, Math.min(10, Math.trunc(params.max_decisions)))
              : 5;
          const brief = buildDailyBrief({
            plan,
            planSource: 'live_preview',
            data,
            analysisDate,
            timezone,
            generatedAt: new Date().toISOString(),
            maxDecisions,
          });
          return {
            result: {
              ...brief,
              ruleset_version: RULESET_VERSION,
              algorithm_version: ALGORITHM_VERSION,
            },
          };
        }

        if (tool === 'intelligence.list_data_gaps') {
          const plan = generatePlanNow();
          return {
            result: {
              capabilities: plan.dataQuality.filter((warning) =>
                ['no_warehouse_dimension', 'no_reservations', 'no_open_purchase_orders',
                 'no_price_elasticity', 'no_supplier_return_policy'].includes(warning.code),
              ),
              warnings: plan.dataQuality.filter((warning) => warning.severity !== 'info'),
              blocking_count: plan.dataQuality.filter((warning) => warning.severity === 'blocking').length,
              ruleset_version: RULESET_VERSION,
              algorithm_version: ALGORITHM_VERSION,
            },
          };
        }

        if (tool === 'intelligence.simulate_scenario') {
          const toProductId = (recordId: string): string | null => {
            const found = products.find((p) => p.id === recordId);
            return found ? found.id : null;
          };
          const request: ScenarioRequest = {
            priceChangePct: (Array.isArray(params.price_change_pct) ? params.price_change_pct : [])
              .map((row: any) => ({ productId: toProductId(String(row?.product_record_id ?? '')), pct: Number(row?.pct) }))
              .filter((row): row is { productId: string; pct: number } => Boolean(row.productId) && Number.isFinite(row.pct)),
            additionalOrderUnits: (Array.isArray(params.additional_order_units) ? params.additional_order_units : [])
              .map((row: any) => ({ productId: toProductId(String(row?.product_record_id ?? '')), units: Number(row?.units) }))
              .filter((row): row is { productId: string; units: number } => Boolean(row.productId) && Number.isFinite(row.units)),
            stopReplenishmentFor: (Array.isArray(params.stop_replenishment_for) ? params.stop_replenishment_for : [])
              .map((value: unknown) => toProductId(String(value)))
              .filter((value): value is string => Boolean(value)),
          };
          const scenario = computeScenario(data, request, { ...buildOptions, planId: 'agent-scenario' });
          return {
            result: {
              persisted: false as const,
              base_plan_hash: scenario.scenarioPlan.planHash,
              deltas: {
                actions_proposed: scenario.deltas.actionsProposed,
                inventory_value_at_risk: scenario.deltas.inventoryValueAtRiskCents / 100,
                // Money deltas are per metric kind; there is no mixed total.
                priced_actions: scenario.deltas.pricedActions,
                net_benefit: scenario.deltas.netBenefitCents / 100,
              },
              scenario_summary: scenario.scenarioPlan.summary,
              assumptions: scenario.assumptions,
            },
          };
        }

        if (tool === 'intelligence.assess_risk') {
          const report = computeRobustAnalysis(data, { analysisDate, timezone, tenantId, createdBy: 'agent' });
          const limit = typeof params.limit === 'number' ? Math.min(50, Math.max(1, params.limit)) : 10;
          return {
            result: {
              analysis_date: report.analysisDate,
              products_with_regime_data: report.productsWithLattice,
              expected_value: report.expectedValueCents / 100,
              worst_case_regret: report.worstCaseRegretCents / 100,
              regimes: REGIME_ORDER.map((regime) => ({
                regime,
                plan_hash: report.scenarios[regime].planHash,
                actions: report.scenarios[regime].actionsProposed,
                inventory_value_at_risk: report.scenarios[regime].inventoryValueAtRiskCents / 100,
                money: report.scenarios[regime].money,
                scenario_value: report.scenarios[regime].scenarioValueCents / 100,
              })),
              // Regret is per product and never summed: the values are not
              // comparable across products with different scales.
              regrets: report.regrets.slice(0, limit).map((regret) => ({
                product_id: regret.productId,
                product_name: regret.productName,
                max_regret: regret.maxRegretCents / 100,
                worst_regime: regret.worstRegime,
              })),
              assumptions: report.assumptions,
              notes: report.notes,
            },
          };
        }

        if (tool === 'intelligence.price_elasticity') {
          const report = computePriceElasticity(data, {
            analysisDate,
            timezone,
            minimumBuckets: typeof params.minimum_buckets === 'number' ? params.minimum_buckets : undefined,
            minimumR2: typeof params.minimum_r2 === 'number' ? params.minimum_r2 : undefined,
          });
          return {
            result: {
              analysis_date: report.analysisDate,
              price_buckets: report.priceBuckets,
              products_with_fitted_elasticity: report.fitted,
              products_rejected: report.rejected,
              // Explicit flag: false means every markdown this app proposes is an
              // assumption, and the assistant must say so rather than imply the
              // price response is known.
              capability_available: report.capabilityAvailable,
              products: report.products.map((product) => ({
                product_id: product.productId,
                product_name: product.productName,
                sku: product.sku,
                // Null (not 0, not -1) when no fit was accepted: a missing
                // elasticity is missing evidence, not a zero effect.
                elasticity: product.elasticity,
                r2: product.r2,
                observations: product.observations,
                rejection: product.rejection,
                reason: product.reason,
              })),
              assumptions: report.assumptions,
              notes: report.notes,
            },
          };
        }

        if (tool === 'intelligence.backtest') {
          const report = computeBacktest(data, {
            endDate: analysisDate,
            originCount: typeof params.origin_count === 'number' ? params.origin_count : 6,
            stepDays: typeof params.step_days === 'number' ? params.step_days : 30,
            horizonDays: typeof params.horizon_days === 'number' ? params.horizon_days : 30,
          });
          return {
            result: {
              // Metrics are returned exactly as computed, nulls included. The
              // assistant must not round a null into "100%".
              origins: report.origins,
              horizon_days: report.horizonDays,
              metrics: report.metrics,
              notes: report.notes,
              per_origin: report.results.map((row) => ({
                origin: row.origin,
                horizon_end: row.horizonEnd,
                actions_proposed: row.actionsProposed,
                flagged_at_risk_units: row.flaggedAtRiskMilli / 1000,
                ordered_units: row.orderedMilli / 1000,
                realised_expired_units: row.realisedExpiredMilli / 1000,
                realised_sold_units: row.realisedSoldMilli / 1000,
                plan_hash: row.planHash,
              })),
            },
          };
        }

        // A stored plan is only usable when its snapshot still matches the
        // current data. Serving an out-of-date plan would put numbers in front of
        // the user that no longer describe their inventory, so freshness is
        // verified by hash rather than by timestamp.
        const freshPlan = await sealPlan(generatePlanNow());
        let plan: InventoryPlan | null = null;
        if (source === 'latest') {
          const stored = (await listRecords(client, tenantId, PLANS)) as InventoryPlan[];
          const newest = stored
            .filter(
              (record) =>
                record &&
                record.tenantId === tenantId &&
                record.status !== 'superseded' &&
                // Same facts, same config, same frozen parameters -> same numbers.
                record.snapshotHash === freshPlan.snapshotHash &&
                // Compare the auditable decision identity when the stored plan
                // has one; fall back to the fast hash for plans sealed before
                // this field existed.
                (record.decisionHash && freshPlan.decisionHash
                  ? record.decisionHash === freshPlan.decisionHash
                  : record.planHash === freshPlan.planHash),
            )
            .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))[0];
          plan = newest ?? null;
        }
        const effectivePlan = plan ?? freshPlan;

        if (tool === 'intelligence.get_plan') {
          const limit = typeof params.limit === 'number' ? Math.min(100, Math.max(1, params.limit)) : 25;
          const minPriority = typeof params.priority === 'string' ? PRIORITY_RANK[params.priority] : undefined;
          const filtered = effectivePlan.actions.filter((action) =>
            minPriority === undefined ? true : PRIORITY_RANK[action.priority.class] >= minPriority,
          );
          return {
            result: {
              ...planSummaryOf(effectivePlan),
              plan_source: plan ? 'stored_fresh' : 'generated_live',
              decision_hash: effectivePlan.decisionHash ?? null,
              config: {
                cycle_service_level: effectivePlan.config.replenishment.cycleServiceLevel,
                safety_stock_method: effectivePlan.config.replenishment.safetyStockMethod,
                lead_time_days: effectivePlan.config.replenishment.leadTimeDays,
                target_cover_days: effectivePlan.config.inventory.targetCoverDays,
                // Which service promise the safety stock targets. Without this a
                // client cannot tell a 95% cycle service level from a 95% fill
                // rate, and the two give different reorder points by design.
                service_level_metric: effectivePlan.config.replenishment.serviceLevelMetric,
                fill_rate_target: effectivePlan.config.replenishment.fillRateTarget,
                // Replenishment policy inputs, so the assistant can say whether
                // the target stock is economic or coverage-based.
                ordering_cost_cents: effectivePlan.config.replenishment.orderingCostCents,
                holding_cost_pct_per_year: effectivePlan.config.inventory.holdingCostPctPerYear,
                minimum_margin_pct: effectivePlan.config.margin.minimumGrossMarginPct,
                max_discount_pct: effectivePlan.config.margin.maxDiscountPct,
              },
              actions_returned: Math.min(limit, filtered.length),
              actions_total: effectivePlan.actions.length,
              actions: filtered.slice(0, limit).map(actionOut),
            },
          };
        }

        // ---- intelligence.get_action ----
        const actionId = typeof params.action_id === 'string' ? params.action_id : null;
        const productRecordId = typeof params.product_record_id === 'string' ? params.product_record_id : null;
        const matched = actionId
          ? effectivePlan.actions.filter((action) => action.id === actionId)
          : effectivePlan.actions.filter((action) => productRecordId && actionMatchesProduct(action, productRecordId));
        if (matched.length === 0) {
          throw new AgentRpcError(
            '45012',
            `action_not_found: ${actionId ?? productRecordId ?? '(none)'} — call intelligence.get_plan first`,
          );
        }
        return {
          result: {
            plan_hash: effectivePlan.planHash,
            plan_source: plan ? 'stored_fresh' : 'generated_live',
            decision_hash: effectivePlan.decisionHash ?? null,
            actions: matched.slice(0, 20).map((action) => ({
              ...actionOut(action),
              calculation_trace: action.calculationTrace,
              calculation_steps: buildCalculationSteps(action),
              why: buildWhyExplanation(action),
              source_state: action.sourceState,
              batch: action.batchId
                ? { id: action.batchId, number: action.batchNumber }
                : null,
            })),
          },
        };
      }

      // ---- Invoice intake reads ----
      if (tool === 'intake.list_documents') {
        const limit = typeof params.limit === 'number' ? Math.min(100, Math.max(1, params.limit)) : 25;
        const status = typeof params.status === 'string' ? params.status : undefined;
        const blockedOnly = params.blocked_only === true;
        const rows = await intakeRows(client, tenantId);
        const filtered = rows.filter((row) =>
          (!status || row.status === status) &&
          (!blockedOnly || (row.review?.blockers ?? []).length > 0));
        return {
          result: {
            documents: filtered.slice(0, limit).map(summarizeIntake),
            total: filtered.length,
            returned: Math.min(limit, filtered.length),
          },
        };
      }

      if (tool === 'intake.get_document') {
        const documentId = String(params.document_id ?? '');
        const row = (await intakeRows(client, tenantId)).find((entry) => entry.id === documentId) ?? null;
        if (!row) throw new AgentRpcError('45012', `document_not_found: ${documentId}`);
        return {
          result: {
            ...summarizeIntake(row),
            candidate: row.candidate ?? null,
            blockers: intakeIssues(row, 'blocker'),
            warnings: intakeIssues(row, 'warning'),
            draft: row.draft ?? null,
            receipt: row.receipt ?? null,
          },
        };
      }

      if (tool === 'intake.list_blockers') {
        const limit = typeof params.limit === 'number' ? Math.min(100, Math.max(1, params.limit)) : 25;
        const documentId = typeof params.document_id === 'string' ? params.document_id : undefined;
        const rows = await intakeRows(client, tenantId);
        const scoped = documentId ? rows.filter((row) => row.id === documentId) : rows;
        const issues = scoped.flatMap((row) => intakeIssues(row, 'blocker'));
        return {
          result: {
            blockers: issues.slice(0, limit),
            total: issues.length,
            documents_with_blockers: scoped.filter((row) => (row.review?.blockers ?? []).length > 0).length,
          },
        };
      }

      // ---- Native app_records reads (customers, suppliers, companies,
      //      invoices, payments, audits, products, expenses, settings) ----
      if (NATIVE_READ_TOOLS.has(tool)) {
        return { result: await readNative(client, tenantId, tool, params) };
      }

      return null;
    },

    async prepareWrite(tool, params, actorId) {
      // ---- Native app_records writes work even on an empty store (e.g. adding the first product) ----
      if (NATIVE_WRITE_TOOLS.has(tool)) {
        return await prepareNativeWrite(tool, params, actorId ?? '');
      }

      const products = await loadProducts();
      if (products.length === 0) return null;

      if (tool === 'inventory.stock_adjustment' || tool === 'inventory.stock_write_off') {
        const appId = String(params.item_record_id ?? '');
        const product = products.find((p) => p.id === appId);
        if (!product) throw new AgentRpcError('45012', `item_not_found: ${appId}`);
        if (product.isArchived) throw new AgentRpcError('22023', 'item_inactive');

        const delta = finite(params.delta);
        const targetQty = finite(product.quantity) + delta;
        if (!Number.isSafeInteger(targetQty) || targetQty < 0) {
          throw new AgentRpcError(
            '22023',
            'invalid_payload: كمية المخزون في التطبيق تُحسب بعدد صحيح من القطع وغير سالبة',
          );
        }

        const mirrorId = syntheticProductId(tenantId, appId);
        await mirrorProduct(product, mirrorId);
        return { ...params, item_record_id: mirrorId, app_item_record_id: appId };
      }

      if (tool === 'inventory.bulk_price_change') {
        const updates = Array.isArray(params.updates) ? params.updates : [];
        const rewritten: Array<Record<string, unknown>> = [];
        for (const raw of updates) {
          const row = (raw ?? {}) as Record<string, unknown>;
          const appId = String(row.item_record_id ?? '');
          const product = products.find((p) => p.id === appId);
          if (!product) throw new AgentRpcError('45012', `item_not_found: ${appId}`);
          if (product.isArchived) throw new AgentRpcError('22023', 'item_inactive');
          const mirrorId = syntheticProductId(tenantId, appId);
          await mirrorProduct(product, mirrorId);
          rewritten.push({ ...row, item_record_id: mirrorId, app_item_record_id: appId });
        }
        return { ...params, updates: rewritten };
      }

      if (tool === 'sales.record_payment') {
        const appId = String(params.party_record_id ?? '');
        const suppliers = await loadSuppliers();
        const supplier = suppliers.find((s) => s.id === appId);
        if (!supplier) return null;
        const mirrorId = syntheticSupplierId(tenantId, appId);
        await mirrorSupplier(supplier, mirrorId);
        return { ...params, party_record_id: mirrorId, app_party_record_id: appId };
      }

      return null;
    },

    prepareNativeWrite,
    executeNativeWrite,

    async syncWriteBack(itemIds, proposalId) {
      const ids = [...new Set(itemIds.filter((id) => typeof id === 'string' && id))];
      if (ids.length === 0) return;
      const products = await loadProducts(true);
      const byMirror = new Map<string, Product>();
      for (const product of products) {
        byMirror.set(syntheticProductId(tenantId, product.id), product);
      }
      const targets = ids
        .map((mirrorId) => ({ mirrorId, product: byMirror.get(mirrorId) }))
        .filter((t): t is { mirrorId: string; product: Product } => Boolean(t.product))
        .map((t) => ({ appId: t.product.id, mirrorId: t.mirrorId }));
      await applyToApp(targets, proposalId);
      // Drop the cache so a later read in the same request sees the new values.
      productsCache = null;
    },

    async reconcile() {
      const products = await loadProducts(true);
      const report: {
        reconciled: number;
        items: Array<{
          appId: string;
          mirrorId: string;
          field: string;
          from: unknown;
          to: unknown;
        }>;
      } = { reconciled: 0, items: [] };

      const targets: Array<{ appId: string; mirrorId: string }> = [];
      const fieldMap: Map<string, { field: string; from: unknown; to: unknown }[]> = new Map();

      for (const product of products) {
        if (product.isArchived) continue;
        const mirrorId = syntheticProductId(tenantId, product.id);
        const { data, error } = await client
          .from('products')
          .select('id, quantity_on_hand::text, cost_price::text, sale_price::text')
          .eq('id', mirrorId)
          .eq('tenant_id', tenantId)
          .maybeSingle();
        if (error || !data) continue; // no mirror → nothing to reconcile

        const mirror = data as { quantity_on_hand: string; cost_price: string; sale_price: string };
        const diffs: { field: string; from: unknown; to: unknown }[] = [];

        const mirrorQty = Number(mirror.quantity_on_hand);
        if (Number.isFinite(mirrorQty) && mirrorQty !== finite(product.quantity)) {
          diffs.push({ field: 'quantity', from: mirror.quantity_on_hand, to: product.quantity });
        }
        const mirrorCost = Number(mirror.cost_price);
        if (Number.isFinite(mirrorCost) && mirrorCost !== finite(product.costPrice)) {
          diffs.push({ field: 'cost_price', from: mirror.cost_price, to: product.costPrice });
        }
        const mirrorSale = Number(mirror.sale_price);
        if (Number.isFinite(mirrorSale) && mirrorSale !== finite(product.salePrice ?? product.wholesalePrice)) {
          diffs.push({ field: 'sale_price', from: mirror.sale_price, to: product.salePrice ?? product.wholesalePrice });
        }

        if (diffs.length > 0) {
          targets.push({ appId: product.id, mirrorId });
          fieldMap.set(product.id, diffs);
        }
      }

      if (targets.length > 0) {
        await applyToApp(targets, 'reconcile');
        productsCache = null;
        // Re-read mirrors to get the post-sync values for the report.
        for (const target of targets) {
          const diffs = fieldMap.get(target.appId) ?? [];
          const { data } = await client
            .from('products')
            .select('quantity_on_hand::text, cost_price::text, sale_price::text')
            .eq('id', target.mirrorId)
            .maybeSingle();
          const after = data as { quantity_on_hand?: string; cost_price?: string; sale_price?: string } | null;
          for (const d of diffs) {
            let to: unknown;
            if (d.field === 'quantity') to = after?.quantity_on_hand ?? d.to;
            else if (d.field === 'cost_price') to = after?.cost_price ?? d.to;
            else to = after?.sale_price ?? d.to;
            report.items.push({ appId: target.appId, mirrorId: target.mirrorId, field: d.field, from: d.from, to });
          }
        }
        report.reconciled = targets.length;
      }

      return report;
    },
  };
}
