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
import {
  VersionConflictError,
  commitStore,
  diffStore,
  listRecords,
  loadStore,
  type TenantInfo,
} from '../../../server/supabase/store';

/** Deterministic mirror id for an app product record. */
export function syntheticProductId(tenantId: string, appProductId: string): string {
  return uuidFromSeed(`agent-app-product:${tenantId}:${appProductId}`);
}

/** Deterministic mirror id for an app supplier record. */
function syntheticSupplierId(tenantId: string, appSupplierId: string): string {
  return uuidFromSeed(`agent-app-supplier:${tenantId}:${appSupplierId}`);
}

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

function daysUntil(date: string): number | null {
  const ms = new Date(date).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - Date.now()) / 86_400_000);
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

  return {
    async read(tool, params) {
      const products = await loadProducts();
      if (products.length === 0) return null;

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

      return null;
    },

    async prepareWrite(tool, params) {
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
