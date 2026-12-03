-- =====================================================================
--  0004_agent_api.sql — HTTP API surface for the AI agent (Stage-3 port).
--  Run AFTER 0001_agent_core.sql / 0002_agent_rpc.sql / 0003_erp_adapter.sql.
--
--  Why this file exists: the Vercel/Node backend talks to Supabase over
--  PostgREST with the SECRET key (service_role). 0002 already exposes the
--  write path (agent_preview / agent_execute_proposal / agent_reverse_proposal)
--  and the worker path (agent_claim_job / agent_janitor / agent_report), but
--  the HTTP layer also needs:
--    * the WORM run-event stream (SSE source + refresh-resilient replay),
--    * the kill-switch console (list / arm / release),
--    * the approvals inbox, and
--    * proper approve / reject RPCs — 0002 has none (its own tests flip
--      agent_approvals rows directly, which the HTTP layer must not do).
--
--  Identity model (plan §2.3 — unchanged): the server resolves the caller
--  from the signed-in Supabase session and passes tenant/actor EXPLICITLY.
--  Request headers and user_metadata are never consulted. Every function
--  re-verifies membership through private.agent_assert_rpc_context (which
--  also sets the request-scoped app.tenant_id / app.actor_id GUCs), and
--  admin-only operations additionally require role owner/admin.
--
--  Business-rule failures return { "ok": false, "code": ..., "reason": ... }
--  exactly like the 0002 RPCs; only context/auth problems raise SQLSTATE.
--  SQLSTATE contract: 45010 unauthenticated · 42501 forbidden/not-member ·
--  22023 invalid parameter · 45012 not found.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Shared guard: membership (+ optional admin) and request-scoped GUCs.
--    Returns the caller's tenant_role for audit metadata.
-- ---------------------------------------------------------------------
create or replace function private.agent_api_guard(
  p_tenant_id uuid,
  p_actor_id  uuid,
  p_admin     boolean default false
)
returns public.tenant_role
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role public.tenant_role;
begin
  if p_tenant_id is null or p_actor_id is null then
    raise exception 'unauthenticated: tenant/actor required' using errcode = '45010';
  end if;
  -- Membership check + sets app.tenant_id / app.actor_id GUCs
  -- (raises 22023 TENANT_REQUIRED / 42501 UNAUTHORIZED_RPC_CALL or
  --  ACTOR_NOT_IN_TENANT).
  v_role := private.agent_assert_rpc_context(p_tenant_id, p_actor_id);
  if p_admin then
    if v_role is null or v_role not in ('owner', 'admin') then
      raise exception 'forbidden: admin role required' using errcode = '42501';
    end if;
  end if;
  return v_role;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 1. WORM run-event stream (SSE source + refresh-resilient replay).
--    Append-only by contract; consumers never UPDATE/DELETE.
-- ---------------------------------------------------------------------
create or replace function public.agent_api_append_event(
  p_tenant_id  uuid,
  p_actor_id   uuid,
  p_run_id     uuid,
  p_event_type text,
  p_payload    jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id bigint;
begin
  perform private.agent_api_guard(p_tenant_id, p_actor_id);
  if p_run_id is null then
    raise exception 'invalid param: run_id required' using errcode = '22023';
  end if;
  if p_event_type is null or btrim(p_event_type) = '' or length(p_event_type) > 64 then
    raise exception 'invalid param: event_type' using errcode = '22023';
  end if;
  insert into public.agent_run_events (tenant_id, run_id, event_type, payload)
  values (p_tenant_id, p_run_id, p_event_type, coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function public.agent_api_events(
  p_tenant_id uuid,
  p_actor_id  uuid,
  p_run_id    uuid    default null,
  p_after_id  bigint  default 0,
  p_limit     integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_result jsonb;
begin
  perform private.agent_api_guard(p_tenant_id, p_actor_id);
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id,
           'run_id', e.run_id,
           'event_type', e.event_type,
           'payload', e.payload,
           'created_at', e.created_at
         ) ORDER BY e.id), '[]'::jsonb)
    into v_result
    from (
      select id, run_id, event_type, payload, created_at
      from public.agent_run_events
      where tenant_id = p_tenant_id
        and (p_run_id is null or run_id = p_run_id)
        and id > p_after_id
      order by id
      limit least(coalesce(p_limit, 200), 1000)
    ) e;
  return v_result;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 2. Kill-switch console.
