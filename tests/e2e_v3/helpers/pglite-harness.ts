import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { ACTORS, BATCHES, PARTIES, PRODUCTS, TENANTS } from './fixtures';

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

export const BASE_SCHEMA_FILES = [
  'supabase/schema.sql',
  'supabase/migrations/002_app_records.sql',
] as const;

export const STAGE1_MIGRATIONS = [
  'supabase/migrations/0001_agent_core.sql',
  'supabase/migrations/0002_agent_rpc.sql',
  'supabase/migrations/0003_erp_adapter.sql',
  'supabase/migrations/0004_agent_api.sql',
] as const;

export interface ActorContext {
  userId?: string | null;
  tenantId?: string | null;
  role?: 'owner' | 'admin' | 'staff' | 'viewer' | string | null;
  email?: string;
  appMetadata?: Record<string, unknown>;
  userMetadata?: Record<string, unknown>;
  dbRole?: 'authenticated' | 'anon';
  usePostgresRole?: boolean;
}

export interface CreateE2EPgliteOptions {
  loadAgentMigrations?: boolean;
}

export interface FunctionInspection {
  name: string;
  exists: boolean;
  securityDefiner: boolean;
  proconfig: string[];
  searchPath: string | null;
  publicExecute: boolean;
  anonExecute: boolean;
  authenticatedExecute: boolean;
  serviceRoleExecute: boolean;
}

export interface TableRlsInspection {
  table: string;
  exists: boolean;
  rlsEnabled: boolean;
  forceRls: boolean;
}

const SQL_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const BOOTSTRAP_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  ELSE
    ALTER ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    CREATE ROLE supabase_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  ELSE
    ALTER ROLE supabase_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    NULLIF(auth.jwt() ->> 'sub', '')
  )::uuid;
$$;

GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT SELECT ON auth.users TO service_role;
GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text,
  name text
);

ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN name IS NULL OR position('/' IN trim(leading '/' FROM name)) = 0 THEN ARRAY[]::text[]
    ELSE (string_to_array(trim(leading '/' FROM name), '/'))[
      1:array_length(string_to_array(trim(leading '/' FROM name), '/'), 1) - 1
    ]
  END;
$$;

GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT SELECT ON storage.buckets TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
`;

async function importPgliteConstructor(): Promise<typeof PGlite> {
  const pkgName = '@electric-sql/pglite';
  try {
    const mod = (await import(pkgName)) as { PGlite?: typeof PGlite };
    if (!mod.PGlite) {
      throw new Error('Package "@electric-sql/pglite" loaded but did not export PGlite.');
    }
    return mod.PGlite;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Missing or unloadable dependency "@electric-sql/pglite". Run Stage 1 setup before executing E2E SQL tests. (${reason})`,
    );
  }
}

function readSqlFileOrThrow(relPath: string): string {
  const absPath = path.resolve(REPO_ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing SQL migration file "${relPath}" (expected at ${absPath}).`);
  }
  const sql = fs.readFileSync(absPath, 'utf8');
  if (!sql.trim()) {
    throw new Error(`SQL migration file "${relPath}" is empty at ${absPath}.`);
  }
  return sql;
}

export async function createE2EPglite(options?: CreateE2EPgliteOptions): Promise<PGlite> {
  const PGliteCtor = await importPgliteConstructor();
  const db = new PGliteCtor();
  try {
    await db.exec(BOOTSTRAP_SQL);

    const filesToExecute: string[] = [...BASE_SCHEMA_FILES];
    if (options?.loadAgentMigrations !== false) {
      filesToExecute.push(...STAGE1_MIGRATIONS);
    }

    // Validate all required SQL files exist before executing migrations.
    const loadedSql = filesToExecute.map((relPath) => ({
      relPath,
      sql: readSqlFileOrThrow(relPath),
    }));

    for (const entry of loadedSql) {
      try {
        await db.exec(entry.sql);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed executing SQL file "${entry.relPath}": ${reason}`);
      }
    }

    return db;
  } catch (err) {
    await db.close().catch(() => {});
    throw err;
  }
}

export async function closePglite(db: PGlite | null | undefined): Promise<void> {
  if (!db) return;
  try {
    if (!db.closed) {
      await db.close();
    }
  } catch {
    // Best-effort cleanup in teardown.
  }
}

