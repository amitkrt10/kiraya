alter table kiraya.tenant_exits add column refund_paid_at timestamptz;

create or replace function kiraya.record_moveout_payment(
  p_lease_id uuid, p_amount numeric, p_date date, p_method text, p_reference text, p_notes text
) returns void language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_lease kiraya.leases%rowtype;
  v_due numeric;
  v_left numeric;
  v_part numeric;
  v_charge record;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then raise exception 'Workspace access required'; end if;
  select * into v_lease from kiraya.leases where id=p_lease_id and owner_id=v_owner and status='ended' for update;
  if not found then raise exception 'Ended lease not found'; end if;
  select coalesce(sum(amount-paid_amount),0) into v_due from kiraya.rent_charges
    where lease_id=p_lease_id and status='due';
  if p_amount is null or p_amount<=0 or p_amount>v_due or p_date is null then
    raise exception 'Enter a payment up to the outstanding balance';
  end if;
  insert into kiraya.payments(owner_id,tenant_id,lease_id,paid_on,amount,method,reference,notes)
    values(v_owner,v_lease.tenant_id,p_lease_id,p_date,p_amount,p_method,p_reference,p_notes);
  v_left := p_amount;
  for v_charge in select id,amount,paid_amount from kiraya.rent_charges
    where lease_id=p_lease_id and status='due' order by due_date,period_start,id for update
  loop
    exit when v_left<=0;
    v_part := least(v_left,v_charge.amount-v_charge.paid_amount);
    update kiraya.rent_charges set paid_amount=paid_amount+v_part,
      status=case when paid_amount+v_part>=amount then 'paid' else 'due' end where id=v_charge.id;
    v_left := v_left-v_part;
  end loop;
end;
$$;

create or replace function kiraya.complete_exit_refund(p_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  v_owner uuid := kiraya.current_owner_id();
  v_exit kiraya.tenant_exits%rowtype;
  v_refund numeric;
  v_held numeric;
begin
  if v_owner is null or not kiraya.can_manage_owner(v_owner) then raise exception 'Workspace access required'; end if;
  select * into v_exit from kiraya.tenant_exits where id=p_id and owner_id=v_owner;
  if not found then raise exception 'Settlement not found'; end if;
  perform 1 from kiraya.leases where id=v_exit.lease_id and owner_id=v_owner and status='ended' for update;
  if not found then raise exception 'Ended lease not found'; end if;
  select * into v_exit from kiraya.tenant_exits where id=p_id and owner_id=v_owner for update;
  v_refund := coalesce((v_exit.settlement->>'refund_due')::numeric,0);
  if v_exit.state<>'closed' or v_exit.refund_paid_at is not null or v_refund<=0 then
    raise exception 'No pending refund for this settlement';
  end if;
  if exists(select 1 from kiraya.rent_charges where lease_id=v_exit.lease_id and status='due' and amount>paid_amount) then
    raise exception 'Resolve outstanding charges before completing the refund';
  end if;
  select coalesce(sum(case when transaction_type='received' then amount else -amount end),0) into v_held
    from kiraya.deposit_transactions where lease_id=v_exit.lease_id;
  if v_held<v_refund then raise exception 'Deposit balance changed. Review the deposit ledger before refunding.'; end if;
  insert into kiraya.deposit_transactions(owner_id,tenant_id,lease_id,transaction_type,amount,transaction_date,notes)
    values(v_owner,v_exit.tenant_id,v_exit.lease_id,'refund',v_refund,(now() at time zone 'Asia/Kolkata')::date,'Exit settlement refund');
  update kiraya.tenant_exits set refund_paid_at=now() where id=p_id;
end;
$$;
revoke all on function kiraya.record_moveout_payment(uuid,numeric,date,text,text,text) from public, anon;
grant execute on function kiraya.record_moveout_payment(uuid,numeric,date,text,text,text) to authenticated;
revoke all on function kiraya.complete_exit_refund(uuid) from public, anon;
grant execute on function kiraya.complete_exit_refund(uuid) to authenticated;
notify pgrst, 'reload schema';
