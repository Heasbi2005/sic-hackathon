/**
 * Supabase storage for one store (tenant).
 *
 * The business engine (server/inventoryRepository.ts) works on one in-memory
 * DatabaseSchema object. Here we load that object from public.app_records
 * (one row per record, JSON) and save back only the records that changed,
 * atomically, through public.app_commit (see supabase/migrations/002_app_records.sql).
 */
import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { emptyDatabase } from '../inventoryRepository';
import type { DatabaseSchema } from '../inventoryRepository';

/** Array collections of DatabaseSchema that are stored as records. */
export const COLLECTIONS = [
  'products', 'movements', 'returns', 'suppliers', 'companies', 'delegates',
  'purchaseInvoices', 'stockOutInvoices', 'paymentVouchers', 'inventoryAudits',
  'auditLogs', 'financialEntries', 'expenses', 'expenseCategories',
] as const;

/** Extra collections owned by the API itself (not part of DatabaseSchema). */
export const FILES = 'files';
export const OPERATIONS = 'operations';
export const PLANS = 'inventoryPlans';
export const TENANT_META = 'tenantMeta';

export interface TenantInfo {
  id: string;
  name: string;
  currency: string;
  expiry_alert_days: number;
}

export interface LoadedStore {
  version: number;
  data: DatabaseSchema;
  /** sort keys of the loaded records, by collection then record id */
  sortKeys: Record<string, Map<string, number>>;
}

export class VersionConflictError extends Error {
  constructor() { super('APP_VERSION_CONFLICT'); }
}

const PAGE = 1000;

