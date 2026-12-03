-- =====================================================================
--  0001_agent_core.sql — Stage 1 Agent Core Backbone
--  Run AFTER supabase/schema.sql and supabase/migrations/002_app_records.sql.
--  Uses PostgreSQL 15+ built-ins (pg_catalog.sha256, gen_random_uuid);
--  zero pgcrypto dependency.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Hardened Tenancy, Actor, Role, Normalization, & Canonical Helpers
-- ---------------------------------------------------------------------

create or replace function private.agent_my_is_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
      from public.tenant_members tm
     where tm.tenant_id = p_tenant_id
       and tm.user_id   = auth.uid()
  );
$$;

create or replace function private.agent_my_first_tenant()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.tenant_id
    from public.tenant_members tm
   where auth.uid() is not null
     and tm.user_id = auth.uid()
   order by tm.created_at asc
   limit 1;
$$;

create or replace function private.agent_my_role(p_tenant_id uuid)
returns public.tenant_role
language sql
stable
security definer
set search_path = ''
as $$
  select tm.role
    from public.tenant_members tm
   where auth.uid() is not null
     and tm.tenant_id = p_tenant_id
     and tm.user_id   = auth.uid()
   limit 1;
$$;

create or replace function private.agent_is_member(p_tenant_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.tenant_members tm
     where tm.tenant_id = p_tenant_id
       and tm.user_id   = p_user_id
  );
$$;

