-- =====================================================================
--  0002_agent_rpc.sql — Stage 1 Hardened Single-Transaction Agent RPCs
--  Run AFTER 0001_agent_core.sql (and paired with 0003_erp_adapter.sql).
-- =====================================================================

begin;

-- Internal tenant/actor assertion helper for SECURITY DEFINER RPCs.
-- Rejects any tenant mismatch against public.agent_tenant_id() and ensures
-- backend execution only.
create or replace function private.agent_assert_rpc_context(
  p_tenant_id uuid,
  p_actor_id  uuid default null
)
returns public.tenant_role
language plpgsql
set search_path = ''
as $$
declare
  v_ctx_tenant uuid := public.agent_tenant_id();
  v_role       public.tenant_role;
begin
  if p_tenant_id is null then
    raise exception 'TENANT_REQUIRED' using errcode = '22023';
  end if;

  if v_ctx_tenant is not null and v_ctx_tenant <> p_tenant_id then
    raise exception 'TENANT_CONTEXT_MISMATCH' using errcode = '42501';
  end if;

  if v_ctx_tenant is null and not private.is_backend() then
    raise exception 'UNAUTHORIZED_RPC_CALL' using errcode = '42501';
  end if;

  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::text, true);
  if p_actor_id is not null then
    perform pg_catalog.set_config('app.actor_id', p_actor_id::text, true);
    select tm.role
      into v_role
      from public.tenant_members tm
     where tm.tenant_id = p_tenant_id
       and tm.user_id   = p_actor_id;
    if not found then
      raise exception 'ACTOR_NOT_IN_TENANT' using errcode = '42501';
    end if;
  end if;

  return v_role;
end;
$$;

-- Helper: resolves effective kill-switch mode (global -> tenant -> tool).
create or replace function private.agent_effective_kill_mode(
  p_tenant_id uuid,
  p_tool_name text
)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select ks.mode
        from public.agent_kill_switches ks
       where (ks.tenant_id is null or ks.tenant_id = p_tenant_id)
         and (ks.tool_name = '*' or ks.tool_name = p_tool_name)
       order by
         case ks.mode when 'disabled' then 3 when 'read_only' then 2 else 1 end desc,
         ks.updated_at desc
       limit 1
    ),
    'active'
  );
$$;