--    Rows follow the 0001 shape: scope global|tenant|tool, tool_name '*'
--    wildcard, mode active|read_only|disabled, nullable tenant_id for
--    global rows. 'active' on a row means "no restriction from this row".
-- ---------------------------------------------------------------------
create or replace function public.agent_api_kill_switch_list(
  p_tenant_id uuid,
  p_actor_id  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_effective text;
  v_result    jsonb;
begin
  perform private.agent_api_guard(p_tenant_id, p_actor_id);
  select coalesce(
           (select k2.mode
              from public.agent_kill_switches k2
             where (k2.tenant_id is null or k2.tenant_id = p_tenant_id)
             order by case k2.mode
                        when 'disabled' then 3
                        when 'read_only' then 2
                        else 1 end desc,
                      k2.updated_at desc
             limit 1),
           'active')
    into v_effective;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', k.id,
           'tenant_id', k.tenant_id,
           'scope', k.scope,
           'tool_name', k.tool_name,
           'mode', k.mode,
           'reason', k.reason,
           'updated_by', k.updated_by,
           'created_at', k.created_at,
           'updated_at', k.updated_at
         ) ORDER BY k.updated_at desc, k.id), '[]'::jsonb)
    into v_result
    from public.agent_kill_switches k
   where k.tenant_id = p_tenant_id
      or k.tenant_id is null;
  return jsonb_build_object(
    'effective_mode', v_effective,
    'switches', v_result
  );
end;
$fn$;