create or replace function private.agent_first_tenant(p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.tenant_id
    from public.tenant_members tm
   where tm.user_id = p_user_id
   order by tm.created_at asc
   limit 1;
$$;

create or replace function private.agent_lookup_role(p_tenant_id uuid, p_user_id uuid)
returns public.tenant_role
language sql
stable
security definer
set search_path = ''
as $$
  select tm.role
    from public.tenant_members tm
   where tm.tenant_id = p_tenant_id
     and tm.user_id   = p_user_id
   limit 1;
$$;

-- Never SECURITY DEFINER so private.is_backend() inspects the real caller role.
-- Strictly ignores mutable user_metadata.
create or replace function public.agent_actor_id()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null then
    return v_uid;
  end if;
  if private.is_backend() then
    return nullif(pg_catalog.current_setting('app.actor_id', true), '')::uuid;
  end if;
  return null;
end;
$$;

-- Resolves active tenant from signed app_metadata (verified against tenant_members)
-- or tenant_members + auth.uid(). Only trusts app.tenant_id GUC when private.is_backend().
-- Never reads mutable user_metadata.
create or replace function public.agent_tenant_id()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid   uuid  := auth.uid();
  v_jwt   jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  v_claim_raw text := nullif(pg_catalog.btrim(coalesce(v_jwt -> 'app_metadata' ->> 'tenant_id', '')), '');
  v_claim uuid;
begin
  if v_claim_raw is not null and v_claim_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_claim := v_claim_raw::uuid;
  end if;

  if v_uid is not null then
    if v_claim is not null then
      if private.agent_my_is_member(v_claim) then
        return v_claim;
      end if;
      return null;
    end if;
    return private.agent_my_first_tenant();
  end if;

  if private.is_backend() then
    return coalesce(
      nullif(pg_catalog.current_setting('app.tenant_id', true), '')::uuid,
      v_claim
    );
  end if;

  return null;
end;
$$;

create or replace function public.agent_actor_role(p_tenant_id uuid default public.agent_tenant_id())
returns public.tenant_role
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    return private.agent_my_role(p_tenant_id);
  end if;
  if private.is_backend() then
    return private.agent_lookup_role(p_tenant_id, public.agent_actor_id());
  end if;
  return null;
end;
$$;

-- Arabic text normalizer using E'...' Unicode escapes:
-- strips tatweel (\u0640) and Arabic diacritics (\u064B-\u065F, \u0670, \u06D6-\u06ED),
-- normalizes alef variants -> ا, alef maksura ى -> ي, teh marbuta ة -> ه,
-- converts Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits -> ASCII 0-9,
-- lowercases, and collapses whitespace.
create or replace function public.agent_norm_ar(p_input text)
returns text
language plpgsql
immutable
strict
parallel safe
set search_path = ''
as $$
declare
  v text := p_input;
begin
  v := pg_catalog.regexp_replace(v, E'[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]+', '', 'g');
  v := pg_catalog.translate(
    v,
    E'\u0623\u0625\u0622\u0671\u0649\u0629\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9',
    E'\u0627\u0627\u0627\u0627\u064A\u064701234567890123456789'
  );
  v := pg_catalog.lower(v);
  v := pg_catalog.regexp_replace(v, E'\\s+', ' ', 'g');
  return pg_catalog.btrim(v);
end;
$$;

-- Encodes a UTF-8 text string into a fixed-width hex UTF-16 code-unit sort key
-- so COLLATE "C" ordering matches RFC 8785 / JavaScript UTF-16 key ordering
-- even for astral code points (>= U+10000) vs high BMP characters (U+E000..U+FFFF).
create or replace function private.agent_utf16_sort_key(p_input text)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select case
    when p_input = '' then ''
    else coalesce(
      (
        select pg_catalog.string_agg(
          case
            when cp < 65536 then pg_catalog.lpad(pg_catalog.to_hex(cp), 4, '0')
            else
              pg_catalog.lpad(pg_catalog.to_hex(55296 + ((cp - 65536) >> 10)), 4, '0') ||
              pg_catalog.lpad(pg_catalog.to_hex(56320 + ((cp - 65536) & 1023)), 4, '0')
          end,
          '' order by ord
        )
        from (
          select pg_catalog.ascii(ch) as cp, ord
            from pg_catalog.regexp_split_to_table(p_input, '') with ordinality as t(ch, ord)
        ) s
      ),
      ''
    )
  end;
$$;

-- Canonical JSON text serializer (never uses jsonb::text directly):
-- sorted object keys (RFC 8785 UTF-16 code-unit order), zero whitespace, normalized
-- numbers and decimal strings ("3.00" === "3.0" === "3", "-0" / "-0.00" -> "0")
-- while preserving non-decimal identifier strings like "00123".
create or replace function public.agent_canonical_json(p_val jsonb)
returns text
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  v_type text := pg_catalog.jsonb_typeof(p_val);
  v_num  numeric;
  v_txt  text;
  v_str  text;
  v_res  text;
begin
  if v_type = 'null' then
    return 'null';
  elsif v_type = 'boolean' then
    return case when (p_val #>> '{}')::boolean then 'true' else 'false' end;
  elsif v_type = 'number' then
    v_num := (p_val #>> '{}')::numeric;
    if v_num = 0 then
      return '0';
    end if;
    v_txt := v_num::text;
    if pg_catalog.strpos(v_txt, '.') > 0 then
      v_txt := pg_catalog.rtrim(v_txt, '0');
      v_txt := pg_catalog.rtrim(v_txt, '.');
    end if;
    return v_txt;
  elsif v_type = 'string' then
    v_str := p_val #>> '{}';
    if v_str ~ E'^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$' then
      v_num := v_str::numeric;
      if v_num = 0 then
        v_str := '0';
      else
        v_txt := v_num::text;
        if pg_catalog.strpos(v_txt, '.') > 0 then
          v_txt := pg_catalog.rtrim(v_txt, '0');
          v_txt := pg_catalog.rtrim(v_txt, '.');
        end if;
        v_str := v_txt;
      end if;
    end if;
    return pg_catalog.to_jsonb(v_str)::text;
  elsif v_type = 'array' then
    select '[' || coalesce(pg_catalog.string_agg(public.agent_canonical_json(elem), ',' order by ord), '') || ']'
      into v_res
      from pg_catalog.jsonb_array_elements(p_val) with ordinality as a(elem, ord);
    return v_res;
  elsif v_type = 'object' then
    select '{' || coalesce(
             pg_catalog.string_agg(
               pg_catalog.to_jsonb(k)::text || ':' || public.agent_canonical_json(v),
               ',' order by private.agent_utf16_sort_key(k) collate "C"
             ),
             ''
           ) || '}'
      into v_res
      from pg_catalog.jsonb_each(p_val) as o(k, v);
    return v_res;
  end if;

  raise exception 'UNSUPPORTED_JSONB_TYPE: %', v_type;
end;
$$;

create or replace function public.agent_payload_hash(p_val jsonb)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(public.agent_canonical_json(p_val), 'UTF8')),
    'hex'
  );
$$;

-- ---------------------------------------------------------------------
-- 2. Agent Core Tables (12 tables)
-- ---------------------------------------------------------------------

create table if not exists public.agent_proposals (
  id                    uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id             uuid not null references public.tenants (id) on delete cascade,
  run_id                uuid,
  actor_id              uuid not null,
  tool_name             text not null,
  action_type           text not null,
  risk_tier             smallint not null check (risk_tier between 0 and 3),
  status                text not null default 'draft'
                          check (status in (
                            'draft', 'previewed', 'pending_approval', 'approved',
                            'rejected', 'executing', 'executed', 'failed', 'expired', 'reversed'
                          )),
  payload               jsonb not null,
  canonical_payload     text not null,
  payload_hash          text not null,
  preview_snapshot      jsonb,
  preview_hash          text,
  expected_version      bigint,
  nonce                 uuid not null default pg_catalog.gen_random_uuid(),
  expires_at            timestamptz not null default now() + interval '15 minutes',
  idempotency_key       text,
  reverses_proposal_id  uuid unique,
  reversed_at           timestamptz,
  reversed_by           uuid,
  reversal_reason       text,
  result_summary        jsonb,
  error_code            text,
  error_message         text,
  executed_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, reverses_proposal_id)
    references public.agent_proposals (tenant_id, id)
);
create index if not exists agent_proposals_tenant_status_idx
  on public.agent_proposals (tenant_id, status, created_at desc);
