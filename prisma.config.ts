import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Match server/dev.ts: process environment, then .env.local, then .env.
config({ path: ['.env.local', '.env'], quiet: true });

// Prisma 7 config: https://www.prisma.io/docs/orm/reference/prisma-config-reference
export default defineConfig({
  schema: 'prisma/models',
  migrations: { path: 'prisma/migrations' },
  // Migrations and introspection use the session connection, not port 6543.
  datasource: { url: process.env.DIRECT_URL },
  // Supabase owns auth.users; Prisma must not migrate this external table.
  experimental: { externalTables: true },
  tables: { external: ['auth.users'] },
});