create or replace function public.agent_api_kill_switch_set(
  p_tenant_id uuid,
  p_actor_id  uuid,
  p_scope     text,
  p_tool_name text default null,
  p_mode      text default 'disabled',
  p_reason    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role       public.tenant_role;
  v_tenant_id  uuid;
  v_tool_name  text;
  v_row        jsonb;
begin
  v_role := private.agent_api_guard(p_tenant_id, p_actor_id, true);
  if p_scope is null or p_scope not in ('global', 'tenant', 'tool') then
    raise exception 'invalid param: scope must be global|tenant|tool' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('active', 'read_only', 'disabled') then
    raise exception 'invalid param: mode must be active|read_only|disabled' using errcode = '22023';
  end if;
  v_tool_name := nullif(btrim(coalesce(p_tool_name, '')), '');
  if p_scope = 'tool' and v_tool_name is null then
    raise exception 'invalid param: tool_name required for scope=tool' using errcode = '22023';
  end if;
  if p_scope = 'global' then
    v_tenant_id := null;
    v_tool_name := '*';
  else
    v_tenant_id := p_tenant_id;
    if v_tool_name is null then
      v_tool_name := '*';
    end if;
  end if;

  -- Explicit upsert: the 0001 unique constraint is `NULLS NOT DISTINCT`
  -- (global rows carry tenant_id NULL), which ON CONFLICT inference cannot
  -- express portably — match with IS NOT DISTINCT FROM instead.
  update public.agent_kill_switches
     set mode       = p_mode,
         reason     = left(coalesce(p_reason, ''), 500),
         updated_by = p_actor_id,
         updated_at = now()
   where tenant_id is not distinct from v_tenant_id
     and scope = p_scope
     and tool_name = v_tool_name;
  if not found then
    insert into public.agent_kill_switches
      (tenant_id, scope, tool_name, mode, reason, updated_by, updated_at)
    values
      (v_tenant_id, p_scope, v_tool_name, p_mode,
       left(coalesce(p_reason, ''), 500), p_actor_id, now());
  end if;

  select jsonb_build_object(
    'id', k.id, 'tenant_id', k.tenant_id, 'scope', k.scope,
    'tool_name', k.tool_name, 'mode', k.mode, 'reason', k.reason,
    'updated_at', k.updated_at
  ) into v_row
  from public.agent_kill_switches k
  where k.tenant_id is not distinct from v_tenant_id
    and k.scope = p_scope
    and k.tool_name = v_tool_name;
  return jsonb_build_object('ok', true, 'switch', v_row);
end;
$fn$;

-- ---------------------------------------------------------------------
-- 3. Approvals inbox (proposals ⋈ latest approval row).
--    Binding material (nonce / payload_hash) travels with the row so the
--    UI can confirm before approving; execute re-verifies everything.
-- ---------------------------------------------------------------------
create or replace function public.agent_api_inbox(
  p_tenant_id uuid,
  p_actor_id  uuid,
  p_status    text    default 'all',
  p_run_id    uuid    default null,
  p_limit     integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_result jsonb;
begin
  perform private.agent_api_guard(p_tenant_id, p_actor_id);
  if p_status is not null
     and p_status <> 'all'
     and p_status not in ('draft', 'previewed', 'pending_approval', 'approved',
                          'rejected', 'executing', 'executed', 'failed',
                          'expired', 'reversed') then
    raise exception 'invalid param: status' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'run_id', p.run_id,
           'actor_id', p.actor_id,
           'tool_name', p.tool_name,
           'action_type', p.action_type,
           'risk_tier', p.risk_tier,
           'status', p.status,
           'payload', p.payload,
           'payload_hash', p.payload_hash,
           'nonce', p.nonce,
           'preview_snapshot', p.preview_snapshot,
           'expires_at', p.expires_at,
           'created_at', p.created_at,
           'executed_at', p.executed_at,
           'error_code', p.error_code,
           'error_message', p.error_message,
           'result_summary', p.result_summary,
           'reverses_proposal_id', p.reverses_proposal_id,
           'reversed_at', p.reversed_at,
           'approval_decision', a.decision,
           'approver_id', a.approver_id,
           'four_eyes_required', a.four_eyes_required,
           'change_ticket', a.change_ticket,
           'note', a.note,
           'decided_at', a.decided_at
         ) ORDER BY p.created_at desc, p.id), '[]'::jsonb)
    into v_result
    from (
      select *
      from public.agent_proposals
      where tenant_id = p_tenant_id
        and (p_run_id is null or run_id = p_run_id)
        and (p_status = 'all' or status = p_status)
      order by created_at desc, id
      limit least(coalesce(p_limit, 50), 200)
    ) p
    left join lateral (
      select ap.decision, ap.approver_id, ap.four_eyes_required,
             ap.change_ticket, ap.note, ap.decided_at
      from public.agent_approvals ap
      where ap.tenant_id = p.tenant_id
        and ap.proposal_id = p.id
      order by ap.created_at desc, ap.id desc
      limit 1
    ) a on true;
  return v_result;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 3b. Single proposal fetch (binding pre-flight for execute/reverse).
