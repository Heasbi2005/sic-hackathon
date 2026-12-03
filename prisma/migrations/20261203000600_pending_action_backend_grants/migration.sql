-- The existing server executes approved actions through its service-role client.
-- Grant only the table privileges that operation needs, independently of any
-- Supabase project default grants.
begin;
grant select, update on table public.pending_actions to service_role;
commit;