-- ---------------------------------------------------------------------
-- 1. agent_preview
-- ---------------------------------------------------------------------
create or replace function public.agent_preview(
  p_tenant_id       uuid,
  p_actor_id        uuid,
  p_tool_name       text,
  p_action_type     text,
  p_payload         jsonb,
  p_risk_tier       smallint default 1,
  p_run_id          uuid default null,
  p_idempotency_key text default null,
  p_ttl_seconds     integer default 900,
  p_correlation_id  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role           public.tenant_role;
  v_kill_mode      text;
  v_period_open    boolean;
  v_canonical      text;
  v_payload_hash   text;
  v_default_wh     uuid;
  v_lines_in       jsonb;
  v_lines_out      jsonb := '[]'::jsonb;
  v_line           jsonb;
  v_item_id        uuid;
  v_wh_id          uuid;
  v_key            text;
  v_running_stock  jsonb := '{}'::jsonb;
  v_qty            numeric(18,6);
  v_delta          numeric(18,6);
  v_prod           public.products;
  v_live_stock     numeric(18,6);
  v_after_stock    numeric(18,6);
  v_snapshot       jsonb;
  v_preview_hash   text;
  v_prop_id        uuid;
  v_nonce          uuid := pg_catalog.gen_random_uuid();
  v_expires_at     timestamptz;
  v_status         text;
  v_four_eyes      boolean;
  v_total_qty      numeric(18,6) := 0;
  v_total_val      numeric(18,6) := 0;
  v_unit_price     numeric(18,6);
  v_party_type_txt text;
  v_party_id_txt   text;
  v_party_id       uuid;
  v_party_name     text;
  v_party_active   boolean;
  v_direction_txt  text;
  v_amount_txt     text;
  v_amount         numeric(14,2);
  v_category       text;
  v_notes          text;
begin
  v_role := private.agent_assert_rpc_context(p_tenant_id, p_actor_id);
  if v_role = 'viewer' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'forbidden', 'reason', 'viewer_cannot_propose_write');
  end if;

  if p_action_type not in (
    'record_sale', 'record_purchase', 'record_return', 'customer_return',
    'supplier_return', 'stock_adjustment', 'update_price',
    'record_payment', 'record_expense'
  ) then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'unsupported_action_type',
      'action_type', p_action_type
    );
  end if;

  v_kill_mode := private.agent_effective_kill_mode(p_tenant_id, p_tool_name);
  if v_kill_mode in ('disabled', 'read_only') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'kill_switch_active', 'mode', v_kill_mode);
  end if;

  v_period_open := public.agent_erp_is_period_open(p_tenant_id, now());
  if not v_period_open then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'period_closed');
  end if;

  v_canonical    := public.agent_canonical_json(p_payload);
  v_payload_hash := public.agent_payload_hash(p_payload);
  v_default_wh   := public.agent_erp_default_warehouse(p_tenant_id);

  if p_action_type = 'record_payment' then
    v_party_type_txt := coalesce(
      nullif(pg_catalog.btrim(p_payload ->> 'party_type'), ''),
      case
        when p_payload ? 'customer_id' then 'customer'
        when p_payload ? 'supplier_id' then 'supplier'
        else ''
      end
    );
    if v_party_type_txt not in ('customer', 'supplier') then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_party_type');
    end if;

    v_party_id_txt := coalesce(
      nullif(pg_catalog.btrim(p_payload ->> 'party_id'), ''),
      nullif(pg_catalog.btrim(p_payload ->> 'customer_id'), ''),
      nullif(pg_catalog.btrim(p_payload ->> 'supplier_id'), '')
    );
    if v_party_id_txt is null
       or v_party_id_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_party_id');
    end if;
    v_party_id := v_party_id_txt::uuid;

    if v_party_type_txt = 'customer' then
      select c.name, c.is_active
        into v_party_name, v_party_active
        from public.customers c
       where c.tenant_id = p_tenant_id
         and c.id        = v_party_id;
    else
      select s.name, s.is_active
        into v_party_name, v_party_active
        from public.suppliers s
       where s.tenant_id = p_tenant_id
         and s.id        = v_party_id;
    end if;
    if not found then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'code', 'party_not_found',
        'party_type', v_party_type_txt,
        'party_id', v_party_id
      );
    end if;
    if not v_party_active then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'code', 'party_inactive',
        'party_type', v_party_type_txt,
        'party_id', v_party_id
      );
    end if;

    if p_payload ? 'direction' then
      v_direction_txt := nullif(pg_catalog.btrim(p_payload ->> 'direction'), '');
    else
      v_direction_txt := case when v_party_type_txt = 'customer' then 'in' else 'out' end;
    end if;
    if v_direction_txt is null or v_direction_txt not in ('in', 'out') then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_payment_direction');
    end if;

    v_amount_txt := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'amount', '')), '');
    if v_amount_txt is null or v_amount_txt !~ '^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$' then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;
    v_amount := v_amount_txt::numeric(14,2);
    if v_amount <= 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;

    v_notes := coalesce(nullif(p_payload ->> 'notes', ''), nullif(p_payload ->> 'note', ''));
    v_total_val := v_amount;

    v_snapshot := pg_catalog.jsonb_build_object(
      'captured_at', pg_catalog.to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'actor_role', v_role::text,
      'period_open', v_period_open,
      'kill_switch_mode', v_kill_mode,
      'lines', v_lines_out,
      'payment', pg_catalog.jsonb_build_object(
        'party_type', v_party_type_txt,
        'party_id', v_party_id::text,
        'party_name', v_party_name,
        'direction', v_direction_txt,
        'amount', v_amount::text,
        'notes', v_notes
      ),
      'total_qty', '0',
      'total_value', pg_catalog.round(v_total_val, 2)::text
    );
  elsif p_action_type = 'record_expense' then
    v_amount_txt := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'amount', '')), '');
    if v_amount_txt is null or v_amount_txt !~ '^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$' then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;
    v_amount := v_amount_txt::numeric(14,2);
    if v_amount <= 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;

    v_category := coalesce(nullif(pg_catalog.btrim(coalesce(p_payload ->> 'category', '')), ''), 'general');
    v_notes := coalesce(
      nullif(p_payload ->> 'description', ''),
      nullif(p_payload ->> 'desc', ''),
      nullif(p_payload ->> 'notes', ''),
      nullif(p_payload ->> 'note', '')
    );
    v_total_val := v_amount;

    v_snapshot := pg_catalog.jsonb_build_object(
      'captured_at', pg_catalog.to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'actor_role', v_role::text,
      'period_open', v_period_open,
      'kill_switch_mode', v_kill_mode,
      'lines', v_lines_out,
      'expense', pg_catalog.jsonb_build_object(
        'category', v_category,
        'amount', v_amount::text,
        'description', v_notes
      ),
      'total_qty', '0',
      'total_value', pg_catalog.round(v_total_val, 2)::text
    );
  else
    if pg_catalog.jsonb_typeof(p_payload -> 'lines') = 'array' then
      v_lines_in := p_payload -> 'lines';
    elsif (p_payload ? 'item_id') or (p_payload ? 'product_id') then
      v_lines_in := pg_catalog.jsonb_build_array(p_payload);
    else
      v_lines_in := '[]'::jsonb;
    end if;

    if pg_catalog.jsonb_array_length(v_lines_in) = 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'lines_required');
    end if;

    for v_line in
      select value
        from pg_catalog.jsonb_array_elements(v_lines_in) as e(value)
       order by
         coalesce(nullif(value ->> 'warehouse_id', '')::uuid, v_default_wh) asc,
         coalesce(nullif(value ->> 'item_id', '')::uuid, nullif(value ->> 'product_id', '')::uuid) asc
    loop
      v_wh_id   := coalesce(nullif(v_line ->> 'warehouse_id', '')::uuid, v_default_wh);
      v_item_id := coalesce(nullif(v_line ->> 'item_id', '')::uuid, nullif(v_line ->> 'product_id', '')::uuid);
      if v_item_id is null then
        return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'item_id_required');
      end if;

      v_qty := coalesce(nullif(v_line ->> 'qty', '')::numeric, nullif(v_line ->> 'quantity', '')::numeric, 0);

      if v_line ? 'delta' then
        v_delta := (v_line ->> 'delta')::numeric;
      elsif p_action_type in ('record_sale', 'supplier_return') then
        v_delta := -abs(v_qty);
      elsif p_action_type in ('record_purchase', 'customer_return', 'record_return') then
        v_delta := abs(v_qty);
      elsif p_action_type = 'stock_adjustment' then
        v_delta := v_qty;
      else
        v_delta := 0;
      end if;

      if p_action_type = 'update_price'
         and nullif(v_line ->> 'new_sale_price', '') is null
         and nullif(v_line ->> 'new_cost_price', '') is null then
        return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'new_price_required', 'item_id', v_item_id);
      end if;

      select *
        into v_prod
        from public.products p
       where p.tenant_id = p_tenant_id
         and p.id        = v_item_id;
      if not found then
        return pg_catalog.jsonb_build_object('ok', false, 'code', 'item_not_found', 'item_id', v_item_id);
      end if;
      if not v_prod.is_active then
        return pg_catalog.jsonb_build_object('ok', false, 'code', 'item_inactive', 'item_id', v_item_id);
      end if;

      -- Anchor initial stock to live ERP quantity_on_hand (not stale ledger)
      -- and track cumulative running balance across duplicate (warehouse_id, item_id) lines.
      v_key := v_wh_id::text || ':' || v_item_id::text;
      if v_running_stock ? v_key then
        v_live_stock := (v_running_stock ->> v_key)::numeric(18,6);
      else
        v_live_stock := v_prod.quantity_on_hand;
      end if;

      v_after_stock := v_live_stock + v_delta;
      if v_live_stock < 0 or v_after_stock < 0 then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'code', 'insufficient_stock',
          'item_id', v_item_id,
          'available', v_live_stock::text,
          'requested_delta', v_delta::text
        );
      end if;

      v_running_stock := pg_catalog.jsonb_set(
        v_running_stock,
        array[v_key],
        pg_catalog.to_jsonb(v_after_stock::text),
        true
      );

      v_unit_price := coalesce(
        nullif(v_line ->> 'unit_price', '')::numeric,
        nullif(v_line ->> 'unit_cost', '')::numeric,
        case when v_delta < 0 then v_prod.sale_price else v_prod.cost_price end
      );

      v_total_qty := v_total_qty + abs(v_delta);
      v_total_val := v_total_val + abs(v_delta) * v_unit_price;

      v_lines_out := v_lines_out || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'warehouse_id', v_wh_id::text,
          'item_id', v_item_id::text,
          'item_name', v_prod.name,
          'uom', coalesce(nullif(v_line ->> 'uom', ''), v_prod.unit),
          'delta', v_delta::text,
          'stock_before', v_live_stock::text,
          'stock_after', v_after_stock::text,
          'unit_cost', v_prod.cost_price::text,
          'sale_price', v_prod.sale_price::text,
          'quoted_price', v_unit_price::text,
          'new_sale_price', nullif(v_line ->> 'new_sale_price', ''),
          'new_cost_price', nullif(v_line ->> 'new_cost_price', ''),
          'line_total', pg_catalog.round(abs(v_delta) * v_unit_price, 2)::text
        )
      );
    end loop;

    v_snapshot := pg_catalog.jsonb_build_object(
      'captured_at', pg_catalog.to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'actor_role', v_role::text,
      'period_open', v_period_open,
      'kill_switch_mode', v_kill_mode,
      'lines', v_lines_out,
      'total_qty', v_total_qty::text,
      'total_value', pg_catalog.round(v_total_val, 2)::text
    );
  end if;

  v_preview_hash := public.agent_payload_hash(v_snapshot);
  v_expires_at   := now() + pg_catalog.make_interval(secs => greatest(30, p_ttl_seconds));
  v_status       := case when p_risk_tier >= 2 then 'pending_approval' else 'previewed' end;

  insert into public.agent_proposals (
    tenant_id, run_id, actor_id, tool_name, action_type, risk_tier, status,
    payload, canonical_payload, payload_hash, preview_snapshot, preview_hash,
    nonce, expires_at, idempotency_key
  )
  values (
    p_tenant_id, p_run_id, p_actor_id, p_tool_name, p_action_type, p_risk_tier, v_status,
    p_payload, v_canonical, v_payload_hash, v_snapshot, v_preview_hash,
    v_nonce, v_expires_at, p_idempotency_key
  )
  returning id into v_prop_id;

  if p_risk_tier >= 2 then
    v_four_eyes := p_action_type in (
      'record_sale', 'record_purchase', 'record_return', 'record_payment',
      'record_expense', 'update_price', 'stock_adjustment', 'customer_return', 'supplier_return'
    );
    insert into public.agent_approvals (
      tenant_id, proposal_id, requester_id, decision, risk_tier,
      four_eyes_required, nonce, payload_hash, expires_at
    )
    values (
      p_tenant_id, v_prop_id, p_actor_id, 'pending', p_risk_tier,
      v_four_eyes, v_nonce, v_payload_hash, v_expires_at
    );
  end if;

  perform public.agent_audit_append(
    p_tenant_id       => p_tenant_id,
    p_actor_id        => p_actor_id,
    p_actor_role      => v_role::text,
    p_action          => 'proposal.previewed',
    p_entity_type     => 'agent_proposals',
    p_entity_id       => v_prop_id::text,
    p_proposal_id     => v_prop_id,
    p_run_id          => p_run_id,
    p_correlation_id  => p_correlation_id,
    p_idempotency_key => p_idempotency_key,
    p_risk_tier       => p_risk_tier,
    p_payload_hash    => v_payload_hash,
    p_metadata        => pg_catalog.jsonb_build_object('tool_name', p_tool_name, 'preview_hash', v_preview_hash)
  );

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'proposal_id', v_prop_id,
    'status', v_status,
    'risk_tier', p_risk_tier,
    'payload_hash', v_payload_hash,
    'preview_hash', v_preview_hash,
    'nonce', v_nonce,
    'expires_at', v_expires_at,
    'preview_snapshot', v_snapshot
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 2. agent_execute_proposal (deadlock-safe lock order + TOCTOU)
-- ---------------------------------------------------------------------
create or replace function public.agent_execute_proposal(
  p_tenant_id       uuid,
  p_actor_id        uuid,
  p_proposal_id     uuid,
  p_nonce           uuid,
  p_payload_hash    text,
  p_idempotency_key text default null,
  p_correlation_id  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exec_role      public.tenant_role;
  v_prop           public.agent_proposals;
  v_idem           public.agent_idempotency_keys;
  v_approval       public.agent_approvals;
  v_approver_role  public.tenant_role;
  v_req_role       public.tenant_role;
  v_kill_mode      text;
  v_lines          jsonb;
  v_line           jsonb;
  v_wh_id          uuid;
  v_item_id        uuid;
  v_key            text;
  v_running_stock  jsonb := '{}'::jsonb;
  v_reconciled     jsonb := '{}'::jsonb;
  v_prod           public.products;
  v_ledger_bal     numeric(18,6);
  v_live_stock     numeric(18,6);
  v_delta          numeric(18,6);
  v_new_balance    numeric(18,6);
  v_mov_type       public.movement_type;
  v_entry_type     text;
  v_unit_cost      numeric(18,6);
  v_new_sale_price numeric(14,2);
  v_new_cost_price numeric(14,4);
  v_new_nonce      uuid := pg_catalog.gen_random_uuid();
  v_result         jsonb;
  v_applied_lines  jsonb := '[]'::jsonb;
  v_pay_snap       jsonb;
  v_exp_snap       jsonb;
  v_party_id       uuid;
  v_party_type     public.party_type;
  v_party_active   boolean;
  v_direction      public.payment_direction;
  v_amount         numeric(14,2);
  v_payment_id     uuid;
  v_expense_id     uuid;
  v_monetary_val   numeric(18,6);
begin
  v_exec_role := private.agent_assert_rpc_context(p_tenant_id, p_actor_id);
  if v_exec_role = 'viewer' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'viewer_cannot_execute');
  end if;

  -- Pre-read proposal lines without lock to acquire (warehouse_id, item_id) locks FIRST
  select *
    into v_prop
    from public.agent_proposals p
   where p.tenant_id = public.agent_tenant_id()
     and p.id        = p_proposal_id;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'proposal_not_found');
  end if;

  v_lines := coalesce(v_prop.preview_snapshot -> 'lines', '[]'::jsonb);

  -- LOCK ORDER LEVEL 1: (warehouse_id, item_id) ascending (advisory xact lock + products row)
  for v_wh_id, v_item_id in
    select distinct
           (value ->> 'warehouse_id')::uuid as wh_id,
           (value ->> 'item_id')::uuid as it_id
      from pg_catalog.jsonb_array_elements(v_lines) as e(value)
     order by wh_id asc, it_id asc
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(p_tenant_id::text || ':' || v_wh_id::text || ':' || v_item_id::text)
    );
    perform 1
      from public.products pr
     where pr.tenant_id = public.agent_tenant_id()
       and pr.id        = v_item_id
     for update;
  end loop;

  -- LOCK ORDER LEVEL 2: agent_proposals -> agent_idempotency_keys -> agent_approvals
  select *
    into v_prop
    from public.agent_proposals p
   where p.tenant_id = public.agent_tenant_id()
     and p.id        = p_proposal_id
   for update;

  if p_idempotency_key is not null then
    select *
      into v_idem
      from public.agent_idempotency_keys k
     where k.tenant_id       = public.agent_tenant_id()
       and k.idempotency_key = p_idempotency_key
     for update;
    if found then
      if v_idem.request_hash <> p_payload_hash then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'status', 409,
          'code', 'idempotency_conflict',
          'reason', 'idempotency_key_payload_mismatch'
        );
      end if;
      if v_idem.status = 'completed' and v_idem.response_body is not null then
        return v_idem.response_body;
      end if;
    end if;
  end if;

  if v_prop.status in ('executed', 'reversed') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'already_executed', 'status', v_prop.status);
  end if;
  if v_prop.status not in ('previewed', 'pending_approval', 'approved') or v_prop.expires_at <= now() then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'state_changed',
      'reason', case
        when v_prop.status in ('rejected', 'expired') or v_prop.expires_at <= now()
          then 'proposal_expired_or_rejected'
        else 'invalid_proposal_status'
      end,
      'status', v_prop.status
    );
  end if;
  if v_prop.action_type not in (
    'record_sale', 'record_purchase', 'record_return', 'customer_return',
    'supplier_return', 'stock_adjustment', 'update_price',
    'record_payment', 'record_expense'
  ) then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'code', 'unsupported_action_type',
      'action_type', v_prop.action_type
    );
  end if;
  if v_prop.nonce is distinct from p_nonce or v_prop.payload_hash is distinct from p_payload_hash then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'binding_mismatch', 'reason', 'nonce_or_payload_hash_mismatch');
  end if;

  -- Permission TOCTOU check on original requester
  select tm.role
    into v_req_role
    from public.tenant_members tm
   where tm.tenant_id = public.agent_tenant_id()
     and tm.user_id   = v_prop.actor_id;
  if not found or v_req_role = 'viewer'
     or (v_req_role::text is distinct from (v_prop.preview_snapshot ->> 'actor_role')) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'permission_changed');
  end if;

  -- Kill switch & accounting period TOCTOU checks
  v_kill_mode := private.agent_effective_kill_mode(p_tenant_id, v_prop.tool_name);
  if v_kill_mode in ('disabled', 'read_only') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'kill_switch_active', 'mode', v_kill_mode);
  end if;
  if not public.agent_erp_is_period_open(p_tenant_id, now()) then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'period_closed');
  end if;

  -- Approval & Four-Eyes & Tier 3 change_ticket checks
  if v_prop.risk_tier >= 2 then
    select *
      into v_approval
      from public.agent_approvals a
     where a.tenant_id   = public.agent_tenant_id()
       and a.proposal_id = v_prop.id
     order by a.created_at desc
     limit 1
     for update;

    if not found or v_approval.decision <> 'approved' or v_approval.expires_at <= now() then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'approval_missing_or_expired');
    end if;
    if v_approval.nonce is distinct from p_nonce or v_approval.payload_hash is distinct from p_payload_hash then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'binding_mismatch', 'reason', 'approval_binding_mismatch');
    end if;
    if v_approval.four_eyes_required and v_approval.approver_id = v_approval.requester_id then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'four_eyes_violation');
    end if;
    if v_prop.risk_tier >= 3 and pg_catalog.length(pg_catalog.btrim(coalesce(v_approval.change_ticket, ''))) = 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'change_ticket_required');
    end if;

    select tm.role
      into v_approver_role
      from public.tenant_members tm
     where tm.tenant_id = public.agent_tenant_id()
       and tm.user_id   = v_approval.approver_id;
    if not found or v_approver_role = 'viewer' then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'approver_permission_changed');
    end if;
  end if;

  -- TOCTOU verification BEFORE any write
  if v_prop.action_type = 'record_payment' then
    v_pay_snap := v_prop.preview_snapshot -> 'payment';
    if v_pay_snap is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'missing_payment_snapshot');
    end if;
    v_party_type := (v_pay_snap ->> 'party_type')::public.party_type;
    v_party_id   := (v_pay_snap ->> 'party_id')::uuid;
    v_direction  := (v_pay_snap ->> 'direction')::public.payment_direction;
    v_amount     := (v_pay_snap ->> 'amount')::numeric(14,2);
    if v_amount is null or v_amount <= 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;

    if v_party_type = 'customer' then
      select c.is_active into v_party_active
        from public.customers c
       where c.tenant_id = public.agent_tenant_id()
         and c.id        = v_party_id
       for update;
    else
      select s.is_active into v_party_active
        from public.suppliers s
       where s.tenant_id = public.agent_tenant_id()
         and s.id        = v_party_id
       for update;
    end if;
    if not found or not v_party_active then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'party_unavailable', 'party_id', v_party_id);
    end if;

    v_payment_id := public.agent_erp_record_payment(
      p_tenant_id  => p_tenant_id,
      p_party_type => v_party_type,
      p_party_id   => v_party_id,
      p_direction  => v_direction,
      p_amount     => v_amount,
      p_actor_id   => p_actor_id,
      p_notes      => coalesce(nullif(v_pay_snap ->> 'notes', ''), v_prop.tool_name)
    );
    v_monetary_val := v_amount;

    v_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'executed',
      'proposal_id', v_prop.id,
      'rotated_nonce', v_new_nonce,
      'payment_id', v_payment_id,
      'party_type', v_party_type::text,
      'party_id', v_party_id::text,
      'direction', v_direction::text,
      'amount', v_amount::text,
      'lines', v_applied_lines
    );
  elsif v_prop.action_type = 'record_expense' then
    v_exp_snap := v_prop.preview_snapshot -> 'expense';
    if v_exp_snap is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'missing_expense_snapshot');
    end if;
    v_amount := (v_exp_snap ->> 'amount')::numeric(14,2);
    if v_amount is null or v_amount <= 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'invalid_amount');
    end if;

    v_expense_id := public.agent_erp_record_expense(
      p_tenant_id => p_tenant_id,
      p_category  => coalesce(nullif(v_exp_snap ->> 'category', ''), 'general'),
      p_amount    => v_amount,
      p_actor_id  => p_actor_id,
      p_desc      => nullif(v_exp_snap ->> 'description', '')
    );
    v_monetary_val := v_amount;

    v_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'executed',
      'proposal_id', v_prop.id,
      'rotated_nonce', v_new_nonce,
      'expense_id', v_expense_id,
      'category', coalesce(nullif(v_exp_snap ->> 'category', ''), 'general'),
      'amount', v_amount::text,
      'lines', v_applied_lines
    );
  else
    if pg_catalog.jsonb_array_length(v_lines) = 0 then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'invalid_payload', 'reason', 'lines_required');
    end if;

    -- Stock & Price TOCTOU verification across all lines BEFORE any write
    -- Tracks cumulative running stock per (warehouse_id, item_id) across duplicate lines.
    for v_line in
      select value
        from pg_catalog.jsonb_array_elements(v_lines) as e(value)
       order by (value ->> 'warehouse_id')::uuid asc, (value ->> 'item_id')::uuid asc
    loop
      v_wh_id   := (v_line ->> 'warehouse_id')::uuid;
      v_item_id := (v_line ->> 'item_id')::uuid;
      v_delta   := (v_line ->> 'delta')::numeric;

      select *
        into v_prod
        from public.products pr
       where pr.tenant_id = public.agent_tenant_id()
         and pr.id        = v_item_id;
      if not found or not v_prod.is_active then
        return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'item_unavailable', 'item_id', v_item_id);
      end if;

      v_key := v_wh_id::text || ':' || v_item_id::text;
      if v_running_stock ? v_key then
        v_live_stock := (v_running_stock ->> v_key)::numeric(18,6);
      else
        if v_prod.quantity_on_hand < 0 then
          return pg_catalog.jsonb_build_object(
            'ok', false,
            'code', 'state_changed',
            'reason', 'negative_stock_detected',
            'item_id', v_item_id,
            'actual', v_prod.quantity_on_hand::text
          );
        end if;
        v_live_stock := v_prod.quantity_on_hand;
      end if;

      if v_live_stock <> (v_line ->> 'stock_before')::numeric then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'code', 'state_changed',
          'reason', 'stock_changed',
          'item_id', v_item_id,
          'expected', v_line ->> 'stock_before',
          'actual', v_live_stock::text
        );
      end if;

      if v_prod.cost_price <> (v_line ->> 'unit_cost')::numeric
         or v_prod.sale_price <> (v_line ->> 'sale_price')::numeric then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'code', 'state_changed',
          'reason', 'price_changed',
          'item_id', v_item_id
        );
      end if;

      if v_live_stock + v_delta < 0 then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'code', 'state_changed',
          'reason', 'insufficient_stock',
          'item_id', v_item_id,
          'available', v_live_stock::text,
          'requested_delta', v_delta::text
        );
      end if;

      v_running_stock := pg_catalog.jsonb_set(
        v_running_stock,
        array[v_key],
        pg_catalog.to_jsonb((v_live_stock + v_delta)::text),
        true
      );
    end loop;

    -- All TOCTOU checks passed: apply mutations atomically
    for v_line in
      select value
        from pg_catalog.jsonb_array_elements(v_lines) as e(value)
       order by (value ->> 'warehouse_id')::uuid asc, (value ->> 'item_id')::uuid asc
    loop
      v_wh_id     := (v_line ->> 'warehouse_id')::uuid;
      v_item_id   := (v_line ->> 'item_id')::uuid;
      v_delta     := (v_line ->> 'delta')::numeric;
      v_unit_cost := nullif(v_line ->> 'unit_cost', '')::numeric;
      v_key       := v_wh_id::text || ':' || v_item_id::text;

      select *
        into v_prod
        from public.products pr
       where pr.tenant_id = public.agent_tenant_id()
         and pr.id        = v_item_id;

      select l.balance_after
        into v_ledger_bal
        from public.agent_stock_ledger l
       where l.tenant_id    = public.agent_tenant_id()
         and l.warehouse_id = v_wh_id
         and l.item_id      = v_item_id
       order by l.id desc
       limit 1;

      if not (v_reconciled ? v_key) then
        -- Seed opening balance if first ledger touch on an existing product,
        -- or reconcile external ERP inventory_movements drift under lock so
        -- sum(delta) == balance_after == products.quantity_on_hand stays exact.
        if v_ledger_bal is null and v_prod.quantity_on_hand <> 0 then
          insert into public.agent_stock_ledger (
            tenant_id, warehouse_id, item_id, proposal_id, entry_type,
            delta, unit_cost, uom, balance_after, actor_id, note
          )
          values (
            p_tenant_id, v_wh_id, v_item_id, null, 'opening',
            v_prod.quantity_on_hand, v_prod.cost_price, v_prod.unit,
            v_prod.quantity_on_hand, p_actor_id, 'opening_reconciliation'
          );
          v_ledger_bal := v_prod.quantity_on_hand;
        elsif v_ledger_bal is not null and v_ledger_bal <> v_prod.quantity_on_hand then
          insert into public.agent_stock_ledger (
            tenant_id, warehouse_id, item_id, proposal_id, entry_type,
            delta, unit_cost, uom, balance_after, actor_id, note
          )
          values (
            p_tenant_id, v_wh_id, v_item_id, null, 'adjustment',
            v_prod.quantity_on_hand - v_ledger_bal, v_prod.cost_price, v_prod.unit,
            v_prod.quantity_on_hand, p_actor_id, 'erp_external_reconcile'
          );
          v_ledger_bal := v_prod.quantity_on_hand;
        end if;
        v_reconciled := pg_catalog.jsonb_set(v_reconciled, array[v_key], 'true'::jsonb, true);
      end if;

      v_live_stock  := coalesce(v_ledger_bal, v_prod.quantity_on_hand);
      v_new_balance := v_live_stock + v_delta;

      if v_delta <> 0 then
        v_entry_type := case v_prop.action_type
          when 'record_purchase' then 'purchase'
          when 'record_sale' then 'sale'
          when 'customer_return' then 'customer_return'
          when 'supplier_return' then 'supplier_return'
          when 'record_return' then 'customer_return'
          else 'adjustment'
        end;
        v_mov_type := v_entry_type::public.movement_type;

        insert into public.agent_stock_ledger (
          tenant_id, warehouse_id, item_id, proposal_id, entry_type,
          delta, unit_cost, uom, balance_after, actor_id, note
        )
        values (
          p_tenant_id, v_wh_id, v_item_id, v_prop.id, v_entry_type,
          v_delta, v_unit_cost, coalesce(nullif(v_line ->> 'uom', ''), v_prod.unit),
          v_new_balance, p_actor_id, v_prop.tool_name
        );

        perform public.agent_erp_apply_stock_movement(
          p_tenant_id     => p_tenant_id,
          p_product_id    => v_item_id,
          p_warehouse_id  => v_wh_id,
          p_movement_type => v_mov_type,
          p_quantity      => v_delta,
          p_unit_cost     => v_unit_cost,
          p_reference_id  => v_prop.id,
          p_actor_id      => p_actor_id,
          p_note          => v_prop.tool_name
        );
      end if;

      v_new_sale_price := nullif(v_line ->> 'new_sale_price', '')::numeric;
      v_new_cost_price := nullif(v_line ->> 'new_cost_price', '')::numeric;
      if v_new_sale_price is not null or v_new_cost_price is not null then
        perform public.agent_erp_update_price(
          p_tenant_id  => p_tenant_id,
          p_product_id => v_item_id,
          p_sale_price => v_new_sale_price,
          p_cost_price => v_new_cost_price
        );
      end if;

      v_applied_lines := v_applied_lines || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'warehouse_id', v_wh_id::text,
          'item_id', v_item_id::text,
          'delta', v_delta::text,
          'balance_after', v_new_balance::text
        )
      );
    end loop;

    v_monetary_val := nullif(v_prop.preview_snapshot ->> 'total_value', '')::numeric;
    v_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'executed',
      'proposal_id', v_prop.id,
      'rotated_nonce', v_new_nonce,
      'lines', v_applied_lines
    );
  end if;

  update public.agent_proposals
     set status         = 'executed',
         executed_at    = now(),
         nonce          = v_new_nonce,
         result_summary = v_result
   where tenant_id = public.agent_tenant_id()
     and id        = v_prop.id;

  if p_idempotency_key is not null then
    insert into public.agent_idempotency_keys (
      tenant_id, idempotency_key, request_hash, proposal_id,
      status, response_status, response_body
    )
    values (
      p_tenant_id, p_idempotency_key, p_payload_hash, v_prop.id,
      'completed', 200, v_result
    )
    on conflict (tenant_id, idempotency_key)
    do update set status = 'completed',
                  proposal_id = excluded.proposal_id,
                  response_status = 200,
                  response_body = excluded.response_body;
  end if;

  insert into public.agent_tool_usage (
    tenant_id, actor_id, proposal_id, run_id, tool_name, risk_tier, status, monetary_value
  )
  values (
    p_tenant_id, p_actor_id, v_prop.id, v_prop.run_id, v_prop.tool_name, v_prop.risk_tier, 'executed', v_monetary_val
  );

  -- LOCK ORDER LEVEL 3 (LAST): agent_audit_chain_head via agent_audit_append
  perform public.agent_audit_append(
    p_tenant_id       => p_tenant_id,
    p_actor_id        => p_actor_id,
    p_actor_role      => v_exec_role::text,
    p_action          => 'proposal.executed',
    p_entity_type     => 'agent_proposals',
    p_entity_id       => v_prop.id::text,
    p_proposal_id     => v_prop.id,
    p_run_id          => v_prop.run_id,
    p_correlation_id  => p_correlation_id,
    p_idempotency_key => p_idempotency_key,
    p_risk_tier       => v_prop.risk_tier,
    p_payload_hash    => v_prop.payload_hash,
    p_metadata        => v_result
  );

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. agent_reverse_proposal (single-use, stock-safe reversal)
-- ---------------------------------------------------------------------
create or replace function public.agent_reverse_proposal(
  p_tenant_id      uuid,
  p_actor_id       uuid,
  p_proposal_id    uuid,
  p_reason         text default 'reversal',
  p_correlation_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role            public.tenant_role;
  v_orig            public.agent_proposals;
  v_entry           public.agent_stock_ledger;
  v_prod            public.products;
  v_rev_prop_id     uuid;
  v_rev_delta       numeric(18,6);
  v_cur_bal         numeric(18,6);
  v_cur_led         numeric(18,6);
  v_cur_qoh         numeric(18,6);
  v_new_bal         numeric(18,6);
  v_key             text;
  v_running_led     jsonb := '{}'::jsonb;
  v_running_qoh     jsonb := '{}'::jsonb;
  v_reconciled      jsonb := '{}'::jsonb;
  v_rev_payload     jsonb;
  v_rev_canonical   text;
  v_rev_hash        text;
  v_rev_lines       jsonb := '[]'::jsonb;
  v_pay_id          uuid;
  v_pay_row         public.payments;
  v_comp_dir        public.payment_direction;
  v_comp_pay_id     uuid;
  v_exp_id          uuid;
  v_exp_voided      boolean;
  v_rev_result      jsonb;
begin
  v_role := private.agent_assert_rpc_context(p_tenant_id, p_actor_id);
  if v_role = 'viewer' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'forbidden', 'reason', 'viewer_cannot_reverse');
  end if;

  -- Lock items in ascending (warehouse_id, item_id) order FIRST
  for v_entry in
    select distinct on (l.warehouse_id, l.item_id) l.*
      from public.agent_stock_ledger l
     where l.tenant_id   = public.agent_tenant_id()
       and l.proposal_id = p_proposal_id
       and l.entry_type <> 'opening'
     order by l.warehouse_id asc, l.item_id asc, l.id asc
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(p_tenant_id::text || ':' || v_entry.warehouse_id::text || ':' || v_entry.item_id::text)
    );
    perform 1
      from public.products pr
     where pr.tenant_id = public.agent_tenant_id()
       and pr.id        = v_entry.item_id
     for update;
  end loop;

  -- Lock original proposal
  select *
    into v_orig
    from public.agent_proposals p
   where p.tenant_id = public.agent_tenant_id()
     and p.id        = p_proposal_id
   for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'proposal_not_found');
  end if;

  if v_orig.reversed_at is not null or v_orig.status = 'reversed' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'already_reversed', 'proposal_id', p_proposal_id);
  end if;
  if v_orig.action_type = 'reversal' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'cannot_reverse_reversal', 'proposal_id', p_proposal_id);
  end if;
  if v_orig.status <> 'executed' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'not_executed', 'status', v_orig.status);
  end if;

  v_rev_payload   := pg_catalog.jsonb_build_object('reverses_proposal_id', p_proposal_id::text, 'reason', coalesce(p_reason, 'reversal'));
  v_rev_canonical := public.agent_canonical_json(v_rev_payload);
  v_rev_hash      := public.agent_payload_hash(v_rev_payload);

  if v_orig.action_type = 'record_payment' then
    if v_orig.result_summary is null or nullif(v_orig.result_summary ->> 'payment_id', '') is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'payment_reference_missing');
    end if;
    v_pay_id := (v_orig.result_summary ->> 'payment_id')::uuid;
    select *
      into v_pay_row
      from public.payments pm
     where pm.tenant_id = public.agent_tenant_id()
       and pm.id        = v_pay_id
     for update;
    if not found then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'payment_not_found');
    end if;

    v_comp_dir := case when v_pay_row.direction = 'in' then 'out'::public.payment_direction else 'in'::public.payment_direction end;

    insert into public.agent_proposals (
      tenant_id, run_id, actor_id, tool_name, action_type, risk_tier, status,
      payload, canonical_payload, payload_hash, reverses_proposal_id, executed_at
    )
    values (
      p_tenant_id, v_orig.run_id, p_actor_id, 'reverse_proposal', 'reversal', v_orig.risk_tier, 'executed',
      v_rev_payload, v_rev_canonical, v_rev_hash, p_proposal_id, now()
    )
    returning id into v_rev_prop_id;

    v_comp_pay_id := public.agent_erp_record_payment(
      p_tenant_id  => p_tenant_id,
      p_party_type => v_pay_row.party_type,
      p_party_id   => coalesce(v_pay_row.customer_id, v_pay_row.supplier_id),
      p_direction  => v_comp_dir,
      p_amount     => v_pay_row.amount,
      p_actor_id   => p_actor_id,
      p_notes      => 'Reversal of ' || p_proposal_id::text || ': ' || coalesce(p_reason, 'reversal')
    );

    v_rev_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'reversal_proposal_id', v_rev_prop_id,
      'reversed_proposal_id', p_proposal_id,
      'compensating_payment_id', v_comp_pay_id,
      'lines', v_rev_lines
    );
  elsif v_orig.action_type = 'record_expense' then
    if v_orig.result_summary is null or nullif(v_orig.result_summary ->> 'expense_id', '') is null then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'expense_reference_missing');
    end if;
    v_exp_id := (v_orig.result_summary ->> 'expense_id')::uuid;
    v_exp_voided := public.agent_erp_reverse_expense(p_tenant_id, v_exp_id);
    if not v_exp_voided then
      return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'expense_not_found');
    end if;

    insert into public.agent_proposals (
      tenant_id, run_id, actor_id, tool_name, action_type, risk_tier, status,
      payload, canonical_payload, payload_hash, reverses_proposal_id, executed_at
    )
    values (
      p_tenant_id, v_orig.run_id, p_actor_id, 'reverse_proposal', 'reversal', v_orig.risk_tier, 'executed',
      v_rev_payload, v_rev_canonical, v_rev_hash, p_proposal_id, now()
    )
    returning id into v_rev_prop_id;

    v_rev_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'reversal_proposal_id', v_rev_prop_id,
      'reversed_proposal_id', p_proposal_id,
      'voided_expense_id', v_exp_id,
      'lines', v_rev_lines
    );
  else
    -- Stock-safety check across all entries BEFORE writing anything:
    -- accumulates per-(warehouse_id, item_id) reversal deltas against BOTH
    -- agent_stock_ledger.balance_after and live products.quantity_on_hand.
    for v_entry in
      select l.*
        from public.agent_stock_ledger l
       where l.tenant_id   = public.agent_tenant_id()
         and l.proposal_id = p_proposal_id
         and l.entry_type <> 'opening'
       order by l.warehouse_id asc, l.item_id asc, l.id asc
    loop
      v_rev_delta := -v_entry.delta;
      v_key       := v_entry.warehouse_id::text || ':' || v_entry.item_id::text;

      if v_running_led ? v_key then
        v_cur_led := (v_running_led ->> v_key)::numeric(18,6);
        v_cur_qoh := (v_running_qoh ->> v_key)::numeric(18,6);
      else
        select *
          into v_prod
          from public.products pr
         where pr.tenant_id = public.agent_tenant_id()
           and pr.id        = v_entry.item_id;
        if not found then
          return pg_catalog.jsonb_build_object('ok', false, 'code', 'state_changed', 'reason', 'item_not_found', 'item_id', v_entry.item_id);
        end if;
        if v_prod.quantity_on_hand < 0 then
          return pg_catalog.jsonb_build_object(
            'ok', false,
            'code', 'state_changed',
            'reason', 'negative_stock_on_reversal',
            'item_id', v_entry.item_id,
            'current_balance', v_prod.quantity_on_hand::text,
            'reversal_delta', v_rev_delta::text
          );
        end if;

        select l2.balance_after
          into v_cur_bal
          from public.agent_stock_ledger l2
         where l2.tenant_id    = public.agent_tenant_id()
           and l2.warehouse_id = v_entry.warehouse_id
           and l2.item_id      = v_entry.item_id
         order by l2.id desc
         limit 1;

        v_cur_led := coalesce(v_cur_bal, 0);
        v_cur_qoh := v_prod.quantity_on_hand;
      end if;

      if least(v_cur_led, v_cur_qoh) + v_rev_delta < 0 then
        return pg_catalog.jsonb_build_object(
          'ok', false,
          'code', 'state_changed',
          'reason', 'negative_stock_on_reversal',
          'item_id', v_entry.item_id,
          'current_balance', least(v_cur_led, v_cur_qoh)::text,
          'reversal_delta', v_rev_delta::text
        );
      end if;

      v_running_led := pg_catalog.jsonb_set(v_running_led, array[v_key], pg_catalog.to_jsonb((v_cur_led + v_rev_delta)::text), true);
      v_running_qoh := pg_catalog.jsonb_set(v_running_qoh, array[v_key], pg_catalog.to_jsonb((v_cur_qoh + v_rev_delta)::text), true);
    end loop;

    -- Unique constraint on reverses_proposal_id enforces single-use reversal at DB level
    insert into public.agent_proposals (
      tenant_id, run_id, actor_id, tool_name, action_type, risk_tier, status,
      payload, canonical_payload, payload_hash, reverses_proposal_id, executed_at
    )
    values (
      p_tenant_id, v_orig.run_id, p_actor_id, 'reverse_proposal', 'reversal', v_orig.risk_tier, 'executed',
      v_rev_payload, v_rev_canonical, v_rev_hash, p_proposal_id, now()
    )
    returning id into v_rev_prop_id;

    for v_entry in
      select l.*
        from public.agent_stock_ledger l
       where l.tenant_id   = public.agent_tenant_id()
         and l.proposal_id = p_proposal_id
         and l.entry_type <> 'opening'
       order by l.warehouse_id asc, l.item_id asc, l.id asc
    loop
      v_rev_delta := -v_entry.delta;
      v_key       := v_entry.warehouse_id::text || ':' || v_entry.item_id::text;

      if not (v_reconciled ? v_key) then
        select *
          into v_prod
          from public.products pr
         where pr.tenant_id = public.agent_tenant_id()
           and pr.id        = v_entry.item_id;

        select l2.balance_after
          into v_cur_bal
          from public.agent_stock_ledger l2
         where l2.tenant_id    = public.agent_tenant_id()
           and l2.warehouse_id = v_entry.warehouse_id
           and l2.item_id      = v_entry.item_id
         order by l2.id desc
         limit 1;

        if v_cur_bal is not null and v_cur_bal <> v_prod.quantity_on_hand then
          insert into public.agent_stock_ledger (
            tenant_id, warehouse_id, item_id, proposal_id, entry_type,
            delta, unit_cost, uom, balance_after, actor_id, note
          )
          values (
            p_tenant_id, v_entry.warehouse_id, v_entry.item_id, null, 'adjustment',
            v_prod.quantity_on_hand - v_cur_bal, v_prod.cost_price, v_prod.unit,
            v_prod.quantity_on_hand, p_actor_id, 'erp_external_reconcile'
          );
        end if;
        v_reconciled := pg_catalog.jsonb_set(v_reconciled, array[v_key], 'true'::jsonb, true);
      end if;

      select l2.balance_after
        into v_cur_bal
        from public.agent_stock_ledger l2
       where l2.tenant_id    = public.agent_tenant_id()
         and l2.warehouse_id = v_entry.warehouse_id
         and l2.item_id      = v_entry.item_id
       order by l2.id desc
       limit 1;
      v_new_bal := coalesce(v_cur_bal, 0) + v_rev_delta;

      insert into public.agent_stock_ledger (
        tenant_id, warehouse_id, item_id, batch_id, proposal_id, reverses_entry_id,
        entry_type, delta, unit_cost, uom, balance_after, actor_id, note
      )
      values (
        p_tenant_id, v_entry.warehouse_id, v_entry.item_id, v_entry.batch_id, v_rev_prop_id, v_entry.id,
        'reversal', v_rev_delta, v_entry.unit_cost, v_entry.uom, v_new_bal, p_actor_id, coalesce(p_reason, 'reversal')
      );

      perform public.agent_erp_apply_stock_movement(
        p_tenant_id     => p_tenant_id,
        p_product_id    => v_entry.item_id,
        p_warehouse_id  => v_entry.warehouse_id,
        p_movement_type => 'reversal'::public.movement_type,
        p_quantity      => v_rev_delta,
        p_unit_cost     => v_entry.unit_cost,
        p_reference_id  => v_rev_prop_id,
        p_actor_id      => p_actor_id,
        p_note          => coalesce(p_reason, 'reversal')
      );

      v_rev_lines := v_rev_lines || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'item_id', v_entry.item_id::text,
          'delta', v_rev_delta::text,
          'balance_after', v_new_bal::text
        )
      );
    end loop;

    v_rev_result := pg_catalog.jsonb_build_object(
      'ok', true,
      'reversal_proposal_id', v_rev_prop_id,
      'reversed_proposal_id', p_proposal_id,
      'lines', v_rev_lines
    );
  end if;

  update public.agent_proposals
     set status          = 'reversed',
         reversed_at     = now(),
         reversed_by     = p_actor_id,
         reversal_reason = coalesce(p_reason, 'reversal')
   where tenant_id = public.agent_tenant_id()
     and id        = p_proposal_id;

  -- LOCK ORDER LAST: audit chain head
  perform public.agent_audit_append(
    p_tenant_id      => p_tenant_id,
    p_actor_id       => p_actor_id,
    p_actor_role     => v_role::text,
    p_action         => 'proposal.reversed',
    p_entity_type    => 'agent_proposals',
    p_entity_id      => p_proposal_id::text,
    p_proposal_id    => v_rev_prop_id,
    p_run_id         => v_orig.run_id,
    p_correlation_id => p_correlation_id,
    p_risk_tier      => v_orig.risk_tier,
    p_payload_hash   => v_rev_hash,
    p_metadata       => pg_catalog.jsonb_build_object(
      'reversed_proposal_id', p_proposal_id::text,
      'reason', coalesce(p_reason, 'reversal'),
      'lines', v_rev_lines
    )
  );

  return v_rev_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. agent_claim_job (FOR UPDATE SKIP LOCKED)