export async function seedTenantAndUsers(db: PGlite) {
  await db.transaction(async (tx) => {
    const allActors = Object.values(ACTORS);
    for (const actor of allActors) {
      await tx.query(
        `INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
         VALUES ($1::uuid, $2, $3::jsonb, $4::jsonb)
         ON CONFLICT (id) DO UPDATE
         SET email = EXCLUDED.email, raw_app_meta_data = EXCLUDED.raw_app_meta_data`,
        [
          actor.id,
          actor.email,
          JSON.stringify({ tenant_id: actor.tenantId, role: actor.role }),
          JSON.stringify({ full_name: actor.fullName }),
        ],
      );
    }

    for (const tenant of [TENANTS.TENANT_A, TENANTS.TENANT_B]) {
      const ownerId =
        tenant.id === TENANTS.TENANT_A.id ? ACTORS.ownerA.id : ACTORS.ownerB.id;
      await tx.query(
        `INSERT INTO public.tenants (id, name, slug, currency, created_by)
         VALUES ($1::uuid, $2, $3, $4, $5::uuid)
         ON CONFLICT (id) DO NOTHING`,
        [tenant.id, tenant.name, tenant.slug, tenant.currency, ownerId],
      );
    }

    for (const actor of allActors) {
      await tx.query(
        `INSERT INTO public.tenant_members (tenant_id, user_id, role)
         VALUES ($1::uuid, $2::uuid, $3::public.tenant_role)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [actor.tenantId, actor.id, actor.role],
      );
    }

    for (const sup of [PARTIES.supplierA, PARTIES.supplierB]) {
      const creator =
        sup.tenantId === TENANTS.TENANT_A.id ? ACTORS.ownerA.id : ACTORS.ownerB.id;
      await tx.query(
        `INSERT INTO public.suppliers (id, tenant_id, name, phone, email, created_by)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid)
         ON CONFLICT (id) DO NOTHING`,
        [sup.id, sup.tenantId, sup.name, sup.phone, sup.email, creator],
      );
    }

    await tx.query(
      `INSERT INTO public.customers (id, tenant_id, name, phone, email, created_by)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid)
       ON CONFLICT (id) DO NOTHING`,
      [
        PARTIES.customerA.id,
        PARTIES.customerA.tenantId,
        PARTIES.customerA.name,
        PARTIES.customerA.phone,
        PARTIES.customerA.email,
        ACTORS.ownerA.id,
      ],
    );

    for (const prod of Object.values(PRODUCTS)) {
      const creator =
        prod.tenantId === TENANTS.TENANT_A.id ? ACTORS.staffA.id : ACTORS.staffB.id;
      await tx.query(
        `INSERT INTO public.products (
           id, tenant_id, name, sku, barcode, unit, cost_price, sale_price,
           reorder_level, quantity_on_hand, track_expiry, created_by
         )
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11, $12::uuid)
         ON CONFLICT (id) DO NOTHING`,
        [
          prod.id,
          prod.tenantId,
          prod.name,
          prod.sku,
          prod.barcode,
          prod.unit,
          prod.costPrice,
          prod.salePrice,
          prod.reorderLevel,
          prod.quantityOnHand,
          prod.trackExpiry,
          creator,
        ],
      );
    }

    for (const batch of Object.values(BATCHES)) {
      await tx.query(
        `INSERT INTO public.product_batches (
           id, tenant_id, product_id, batch_no, expiry_date, unit_cost,
           quantity_received, quantity_remaining, created_by
         )
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::numeric, $7::numeric, $8::numeric, $9::uuid)
         ON CONFLICT (id) DO NOTHING`,
        [
          batch.id,
          batch.tenantId,
          batch.productId,
          batch.batchNo,
          batch.expiryDate,
          batch.unitCost,
          batch.quantityReceived,
          batch.quantityRemaining,
          ACTORS.staffA.id,
        ],
      );
    }
  });

  return {
    tenantA: TENANTS.TENANT_A,
    tenantB: TENANTS.TENANT_B,
    actors: ACTORS,
    products: PRODUCTS,
    parties: PARTIES,
    batches: BATCHES,
  };
}

function buildClaims(ctx: ActorContext, defaultDbRole: 'authenticated' | 'anon' | 'service_role'): Record<string, unknown> {
  const claims: Record<string, unknown> = {
    aud: ctx.dbRole === 'anon' ? 'anon' : 'authenticated',
    role: defaultDbRole,
  };
  if (ctx.userId) {
    claims.sub = ctx.userId;
  }
  if (ctx.email) {
    claims.email = ctx.email;
  }
  if (ctx.appMetadata !== undefined) {
    claims.app_metadata = ctx.appMetadata;
  } else if (ctx.tenantId || ctx.role) {
    claims.app_metadata = {
      ...(ctx.tenantId ? { tenant_id: ctx.tenantId } : {}),
      ...(ctx.role ? { role: ctx.role } : {}),
    };
  }
  if (ctx.userMetadata !== undefined) {
    claims.user_metadata = ctx.userMetadata;
  }
  return claims;
}

export async function asNonSuperuser<T>(
  db: PGlite,
  ctx: ActorContext,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const dbRole: 'authenticated' | 'anon' = ctx.dbRole === 'anon' ? 'anon' : 'authenticated';
  const claims = buildClaims(ctx, dbRole);
  const sub = ctx.userId ?? '';

  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(claims),
    ]);
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    await tx.exec(`SET LOCAL ROLE ${dbRole};`);
    return fn(tx);
  });
}

export async function asBackend<T>(
  db: PGlite,
  ctx: ActorContext,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const claims = buildClaims(ctx, 'service_role');
  const sub = ctx.userId ?? '';

  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(claims),
    ]);
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    if (ctx.tenantId) {
      await tx.query(`SELECT set_config('app.tenant_id', $1, true)`, [ctx.tenantId]);
    }
    if (ctx.userId) {
      await tx.query(`SELECT set_config('app.actor_id', $1, true)`, [ctx.userId]);
    }
    if (!ctx.usePostgresRole) {
      await tx.exec('SET LOCAL ROLE service_role;');
    }
    return fn(tx);
  });
}

async function resolveObjectRpcQuery(
  tx: Transaction,
  name: string,
  argsObj: Record<string, unknown>,
): Promise<{ sql: string; values: unknown[] }> {
  const meta = await tx.query<{
    proargnames: string[] | null;
    proargtypes: string;
    pronargs: number;
  }>(
    `SELECT p.proargnames, p.proargtypes::text AS proargtypes, p.pronargs
     FROM pg_catalog.pg_proc p
     JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = $1
     ORDER BY p.pronargs ASC
     LIMIT 1`,
    [name],
  );

  if (meta.rows.length === 0) {
    throw new Error(`RPC function public.${name} does not exist.`);
  }

  const row = meta.rows[0];
  const argNames = (row.proargnames ?? []).filter(Boolean);
  const entries = Object.entries(argsObj).filter(([, v]) => v !== undefined);

  if (entries.length === 0) {
    return { sql: `SELECT * FROM public.${name}()`, values: [] };
  }

  // Single-argument jsonb/json wrapper support if keys don't match formal parameter name.
  if (argNames.length === 1) {
    const formal = argNames[0];
    const directKey = Object.prototype.hasOwnProperty.call(argsObj, formal);
    const bareFormal = formal.startsWith('p_') ? formal.slice(2) : formal;
    const bareKey = Object.prototype.hasOwnProperty.call(argsObj, bareFormal);
    if (!directKey && !bareKey) {
      return {
        sql: `SELECT * FROM public.${name}($1)`,
        values: [JSON.stringify(argsObj)],
      };
    }
  }

  const namedBindings: string[] = [];
  const values: unknown[] = [];

  for (const [key, val] of entries) {
    let matchedName: string | undefined;
    if (argNames.includes(key)) {
      matchedName = key;
    } else if (argNames.includes(`p_${key}`)) {
      matchedName = `p_${key}`;
    } else if (key.startsWith('p_') && argNames.includes(key.slice(2))) {
      matchedName = key.slice(2);
    }

    if (!matchedName) {
      throw new Error(
        `Cannot bind argument "${key}" for RPC public.${name}; formal parameters are [${argNames.join(', ')}].`,
      );
    }
    if (!SQL_IDENTIFIER_RE.test(matchedName)) {
      throw new Error(`Unsafe SQL parameter name "${matchedName}".`);
    }

    values.push(
      val !== null && typeof val === 'object' && !(val instanceof Date)
        ? JSON.stringify(val)
        : val,
    );
    namedBindings.push(`${matchedName} => $${values.length}`);
  }

  return {
    sql: `SELECT * FROM public.${name}(${namedBindings.join(', ')})`,
    values,
  };
}

export async function callRpc<T = Record<string, unknown>>(
  db: PGlite,
  name: string,
  args: unknown[] | Record<string, unknown> = [],
  ctx: ActorContext & { asBackend?: boolean } = {},
): Promise<T[]> {
  if (!SQL_IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid RPC function name "${name}".`);
  }

  const runner = ctx.asBackend === false ? asNonSuperuser : asBackend;
  return runner(db, ctx, async (tx) => {
    if (Array.isArray(args)) {
      const placeholders = args.map((_, idx) => `$${idx + 1}`).join(', ');
      const sql = `SELECT * FROM public.${name}(${placeholders})`;
      const values = args.map((val) =>
        val !== null && typeof val === 'object' && !(val instanceof Date)
          ? JSON.stringify(val)
          : val,
      );
      const res = await tx.query<T>(sql, values);
      return res.rows;
    }

    const { sql, values } = await resolveObjectRpcQuery(tx, name, args);
    const res = await tx.query<T>(sql, values);
    return res.rows;
  });
}