create index if not exists agent_proposals_tenant_run_idx
  on public.agent_proposals (tenant_id, run_id);

create table if not exists public.agent_approvals (
  id                  uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  proposal_id         uuid not null,
  requester_id        uuid not null,
  approver_id         uuid,
  decision            text not null default 'pending'
                        check (decision in ('pending', 'approved', 'rejected', 'expired')),
  risk_tier           smallint not null check (risk_tier between 0 and 3),
  four_eyes_required  boolean not null default false,
  change_ticket       text,
  nonce               uuid not null,
  payload_hash        text not null,
  note                text,
  expires_at          timestamptz not null,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (tenant_id, proposal_id)
    references public.agent_proposals (tenant_id, id) on delete cascade,
  check (decision <> 'approved' or approver_id is not null),
  check (not (decision = 'approved' and four_eyes_required and approver_id = requester_id)),
  check (not (decision = 'approved' and risk_tier >= 3 and pg_catalog.length(pg_catalog.btrim(coalesce(change_ticket, ''))) = 0))
);
create unique index if not exists agent_approvals_active_uq
  on public.agent_approvals (tenant_id, proposal_id)
  where decision in ('pending', 'approved');
create index if not exists agent_approvals_tenant_decision_idx
  on public.agent_approvals (tenant_id, decision, created_at desc);

create table if not exists public.agent_idempotency_keys (
  id               uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  idempotency_key  text not null,
  request_hash     text not null,
  proposal_id      uuid,
  status           text not null check (status in ('in_progress', 'completed', 'failed')),
  response_status  integer,
  response_body    jsonb,
  expires_at       timestamptz not null default now() + interval '24 hours',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);

create table if not exists public.agent_stock_ledger (
  id                 bigint generated always as identity primary key,
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  warehouse_id       uuid not null,
  item_id            uuid not null,
  batch_id           uuid,
  proposal_id        uuid,
  reverses_entry_id  bigint references public.agent_stock_ledger (id),
  entry_type         text not null check (entry_type in (
                       'opening', 'purchase', 'sale', 'customer_return',
                       'supplier_return', 'adjustment', 'reversal', 'undo'
                     )),
  delta              numeric(18,6) not null check (delta <> 0),
  unit_cost          numeric(18,6),
  uom                text not null default 'piece',
  balance_after      numeric(18,6) not null check (balance_after >= 0),
  actor_id           uuid,
  note               text,
  created_at         timestamptz not null default now()
);
create index if not exists agent_stock_ledger_item_idx
  on public.agent_stock_ledger (tenant_id, warehouse_id, item_id, id desc);
create index if not exists agent_stock_ledger_proposal_idx
  on public.agent_stock_ledger (tenant_id, proposal_id);