-- ---------------------------------------------------------------------
create or replace function public.agent_claim_job(
  p_tenant_id     uuid,
  p_worker_id     text,
  p_lease_seconds integer default 60
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.agent_outbox;
begin
  perform private.agent_assert_rpc_context(p_tenant_id, null);

  select *
    into v_job
    from public.agent_outbox o
   where o.tenant_id    = public.agent_tenant_id()
     and o.status       = 'queued'
     and o.available_at <= now()
   order by o.created_at asc
   for update skip locked
   limit 1;

  if not found then
    return pg_catalog.jsonb_build_object('claimed', false);
  end if;

  update public.agent_outbox
     set status           = 'executing',
         locked_at        = now(),
         locked_by        = p_worker_id,
         lease_expires_at = now() + pg_catalog.make_interval(secs => greatest(5, p_lease_seconds)),
         attempts         = attempts + 1
   where id = v_job.id
   returning * into v_job;

  return pg_catalog.jsonb_build_object(
    'claimed', true,
    'job', pg_catalog.to_jsonb(v_job)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. agent_janitor (expired proposals/approvals, stuck jobs, idempotency)
-- ---------------------------------------------------------------------
create or replace function public.agent_janitor(
  p_tenant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired_proposals integer := 0;
  v_expired_approvals integer := 0;
  v_requeued_jobs     integer := 0;
  v_dlq_jobs          integer := 0;
  v_purged_idem       integer := 0;
begin
  perform private.agent_assert_rpc_context(p_tenant_id, null);

  update public.agent_proposals
     set status = 'expired'
   where tenant_id = public.agent_tenant_id()
     and status in ('draft', 'previewed', 'pending_approval', 'approved')
     and expires_at <= now();
  get diagnostics v_expired_proposals = row_count;

  update public.agent_approvals
     set decision = 'expired'
   where tenant_id = public.agent_tenant_id()
     and decision = 'pending'
     and expires_at <= now();
  get diagnostics v_expired_approvals = row_count;

  update public.agent_outbox
     set status           = 'dlq',
         locked_at        = null,
         locked_by        = null,
         lease_expires_at = null,
         last_error       = coalesce(last_error, 'lease_expired_max_attempts')
   where tenant_id = public.agent_tenant_id()
     and status = 'executing'
     and lease_expires_at < now()
     and attempts >= max_attempts;
  get diagnostics v_dlq_jobs = row_count;

  update public.agent_outbox
     set status           = 'queued',
         locked_at        = null,
         locked_by        = null,
         lease_expires_at = null,
         available_at     = now()
   where tenant_id = public.agent_tenant_id()
     and status = 'executing'
     and lease_expires_at < now()
     and attempts < max_attempts;
  get diagnostics v_requeued_jobs = row_count;

  delete from public.agent_idempotency_keys
   where tenant_id = public.agent_tenant_id()
     and expires_at < now();
  get diagnostics v_purged_idem = row_count;

  perform public.agent_audit_append(
    p_tenant_id   => p_tenant_id,
    p_actor_id    => null,
    p_actor_role  => 'system',
    p_action      => 'janitor.sweep',
    p_entity_type => 'tenant',
    p_entity_id   => p_tenant_id::text,
    p_metadata    => pg_catalog.jsonb_build_object(
      'expired_proposals', v_expired_proposals,
      'expired_approvals', v_expired_approvals,
      'requeued_jobs', v_requeued_jobs,
      'dlq_jobs', v_dlq_jobs,
      'purged_idempotency_keys', v_purged_idem
    )
  );

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'expired_proposals', v_expired_proposals,
    'expired_approvals', v_expired_approvals,
    'requeued_jobs', v_requeued_jobs,
    'dlq_jobs', v_dlq_jobs,
    'purged_idempotency_keys', v_purged_idem
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6. agent_report (read-only tenant-scoped analytics)
-- ---------------------------------------------------------------------
create or replace function public.agent_report(
  p_tenant_id   uuid,
  p_report_type text,
  p_params      jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows jsonb := '[]'::jsonb;
begin
  perform private.agent_assert_rpc_context(p_tenant_id, null);

  if p_report_type = 'stock_summary' then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r)), '[]'::jsonb)
      into v_rows
      from (
        select product_id, name, unit, quantity_on_hand::text, cost_price::text, sale_price::text, ledger_balance::text
          from public.agent_v_stock_balances
         where tenant_id = public.agent_tenant_id()
         order by name asc
      ) r;
  elsif p_report_type = 'low_stock' then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r)), '[]'::jsonb)
      into v_rows
      from (
        select product_id, name, unit, quantity_on_hand::text, reorder_level::text
          from public.agent_v_low_stock
         where tenant_id = public.agent_tenant_id()
         order by quantity_on_hand asc
      ) r;
  elsif p_report_type = 'expiring_batches' then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r)), '[]'::jsonb)
      into v_rows
      from (
        select batch_id, product_id, product_name, batch_no, expiry_date, quantity_remaining::text, days_left
          from public.agent_v_expiring_batches
         where tenant_id = public.agent_tenant_id()
         order by days_left asc
      ) r;
  elsif p_report_type = 'ledger_reconciliation' then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r)), '[]'::jsonb)
      into v_rows
      from (
        select l.warehouse_id, l.item_id,
               sum(l.delta)::text as sum_deltas,
               (array_agg(l.balance_after order by l.id desc))[1]::text as latest_balance
          from public.agent_stock_ledger l
         where l.tenant_id = public.agent_tenant_id()
         group by l.warehouse_id, l.item_id
      ) r;
  elsif p_report_type = 'audit_summary' then
    select pg_catalog.jsonb_build_object(
      'last_seq', coalesce(h.last_seq, 0),
      'last_hash', h.last_hash,
      'count', (select count(*) from public.agent_audit_logs a where a.tenant_id = public.agent_tenant_id())
    )
      into v_rows
      from public.agent_audit_chain_head h
     where h.tenant_id = public.agent_tenant_id();
  elsif p_report_type = 'cost_summary' then
    select pg_catalog.jsonb_build_object(
      'total_input_tokens', coalesce(sum(c.input_tokens), 0),
      'total_output_tokens', coalesce(sum(c.output_tokens), 0),
      'total_cost_usd', coalesce(sum(c.estimated_cost_usd), 0)::text
    )
      into v_rows
      from public.agent_cost_tracking c
     where c.tenant_id = public.agent_tenant_id();
  else
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'unknown_report_type', 'report_type', p_report_type);
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'report_type', p_report_type,
    'data', coalesce(v_rows, '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Strict SECURITY DEFINER Function Privilege Hardening
-- ---------------------------------------------------------------------
revoke all on function private.agent_assert_rpc_context(uuid, uuid) from public, anon, authenticated;
revoke all on function private.agent_effective_kill_mode(uuid, text) from public, anon, authenticated;

revoke all on function public.agent_preview(uuid, uuid, text, text, jsonb, smallint, uuid, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.agent_preview(uuid, uuid, text, text, jsonb, smallint, uuid, text, integer, text)
  to service_role;

revoke all on function public.agent_execute_proposal(uuid, uuid, uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.agent_execute_proposal(uuid, uuid, uuid, uuid, text, text, text)
  to service_role;

revoke all on function public.agent_reverse_proposal(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.agent_reverse_proposal(uuid, uuid, uuid, text, text)
  to service_role;

revoke all on function public.agent_claim_job(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.agent_claim_job(uuid, text, integer)
  to service_role;

revoke all on function public.agent_janitor(uuid)
  from public, anon, authenticated;
grant execute on function public.agent_janitor(uuid)
  to service_role;

revoke all on function public.agent_report(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.agent_report(uuid, text, jsonb)
  to service_role;

commit;