-- ---------------------------------------------------------------------
create or replace function public.agent_api_proposal(
  p_tenant_id   uuid,
  p_actor_id    uuid,
  p_proposal_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_result jsonb;
begin
  perform private.agent_api_guard(p_tenant_id, p_actor_id);
  select jsonb_build_object(
           'id', p.id,
           'run_id', p.run_id,
           'actor_id', p.actor_id,
           'tool_name', p.tool_name,
           'action_type', p.action_type,
           'risk_tier', p.risk_tier,
           'status', p.status,
           'payload', p.payload,
           'payload_hash', p.payload_hash,
           'nonce', p.nonce,
           'preview_snapshot', p.preview_snapshot,
           'expires_at', p.expires_at,
           'created_at', p.created_at,
           'executed_at', p.executed_at,
           'error_code', p.error_code,
           'error_message', p.error_message,
           'result_summary', p.result_summary,
           'reverses_proposal_id', p.reverses_proposal_id,
           'reversed_at', p.reversed_at
         )
    into v_result
    from public.agent_proposals p
   where p.tenant_id = p_tenant_id
     and p.id = p_proposal_id;
  return v_result;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 4. Approve / reject a pending proposal (Four-Eyes + Tier-3 ticket).
--    Mirrors every check agent_execute_proposal re-verifies, so a decision
--    can never be recorded that execute would later reject.
-- ---------------------------------------------------------------------
create or replace function public.agent_api_approve(
  p_tenant_id    uuid,
  p_actor_id     uuid,
  p_proposal_id  uuid,
  p_nonce        uuid,
  p_change_ticket text default null,
  p_note         text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role     public.tenant_role;
  v_prop     public.agent_proposals%rowtype;
  v_approval public.agent_approvals%rowtype;
begin
  v_role := private.agent_api_guard(p_tenant_id, p_actor_id);
  if v_role = 'viewer' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'reason', 'viewer_cannot_approve');
  end if;

  select * into v_prop
  from public.agent_proposals
  where tenant_id = p_tenant_id and id = p_proposal_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'proposal_not_found');
  end if;
  if v_prop.status = 'approved' then
    return jsonb_build_object('ok', true, 'idempotent', true,
                              'proposal_id', v_prop.id, 'status', v_prop.status);
  end if;
  if v_prop.status <> 'pending_approval' or v_prop.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'state_changed',
                              'reason', 'proposal_not_pending_or_expired',
                              'status', v_prop.status);
  end if;

  select * into v_approval
  from public.agent_approvals
  where tenant_id = p_tenant_id and proposal_id = p_proposal_id
    and decision in ('pending', 'approved')
  order by created_at desc, id desc
  limit 1
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_approval_row',
                              'reason', 'proposal_does_not_require_approval');
  end if;
  if v_approval.nonce is distinct from p_nonce then
    return jsonb_build_object('ok', false, 'code', 'binding_mismatch',
                              'reason', 'nonce_mismatch');
  end if;
  if v_approval.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'state_changed',
                              'reason', 'approval_expired');
  end if;
  if v_approval.four_eyes_required and v_approval.approver_id is not null
     and v_approval.approver_id = v_approval.requester_id then
    return jsonb_build_object('ok', false, 'code', 'four_eyes_violation');
  end if;
  if v_prop.risk_tier >= 3
     and pg_catalog.length(pg_catalog.btrim(coalesce(p_change_ticket, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'change_ticket_required');
  end if;
  if v_approval.requester_id = p_actor_id and v_approval.four_eyes_required then
    return jsonb_build_object('ok', false, 'code', 'four_eyes_violation',
                              'reason', 'requester_cannot_approve_own_proposal');
  end if;

  update public.agent_approvals
     set decision     = 'approved',
         approver_id  = p_actor_id,
         change_ticket = coalesce(nullif(btrim(coalesce(p_change_ticket, '')), ''), change_ticket),
         note         = coalesce(p_note, note),
         decided_at   = now(),
         updated_at   = now()
   where id = v_approval.id;

  update public.agent_proposals
     set status     = 'approved',
         updated_at = now()
   where id = v_prop.id;

  perform public.agent_audit_append(
    p_tenant_id   => p_tenant_id,
    p_actor_id    => p_actor_id,
    p_actor_role  => v_role::text,
    p_action      => 'proposal.approved',
    p_entity_type => 'agent_proposals',
    p_entity_id   => v_prop.id::text,
    p_proposal_id => v_prop.id,
    p_run_id      => v_prop.run_id,
    p_risk_tier   => v_prop.risk_tier,
    p_payload_hash => v_prop.payload_hash,
    p_metadata    => jsonb_build_object(
      'tool_name', v_prop.tool_name,
      'change_ticket', nullif(btrim(coalesce(p_change_ticket, '')), '')
    )
  );

  return jsonb_build_object('ok', true, 'proposal_id', v_prop.id,
                            'status', 'approved', 'decision', 'approved');
end;
$fn$;

create or replace function public.agent_api_reject(
  p_tenant_id   uuid,
  p_actor_id    uuid,
  p_proposal_id uuid,
  p_nonce       uuid,
  p_note        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role     public.tenant_role;
  v_prop     public.agent_proposals%rowtype;
  v_approval public.agent_approvals%rowtype;
begin
  v_role := private.agent_api_guard(p_tenant_id, p_actor_id);
  if v_role = 'viewer' then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'reason', 'viewer_cannot_reject');
  end if;

  select * into v_prop
  from public.agent_proposals
  where tenant_id = p_tenant_id and id = p_proposal_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'proposal_not_found');
  end if;
  if v_prop.status = 'rejected' then
    return jsonb_build_object('ok', true, 'idempotent', true,
                              'proposal_id', v_prop.id, 'status', v_prop.status);
  end if;
  if v_prop.status not in ('pending_approval', 'previewed', 'approved')
     or v_prop.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'state_changed',
                              'reason', 'proposal_not_rejectable',
                              'status', v_prop.status);
  end if;

  select * into v_approval
  from public.agent_approvals
  where tenant_id = p_tenant_id and proposal_id = p_proposal_id
    and decision in ('pending', 'approved')
  order by created_at desc, id desc
  limit 1
  for update;
  if found then
    if v_approval.nonce is distinct from p_nonce then
      return jsonb_build_object('ok', false, 'code', 'binding_mismatch',
                                'reason', 'nonce_mismatch');
    end if;
    update public.agent_approvals
       set decision   = 'rejected',
           approver_id = coalesce(approver_id, p_actor_id),
           note        = coalesce(p_note, note),
           decided_at  = now(),
           updated_at  = now()
     where id = v_approval.id;
  end if;

  update public.agent_proposals
     set status     = 'rejected',
         updated_at = now()
   where id = v_prop.id;

  perform public.agent_audit_append(
    p_tenant_id   => p_tenant_id,
    p_actor_id    => p_actor_id,
    p_actor_role  => v_role::text,
    p_action      => 'proposal.rejected',
    p_entity_type => 'agent_proposals',
    p_entity_id   => v_prop.id::text,
    p_proposal_id => v_prop.id,
    p_run_id      => v_prop.run_id,
    p_risk_tier   => v_prop.risk_tier,
    p_payload_hash => v_prop.payload_hash,
    p_metadata    => jsonb_build_object('tool_name', v_prop.tool_name)
  );

  return jsonb_build_object('ok', true, 'proposal_id', v_prop.id,
                            'status', 'rejected', 'decision', 'rejected');