create table if not exists public.agent_audit_chain_head (
  tenant_id   uuid primary key references public.tenants (id) on delete cascade,
  last_seq    bigint not null default 0,
  last_hash   text not null default pg_catalog.repeat('0', 64),
  updated_at  timestamptz not null default now()
);

create table if not exists public.agent_audit_logs (
  id               bigint generated always as identity primary key,
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  seq              bigint not null,
  actor_id         uuid,
  actor_role       text,
  action           text not null,
  entity_type      text not null,
  entity_id        text,
  proposal_id      uuid,
  run_id           uuid,
  correlation_id   text,
  idempotency_key  text,
  risk_tier        smallint,
  payload_hash     text,
  metadata         jsonb not null default '{}'::jsonb,
  prev_hash        text not null,
  entry_hash       text not null,
  created_at       timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (tenant_id, entry_hash)
);
create index if not exists agent_audit_logs_tenant_seq_idx
  on public.agent_audit_logs (tenant_id, seq asc);

create table if not exists public.agent_outbox (
  id                uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  proposal_id       uuid,
  run_id            uuid,
  job_type          text not null,
  payload           jsonb not null default '{}'::jsonb,
  status            text not null default 'queued'
                      check (status in ('queued', 'executing', 'completed', 'failed', 'dlq')),
  attempts          integer not null default 0,
  max_attempts      integer not null default 5,
  available_at      timestamptz not null default now(),
  locked_at         timestamptz,
  locked_by         text,
  lease_expires_at  timestamptz,
  last_error        text,
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists agent_outbox_claim_idx
  on public.agent_outbox (status, available_at asc, created_at asc);
create index if not exists agent_outbox_tenant_idx
  on public.agent_outbox (tenant_id, status, created_at desc);

create table if not exists public.agent_saga_steps (
  id                        uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id                 uuid not null references public.tenants (id) on delete cascade,
  proposal_id               uuid not null,
  saga_id                   uuid not null,
  step_index                integer not null,
  step_name                 text not null,
  status                    text not null default 'pending'
                              check (status in ('pending', 'completed', 'failed', 'compensating', 'compensated')),
  forward_payload           jsonb not null default '{}'::jsonb,
  compensation_payload      jsonb,
  compensation_proposal_id  uuid,
  error_message             text,
  executed_at               timestamptz,
  compensated_at            timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (tenant_id, saga_id, step_index)
);

create table if not exists public.agent_kill_switches (
  id          uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id   uuid references public.tenants (id) on delete cascade,
  scope       text not null default 'tenant' check (scope in ('global', 'tenant', 'tool')),
  tool_name   text not null default '*',
  mode        text not null default 'active' check (mode in ('active', 'read_only', 'disabled')),
  reason      text,
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique nulls not distinct (tenant_id, scope, tool_name)
);

create table if not exists public.agent_tool_usage (
  id              bigint generated always as identity primary key,
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  actor_id        uuid not null,
  proposal_id     uuid,
  run_id          uuid,
  tool_name       text not null,
  risk_tier       smallint not null,
  status          text not null check (status in ('allowed', 'denied', 'executed', 'failed', 'reversed')),
  quantity_delta  numeric(18,6),
  monetary_value  numeric(18,6),
  duration_ms     integer,
  created_at      timestamptz not null default now()
);
create index if not exists agent_tool_usage_tenant_window_idx
  on public.agent_tool_usage (tenant_id, actor_id, tool_name, created_at desc);

create table if not exists public.agent_run_events (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  run_id      uuid not null,
  event_type  text not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists agent_run_events_stream_idx
  on public.agent_run_events (tenant_id, run_id, id asc);

create table if not exists public.agent_cost_tracking (
  id                  bigint generated always as identity primary key,
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  run_id              uuid not null,
  actor_id            uuid,
  provider            text not null,
  model               text not null,
  input_tokens        integer not null default 0 check (input_tokens >= 0),
  output_tokens       integer not null default 0 check (output_tokens >= 0),
  estimated_cost_usd  numeric(14,6) not null default 0 check (estimated_cost_usd >= 0),
  created_at          timestamptz not null default now()
);
create index if not exists agent_cost_tracking_tenant_idx
  on public.agent_cost_tracking (tenant_id, created_at desc);

-- ---------------------------------------------------------------------
-- 3. WORM Triggers & Cryptographic Audit Hash Chain
-- ---------------------------------------------------------------------

create or replace function public.agent_worm_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'WORM_VIOLATION: % on %.% is forbidden', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

drop trigger if exists agent_audit_logs_worm on public.agent_audit_logs;
create trigger agent_audit_logs_worm
  before update or delete on public.agent_audit_logs
  for each row execute function public.agent_worm_guard();

drop trigger if exists agent_audit_logs_worm_truncate on public.agent_audit_logs;
create trigger agent_audit_logs_worm_truncate
  before truncate on public.agent_audit_logs
  for each statement execute function public.agent_worm_guard();

drop trigger if exists agent_stock_ledger_worm on public.agent_stock_ledger;
create trigger agent_stock_ledger_worm
  before update or delete on public.agent_stock_ledger
  for each row execute function public.agent_worm_guard();

drop trigger if exists agent_stock_ledger_worm_truncate on public.agent_stock_ledger;
create trigger agent_stock_ledger_worm_truncate
  before truncate on public.agent_stock_ledger
  for each statement execute function public.agent_worm_guard();

-- Standard updated_at & tenant_lock triggers on mutable tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'agent_proposals', 'agent_approvals', 'agent_idempotency_keys',
    'agent_outbox', 'agent_saga_steps', 'agent_kill_switches'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_updated_at', t
    );
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_lock', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.prevent_tenant_change()',
      t || '_tenant_lock', t
    );
  end loop;
