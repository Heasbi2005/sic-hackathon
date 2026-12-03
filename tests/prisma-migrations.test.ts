import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';

function run(command: string, args: string[], options: { input?: string; env?: NodeJS.ProcessEnv } = {}) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(command, args, { env: options.env, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${command} failed: ${stderr || stdout}`));
      else resolve(stdout);
    });
    child.stdin?.end(options.input);
  });
}

// Opt-in integration test: Docker + the official postgres:17-alpine image.
// No remote Supabase credentials are read or used.
test('Prisma deploy handles fresh Supabase, partial setup and existing inventory without resets', { timeout: 180_000 }, async () => {
  const name = `codex-sic-prisma-${randomUUID()}`;
  const label = 'sic-prisma-migration-test';
  const password = randomBytes(24).toString('hex');
  await run('docker', ['run', '--detach', '--rm', '--name', name,
    '--label', `codex.task=${label}`, '--env', 'POSTGRES_PASSWORD',
    '--publish', '127.0.0.1::5432', 'postgres:17-alpine'],
  { env: { ...process.env, POSTGRES_PASSWORD: password } });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { await run('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break; }
      catch { await setTimeout(250); }
    }
    assert.ok(ready, 'disposable Postgres must become ready');
    const port = (await run('docker', ['port', name, '5432/tcp'])).trim().split(':').at(-1);
    assert.match(port!, /^\d+$/);
    const fixture = await readFile('tests/e2e_v3/helpers/pglite-harness.ts', 'utf8');
    const bootstrap = fixture.match(/const BOOTSTRAP_SQL = `([\s\S]*?)`;/)?.[1];
    assert.ok(bootstrap, 'Supabase platform fixture must exist');
    const schema = await readFile('supabase/schema.sql', 'utf8');
    const records = await readFile('supabase/migrations/002_app_records.sql', 'utf8');
    const sql = (database: string, input: string) => run('docker', ['exec', '-i', name,
      'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tA'], { input });
    for (const state of ['fresh', 'base_only', 'existing']) {
      await sql('postgres', `CREATE DATABASE ${state};`);
      // Real Supabase contains many managed auth tables, not just auth.users.
      await sql(state, bootstrap + '\nCREATE TABLE auth.sessions (id uuid PRIMARY KEY);');
      if (state !== 'fresh') {
        await sql(state, schema + (state === 'existing' ? records : '') + `
          INSERT INTO public.tenants (id,name) VALUES ('11111111-1111-4111-8111-111111111111','Existing store');
          INSERT INTO public.products (tenant_id,name,quantity_on_hand)
            VALUES ('11111111-1111-4111-8111-111111111111','Existing item',20);
        `);
      }
      if (state === 'existing') {
        await sql(state, `INSERT INTO public.app_records (tenant_id,collection,record_id,data)
          VALUES ('11111111-1111-4111-8111-111111111111','products','PRD-EXISTING','{"quantity":20}');
          ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;`);
      }
      const env = { ...process.env,
        DIRECT_URL: `postgresql://postgres:${password}@127.0.0.1:${port}/${state}` };
      if (state !== 'fresh') await run('npm', ['run', 'db:baseline'], { env });
      await run('npm', ['run', 'db:migrate'], { env });
      const repeated = await run('npm', ['run', 'db:migrate'], { env });
      assert.match(repeated, /No pending migrations/);
      const result = JSON.parse((await sql(state, `SELECT json_build_object(
        'agent_tables', (SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'agent_%'),
        'app_records', to_regclass('public.app_records') IS NOT NULL,
        'managed_auth', to_regclass('auth.sessions') IS NOT NULL,
        'metadata_public', has_table_privilege('anon','public._prisma_migrations','SELECT'),
        'metadata_authenticated', has_table_privilege('authenticated','public._prisma_migrations','SELECT'),
        'history_rls', (SELECT relrowsecurity FROM pg_class WHERE oid='public._prisma_migrations'::regclass),
        'backend_select', has_table_privilege('service_role','public.pending_actions','SELECT'),
        'backend_update', has_table_privilege('service_role','public.pending_actions','UPDATE'));`)).trim());
      assert.deepEqual(result, { agent_tables: 12, app_records: true, managed_auth: true,
        metadata_public: false, metadata_authenticated: false, history_rls: true,
        backend_select: true, backend_update: true }, state);
      if (state !== 'fresh') {
        assert.equal((await sql(state, `SELECT quantity_on_hand = 20 FROM public.products WHERE name='Existing item';`)).trim(), 't');
      }
      if (state === 'existing') {
        assert.deepEqual(JSON.parse((await sql(state, `SELECT data FROM public.app_records WHERE record_id='PRD-EXISTING';`)).trim()), { quantity: 20 });
      }
    }
  } finally {
    // Only stop the exact disposable container whose ownership label we set.
    const owner = (await run('docker', ['inspect', '--format', '{{ index .Config.Labels "codex.task" }}', name])).trim();
    assert.equal(owner, label, 'refuse cleanup without our ownership label');
    await run('docker', ['stop', '--time', '0', name]);
  }
});