end;
$fn$;

-- ---------------------------------------------------------------------
-- 5. Privilege hygiene (mirrors the 0002 block): service_role only.
-- ---------------------------------------------------------------------
revoke all on function private.agent_api_guard(uuid, uuid, boolean) from public, anon, authenticated;
grant  execute on function private.agent_api_guard(uuid, uuid, boolean) to service_role;

revoke all on function public.agent_api_append_event(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant  execute on function public.agent_api_append_event(uuid, uuid, uuid, text, jsonb) to service_role;

revoke all on function public.agent_api_events(uuid, uuid, uuid, bigint, integer) from public, anon, authenticated;
grant  execute on function public.agent_api_events(uuid, uuid, uuid, bigint, integer) to service_role;

revoke all on function public.agent_api_kill_switch_list(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.agent_api_kill_switch_list(uuid, uuid) to service_role;

revoke all on function public.agent_api_kill_switch_set(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.agent_api_kill_switch_set(uuid, uuid, text, text, text, text) to service_role;

revoke all on function public.agent_api_inbox(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
grant  execute on function public.agent_api_inbox(uuid, uuid, text, uuid, integer) to service_role;

revoke all on function public.agent_api_proposal(uuid, uuid, uuid) from public, anon, authenticated;
grant  execute on function public.agent_api_proposal(uuid, uuid, uuid) to service_role;

revoke all on function public.agent_api_approve(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant  execute on function public.agent_api_approve(uuid, uuid, uuid, uuid, text, text) to service_role;

revoke all on function public.agent_api_reject(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant  execute on function public.agent_api_reject(uuid, uuid, uuid, uuid, text) to service_role;

commit;
