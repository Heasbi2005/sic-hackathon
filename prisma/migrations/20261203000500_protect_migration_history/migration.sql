-- Supabase may grant API roles privileges on new public tables by default.
-- Migration history is maintained by the database owner, not API clients.
begin;
alter table public._prisma_migrations enable row level security;
revoke all on table public._prisma_migrations from public, anon, authenticated;
commit;