async function selectAll(db: SupabaseClient, tenantId: string, collections: readonly string[]) {
  const rows: Array<{ collection: string; record_id: string; data: any; sort_key: number }> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('app_records')
      .select('collection, record_id, data, sort_key')
      .eq('tenant_id', tenantId)
      .in('collection', collections as string[])
      .order('collection', { ascending: true })
      .order('sort_key', { ascending: true })
      .order('record_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function loadStore(db: SupabaseClient, tenant: TenantInfo): Promise<LoadedStore> {
  // Version first: if someone saves while we read, our own save will conflict and retry.
  const { data: state, error: stateError } = await db
    .from('app_state').select('version').eq('tenant_id', tenant.id).maybeSingle();
  if (stateError) throw stateError;
  const rows = await selectAll(db, tenant.id, [...COLLECTIONS, TENANT_META]);
  const data: any = emptyDatabase();
  const sortKeys: Record<string, Map<string, number>> = {};
  for (const name of COLLECTIONS) { data[name] = []; sortKeys[name] = new Map(); }
  for (const row of rows) {
    if (row.collection === TENANT_META && row.record_id === 'settings' && row.data && typeof row.data === 'object') {
      if (row.data.openingBalance !== undefined) data.openingBalance = row.data.openingBalance;
      if (row.data.appSettings && typeof row.data.appSettings === 'object') data.appSettings = row.data.appSettings;
      if (Array.isArray(row.data.productCategories)) data.productCategories = row.data.productCategories;
      if (Array.isArray(row.data.productUnits)) data.productUnits = row.data.productUnits;
      continue;
    }
    if (!data[row.collection]) continue;
    data[row.collection].push(row.data);
    sortKeys[row.collection].set(row.record_id, Number(row.sort_key) || 0);
  }
  data.storeName = tenant.name;
  data.currency = tenant.currency;
  data.expiryAlertDays = Math.max(60, Number(tenant.expiry_alert_days) || 60);
  data.updatedAt = new Date().toISOString();
  return { version: Number(state?.version || 0), data, sortKeys };
}

const recordId = (record: any): string => {
  if (record && (typeof record.id === 'string' || typeof record.id === 'number') && String(record.id).trim()) return String(record.id);
  // Every record must have an id so it can be updated later; give it one now.
  const id = randomUUID();
  if (record && typeof record === 'object') record.id = id;
  return id;
};

export interface Change { collection: string; record_id: string; data: any; sort_key: number }
export interface Deletion { collection: string; record_id: string }

/** Records that were added, changed or removed between the loaded data and the new data. */
export function diffStore(loaded: LoadedStore, next: DatabaseSchema) {
  const upserts: Change[] = [];
  const deletes: Deletion[] = [];
  for (const collection of COLLECTIONS) {
    const before = new Map<string, string>();
    for (const record of ((loaded.data as any)[collection] || [])) before.set(recordId(record), JSON.stringify(record));
    const known = loaded.sortKeys[collection] || new Map<string, number>();
    const rows: any[] = (next as any)[collection] || [];
    const ids = rows.map(recordId);
    const seen = new Set<string>();
    // Keep existing sort keys; give new records a key between their neighbours,
    // so "newest first" (unshift) and "append" (push) orders are both preserved.
    const keys: Array<number | undefined> = ids.map(id => known.get(id));
    for (let i = 0; i < ids.length; i++) {
      if (keys[i] !== undefined) continue;
      let prev: number | undefined; for (let j = i - 1; j >= 0; j--) if (keys[j] !== undefined) { prev = keys[j]; break; }
      let next: number | undefined; for (let j = i + 1; j < ids.length; j++) if (keys[j] !== undefined) { next = keys[j]; break; }
      keys[i] = prev === undefined && next === undefined ? i : prev === undefined ? next! - 1 : next === undefined ? prev + 1 : (prev + next) / 2;
    }
    rows.forEach((record, i) => {
      const id = ids[i];
      if (seen.has(id)) return; // first copy wins, like the old sheet sync
      seen.add(id);
      const json = JSON.stringify(record);
      if (before.get(id) !== json) upserts.push({ collection, record_id: id, data: record, sort_key: keys[i]! });
    });
    for (const id of before.keys()) if (!seen.has(id)) deletes.push({ collection, record_id: id });
  }
  const metaOf = (d: DatabaseSchema) => JSON.stringify({
    openingBalance: d.openingBalance ?? null,
    appSettings: d.appSettings || {},
    productCategories: d.productCategories || [],
    productUnits: d.productUnits || [],
  });
  if (metaOf(loaded.data) !== metaOf(next)) {
    upserts.push({
      collection: TENANT_META,
      record_id: 'settings',
      data: JSON.parse(metaOf(next)),
      sort_key: 0,
    });
  }
  return { upserts, deletes };
}

/** Apply changes in one transaction. Throws VersionConflictError if someone saved first. */
export async function commitStore(db: SupabaseClient, tenantId: string, expectedVersion: number, upserts: Change[], deletes: Deletion[]) {
  const { data, error } = await db.rpc('app_commit', {
    p_tenant_id: tenantId,
    p_expected_version: expectedVersion,
    p_upserts: upserts,
    p_deletes: deletes,
  });
  if (error) {
    if (error.code === '40001' || /APP_VERSION_CONFLICT/.test(error.message || '')) throw new VersionConflictError();
    throw error;
  }
  return Number(data);
}

/** Small helpers for the API-owned collections (files, idempotency records). */
export async function getRecord(db: SupabaseClient, tenantId: string, collection: string, id: string) {
  const { data, error } = await db.from('app_records').select('data')
    .eq('tenant_id', tenantId).eq('collection', collection).eq('record_id', id).maybeSingle();
  if (error) throw error;
  return data?.data ?? null;
}

export async function listRecords(db: SupabaseClient, tenantId: string, collection: string) {
  return (await selectAll(db, tenantId, [collection])).map(row => row.data);
}

export async function putRecord(db: SupabaseClient, tenantId: string, collection: string, id: string, value: any) {
  const { error } = await db.from('app_records').upsert(
    { tenant_id: tenantId, collection, record_id: id, data: value, sort_key: Date.now() },
    { onConflict: 'tenant_id,collection,record_id' },
  );
  if (error) throw error;
}

export async function deleteRecord(db: SupabaseClient, tenantId: string, collection: string, id: string) {
  const { error } = await db.from('app_records').delete()
    .eq('tenant_id', tenantId).eq('collection', collection).eq('record_id', id);
  if (error) throw error;
}

export async function deleteAllRecords(db: SupabaseClient, tenantId: string) {
  const { error } = await db.from('app_records').delete().eq('tenant_id', tenantId);
  if (error) throw error;
}

export const fingerprintOf = (value: string) => createHash('sha256').update(value).digest('hex');
