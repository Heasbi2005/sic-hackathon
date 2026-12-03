import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const ROOT_DIR = path.resolve(import.meta.dirname, '../../..');

const MIGRATION_FILES = [
  'supabase/schema.sql',
  'supabase/migrations/002_app_records.sql',
  'supabase/migrations/0001_agent_core.sql',
  'supabase/migrations/0002_agent_rpc.sql',
  'supabase/migrations/0003_erp_adapter.sql',
  'supabase/migrations/0004_agent_api.sql',
] as const;

/**
 * Supabase platform stubs executed ONLY inside PGlite tests before loading
 * the literal .sql migration files from supabase/.
 */
const SUPABASE_PGLITE_PREAMBLE = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    CREATE ROLE supabase_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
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
    NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid,
    NULLIF(auth.jwt() ->> 'sub', '')::uuid
  );
$$;

GRANT USAGE ON SCHEMA auth TO PUBLIC;
GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO PUBLIC;

CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id),
  name text NOT NULL,
  owner uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION storage.foldername(name text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT string_to_array(name, '/');
$$;

GRANT USAGE ON SCHEMA storage TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, service_role;
GRANT SELECT ON storage.buckets TO authenticated, service_role;
`;

export interface RoleSessionOptions {
  role?: 'authenticated' | 'anon' | 'service_role';
  userId?: string;
  email?: string;
  appMetadata?: Record<string, unknown>;
  userMetadata?: Record<string, unknown>;
  gucTenantId?: string;
  gucActorId?: string;
}

export interface AgentTestDb {
  db: PGlite;
  close: () => Promise<void>;
  seedUser: (opts: {
    id: string;
    email: string;
    appMetadata?: Record<string, unknown>;
    userMetadata?: Record<string, unknown>;
  }) => Promise<void>;
  seedTenant: (opts: { id: string; name: string; ownerId: string; currency?: string }) => Promise<void>;
  addMember: (opts: { tenantId: string; userId: string; role: 'owner' | 'admin' | 'staff' | 'viewer' }) => Promise<void>;
  seedProduct: (opts: {
    id: string;
    tenantId: string;
    name: string;
    unit?: string;
    costPrice?: number;
    salePrice?: number;
    quantityOnHand?: number;
    reorderLevel?: number;
  }) => Promise<void>;
  asRole: <T>(opts: RoleSessionOptions, fn: (tx: Transaction) => Promise<T>) => Promise<T>;
}

export async function createAgentPgliteDb(): Promise<AgentTestDb> {
  const db = new PGlite();
  await db.exec(SUPABASE_PGLITE_PREAMBLE);

  for (const relPath of MIGRATION_FILES) {
    const sql = await readFile(path.join(ROOT_DIR, relPath), 'utf8');
    await db.exec(sql);
  }

  return {
    db,
    close: async () => {
      await db.close();
    },

    async seedUser({ id, email, appMetadata = {}, userMetadata = {} }) {
      await db.query(
        `INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
         VALUES ($1::uuid, $2, $3::jsonb, $4::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [id, email, JSON.stringify(appMetadata), JSON.stringify(userMetadata)],
      );
    },

    async seedTenant({ id, name, ownerId, currency = 'EGP' }) {
      await db.query(
        `INSERT INTO public.tenants (id, name, currency, created_by)
         VALUES ($1::uuid, $2, $3, $4::uuid)`,
        [id, name, currency, ownerId],
      );
      await db.query(
        `INSERT INTO public.tenant_members (tenant_id, user_id, role)
         VALUES ($1::uuid, $2::uuid, 'owner')`,
        [id, ownerId],
      );
    },

    async addMember({ tenantId, userId, role }) {
      await db.query(
        `INSERT INTO public.tenant_members (tenant_id, user_id, role)
         VALUES ($1::uuid, $2::uuid, $3::public.tenant_role)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [tenantId, userId, role],
      );
    },

    async seedProduct({
      id,
      tenantId,
      name,
      unit = 'piece',
      costPrice = 10,
      salePrice = 15,
      quantityOnHand = 0,
      reorderLevel = 5,
    }) {
      await db.query(
        `INSERT INTO public.products (
           id, tenant_id, name, unit, cost_price, sale_price, quantity_on_hand, reorder_level
         )
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8)`,
        [id, tenantId, name, unit, costPrice, salePrice, quantityOnHand, reorderLevel],
      );
    },

    async asRole<T>(opts: RoleSessionOptions, fn: (tx: Transaction) => Promise<T>): Promise<T> {
      const role = opts.role ?? 'authenticated';
      const claims: Record<string, unknown> = {
        role,
        aud: role,
        app_metadata: opts.appMetadata ?? {},
        user_metadata: opts.userMetadata ?? {},
      };
      if (opts.userId) claims.sub = opts.userId;
      if (opts.email) claims.email = opts.email;

      return db.transaction(async (tx) => {
        await tx.exec(`SET LOCAL ROLE ${role}`);
        await tx.query(`SELECT pg_catalog.set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify(claims),
        ]);
        await tx.query(`SELECT pg_catalog.set_config('request.jwt.claim.sub', $1, true)`, [
          opts.userId ?? '',
        ]);
        if (opts.gucTenantId !== undefined) {
          await tx.query(`SELECT pg_catalog.set_config('app.tenant_id', $1, true)`, [
            opts.gucTenantId,
          ]);
        }
        if (opts.gucActorId !== undefined) {
          await tx.query(`SELECT pg_catalog.set_config('app.actor_id', $1, true)`, [
            opts.gucActorId,
          ]);
        }
        return fn(tx);
      });
    },
  };
}