end;
$$;

-- Hardened cryptographic audit append (acquires agent_audit_chain_head lock last).
create or replace function public.agent_audit_append(
  p_tenant_id        uuid,
  p_actor_id         uuid,
  p_actor_role       text,
  p_action           text,
  p_entity_type      text,
  p_entity_id        text default null,
  p_proposal_id      uuid default null,
  p_run_id           uuid default null,
  p_correlation_id   text default null,
  p_idempotency_key  text default null,
  p_risk_tier        smallint default null,
  p_payload_hash     text default null,
  p_metadata         jsonb default '{}'::jsonb
)
returns public.agent_audit_logs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_seq        bigint;
  v_prev_hash  text;
  v_created_at timestamptz;
  v_iso_ts     text;
  v_meta       jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_envelope   jsonb;
  v_entry_hash text;
  v_row        public.agent_audit_logs;
begin
  if p_tenant_id is null then
    raise exception 'TENANT_REQUIRED' using errcode = '22023';
  end if;
  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;
  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_AUDIT_APPEND' using errcode = '42501';
  end if;

  insert into public.agent_audit_chain_head (tenant_id)
  values (p_tenant_id)
  on conflict (tenant_id) do nothing;

  select h.last_seq + 1, h.last_hash
    into v_seq, v_prev_hash
    from public.agent_audit_chain_head h
   where h.tenant_id = p_tenant_id
   for update;

  -- Truncate to millisecond precision so JS Date.toISOString() matches verbatim
  v_created_at := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  v_iso_ts     := pg_catalog.to_char(v_created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

  v_envelope := pg_catalog.jsonb_build_object(
    'tenant_id', p_tenant_id::text,
    'seq', v_seq,
    'prev_hash', v_prev_hash,
    'actor_id', p_actor_id::text,
    'actor_role', p_actor_role,
    'action', p_action,
    'entity_type', p_entity_type,
    'entity_id', p_entity_id,
    'proposal_id', p_proposal_id::text,
    'run_id', p_run_id::text,
    'correlation_id', p_correlation_id,
    'idempotency_key', p_idempotency_key,
    'risk_tier', p_risk_tier,
    'payload_hash', p_payload_hash,
    'metadata', v_meta,
    'created_at', v_iso_ts
  );

  v_entry_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(public.agent_canonical_json(v_envelope), 'UTF8')),
    'hex'
  );

  insert into public.agent_audit_logs (
    tenant_id, seq, actor_id, actor_role, action, entity_type, entity_id,
    proposal_id, run_id, correlation_id, idempotency_key, risk_tier,
    payload_hash, metadata, prev_hash, entry_hash, created_at
  )
  values (
    p_tenant_id, v_seq, p_actor_id, p_actor_role, p_action, p_entity_type, p_entity_id,
    p_proposal_id, p_run_id, p_correlation_id, p_idempotency_key, p_risk_tier,
    p_payload_hash, v_meta, v_prev_hash, v_entry_hash, v_created_at
  )
  returning * into v_row;

  update public.agent_audit_chain_head
     set last_seq   = v_seq,
         last_hash  = v_entry_hash,
         updated_at = now()
   where tenant_id = p_tenant_id;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. FORCE ROW LEVEL SECURITY & Strict Privileges on All 12 Tables
