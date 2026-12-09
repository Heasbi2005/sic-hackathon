/**
 * Seeds one tenant with the demo dataset in seed/.
 *
 * Uses Supabase's service key (server only) and the same public.app_commit
 * RPC the app uses, so the store version stays consistent.
 *
 * Usage:
 *   node scripts/seed-supabase.mjs --tenant <tenant-uuid>
 *   node scripts/seed-supabase.mjs --tenant <tenant-uuid> --force
 *   node scripts/seed-supabase.mjs --tenant <tenant-uuid> --force --replace --keep-name
 *
 * Environment (read from .env.local or .env):
 *   SUPABASE_URL, SUPABASE_SECRET_KEY
 *
 * Without --tenant the script uses the only tenant, or fails when there are
 * several. Without --force it refuses to seed a tenant that already has
 * product records, so a demo workspace is never overwritten by accident.
 * --replace deletes seeded-collection rows whose ids are not in the new
 * dataset, and drops saved inventory plans so the next plan is computed
 * from the new catalog. --keep-name leaves the workspace display name as-is.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const COLLECTIONS = {
  suppliers: 'suppliers.json',
  companies: 'companies.json',
  delegates: 'delegates.json',
  products: 'products.json',
  movements: 'movements.json',
  purchaseInvoices: 'purchase-invoices.json',
  stockOutInvoices: 'stock-out-invoices.json',
  returns: 'returns.json',
  paymentVouchers: 'payment-vouchers.json',
  inventoryAudits: 'inventory-audits.json',
  financialEntries: 'financial-entries.json',
  auditLogs: 'audit-logs.json',
};

function parseArgs(argv) {
  const args = { force: false, tenant: null, replace: false, keepName: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--force') args.force = true;
    else if (argv[i] === '--replace') args.replace = true;
    else if (argv[i] === '--keep-name') args.keepName = true;
    else if (argv[i] === '--tenant') args.tenant = argv[++i] || null;
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('Usage: node scripts/seed-supabase.mjs --tenant <tenant-uuid> [--force] [--replace] [--keep-name]');
  process.exit(0);
}

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY. Add them to .env.local first.');
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
};

async function api(pathname, init = {}) {
  const response = await fetch(`${url}${pathname}`, { headers: { ...headers, ...(init.headers || {}) }, ...init });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`${init.method || 'GET'} ${pathname} failed (${response.status}): ${detail.slice(0, 500)}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

function readSeedFile(name) {
  const file = path.join(root, 'seed', name);
  if (!fs.existsSync(file)) throw new Error(`Missing seed file: seed/${name}. Run "node scripts/generate-seed.mjs" first.`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function resolveTenant() {
  if (args.tenant) {
    const rows = await api(`/rest/v1/tenants?select=id,name,currency,expiry_alert_days&id=eq.${encodeURIComponent(args.tenant)}`);
    if (!rows.length) throw new Error(`Tenant ${args.tenant} was not found.`);
    return rows[0];
  }
  const rows = await api('/rest/v1/tenants?select=id,name,currency,expiry_alert_days&limit=2');
  if (!rows.length) throw new Error('No tenant exists. Create a workspace by signing up first, then rerun with --tenant <uuid>.');
  if (rows.length > 1) throw new Error(`Several tenants exist (${rows.map((row) => `${row.name} ${row.id}`).join(', ')}). Pass --tenant <uuid>.`);
  return rows[0];
}

const tenant = await resolveTenant();

const existing = await api(
  `/rest/v1/app_records?select=record_id&tenant_id=eq.${tenant.id}&collection=eq.products&limit=1`,
);
if (existing.length && !args.force) {
  console.error(`Tenant "${tenant.name}" (${tenant.id}) already contains products.`);
  console.error('Nothing was changed. Re-run with --force to overwrite matching record ids.');
  process.exit(1);
}

const upserts = [];
for (const [collection, fileName] of Object.entries(COLLECTIONS)) {
  const records = readSeedFile(fileName);
  records.forEach((record, index) => {
    const id = record && (record.id ?? record.record_id);
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new Error(`${fileName}: record at index ${index} has no id.`);
    }
    upserts.push({ collection, record_id: String(id), data: record, sort_key: index });
  });
}

const workspace = readSeedFile('workspace.json');
const deletes = [];
if (args.replace) {
  const kept = new Map();
  for (const row of upserts) {
    if (!kept.has(row.collection)) kept.set(row.collection, new Set());
    kept.get(row.collection).add(row.record_id);
  }
  const collectionsToTrim = [...Object.keys(COLLECTIONS), 'inventoryPlans'];
  for (const collection of collectionsToTrim) {
    const rows = await api(
      `/rest/v1/app_records?select=record_id&tenant_id=eq.${tenant.id}&collection=eq.${encodeURIComponent(collection)}&limit=1000`,
    );
    const keep = kept.get(collection) || new Set();
    for (const row of rows) {
      if (!keep.has(row.record_id)) deletes.push({ collection, record_id: row.record_id });
    }
  }
}

const settingsRows = await api(
  `/rest/v1/app_records?select=data&tenant_id=eq.${tenant.id}&collection=eq.tenantMeta&record_id=eq.settings&limit=1`,
);
const currentSettings = settingsRows[0]?.data && typeof settingsRows[0].data === 'object' ? settingsRows[0].data : {};
if (Array.isArray(workspace.productCategories) && workspace.productCategories.length) {
  upserts.push({
    collection: 'tenantMeta',
    record_id: 'settings',
    sort_key: 0,
    data: {
      appSettings: currentSettings.appSettings || {},
      productUnits: currentSettings.productUnits || [],
      openingBalance: currentSettings.openingBalance ?? null,
      productCategories: workspace.productCategories,
    },
  });
}

const state = await api(`/rest/v1/app_state?select=version&tenant_id=eq.${tenant.id}`);
const version = Number(state[0]?.version || 0);

await api('/rest/v1/rpc/app_commit', {
  method: 'POST',
  body: JSON.stringify({
    p_tenant_id: tenant.id,
    p_expected_version: version,
    p_upserts: upserts,
    p_deletes: deletes,
  }),
});

await api(`/rest/v1/tenants?id=eq.${tenant.id}`, {
  method: 'PATCH',
  headers: { Prefer: 'return=minimal' },
  body: JSON.stringify({
    ...(args.keepName ? {} : { name: workspace.storeName }),
    currency: workspace.currency,
    expiry_alert_days: workspace.expiryAlertDays,
  }),
});

const counts = Object.fromEntries(Object.keys(COLLECTIONS).map((collection) => [collection, upserts.filter((row) => row.collection === collection).length]));
console.log(`Seeded tenant "${tenant.name}" (${tenant.id}) at store version ${version} -> ${version + 1}. Removed ${deletes.length} stale rows.`);
console.log(Object.entries(counts).map(([collection, count]) => `${collection}=${count}`).join(' '));