export async function inspectFunctions(
  db: PGlite,
  names: string[],
): Promise<FunctionInspection[]> {
  const results: FunctionInspection[] = [];
  for (const name of names) {
    if (!SQL_IDENTIFIER_RE.test(name)) {
      throw new Error(`Invalid function name "${name}".`);
    }
    const res = await db.query<{
      oid: number;
      prosecdef: boolean;
      proconfig: string[] | null;
      public_exec: boolean;
      anon_exec: boolean;
      auth_exec: boolean;
      service_exec: boolean;
    }>(
      `SELECT
         p.oid,
         p.prosecdef,
         p.proconfig,
         has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = $1
       LIMIT 1`,
      [name],
    );

    if (res.rows.length === 0) {
      results.push({
        name,
        exists: false,
        securityDefiner: false,
        proconfig: [],
        searchPath: null,
        publicExecute: false,
        anonExecute: false,
        authenticatedExecute: false,
        serviceRoleExecute: false,
      });
      continue;
    }

    const row = res.rows[0];
    const proconfig = row.proconfig ?? [];
    const searchCfg = proconfig.find((item) => item.startsWith('search_path=')) ?? null;
    results.push({
      name,
      exists: true,
      securityDefiner: row.prosecdef,
      proconfig,
      searchPath: searchCfg ? searchCfg.slice('search_path='.length) : null,
      publicExecute: row.public_exec,
      anonExecute: row.anon_exec,
      authenticatedExecute: row.auth_exec,
      serviceRoleExecute: row.service_exec,
    });
  }
  return results;
}

export async function inspectTableRls(
  db: PGlite,
  tables: string[],
): Promise<TableRlsInspection[]> {
  const results: TableRlsInspection[] = [];
  for (const table of tables) {
    if (!SQL_IDENTIFIER_RE.test(table)) {
      throw new Error(`Invalid table name "${table}".`);
    }
    const res = await db.query<{
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relrowsecurity, c.relforcerowsecurity
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname = $1
         AND c.relkind IN ('r', 'p')
       LIMIT 1`,
      [table],
    );
    if (res.rows.length === 0) {
      results.push({
        table,
        exists: false,
        rlsEnabled: false,
        forceRls: false,
      });
    } else {
      results.push({
        table,
        exists: true,
        rlsEnabled: res.rows[0].relrowsecurity,
        forceRls: res.rows[0].relforcerowsecurity,
      });
    }
  }
  return results;
}

export async function listTableColumns(
  dbOrTx: PGlite | Transaction,
  table: string,
): Promise<string[]> {
  if (!SQL_IDENTIFIER_RE.test(table)) {
    throw new Error(`Invalid table name "${table}".`);
  }
  const res = await dbOrTx.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table],
  );
  return res.rows.map((r) => r.column_name);
}
