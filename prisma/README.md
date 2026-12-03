# Prisma migrations and models

Prisma 7 loads `.env.local` and `.env` through `prisma.config.ts`, with the same
precedence as the development server. Put actual passwords only in those ignored
files. `DIRECT_URL` is the Postgres session connection on port 5432 (or a direct
database connection). `DATABASE_URL` is the transaction pooler on port 6543 for
future Prisma Client use. A Supabase publishable/secret API key is not a Postgres
password. Percent-encode special characters in the password inside a URL.

The scoped `effect` override updates Prisma's configuration dependency to
3.22.1, which fixes [GHSA-7589-6fvf-x4pw](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw).

The application keeps its existing Supabase Auth, RLS-protected data access and
agent RPCs. Prisma supplies schema models and a command-line migration workflow.
Models live in `models/`; the generated client goes to the ignored
`server/generated/prisma/` directory. The checked-in models were introspected
from the repository's SQL on a disposable PostgreSQL database. `auth.users` is
an external, Supabase-owned relation target, not a full Supabase Auth model.
Migration commands use `prisma.migrate.config.ts` and the public-only
`schema.prisma`; model validation and generation use `prisma.config.ts` and
`models/schema.prisma`. This keeps Supabase-managed Auth tables outside Prisma's
empty-database check when initializing a fresh app.

## Existing project with the application schema installed

Set `DIRECT_URL` in your local environment, replacing `[YOUR-PASSWORD]` with the
database password, then run:

```bash
# Run once, only when schema.sql is already installed.
npm run db:baseline
# Applies record storage, agent migrations and required grants.
npm run db:migrate
npm run db:generate
npm run db:status
```

Baselining records the existing application schema as already applied. It does
not recreate tables or reset inventory. `db:migrate` records completed migrations
and skips them on later runs.
The separate app-records migration is safe to apply whether those tables already
exist or only `schema.sql` was installed before adopting Prisma.

## Fresh Supabase project

The Supabase platform must already provide its `auth` and `storage` schemas.
Skip `db:baseline` and run `npm run db:migrate`: the initial migration creates the
application schema, followed by the agent migrations.

## Updating the schema

Keep new changes in a new timestamped `migrations/<name>/migration.sql` file.
Preserve the explicit RLS policies, grants, functions, WORM triggers and CHECK
constraints: Prisma models cannot express all of them. The first six migrations
snapshot the existing SQL under `supabase/`; do not edit applied migrations.
Prisma warns about composite `SetNull` relations because it cannot represent
Postgres's column-specific `SET NULL (column)` actions. The original SQL retains
those actions and keeps required tenant IDs intact. Agent approval history and
the composite reversal relation use list fields to match the SQL relationships.
Use `npm run db:validate` to validate models, `npm run db:pull` to introspect the
connected database and `npm run db:generate` to regenerate client types.
After introspection, review the composite reversal and partial-unique approval
relations before validation: Prisma can infer scalar relations where SQL permits
a history list, and can reject the composite self-relation it just introspected.
An introspection of the live project may add Supabase-managed Auth models; keep
those external and manage accounts through Supabase Auth.

Use `db:migrate` (`migrate deploy`) for the shared project. `migrate reset`,
`migrate dev` and `db push` are not part of this deployment workflow.

`npm run test:prisma` runs the opt-in migration integration test using Docker and
`postgres:17-alpine`. It checks fresh platform schemas, partial app setup,
existing inventory, repeated deploys and API-role grants in disposable databases.

References:

- [Prisma 7 config](https://www.prisma.io/docs/orm/reference/prisma-config-reference)
- [Baselining an existing database](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining)
- [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
