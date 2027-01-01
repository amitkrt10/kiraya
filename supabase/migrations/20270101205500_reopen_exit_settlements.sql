alter table kiraya.tenant_exits add column rollback_data jsonb;

create or replace function kiraya.close_saved_exit_settlement(p_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_draft kiraya.tenant_exits%rowtype;
  v_result jsonb;
  v_key text;
  v_before jsonb;
  v_after jsonb;
  v_end date;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then raise exception 'Workspace access required'; end if;
  select * into v_draft from kiraya.tenant_exits where id=p_id and owner_id=v_owner and state='draft';
  if not found then raise exception 'Draft settlement not found'; end if;
  perform 1 from kiraya.leases where id=v_draft.lease_id and owner_id=v_owner and status='active' for update;
  if not found then raise exception 'Active lease not found'; end if;
  select * into v_draft from kiraya.tenant_exits where id=p_id and owner_id=v_owner and state='draft' for update;
  if not found then raise exception 'Draft settlement not found'; end if;
  select end_date into v_end from kiraya.leases where id=v_draft.lease_id;
  select jsonb_build_object(
    'end_date',v_end,
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_draft.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_draft.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_draft.lease_id),'[]'::jsonb)
  ) into v_before;
  v_result := kiraya.calculate_and_close_lease(v_draft.lease_id,(v_draft.inputs->>'exit_date')::date,
    (v_draft.inputs->>'rent')::numeric,(v_draft.inputs->>'days')::integer,
    (v_draft.inputs->>'final_reading')::numeric,(v_draft.inputs->>'other_charges')::numeric,v_draft.inputs->>'notes');
  foreach v_key in array array['rent_added','rent_reduction','previous_due','electricity','advance_credit','deposit_held','outstanding','refund_due']
  loop
    if round(coalesce((v_result->>v_key)::numeric,0),2) <> round(coalesce((v_draft.settlement->>v_key)::numeric,0),2) then
      raise exception 'Balances changed. Edit and save the settlement again before closing.';
    end if;
  end loop;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_draft.lease_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_draft.lease_id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_draft.lease_id),'[]'::jsonb)
  ) into v_after;
  update kiraya.tenant_exits set rollback_data=jsonb_build_object('before',v_before,'after',v_after) where id=p_id;
  return v_result;
end;
$$;

create or replace function kiraya.reopen_exit_settlement(p_id uuid, p_delete boolean default false)
returns void language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_exit kiraya.tenant_exits%rowtype;
  v_lease kiraya.leases%rowtype;
  v_current jsonb;
  v_before jsonb;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then raise exception 'Workspace access required'; end if;
  select * into v_exit from kiraya.tenant_exits where id=p_id and owner_id=v_owner;
  if not found then raise exception 'Settlement not found'; end if;
  select * into v_lease from kiraya.leases where id=v_exit.lease_id and owner_id=v_owner for update;
  select * into v_exit from kiraya.tenant_exits where id=p_id and owner_id=v_owner for update;
  if v_exit.state<>'closed' or v_exit.rollback_data is null or v_lease.status<>'ended'
    or v_lease.end_date is distinct from v_exit.exit_date then raise exception 'This settlement cannot be reopened'; end if;
  perform 1 from kiraya.units where id=v_lease.unit_id and owner_id=v_owner and status='vacant' for update;
  if not found or exists(select 1 from kiraya.leases where unit_id=v_lease.unit_id and status='active') then
    raise exception 'Unit has been reassigned or is no longer vacant';
  end if;
  select jsonb_build_object(
    'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from kiraya.rent_charges c where c.lease_id=v_lease.id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from kiraya.payments p where p.lease_id=v_lease.id),'[]'::jsonb),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from kiraya.deposit_transactions d where d.lease_id=v_lease.id),'[]'::jsonb)
  ) into v_current;
  if v_current is distinct from v_exit.rollback_data->'after' then
    raise exception 'Balances changed after closing. Resolve subsequent entries before reopening.';
  end if;
  v_before := v_exit.rollback_data->'before';
  delete from kiraya.rent_charges c where c.lease_id=v_lease.id
    and not exists(select 1 from jsonb_array_elements(v_before->'charges') x where x->>'id'=c.id::text);
  update kiraya.rent_charges c set amount=b.amount,paid_amount=b.paid_amount,credit_applied=b.credit_applied,status=b.status
    from jsonb_populate_recordset(null::kiraya.rent_charges,v_before->'charges') b where c.id=b.id and c.lease_id=v_lease.id;
  delete from kiraya.payments p where p.lease_id=v_lease.id
    and not exists(select 1 from jsonb_array_elements(v_before->'payments') x where x->>'id'=p.id::text);
  delete from kiraya.deposit_transactions d where d.lease_id=v_lease.id
    and not exists(select 1 from jsonb_array_elements(v_before->'deposits') x where x->>'id'=d.id::text);
  update kiraya.leases set status='active',end_date=(v_before->>'end_date')::date where id=v_lease.id;
  update kiraya.units set status='occupied' where id=v_lease.unit_id;
  if p_delete then delete from kiraya.tenant_exits where id=p_id;
  else update kiraya.tenant_exits set state='draft',rollback_data=null where id=p_id; end if;
end;
$$;
revoke all on function kiraya.reopen_exit_settlement(uuid,boolean) from public, anon;
grant execute on function kiraya.reopen_exit_settlement(uuid,boolean) to authenticated;
notify pgrst, 'reload schema';