-- ---------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'agent_proposals', 'agent_approvals', 'agent_idempotency_keys',
    'agent_stock_ledger', 'agent_audit_chain_head', 'agent_audit_logs',
    'agent_outbox', 'agent_saga_steps', 'agent_kill_switches',
    'agent_tool_usage', 'agent_run_events', 'agent_cost_tracking'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);

    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);

    if t = 'agent_kill_switches' then
      execute format(
        'create policy %I on public.%I for select to authenticated
           using (tenant_id is null or tenant_id = public.agent_tenant_id())',
        t || '_select', t
      );
    elsif t = 'agent_audit_logs' then
      execute format(
        'create policy %I on public.%I for select to authenticated
           using (tenant_id = public.agent_tenant_id() and private.can_manage(tenant_id))',
        t || '_select', t
      );
    else
      execute format(
        'create policy %I on public.%I for select to authenticated
           using (tenant_id = public.agent_tenant_id())',
        t || '_select', t
      );
    end if;

    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check (tenant_id = public.agent_tenant_id() and private.is_backend())',
      t || '_insert', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (tenant_id = public.agent_tenant_id() and private.is_backend())
         with check (tenant_id = public.agent_tenant_id() and private.is_backend())',
      t || '_update', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated
         using (tenant_id = public.agent_tenant_id() and private.is_backend())',
      t || '_delete', t
    );
  end loop;
end;
$$;

grant select on
  public.agent_proposals,
  public.agent_approvals,
  public.agent_idempotency_keys,
  public.agent_stock_ledger,
  public.agent_audit_chain_head,
  public.agent_audit_logs,
  public.agent_outbox,
  public.agent_saga_steps,
  public.agent_kill_switches,
  public.agent_tool_usage,
  public.agent_run_events,
  public.agent_cost_tracking
  to authenticated;

revoke truncate on public.agent_audit_logs, public.agent_stock_ledger
  from public, anon, authenticated, service_role;

revoke all on function private.agent_is_member(uuid, uuid) from public, anon, authenticated;
revoke all on function private.agent_first_tenant(uuid) from public, anon, authenticated;
revoke all on function private.agent_lookup_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.agent_is_member(uuid, uuid) to service_role;
grant execute on function private.agent_first_tenant(uuid) to service_role;
grant execute on function private.agent_lookup_role(uuid, uuid) to service_role;

revoke all on function private.agent_my_is_member(uuid) from public, anon;
revoke all on function private.agent_my_first_tenant() from public, anon;
revoke all on function private.agent_my_role(uuid) from public, anon;
grant execute on function private.agent_my_is_member(uuid) to authenticated, service_role;
grant execute on function private.agent_my_first_tenant() to authenticated, service_role;
grant execute on function private.agent_my_role(uuid) to authenticated, service_role;
grant execute on function private.agent_utf16_sort_key(text) to authenticated, service_role;

revoke all on function public.agent_audit_append(
  uuid, uuid, text, text, text, text, uuid, uuid, text, text, smallint, text, jsonb
) from public, anon, authenticated;
grant execute on function public.agent_audit_append(
  uuid, uuid, text, text, text, text, uuid, uuid, text, text, smallint, text, jsonb
) to service_role;

grant execute on function public.agent_actor_id() to authenticated, service_role;
grant execute on function public.agent_tenant_id() to authenticated, service_role;
grant execute on function public.agent_actor_role(uuid) to authenticated, service_role;
grant execute on function public.agent_norm_ar(text) to authenticated, service_role;
grant execute on function public.agent_canonical_json(jsonb) to authenticated, service_role;
grant execute on function public.agent_payload_hash(jsonb) to authenticated, service_role;

commit;
